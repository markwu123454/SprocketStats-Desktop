// Camera + DVR pipeline. ffmpeg owns the camera (Windows DirectShow) and, from a
// single capture/decode, produces three consumers:
//   * a 1s .ts segment ring    -> retroactive clipping ("10 seconds ago")
//   * a continuous full.ts      -> the whole uncut recording
//   * a 1fps 640px preview.jpg  -> a cheap "is it frozen?" check for the UI
// Clips are cut from the ring with `-c copy` (no re-encode) into a path Rust owns.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::Engine;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

// Tauri copies the sidecar next to the executable by its basename (triple
// stripped, no subdir), so we reference it as "ffmpeg", not "binaries/ffmpeg".
const SIDECAR: &str = "ffmpeg";

// Retroactive clip window and how much history we keep buffered.
const PRE_SECS: u64 = 10;
const POST_SECS: u64 = 10;
const RING_SECS: u64 = 60; // must comfortably exceed PRE + clip-finalize latency
const CLIP_WAIT_MARGIN: u64 = 2; // extra wait so the T+POST segment is flushed

/// Actual capture parameters, parsed from ffmpeg's stream banner.
#[derive(Serialize, Clone)]
pub struct CameraStats {
    codec: String,
    width: u32,
    height: u32,
    frame_rate: f32,
}

struct Session {
    child: CommandChild,
    chunks_dir: PathBuf,
    clips_dir: PathBuf,
    preview_path: PathBuf,
    start: Instant,
    prune_alive: Arc<AtomicBool>,
    // Two-phase clipping: the segment index marked by `clip_start`, and the
    // lowest segment index the pruner must retain while a clip is in progress
    // (u64::MAX = nothing protected).
    clip_start_idx: Option<u64>,
    clip_floor: Arc<AtomicU64>,
}

#[derive(Default)]
pub struct Recorder {
    inner: Mutex<Option<Session>>,
}

fn now_millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

/// ffmpeg wants forward slashes even on Windows.
fn ff_path(p: &Path) -> String {
    p.to_string_lossy().replace('\\', "/")
}

// ---------------------------------------------------------------------------
// ffmpeg sidecar (single entry point)
// ---------------------------------------------------------------------------

/// The one place a short-lived ffmpeg command is run to completion. Every caller
/// — the Login canary, device enumeration, clip concat — goes through here, so if
/// one works they all do (same binary, same resolution, same permissions).
async fn run_ffmpeg(
    app: &AppHandle,
    args: &[&str],
) -> Result<tauri_plugin_shell::process::Output, String> {
    app.shell()
        .sidecar(SIDECAR)
        .map_err(|e| format!("locate ffmpeg sidecar: {e}"))?
        .args(args)
        .output()
        .await
        .map_err(|e| format!("run ffmpeg: {e}"))
}

/// Health probe for the UI: returns ffmpeg's first version line. This is the
/// canary — it exercises the identical sidecar path the camera relies on.
#[tauri::command]
pub async fn ffmpeg_version(app: AppHandle) -> Result<String, String> {
    let out = run_ffmpeg(&app, &["-hide_banner", "-version"]).await?;
    let text = String::from_utf8_lossy(&out.stdout);
    Ok(text.lines().next().unwrap_or("").trim().to_string())
}

// ---------------------------------------------------------------------------
// Device enumeration
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn list_cameras(app: AppHandle) -> Result<Vec<String>, String> {
    // `-list_devices` prints to stderr and exits non-zero; that's expected.
    let out = run_ffmpeg(
        &app,
        &[
            "-hide_banner",
            "-list_devices",
            "true",
            "-f",
            "dshow",
            "-i",
            "dummy",
        ],
    )
    .await?;

    Ok(parse_device_list(&String::from_utf8_lossy(&out.stderr)))
}

