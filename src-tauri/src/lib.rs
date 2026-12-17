use std::{fs, path::PathBuf};
use tauri::{
    menu::{IsMenuItem, Menu, MenuItem, Submenu},
    tray::TrayIconBuilder,
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use std::sync::Mutex;

// What the tray's "Show note" submenu currently lists, so it is only rebuilt when it changes.
static TRAY_NOTES: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

fn note_titles(app: &AppHandle) -> Vec<(String, String)> {
    let mut v = Vec::new();
    if let Ok(rd) = fs::read_dir(notes_dir(app)) {
        for f in rd.flatten() {
            let p = f.path();
            if p.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            let id = p.file_stem().unwrap().to_string_lossy().to_string();
            let title = fs::read_to_string(&p)
                .ok()
                .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
                .and_then(|j| j["title"].as_str().map(|t| t.trim().to_string()))
                .filter(|t| !t.is_empty())
                .unwrap_or_else(|| "Untitled".into());
            v.push((id, title));
        }
    }
    v.sort(); // ids are creation timestamps, so this is oldest first
    v
}

fn build_menu(app: &AppHandle, notes: &[(String, String)]) -> tauri::Result<Menu<tauri::Wry>> {
    let items = notes
        .iter()
        .enumerate()
        .map(|(i, (id, t))| MenuItem::with_id(app, format!("note:{id}"), format!("{}. {}", i + 1, t.replace('&', "&&")), true, None::<&str>))
        .collect::<tauri::Result<Vec<_>>>()?;
    let refs: Vec<&dyn IsMenuItem<tauri::Wry>> = items.iter().map(|i| i as &dyn IsMenuItem<tauri::Wry>).collect();
    let sub = Submenu::with_items(app, "Show note", !items.is_empty(), &refs)?;
    Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "new", "New note", true, None::<&str>)?,
            &MenuItem::with_id(app, "show", "Show all", true, None::<&str>)?,
            &sub,
            &MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?,
            &MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?,
        ],
    )
}

fn refresh_tray(app: &AppHandle) {
    let notes = note_titles(app);
    let mut last = TRAY_NOTES.lock().unwrap();
    if *last == notes {
        return;
    }
    if let Some(t) = app.tray_by_id("main") {
        if let Ok(m) = build_menu(app, &notes) {
            let _ = t.set_menu(Some(m));
            *last = notes;
        }
    }
}

fn show_all(app: &AppHandle) {
    for (_, w) in app.webview_windows() {
        lift(&w);
    }
}

// Show a note and lift it above programs once; it sinks back to the desktop on blur.
fn lift(w: &WebviewWindow) {
    let _ = w.show();
    let _ = w.unminimize();
    let _ = w.set_always_on_top(true);
    let _ = w.set_always_on_top(false);
}

// Every window must use the same WebView2 arguments. One renderer shared by all notes (instead of one each)
// cut total memory about 27% in testing; Tauri's own default feature flags are kept.
const WEBVIEW_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --renderer-process-limit=1";

fn new_id() -> String {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis()
        .to_string()
}

fn new_note(app: &AppHandle) {
    open_note(app, &new_id(), None, None);
}

fn settings_path(app: &AppHandle) -> PathBuf {
    app.path().app_data_dir().expect("no app data dir").join("settings.json")
}

