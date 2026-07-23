mod camera;
mod data;

use camera::{
    clip_end, clip_start, ffmpeg_version, get_preview, list_cameras, start_capture, stop_capture,
    Recorder,
};
use data::{event_key, list_entries, save_entry};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .manage(Recorder::default())
        .invoke_handler(tauri::generate_handler![
            ffmpeg_version,
            list_cameras,
            start_capture,
            stop_capture,
            get_preview,
            clip_start,
            clip_end,
            event_key,
            save_entry,
            list_entries
        ])
        // Release the camera when the app closes so the webcam isn't left locked.
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                use tauri::Manager;
                camera::shutdown(window.state::<Recorder>().inner());
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