/// Pull video device friendly-names out of ffmpeg's `-list_devices` dump. Handles
/// the header-delimited layout ("DirectShow video devices" ... "audio devices").
fn parse_device_list(stderr: &str) -> Vec<String> {
    let mut devices = Vec::new();
    let mut in_video = false;
    for line in stderr.lines() {
        let l = line.to_lowercase();
        if l.contains("directshow video devices") {
            in_video = true;
            continue;
        }
        if l.contains("directshow audio devices") {
            in_video = false;
            continue;
        }
        if l.contains("alternative name") {
            continue;
        }
        // Newer ffmpeg groups devices under the video header; older builds tag the
        // device line itself with "(video)". Accept either shape.
        if in_video || l.contains("(video)") {
            if let Some(name) = first_quoted(line) {
                devices.push(name);
            }
        }
    }
    devices
}

fn first_quoted(s: &str) -> Option<String> {
    let start = s.find('"')? + 1;
    let end = s[start..].find('"')? + start;
    Some(s[start..end].to_string())
}

/// Input args for each capture attempt, most-preferred first. Forcing the MJPEG
/// pin is what yields 1080p30 over USB; uncompressed modes throttle to a few fps.
fn input_candidates(device: &str) -> Vec<Vec<String>> {
    let dev = format!("video={device}");
    let base = |extra: &[&str]| -> Vec<String> {
        let mut v: Vec<String> = ["-f", "dshow", "-rtbufsize", "512M"]
            .into_iter()
            .map(String::from)
            .collect();
        v.extend(extra.iter().map(|s| s.to_string()));
        v.push("-i".into());
        v.push(dev.clone());
        v
    };
    vec![
        base(&[
            "-vcodec",
            "mjpeg",
            "-framerate",
            "30",
            "-video_size",
            "1920x1080",
        ]),
        base(&["-vcodec", "mjpeg"]),
        base(&[]),
    ]
}

/// Assemble the full ffmpeg command: one decode fanned out to the segment ring +
/// full recording (via tee) and a 1fps preview jpeg.
fn record_args(
    input: &[String],
    chunks_dir: &Path,
    full_path: &Path,
    preview_path: &Path,
) -> Vec<String> {
    let tee = format!(
        "[f=segment:segment_time=1:segment_format=mpegts:reset_timestamps=1]{}/c_%06d.ts|[f=mpegts]{}",
        ff_path(chunks_dir),
        ff_path(full_path)
    );
    let mut args: Vec<String> = vec!["-hide_banner".into()];
    args.extend(input.iter().cloned());
    args.extend(
        [
            "-map",
            "0:v",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-tune",
            "zerolatency",
            "-pix_fmt",
            "yuv420p",
            "-g",
            "15",
            "-force_key_frames",
            "expr:gte(t,n_forced*0.5)",
            "-f",
            "tee",
        ]
        .into_iter()
        .map(String::from),
    );
    args.push(tee);
    args.extend(
        [
            "-map",
            "0:v",
            "-vf",
            "fps=1,scale=640:-2",
            "-q:v",
            "6",
            "-update",
            "1",
            "-y",
        ]
        .into_iter()
        .map(String::from),
    );
    args.push(ff_path(preview_path));
    args
}

