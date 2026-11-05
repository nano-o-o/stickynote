use std::{fs, path::PathBuf};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

fn new_note(app: &AppHandle) {
    let id = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis()
        .to_string();
    open_note(app, &id, None);
}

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
    let mut b = WebviewWindowBuilder::new(app, format!("note-{id}"), WebviewUrl::App(format!("index.html?id={id}").into()))
        .title("Sticky note")
        .decorations(false)
        .transparent(true)
        .inner_size(300.0, 300.0)
        .min_inner_size(160.0, 120.0);
    if bounds.is_none() {
        b = b.center();
    }
    let win = b.build().expect("failed to open note window");
    if let Some((x, y, w, h)) = bounds {
        let _ = win.set_size(PhysicalSize::new(w, h));
        let _ = win.set_position(PhysicalPosition::new(x, y));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        // Notes are never destroyed by Alt+F4; they hide, and the tray's Show all brings them back.
        .on_window_event(|w, e| {
            if let WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                let _ = w.hide();
            }
        })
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
                        // Windows reports -32000 for minimized windows; older builds saved that.
                        (Some(x), Some(y), Some(w), Some(h)) if x > -30000 => Some((x as i32, y as i32, w as u32, h as u32)),
                        _ => None,
                    };
                    open_note(h, &id, bounds);
                    opened += 1;
                }
            }
            if opened == 0 {
                new_note(h);
            }

            let items = [
                &MenuItem::with_id(app, "new", "New note", true, None::<&str>)?,
                &MenuItem::with_id(app, "show", "Show all", true, None::<&str>)?,
                &MenuItem::with_id(app, "settings", "Settings", false, None::<&str>)?, // enabled in slice 6
                &MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?,
            ];
            let menu = Menu::with_items(app, &[items[0], items[1], items[2], items[3]])?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Sticky Notes")
                .menu(&menu)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "new" => new_note(app),
                    "show" => {
                        for (_, w) in app.webview_windows() {
                            let _ = w.show();
                            let _ = w.unminimize();
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;

            // Dev builds would register the debug exe path, so only release builds autostart.
            #[cfg(not(debug_assertions))]
            {
                use tauri_plugin_autostart::ManagerExt;
                let _ = app.autolaunch().enable();
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
