//! Fogroll's desktop helper. The Rust side is kept small: the overlay window, global hotkeys,
//! the game check, the OBS browser source, saving files and pictures of the scoreboard. The
//! streak itself is kept by the web side (packages/streak), which this hands hotkey presses to.

mod capture;
mod game;
mod hotkeys;
mod overlay;
mod stream;

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};
use tauri_plugin_global_shortcut::ShortcutState;

/// The files the web side may read and write, all in the app's data folder.
const FILES: [&str; 5] = ["streak.json", "settings.json", "data-cache.json", "sync.json", "fates.json"];

struct Shared {
    hotkeys: Mutex<hotkeys::Hotkeys>,
    game: Mutex<game::GameStatus>,
    placement: Mutex<overlay::Placement>,
    stream: stream::Stream,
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

/// Where saved scoreboards go, in the app's data folder.
fn scoreboards(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("scoreboards"))
}

/// Saves one picture of the game's window as a PNG: what the scoreboard reader learns from.
#[tauri::command]
async fn save_scoreboard(app: AppHandle) -> Result<capture::Saved, String> {
    let dir = scoreboards(&app)?;
    tauri::async_runtime::spawn_blocking(move || capture::save_game_window(&dir))
        .await
        .map_err(|e| e.to_string())?
}

/// The newest saved scoreboard's file name, or None when there isn't one yet.
#[tauri::command]
fn latest_scoreboard(app: AppHandle) -> Result<Option<String>, String> {
    let entries = match std::fs::read_dir(scoreboards(&app)?) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    // The names carry the date and time, so the newest sorts last.
    Ok(entries
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter(|name| is_scoreboard_name(name))
        .max())
}

/// A saved scoreboard's PNG bytes, by file name; only pictures this helper saved can be read.
#[tauri::command]
fn scoreboard_picture(app: AppHandle, name: String) -> Result<tauri::ipc::Response, String> {
    if !is_scoreboard_name(&name) {
        return Err(format!("Not a saved scoreboard: {name}"));
    }
    std::fs::read(scoreboards(&app)?.join(&name))
        .map(tauri::ipc::Response::new)
        .map_err(|e| e.to_string())
}

/// Whether `name` is one this helper gives its pictures: scoreboard-<digits and dashes>.png.
fn is_scoreboard_name(name: &str) -> bool {
    name.strip_prefix("scoreboard-")
        .and_then(|rest| rest.strip_suffix(".png"))
        .is_some_and(|stamp| !stamp.is_empty() && stamp.chars().all(|c| c.is_ascii_digit() || c == '-'))
}