// ---------------------------------------------------------------------------
// Capture (start / stop)
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn start_capture(
    device: String,
    app: AppHandle,
    state: State<'_, Recorder>,
) -> Result<(), String> {
    // Tear down any existing capture first.
    if let Some(session) = state.inner.lock().unwrap().take() {
        session.prune_alive.store(false, Ordering::SeqCst);
        let _ = session.child.kill();
    }

    // Session directory layout under the app data dir.
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("resolve app data dir: {e}"))?
        .join("recordings")
        .join(format!("session_{}", now_millis()));
    let chunks_dir = base.join("chunks");
    let clips_dir = base.join("clips");
    let full_path = base.join("full.ts");
    let preview_path = base.join("preview.jpg");
    fs::create_dir_all(&chunks_dir).map_err(|e| format!("create {}: {e}", chunks_dir.display()))?;
    fs::create_dir_all(&clips_dir).map_err(|e| format!("create {}: {e}", clips_dir.display()))?;

    // Spawn each candidate and wait briefly for the stream banner. First one that
    // reports a video stream wins; ones that die immediately are skipped.
    let mut last_err = "camera did not start on any supported mode".to_string();
    for input in input_candidates(&device) {
        let args = record_args(&input, &chunks_dir, &full_path, &preview_path);

        let spawn = app
            .shell()
            .sidecar(SIDECAR)
            .map_err(|e| format!("locate ffmpeg sidecar: {e}"))?
            .args(args)
            .spawn();
        let (mut rx, child) = match spawn {
            Ok(v) => v,
            Err(e) => {
                last_err = e.to_string();
                continue;
            }
        };

        let mut banner = String::new();
        let mut stats: Option<CameraStats> = None;
        let deadline = Instant::now() + Duration::from_secs(4);
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                break;
            }
            match tokio::time::timeout(remaining, rx.recv()).await {
                Ok(Some(CommandEvent::Stderr(bytes))) => {
                    banner.push_str(&String::from_utf8_lossy(&bytes));
                    if let Some(s) = parse_video_line(&banner) {
                        stats = Some(s);
                        break;
                    }
                }
                Ok(Some(CommandEvent::Terminated(_))) | Ok(None) => break,
                Ok(Some(_)) => {}
                Err(_) => break, // timed out
            }
        }

        match stats {
            Some(s) => {
                app.emit("capture-stats", &s).ok();

                let prune_alive = Arc::new(AtomicBool::new(true));
                let clip_floor = Arc::new(AtomicU64::new(u64::MAX));
                spawn_pruner(chunks_dir.clone(), prune_alive.clone(), clip_floor.clone());
                // The same "alive" flag gates error reporting: when we later kill
                // this child on purpose (restart / shutdown), we clear it first so
                // the Terminated event isn't surfaced as a camera error.
                spawn_log_drain(app.clone(), rx, prune_alive.clone());

                *state.inner.lock().unwrap() = Some(Session {
                    child,
                    chunks_dir,
                    clips_dir,
                    preview_path,
                    start: Instant::now(),
                    prune_alive,
                    clip_start_idx: None,
                    clip_floor,
                });
                return Ok(());
            }
            None => {
                let _ = child.kill();
                last_err = if banner.is_empty() {
                    last_err
                } else {
                    banner.lines().last().unwrap_or(&last_err).to_string()
                };
            }
        }
    }

    Err(last_err)
}

/// Release the camera: kill ffmpeg and stop pruning. Used by the stop command
/// and on app close so the webcam is freed when the process exits.
pub fn shutdown(recorder: &Recorder) {
    if let Some(session) = recorder.inner.lock().unwrap().take() {
        session.prune_alive.store(false, Ordering::SeqCst);
        let _ = session.child.kill();
    }
}

#[tauri::command]
pub fn stop_capture(state: State<'_, Recorder>) -> Result<(), String> {
    shutdown(state.inner());
    Ok(())
}

