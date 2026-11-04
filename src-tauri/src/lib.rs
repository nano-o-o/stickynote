use std::{fs, path::PathBuf};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

fn notes_dir(app: &AppHandle) -> PathBuf {
    app.path().app_data_dir().expect("no app data dir").join("notes")
}

// Ids become file names, so reject anything that could escape the notes folder.
fn note_path(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("invalid note id".into());
    }
    Ok(notes_dir(app).join(format!("{id}.json")))
}

#[tauri::command]
fn load_note(app: AppHandle, id: String) -> Result<Option<String>, String> {
    let p = note_path(&app, &id)?;
    if !p.exists() {
        return Ok(None);
    }
    fs::read_to_string(p).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_note(app: AppHandle, id: String, json: String) -> Result<(), String> {
    let p = note_path(&app, &id)?;
    fs::create_dir_all(notes_dir(&app)).map_err(|e| e.to_string())?;
    // Write then rename so a crash mid-write can't leave a half-written note.
    let tmp = p.with_extension("tmp");
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(tmp, p).map_err(|e| e.to_string())
}

fn open_note(app: &AppHandle, id: &str, bounds: Option<(i32, i32, u32, u32)>) {
    let win = WebviewWindowBuilder::new(app, format!("note-{id}"), WebviewUrl::App(format!("index.html?id={id}").into()))
        .title("Sticky note")
        .decorations(false)
        .transparent(true)
        .inner_size(300.0, 300.0)
        .min_inner_size(160.0, 120.0)
        .build()
        .expect("failed to open note window");
    if let Some((x, y, w, h)) = bounds {
        let _ = win.set_size(PhysicalSize::new(w, h));
        let _ = win.set_position(PhysicalPosition::new(x, y));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![load_note, save_note])
        .setup(|app| {
            let h = app.handle();
            let mut opened = 0;
            if let Ok(rd) = fs::read_dir(notes_dir(h)) {
                for f in rd.flatten() {
                    let p = f.path();
                    if p.extension().and_then(|e| e.to_str()) != Some("json") {
                        continue;
                    }
                    let id = p.file_stem().unwrap().to_string_lossy().to_string();
                    let v: serde_json::Value = fs::read_to_string(&p)
                        .ok()
                        .and_then(|s| serde_json::from_str(&s).ok())
                        .unwrap_or_default();
                    let bounds = match (v["x"].as_i64(), v["y"].as_i64(), v["w"].as_u64(), v["h"].as_u64()) {
                        (Some(x), Some(y), Some(w), Some(h)) => Some((x as i32, y as i32, w as u32, h as u32)),
                        _ => None,
                    };
                    open_note(h, &id, bounds);
                    opened += 1;
                }
            }
            if opened == 0 {
                let id = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_millis()
                    .to_string();
                open_note(h, &id, None);
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
