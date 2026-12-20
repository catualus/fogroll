//! Fogroll's desktop helper. The Rust side is kept small: the overlay window, global hotkeys,
//! the game check and saving files. The streak itself is kept by the web side (packages/streak),
//! which this hands hotkey presses to.

mod game;
mod overlay;

use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};
use tauri_plugin_global_shortcut::{
    Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState,
};

/// What each hotkey does; sent to the main window as the "hotkey" event.
const HOTKEYS: [(&str, &str, Code); 12] = [
    ("win", "Ctrl+Alt+W", Code::KeyW),
    ("loss", "Ctrl+Alt+L", Code::KeyL),
    // Kills (killer) or survivors escaped (survivor); the win rules judge the count.
    ("count-0", "Ctrl+Alt+0", Code::Digit0),
    ("count-1", "Ctrl+Alt+1", Code::Digit1),
    ("count-2", "Ctrl+Alt+2", Code::Digit2),
    ("count-3", "Ctrl+Alt+3", Code::Digit3),
    ("count-4", "Ctrl+Alt+4", Code::Digit4),
    ("hatch", "Ctrl+Alt+H", Code::KeyH),
    ("void", "Ctrl+Alt+V", Code::KeyV),
    ("undo", "Ctrl+Alt+Z", Code::KeyZ),
    ("reroll", "Ctrl+Alt+R", Code::KeyR),
    ("overlay", "Ctrl+Alt+O", Code::KeyO),
];

fn shortcut(code: Code) -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), code)
}

#[derive(Clone, Serialize)]
struct HotkeyStatus {
    action: &'static str,
    keys: &'static str,
    /// False when another program already holds these keys.
    registered: bool,
}

/// The files the web side may read and write, all in the app's data folder.
const FILES: [&str; 3] = ["streak.json", "settings.json", "data-cache.json"];

struct Shared {
    hotkeys: Mutex<Vec<HotkeyStatus>>,
    game: Mutex<game::GameStatus>,
}

fn data_file(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    if !FILES.contains(&name) {
        return Err(format!("Not a helper file: {name}"));
    }
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(dir.join(name))
}

/// A saved file's text, or None if it hasn't been written yet.
#[tauri::command]
fn load_text(app: AppHandle, name: String) -> Result<Option<String>, String> {
    match std::fs::read_to_string(data_file(&app, &name)?) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// Saves a file in one step (written beside, then renamed over), so a crash never leaves half.
#[tauri::command]
fn save_text(app: AppHandle, name: String, text: String) -> Result<(), String> {
    let path = data_file(&app, &name)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, text).map_err(|e| e.to_string())?;
    std::fs::rename(&temp, &path).map_err(|e| e.to_string())
}

#[tauri::command]
fn game_status(state: tauri::State<Shared>) -> game::GameStatus {
    state.game.lock().unwrap().clone()
}

#[tauri::command]
fn hotkey_status(state: tauri::State<Shared>) -> Vec<HotkeyStatus> {
    state.hotkeys.lock().unwrap().clone()
}

#[tauri::command]
fn place_overlay(app: AppHandle, corner: overlay::Corner, scale: f64) -> Result<(), String> {
    overlay::place(&app, corner, scale)
}

#[tauri::command]
fn set_overlay_visible(app: AppHandle, visible: bool) -> Result<(), String> {
    overlay::set_visible(&app, visible)
}

/// Checks the game every few seconds and tells every window when that changes.
fn watch_game(app: AppHandle) {
    std::thread::spawn(move || loop {
        let now = game::status();
        let changed = {
            let shared = app.state::<Shared>();
            let mut last = shared.game.lock().unwrap();
            let changed = *last != now;
            *last = now.clone();
            changed
        };
        if changed {
            let _ = app.emit("game", now);
        }
        overlay::keep_on_top(&app);
        std::thread::sleep(Duration::from_secs(3));
    });
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, pressed, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if let Some((action, _, _)) =
                        HOTKEYS.iter().find(|(_, _, code)| shortcut(*code) == *pressed)
                    {
                        let _ = app.emit_to("main", "hotkey", *action);
                    }
                })
                .build(),
        )
        .manage(Shared {
            hotkeys: Mutex::new(Vec::new()),
            game: Mutex::new(game::status()),
        })
        .setup(|app| {
            let handle = app.handle().clone();
            // A taken hotkey isn't fatal: the window lists it, and the buttons still work.
            let statuses = HOTKEYS
                .iter()
                .map(|(action, keys, code)| HotkeyStatus {
                    action,
                    keys,
                    registered: handle.global_shortcut().register(shortcut(*code)).is_ok(),
                })
                .collect();
            *app.state::<Shared>().hotkeys.lock().unwrap() = statuses;
            overlay::prepare(&handle)?;
            watch_game(handle);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_text,
            save_text,
            game_status,
            hotkey_status,
            place_overlay,
            set_overlay_visible
        ])
        .build(tauri::generate_context!())
        .expect("couldn't start the Fogroll helper");

    app.run(|app, event| {
        // Closing the main window quits, overlay and all.
        if let RunEvent::WindowEvent {
            label,
            event: WindowEvent::CloseRequested { .. },
            ..
        } = event
        {
            if label == "main" {
                app.exit(0);
            }
        }
    });
}