fn settings(app: &AppHandle) -> serde_json::Value {
    fs::read_to_string(settings_path(app)).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

// Copies every note and the settings into Documents\stickynote-backup (overwriting the previous backup).
#[tauri::command]
fn backup_notes(app: AppHandle) -> Result<String, String> {
    let dest = app.path().document_dir().map_err(|e| e.to_string())?.join("stickynote-backup");
    let notes = dest.join("notes");
    fs::create_dir_all(&notes).map_err(|e| e.to_string())?;
    let mut n = 0;
    if let Ok(rd) = fs::read_dir(notes_dir(&app)) {
        for f in rd.flatten() {
            if f.path().extension().and_then(|e| e.to_str()) == Some("json") {
                fs::copy(f.path(), notes.join(f.file_name())).map_err(|e| e.to_string())?;
                n += 1;
            }
        }
    }
    if settings_path(&app).exists() {
        fs::copy(settings_path(&app), dest.join("settings.json")).map_err(|e| e.to_string())?;
    }
    Ok(format!("{n} notes backed up to {}", dest.display()))
}

#[tauri::command]
fn load_settings(app: AppHandle) -> Option<String> {
    fs::read_to_string(settings_path(&app)).ok()
}

#[tauri::command]
fn save_settings(app: AppHandle, json: String) -> Result<(), String> {
    let new = serde_json::from_str::<serde_json::Value>(&json).map_err(|e| e.to_string())?;
    let was = settings(&app)["autostart"].as_bool().unwrap_or(false);
    let p = settings_path(&app);
    fs::create_dir_all(p.parent().unwrap()).map_err(|e| e.to_string())?;
    fs::write(p, json).map_err(|e| e.to_string())?;
    if new["autostart"].as_bool().unwrap_or(false) != was {
        apply_autostart(&app);
    }
    Ok(())
}

// Dev builds would register the debug exe path, so only release builds touch autostart.
fn apply_autostart(app: &AppHandle) {
    #[cfg(not(debug_assertions))]
    {
        use tauri_plugin_autostart::ManagerExt;
        let m = app.autolaunch();
        let _ = if settings(app)["autostart"].as_bool().unwrap_or(false) { m.enable() } else { m.disable() };
    }
    #[cfg(debug_assertions)]
    let _ = app;
}

// Put a note directly above the desktop but below every program. HWND_BOTTOM would hide it
// behind the desktop window itself.
#[cfg(windows)]
unsafe fn desktop_host() -> windows_sys::Win32::Foundation::HWND {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{Foundation::*, UI::WindowsAndMessaging::*};
    unsafe extern "system" fn find(h: HWND, out: LPARAM) -> i32 {
        let cls: Vec<u16> = "SHELLDLL_DefView\0".encode_utf16().collect();
        unsafe {
            if !FindWindowExW(h, null_mut(), cls.as_ptr(), null()).is_null() {
                *(out as *mut HWND) = h;
                return 0;
            }
        }
        1
    }
    unsafe {
        let mut host: HWND = null_mut();
        EnumWindows(Some(find), &mut host as *mut HWND as LPARAM);
        if host.is_null() {
            let cls: Vec<u16> = "Progman\0".encode_utf16().collect();
            host = FindWindowW(cls.as_ptr(), null());
        }
        host
    }
}

// Notes should survive Show Desktop (which minimizes them) and clicks on the desktop (which can
// raise the desktop above them). Windows has no event for either, so poll.
#[cfg(windows)]
fn watchdog(app: AppHandle) {
    use windows_sys::Win32::{Foundation::*, UI::WindowsAndMessaging::*};
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_millis(500));
        for (label, w) in app.webview_windows() {
            if !label.starts_with("note-") {
                continue;
            }
            let Ok(h) = w.hwnd() else { continue };
            let hwnd = h.0 as HWND;
            unsafe {
                if IsWindowVisible(hwnd) == 0 {
                    continue; // hidden with Esc on purpose
                }
                let minimized = IsIconic(hwnd) != 0;
                if minimized {
                    ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                }
                let host = desktop_host();
                let mut above = GetWindow(hwnd, GW_HWNDPREV);
                let mut buried = false;
                while !above.is_null() && !host.is_null() {
                    if above == host {
                        buried = true;
                        break;
                    }
                    above = GetWindow(above, GW_HWNDPREV);
                }
                if minimized || buried {
                    sink(&app, &label);
                }
            }
        }
    });
}