/// Parse the `Stream #..: Video: <codec>, <fmt>, WxH, .. NN fps` banner line.
fn parse_video_line(buf: &str) -> Option<CameraStats> {
    let idx = buf.find("Video:")?;
    // Only parse once the line is complete (newline seen after it).
    let rest = &buf[idx + "Video:".len()..];
    let line = rest.lines().next()?;
    if !rest.contains('\n') {
        return None;
    }

    let tokens: Vec<&str> = line
        .split(|c: char| c == ',' || c.is_whitespace())
        .filter(|t| !t.is_empty())
        .collect();

    let codec = tokens.first().unwrap_or(&"unknown").to_string();

    let mut width = 0u32;
    let mut height = 0u32;
    let mut frame_rate = 0.0f32;
    for (i, t) in tokens.iter().enumerate() {
        if let Some((w, h)) = t.split_once('x') {
            if let (Ok(w), Ok(h)) = (w.parse::<u32>(), h.parse::<u32>()) {
                if w >= 160 && h >= 120 {
                    width = w;
                    height = h;
                }
            }
        }
        if *t == "fps" && i > 0 {
            if let Ok(f) = tokens[i - 1].parse::<f32>() {
                frame_rate = f;
            }
        }
    }

    if width == 0 {
        return None;
    }
    Some(CameraStats {
        codec,
        width,
        height,
        frame_rate,
    })
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_preview(state: State<'_, Recorder>) -> Option<String> {
    let guard = state.inner.lock().unwrap();
    let path = &guard.as_ref()?.preview_path;
    let bytes = fs::read(path).ok()?;
    if bytes.is_empty() {
        return None;
    }
    Some(base64::engine::general_purpose::STANDARD.encode(bytes))
}

// ---------------------------------------------------------------------------
// Clip extraction
// ---------------------------------------------------------------------------

/// Phase 1: mark the clip's start. The clip will include the PRE seconds *before*
/// this instant, so we pin the ring pruner to that point until the clip is cut.
#[tauri::command]
pub fn clip_start(state: State<'_, Recorder>) -> Result<(), String> {
    let mut guard = state.inner.lock().unwrap();
    let s = guard.as_mut().ok_or("camera not armed")?;
    let idx = s.start.elapsed().as_secs();
    s.clip_start_idx = Some(idx);
    s.clip_floor
        .store(idx.saturating_sub(PRE_SECS), Ordering::SeqCst);
    Ok(())
}

/// Phase 2: mark the clip's end. The clip runs to POST seconds *after* this
/// instant; once those segments flush we concat-copy [start-PRE, end+POST] into
/// `name`.mp4. Returns the final filename immediately; "clip-ready"/"clip-error"
/// fires when the file is written.
#[tauri::command]
pub async fn clip_end(
    name: String,
    app: AppHandle,
    state: State<'_, Recorder>,
) -> Result<String, String> {
    let (chunks_dir, clips_dir, win_start, win_end, now_idx) = {
        let mut guard = state.inner.lock().unwrap();
        let s = guard.as_mut().ok_or("camera not armed")?;
        let start_idx = s.clip_start_idx.take().ok_or("no clip in progress")?;
        let end_idx = s.start.elapsed().as_secs();
        (
            s.chunks_dir.clone(),
            s.clips_dir.clone(),
            start_idx.saturating_sub(PRE_SECS),
            end_idx + POST_SECS,
            end_idx,
        )
    };

    let file_name = format!("{}.mp4", sanitize_stem(&name));
    let clip_ff = ff_path(&clips_dir.join(&file_name));
    let returned = file_name.clone();
    let app2 = app.clone();

    tauri::async_runtime::spawn(async move {
        // Wait for the trailing (+POST) segments to be written.
        let wait = (win_end + CLIP_WAIT_MARGIN).saturating_sub(now_idx);
        tokio::time::sleep(Duration::from_secs(wait)).await;

        let list_path = chunks_dir.join(format!("{file_name}.concat.txt"));
        let list_ff = ff_path(&list_path);
        let outcome = match build_concat_list(&chunks_dir, win_start, win_end, &list_path) {
            Ok(0) => Err("no buffered segments for that window".to_string()),
            Err(e) => Err(e),
            Ok(_) => {
                let args = [
                    "-hide_banner",
                    "-f",
                    "concat",
                    "-safe",
                    "0",
                    "-i",
                    list_ff.as_str(),
                    "-c",
                    "copy",
                    "-movflags",
                    "+faststart",
                    "-y",
                    clip_ff.as_str(),
                ];
                match run_ffmpeg(&app2, &args).await {
                    Ok(out) if out.status.success() => Ok(()),
                    Ok(out) => Err(String::from_utf8_lossy(&out.stderr)
                        .lines()
                        .last()
                        .unwrap_or("concat failed")
                        .to_string()),
                    Err(e) => Err(e),
                }
            }
        };

        // Segments are captured into the clip now — stop protecting the ring, but
        // only if no *new* clip is mid-capture (which set its own, higher floor).
        {
            let rec = app2.state::<Recorder>();
            let mut guard = rec.inner.lock().unwrap();
            if let Some(s) = guard.as_mut() {
                if s.clip_start_idx.is_none() {
                    s.clip_floor.store(u64::MAX, Ordering::SeqCst);
                }
            }
        }
        let _ = fs::remove_file(&list_path);

        match outcome {
            Ok(()) => app2.emit("clip-ready", &file_name).ok(),
            Err(e) => app2.emit("clip-error", e).ok(),
        };
    });

    Ok(returned)
}

/// Keep clip filenames to a safe stem (alphanumerics, `_`, `-`).
fn sanitize_stem(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "clip".to_string()
    } else {
        cleaned
    }
}

