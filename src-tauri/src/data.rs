// Scouting data store. A single JSON file under the app data dir holds every
// entry; each record links match metadata + lifecycle timestamps + its clip file.

use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

/// The competition this build targets. Hard-coded so scouts can't mistype it —
/// still written into every saved entry. Change this per event before building.
pub const EVENT_KEY: &str = "2026CASGV";

#[tauri::command]
pub fn event_key() -> &'static str {
    EVENT_KEY
}

#[derive(Serialize, Deserialize, Clone)]
pub struct ScoutEntry {
    pub id: String,
    pub event_key: String,    // 4-digit year + 4-5 letters, e.g. 2026CASGV
    pub match_type: String,   // p | qm | sf | f
    pub match_num: u32,       // 1-3 digits
    pub team_num: u32,        // 1-5 digits
    pub match_key: String,    // <event>_<TYPE><num>, e.g. 2026CAPOH_QM5
    pub user_id: String,      // the 6-digit passcode used to log in
    #[serde(default)]
    pub time_started: Option<u128>,
    #[serde(default)]
    pub time_saved: Option<u128>,
    #[serde(default)]
    pub time_exported: Option<u128>,
    #[serde(default)]
    pub video_file: Option<String>,
    #[serde(default)]
    pub data: serde_json::Value, // the actual scouting data (game-specific)
}

/// `<EVENT>_<TYPE><num>` — e.g. ("2026capoh", "qm", 5) -> "2026CAPOH_QM5".
pub fn match_key(event_key: &str, match_type: &str, match_num: u32) -> String {
    format!(
        "{}_{}{}",
        event_key.to_uppercase(),
        match_type.to_uppercase(),
        match_num
    )
}

fn now_millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn store_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("resolve app data dir: {e}"))?
        .join("scouting");
    fs::create_dir_all(&dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
    Ok(dir.join("entries.json"))
}

fn load(path: &PathBuf) -> Vec<ScoutEntry> {
    fs::read(path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn persist(path: &PathBuf, entries: &[ScoutEntry]) -> Result<(), String> {
    let json = serde_json::to_vec_pretty(entries).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| format!("write {}: {e}", path.display()))
}

/// Insert or update an entry (keyed by `id`), deriving the match key and
/// stamping the save time. A blank id is assigned on first save.
#[tauri::command]
pub fn save_entry(app: AppHandle, mut entry: ScoutEntry) -> Result<ScoutEntry, String> {
    // The event key is authoritative from the binary, never the client.
    entry.event_key = EVENT_KEY.to_string();
    entry.match_key = match_key(&entry.event_key, &entry.match_type, entry.match_num);
    if entry.id.is_empty() {
        entry.id = format!("{}_{}_{}", entry.match_key, entry.team_num, now_millis());
    }
    entry.time_saved = Some(now_millis());

    let path = store_path(&app)?;
    let mut entries = load(&path);
    match entries.iter_mut().find(|e| e.id == entry.id) {
        Some(existing) => *existing = entry.clone(),
        None => entries.push(entry.clone()),
    }
    persist(&path, &entries)?;
    Ok(entry)
}

#[tauri::command]
pub fn list_entries(app: AppHandle) -> Result<Vec<ScoutEntry>, String> {
    Ok(load(&store_path(&app)?))
}

#[cfg(test)]
mod tests {
    use super::match_key;

    #[test]
    fn builds_match_key() {
        assert_eq!(match_key("2026capoh", "qm", 5), "2026CAPOH_QM5");
        assert_eq!(match_key("2025CAOC", "f", 1), "2025CAOC_F1");
        assert_eq!(match_key("2026CASGV", "sf", 12), "2026CASGV_SF12");
    }
}