#[cfg(windows)]
fn sink(app: &AppHandle, label: &str) {
    // (pointer helpers live in desktop_host)
    use windows_sys::Win32::{Foundation::*, UI::WindowsAndMessaging::*};
    let Some(w) = app.get_webview_window(label) else { return };
    let Ok(hwnd) = w.hwnd() else { return };
    let hwnd = hwnd.0 as HWND;
    unsafe {
        let host = desktop_host();
        if host.is_null() {
            return;
        }
        // Insert-after places us *below* the target, so target the window just above the desktop.
        let mut above = GetWindow(host, GW_HWNDPREV);
        while !above.is_null() && above == hwnd {
            above = GetWindow(above, GW_HWNDPREV);
        }
        // Inserting after a topmost window would make us topmost; HWND_TOP stays in the normal band.
        let topmost = !above.is_null() && (GetWindowLongW(above, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST) != 0;
        let after = if above.is_null() || topmost { HWND_TOP } else { above };
        SetWindowPos(hwnd, after, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }
}
#[cfg(not(windows))]
fn sink(_: &AppHandle, _: &str) {}
#[cfg(not(windows))]
fn watchdog(_: AppHandle) {}

#[tauri::command]
fn sink_note(app: AppHandle, id: String) {
    sink(&app, &format!("note-{id}"));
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

// Async so window creation doesn't deadlock on Windows.
#[tauri::command]
async fn create_note(app: AppHandle, x: i32, y: i32) {
    open_note(&app, &new_id(), None, Some((x + 30, y + 30)));
}

#[tauri::command]
async fn delete_note(app: AppHandle, id: String) -> Result<(), String> {
    let p = note_path(&app, &id)?;
    if p.exists() {
        fs::remove_file(p).map_err(|e| e.to_string())?;
    }
    if let Some(w) = app.get_webview_window(&format!("note-{id}")) {
        let _ = w.destroy();
    }
    refresh_tray(&app);
    Ok(())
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
    fs::rename(tmp, p).map_err(|e| e.to_string())?;
    refresh_tray(&app);
    Ok(())
}

// `bounds` restores a saved note; `pos` places a new note (default size from settings).
fn open_note(app: &AppHandle, id: &str, bounds: Option<(i32, i32, u32, u32)>, pos: Option<(i32, i32)>) {
    let s = settings(app);
    let mut b = WebviewWindowBuilder::new(app, format!("note-{id}"), WebviewUrl::App(format!("index.html?id={id}").into()))
        .title("stickynote")
        .additional_browser_args(WEBVIEW_ARGS)
        .decorations(false)
        .disable_drag_drop_handler() // else WebView2 can't drag text inside the editor
        .skip_taskbar(true)
        .transparent(true)
        .shadow(false) // Windows 11 otherwise adds its own shadow and rounds the corners
        .inner_size(s["w"].as_f64().unwrap_or(300.0), s["h"].as_f64().unwrap_or(300.0))
        .min_inner_size(160.0, 120.0);
    if bounds.is_none() && pos.is_none() {
        b = b.center();
    }
    let Ok(win) = b.build() else { return }; // e.g. duplicate label from an id collision
    if let Some((x, y, w, h)) = bounds {
        let _ = win.set_size(PhysicalSize::new(w, h));
        let _ = win.set_position(PhysicalPosition::new(x, y));
    } else if let Some((x, y)) = pos {
        let _ = win.set_position(PhysicalPosition::new(x, y));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, e| {
                    if e.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        show_all(app);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        // Notes are never destroyed by Alt+F4; they hide, and the tray's Show all brings them back.
        .on_window_event(|w, e| {
            if w.label() == "settings" {
                return; // the settings window really closes
            }
            if let WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                let _ = w.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![load_note, save_note, create_note, delete_note, sink_note, load_settings, save_settings, backup_notes])
        .setup(|app| {
            let h = app.handle();
            let mut opened = 0;
            let mons = h.available_monitors().unwrap_or_default();
            // The window's center must be on a connected monitor, else the note could be unreachable.
            let on_screen = |x: i32, y: i32, w: u32, hh: u32| {
                let (cx, cy) = (x + (w / 2) as i32, y + (hh / 2) as i32);
                mons.is_empty()
                    || mons.iter().any(|m| {
                        let (p, s) = (m.position(), m.size());
                        cx >= p.x && cx < p.x + s.width as i32 && cy >= p.y && cy < p.y + s.height as i32
                    })
            };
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
                        (Some(x), Some(y), Some(w), Some(h)) if x > -30000 && on_screen(x as i32, y as i32, w as u32, h as u32) => Some((x as i32, y as i32, w as u32, h as u32)),
                        _ => None,
                    };
                    open_note(h, &id, bounds, None);
                    sink(h, &format!("note-{id}"));
                    opened += 1;
                }
            }
            if opened == 0 {
                new_note(h);
            }

            let notes = note_titles(h);
            let menu = build_menu(h, &notes)?;
            *TRAY_NOTES.lock().unwrap() = notes;
            TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("stickynote")
                .menu(&menu)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "new" => new_note(app),
                    "show" => show_all(app),
                    id if id.starts_with("note:") => {
                        if let Some(w) = app.get_webview_window(&format!("note-{}", &id[5..])) {
                            lift(&w);
                        }
                    }
                    "settings" => match app.get_webview_window("settings") {
                        Some(w) => {
                            let _ = w.set_focus();
                        }
                        None => {
                            let _ = WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("settings.html".into()))
                                .title("stickynote settings")
                                .additional_browser_args(WEBVIEW_ARGS)
                                .inner_size(400.0, 640.0)
                                .build();
                        }
                    },
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;

            apply_autostart(h);
            watchdog(h.clone());
            {
                use tauri_plugin_global_shortcut::GlobalShortcutExt;
                let _ = h.global_shortcut().register("ctrl+alt+s"); // Show all; ignored if another app owns it
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