/// Write an ffmpeg concat list of segment files whose index is in [start, end].
/// Returns how many segments were included.
fn build_concat_list(
    chunks_dir: &Path,
    start_idx: u64,
    end_idx: u64,
    list_path: &Path,
) -> Result<usize, String> {
    let mut indices: Vec<(u64, PathBuf)> = fs::read_dir(chunks_dir)
        .map_err(|e| e.to_string())?
        .flatten()
        .filter_map(|e| {
            let path = e.path();
            let idx = segment_index(&path)?;
            (idx >= start_idx && idx <= end_idx).then_some((idx, path))
        })
        .collect();
    indices.sort_by_key(|(i, _)| *i);

    let body: String = indices
        .iter()
        .map(|(_, p)| format!("file '{}'\n", ff_path(p)))
        .collect();
    fs::write(list_path, body).map_err(|e| e.to_string())?;
    Ok(indices.len())
}

/// Parse the NNNNNN out of a `c_%06d.ts` segment filename.
fn segment_index(path: &Path) -> Option<u64> {
    let stem = path.file_stem()?.to_str()?;
    stem.strip_prefix("c_")?.parse::<u64>().ok()
}

// ---------------------------------------------------------------------------
// Background helpers
// ---------------------------------------------------------------------------

/// Delete ring segments older than RING_SECS behind the newest one — but never
/// below `clip_floor`, so an in-progress clip keeps its (possibly long) history.
fn spawn_pruner(chunks_dir: PathBuf, alive: Arc<AtomicBool>, clip_floor: Arc<AtomicU64>) {
    std::thread::spawn(move || {
        while alive.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_secs(5));
            let segments: Vec<(u64, PathBuf)> = match fs::read_dir(&chunks_dir) {
                Ok(rd) => rd
                    .flatten()
                    .filter_map(|e| {
                        let p = e.path();
                        segment_index(&p).map(|i| (i, p))
                    })
                    .collect(),
                Err(_) => continue,
            };
            let Some(max_idx) = segments.iter().map(|(i, _)| *i).max() else {
                continue;
            };
            let cutoff = max_idx
                .saturating_sub(RING_SECS)
                .min(clip_floor.load(Ordering::SeqCst));
            for (idx, path) in segments {
                if idx < cutoff {
                    let _ = fs::remove_file(path);
                }
            }
        }
    });
}

/// Drain ffmpeg's remaining events: surface errors, detect unexpected exit.
/// `alive` distinguishes a genuine crash from an intentional kill (restart or
/// app shutdown) — a Terminated while `alive` is false is expected, not an error.
fn spawn_log_drain(
    app: AppHandle,
    mut rx: tauri::async_runtime::Receiver<CommandEvent>,
    alive: Arc<AtomicBool>,
) {
    tauri::async_runtime::spawn(async move {
        while let Some(event) = rx.recv().await {
            match event {
                CommandEvent::Stderr(bytes) => {
                    let line = String::from_utf8_lossy(&bytes);
                    if line.to_lowercase().contains("error") {
                        app.emit("capture-log", line.trim().to_string()).ok();
                    }
                }
                CommandEvent::Terminated(payload) => {
                    if alive.load(Ordering::SeqCst) {
                        app.emit(
                            "capture-error",
                            format!("capture stopped (code {:?})", payload.code),
                        )
                        .ok();
                    }
                    break;
                }
                _ => {}
            }
        }
    });
}