/// Opens the saved scoreboards' folder in File Explorer.
#[tauri::command]
fn open_scoreboards(app: AppHandle) -> Result<(), String> {
    let dir = scoreboards(&app)?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::process::Command::new("explorer")
        .arg(&dir)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn game_status(state: tauri::State<Shared>) -> game::GameStatus {
    state.game.lock().unwrap().clone()
}

#[tauri::command]
fn hotkey_status(state: tauri::State<Shared>) -> Vec<hotkeys::HotkeyStatus> {
    state.hotkeys.lock().unwrap().statuses()
}

/// Lets go of every hotkey while the window listens for a new one, so pressing it doesn't act.
#[tauri::command]
fn pause_hotkeys(app: AppHandle, state: tauri::State<Shared>) {
    state.hotkeys.lock().unwrap().pause(&app);
}

/// Claims the hotkeys again (after a pause, or to retry keys another program held).
#[tauri::command]
fn resume_hotkeys(app: AppHandle, state: tauri::State<Shared>) -> Vec<hotkeys::HotkeyStatus> {
    let mut hotkeys = state.hotkeys.lock().unwrap();
    hotkeys.register(&app);
    hotkeys.statuses()
}

/// Sets one action's keys (None turns it off). Hotkeys are claimed again either way.
#[tauri::command]
fn set_hotkey(
    app: AppHandle,
    state: tauri::State<Shared>,
    action: String,
    keys: Option<String>,
) -> Result<Vec<hotkeys::HotkeyStatus>, String> {
    let mut hotkeys = state.hotkeys.lock().unwrap();
    let result = hotkeys.set(&app, &action, keys.as_deref());
    // A refused choice still has to undo the pause.
    if result.is_err() {
        hotkeys.register(&app);
    }
    result.map(|()| hotkeys.statuses())
}

#[tauri::command]
fn reset_hotkeys(
    app: AppHandle,
    state: tauri::State<Shared>,
) -> Result<Vec<hotkeys::HotkeyStatus>, String> {
    let mut hotkeys = state.hotkeys.lock().unwrap();
    hotkeys.reset(&app)?;
    Ok(hotkeys.statuses())
}

#[tauri::command]
fn place_overlay(
    app: AppHandle,
    state: tauri::State<Shared>,
    corner: overlay::Corner,
    scale: f64,
) -> Result<(), String> {
    let placement = overlay::Placement { corner, scale };
    *state.placement.lock().unwrap() = placement;
    let screen = state.game.lock().unwrap().screen;
    overlay::place(&app, placement, screen)
}

#[tauri::command]
fn set_overlay_visible(app: AppHandle, visible: bool) -> Result<(), String> {
    overlay::set_visible(&app, visible)
}

/// The OBS browser source's address, and whether it's running.
#[tauri::command]
fn stream_info(state: tauri::State<Shared>) -> stream::StreamInfo {
    state.stream.info()
}

/// Hands the OBS browser sources the overlay's state (the same the overlay window draws).
#[tauri::command]
fn stream_view(state: tauri::State<Shared>, view: serde_json::Value) {
    state.stream.send_view(view.to_string());
}

/// A new secret in the OBS address: the old address stops working.
#[tauri::command]
fn stream_new_token(
    app: AppHandle,
    state: tauri::State<Shared>,
) -> Result<stream::StreamInfo, String> {
    state.stream.new_token(&app)
}

/// Checks the game every few seconds and tells every window when that changes.
fn watch_game(app: AppHandle) {
    std::thread::spawn(move || loop {
        let now = game::status();
        let shared = app.state::<Shared>();
        let (changed, moved) = {
            let mut last = shared.game.lock().unwrap();
            let changed = *last != now;
            // Follow the game to another screen; when its window closes, stay put.
            let moved = now.screen.is_some() && now.screen != last.screen;
            *last = now.clone();
            (changed, moved)
        };
        if moved {
            let placement = *shared.placement.lock().unwrap();
            let _ = overlay::place(&app, placement, now.screen);
        }
        if changed {
            let _ = app.emit("game", now);
        }
        overlay::keep_on_top(&app);
        std::thread::sleep(Duration::from_secs(3));
    });
}

pub fn run() {
    let app = tauri::Builder::default()
        // Updates come from GitHub releases (see tauri.conf.json); the window offers them.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, pressed, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    // try_lock: while the keys are being changed (which waits on this thread to
                    // claim them), a press is dropped rather than waiting forever.
                    let action = app
                        .try_state::<Shared>()
                        .and_then(|shared| shared.hotkeys.try_lock().ok()?.action_for(pressed));
                    if let Some(action) = action {
                        let _ = app.emit_to("main", "hotkey", action);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let handle = app.handle().clone();
            let mut keys = hotkeys::Hotkeys::load(&handle);
            keys.register(&handle);
            app.manage(Shared {
                hotkeys: Mutex::new(keys),
                game: Mutex::new(game::status()),
                placement: Mutex::new(overlay::Placement::default()),
                stream: stream::Stream::start(&handle),
            });
            // The windows are made only now ("create": false in tauri.conf.json): made earlier,
            // a fast page could call a command before the state above exists. The main window
            // comes last, once the overlay is made and click-through, as it shows the overlay.
            let windows = &app.config().app.windows;
            let (main, others): (Vec<_>, Vec<_>) = windows.iter().partition(|w| w.label == "main");
            for window in others {
                tauri::WebviewWindowBuilder::from_config(app, window)?.build()?;
            }
            overlay::prepare(&handle)?;
            for window in main {
                tauri::WebviewWindowBuilder::from_config(app, window)?.build()?;
            }
            watch_game(handle);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_text,
            save_text,
            save_scoreboard,
            latest_scoreboard,
            scoreboard_picture,
            open_scoreboards,
            game_status,
            hotkey_status,
            pause_hotkeys,
            resume_hotkeys,
            set_hotkey,
            reset_hotkeys,
            place_overlay,
            set_overlay_visible,
            stream_info,
            stream_view,
            stream_new_token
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

#[cfg(test)]
mod tests {
    use super::is_scoreboard_name;

    #[test]
    fn reads_only_its_own_pictures() {
        assert!(is_scoreboard_name("scoreboard-2026-12-21-153819.png"));
        for name in [
            "scoreboard-.png",
            "scoreboard-2026.png.png",
            "scoreboard-../streak.json",
            "scoreboard-..\\..\\secret.png",
            "other-2026-12-21.png",
            "scoreboard-2026-12-21.jpg",
        ] {
            assert!(!is_scoreboard_name(name), "{name}");
        }
    }
}