// ---------------------------------------------------------------------------
// Tests
//
// These cover the pure logic that sits between us and ffmpeg: banner/device
// parsing, segment math, clip-window selection, and command assembly. The live
// camera + Tauri sidecar path can't be unit-tested (needs a running app), but
// `ffmpeg_binary_runs` executes the bundled binary directly to prove it's
// launchable and that our parser handles its real output.
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn unique_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("sprocket_{tag}_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn parses_mjpeg_banner() {
        let banner = "Input #0, dshow, from 'video=Integrated Webcam':\n  \
            Stream #0:0: Video: mjpeg (Baseline) (MJPG / 0x47504A4D), \
            yuvj422p(pc, bt470bg/unknown/unknown), 1920x1080, 30 fps, 30 tbr, 10000k tbn\n\
            Output #0\n";
        let s = parse_video_line(banner).expect("should parse");
        assert_eq!(s.codec, "mjpeg");
        assert_eq!((s.width, s.height), (1920, 1080));
        assert_eq!(s.frame_rate, 30.0);
    }

    #[test]
    fn parses_rawvideo_low_fps_and_ignores_hex_x() {
        // The "0x32595559" fourcc contains an 'x' but must not be read as WxH.
        let banner =
            "  Stream #0:0: Video: rawvideo (YUY2 / 0x32595559), yuyv422, 1920x1080, 5 fps\n";
        let s = parse_video_line(banner).expect("should parse");
        assert_eq!(s.codec, "rawvideo");
        assert_eq!((s.width, s.height), (1920, 1080));
        assert_eq!(s.frame_rate, 5.0);
    }

    #[test]
    fn video_line_needs_a_terminating_newline() {
        // A half-flushed banner line must not parse yet.
        assert!(parse_video_line("  Stream #0:0: Video: mjpeg, 1920x1080, 30 fps").is_none());
    }

    #[test]
    fn no_video_stream_yields_none() {
        assert!(parse_video_line("  Stream #0:0: Audio: aac, 48000 Hz\n").is_none());
    }

    #[test]
    fn parses_device_list_new_header_format() {
        let stderr =
            "[dshow] DirectShow video devices (some may be both video and audio devices)\n\
            [dshow]  \"Integrated Webcam\"\n\
            [dshow]     Alternative name \"@device_pnp_x\"\n\
            [dshow] DirectShow audio devices\n\
            [dshow]  \"Microphone\"\n\
            [dshow]     Alternative name \"@device_cm_y\"\n";
        assert_eq!(parse_device_list(stderr), vec!["Integrated Webcam"]);
    }

    #[test]
    fn parses_device_list_old_inline_format() {
        let stderr = "[dshow] \"Integrated Webcam\" (video)\n\
            [dshow]  Alternative name \"@device_pnp_x\"\n\
            [dshow] \"Microphone\" (audio)\n";
        assert_eq!(parse_device_list(stderr), vec!["Integrated Webcam"]);
    }

    #[test]
    fn empty_device_list() {
        assert!(parse_device_list("").is_empty());
    }

    #[test]
    fn segment_index_parsing() {
        assert_eq!(segment_index(Path::new("x/c_000123.ts")), Some(123));
        assert_eq!(segment_index(Path::new("x/full.ts")), None);
        assert_eq!(segment_index(Path::new("x/c_abc.ts")), None);
    }

    #[test]
    fn ff_path_uses_forward_slashes() {
        assert_eq!(ff_path(Path::new(r"C:\a\b\c.ts")), "C:/a/b/c.ts");
    }

    #[test]
    fn input_candidates_prefer_mjpeg_first() {
        let c = input_candidates("My Cam");
        assert!(c[0].contains(&"mjpeg".to_string()));
        assert!(c[0].contains(&"1920x1080".to_string()));
        assert!(c[0].contains(&"video=My Cam".to_string()));
        // The last fallback must not force a codec.
        assert!(!c.last().unwrap().contains(&"mjpeg".to_string()));
    }

    #[test]
    fn record_args_wire_up_paths() {
        let args = record_args(
            &["-f".into(), "dshow".into()],
            Path::new("C:/s/chunks"),
            Path::new("C:/s/full.ts"),
            Path::new("C:/s/preview.jpg"),
        );
        assert_eq!(args[0], "-hide_banner");
        let tee = args.iter().find(|a| a.starts_with("[f=segment")).unwrap();
        assert!(tee.contains("C:/s/chunks/c_%06d.ts"));
        assert!(tee.contains("C:/s/full.ts"));
        assert_eq!(args.last().unwrap(), "C:/s/preview.jpg");
    }

    #[test]
    fn concat_list_selects_only_the_window() {
        let dir = unique_dir("concat");
        for i in 0..20u64 {
            fs::write(dir.join(format!("c_{i:06}.ts")), b"x").unwrap();
        }
        let list = dir.join("list.txt");
        let count = build_concat_list(&dir, 8, 12, &list).unwrap();
        assert_eq!(count, 5); // 8,9,10,11,12

        let body = fs::read_to_string(&list).unwrap();
        assert!(body.contains("c_000008.ts"));
        assert!(body.contains("c_000012.ts"));
        assert!(!body.contains("c_000007.ts"));
        assert!(!body.contains("c_000013.ts"));
        // Entries are sorted and single-quoted for ffmpeg's concat demuxer.
        assert!(body.lines().next().unwrap().starts_with("file '"));

        let _ = fs::remove_dir_all(&dir);
    }

    // Reproduces plugin-shell's `relative_command_path`: the sidecar must exist
    // next to the executable under `<exe_dir>/{SIDECAR}.exe`. This is exactly the
    // resolution that produced "os error 3" when SIDECAR still had a "binaries/"
    // prefix, so it guards that regression.
    #[cfg(target_os = "windows")]
    #[test]
    fn sidecar_resolves_next_to_exe() {
        let exe = std::env::current_exe().unwrap();
        let dir = exe.parent().unwrap();
        // Tests run from target/debug/deps, so climb out like the plugin does.
        let base = if dir.ends_with("deps") {
            dir.parent().unwrap()
        } else {
            dir
        };
        let resolved = base.join(format!("{SIDECAR}.exe"));
        assert!(
            resolved.exists(),
            "sidecar not resolvable at {} — Tauri places it next to the exe by basename",
            resolved.display()
        );
    }

    // Runs the actual bundled ffmpeg. Proves the binary is launchable (the class
    // of failure behind "os error 3") and that our parser eats its real output.
    // Skips gracefully if the sidecar isn't present on this machine.
    #[cfg(target_os = "windows")]
    #[test]
    fn ffmpeg_binary_runs() {
        let bin = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join("ffmpeg-x86_64-pc-windows-msvc.exe");
        if !bin.exists() {
            eprintln!("skip: {} not present", bin.display());
            return;
        }

        let version = std::process::Command::new(&bin)
            .arg("-version")
            .output()
            .expect("ffmpeg -version should run");
        assert!(String::from_utf8_lossy(&version.stdout).contains("ffmpeg version"));

        let listed = std::process::Command::new(&bin)
            .args([
                "-hide_banner",
                "-list_devices",
                "true",
                "-f",
                "dshow",
                "-i",
                "dummy",
            ])
            .output()
            .expect("ffmpeg -list_devices should run");
        // May be empty on a box with no camera; we only assert the path works.
        let devices = parse_device_list(&String::from_utf8_lossy(&listed.stderr));
        eprintln!("detected cameras: {devices:?}");
    }
}
