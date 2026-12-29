//! Fogroll's desktop helper. The Rust side is kept small: the overlay window, global hotkeys,
//! the game check, the OBS browser source, saving files and pictures of the scoreboard. The
//! streak itself is kept by the web side (packages/streak), which this hands hotkey presses to.

mod capture;
mod desktop;
mod game;
mod hotkeys;
#[cfg(windows)]
mod message;
mod overlay;
mod presses;
mod scoreboard;
#[cfg(windows)]
mod session;
mod steam;
mod stream;
mod text_size;
mod twitch;
mod watcher;

use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex};
use std::time::Duration;
use tauri::ipc::Invoke;
use tauri::{AppHandle, Emitter, Manager, RunEvent, Runtime, WindowEvent};
use tauri_plugin_global_shortcut::ShortcutState;

/// The files the web side may read and write, all in the app's data folder.
const FILES: [&str; 7] = [
    "streak.json",
    "history.json",
    "settings.json",
    "data-cache.json",
    "words-cache.json",
    "sync.json",
    "fates.json",
];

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

/// A file's text, or None if it doesn't exist. Bytes that aren't text come as `�`, so a damaged
/// file is found out by what's in it, and an error says that it can't be read at all just now.
fn read_text(path: &Path) -> Result<Option<String>, String> {
    match std::fs::read(path) {
        Ok(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).into_owned())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// `read_text` for the files this side reads, once, as the helper starts. Another program can have
/// one open for a moment, such as a virus scanner, so it's tried a few times more, as the web side
/// does with its own (recover.ts).
pub(crate) fn read_patiently(path: &Path) -> Result<Option<String>, String> {
    patiently(|| read_text(path))
}

/// Does something with a file that another program may have open for a moment: a few times more,
/// for up to two seconds, until it works.
pub(crate) fn patiently<T>(work: impl Fn() -> Result<T, String>) -> Result<T, String> {
    for wait in [200, 500, 1000] {
        if let Ok(done) = work() {
            return Ok(done);
        }
        std::thread::sleep(Duration::from_millis(wait));
    }
    work()
}

/// The copy of a file kept from before its last save.
fn backup_of(path: &Path) -> PathBuf {
    path.with_extension("json.bak")
}

/// Writes a file in one step: written beside and flushed to the disk, then renamed over, so a
/// crash or power cut leaves the old file or the new one, never half of one. `before` runs just
/// before the rename, while the old file is still in place.
pub(crate) fn write_atomic(
    path: &Path,
    text: &str,
    before: impl FnOnce(),
) -> Result<(), String> {
    use std::io::Write;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(".tmp");
    let temp = path.with_file_name(name);
    let mut file = std::fs::File::create(&temp).map_err(|e| e.to_string())?;
    file.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
    file.sync_all().map_err(|e| e.to_string())?;
    drop(file);
    before();
    std::fs::rename(&temp, path).map_err(|e| e.to_string())
}

// The file commands are async so disk waits never hold up the thread that runs the hotkeys and
// the windows. The web side (bridge.ts) sends one file's saves one after another.

/// A saved file's text, or None if it hasn't been written yet.
#[tauri::command(async)]
fn load_text(app: AppHandle, name: String) -> Result<Option<String>, String> {
    read_text(&data_file(&app, &name)?)
}

/// The copy of a file from before its last save, for when the file itself can't be read.
#[tauri::command(async)]
fn load_backup(app: AppHandle, name: String) -> Result<Option<String>, String> {
    read_text(&backup_of(&data_file(&app, &name)?))
}

/// Moves a file that can't be read out of the way (renamed, never deleted), so the next save
/// doesn't write over what might still be rescued from it.
#[tauri::command(async)]
fn set_aside(app: AppHandle, name: String) -> Result<(), String> {
    let path = data_file(&app, &name)?;
    let stem = name.trim_end_matches(".json");
    let aside = path.with_file_name(format!("{stem}-damaged-{}.json", capture::local_time()));
    std::fs::rename(&path, aside).map_err(|e| e.to_string())
}

/// Saves a file in one step (write_atomic). The old one is kept as a backup first.
#[tauri::command(async)]
fn save_text(app: AppHandle, name: String, text: String) -> Result<(), String> {
    let path = data_file(&app, &name)?;
    write_atomic(&path, &text, || {
        // The game data and its names are only a cache, downloaded again if lost.
        if !name.ends_with("-cache.json") && path.exists() {
            let _ = std::fs::copy(&path, backup_of(&path));
        }
        if name == "streak.json" {
            keep_daily(&path, &capture::local_time());
        }
    })
}

/// How many days of streak copies are kept.
const DAILY: usize = 14;

/// Keeps the streak as it was before the first save of the day, in the "backups" folder beside
/// it, dropping all but the newest few. `now` is a local_time. Best effort: a result is never
/// lost over a copy that couldn't be made.
fn keep_daily(streak: &Path, now: &str) {
    let (Some(folder), Some(day)) = (streak.parent(), now.get(..10)) else { return };
    let dir = folder.join("backups");
    let copy = dir.join(format!("streak-{day}.json"));
    if !streak.exists() || copy.exists() || std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    // Under another name until it's whole, as a copy cut short would stand for the whole day.
    let half = dir.join("streak.tmp");
    if std::fs::copy(streak, &half).and_then(|_| std::fs::rename(&half, &copy)).is_err() {
        return;
    }
    for day in daily_copies(&dir).iter().skip(DAILY) {
        let _ = std::fs::remove_file(dir.join(format!("streak-{day}.json")));
    }
}

/// The days there's a copy of the streak from, newest first.
fn daily_copies(dir: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut days: Vec<String> = entries
        .filter_map(|entry| {
            let name = entry.ok()?.file_name().into_string().ok()?;
            let day = name.strip_prefix("streak-")?.strip_suffix(".json")?;
            let dated = day.len() == 10
                && day.bytes().enumerate().all(|(i, c)| match i {
                    4 | 7 => c == b'-',
                    _ => c.is_ascii_digit(),
                });
            dated.then(|| day.to_string())
        })
        .collect();
    days.sort_unstable_by(|a, b| b.cmp(a));
    days
}

#[derive(serde::Serialize)]
struct DailyCopy {
    /// The day it was made, as 2026-12-22; it holds the streak from before that day's first save.
    day: String,
    text: String,
}

/// The kept daily copies of the streak, newest first.
#[tauri::command(async)]
fn streak_copies(app: AppHandle) -> Result<Vec<DailyCopy>, String> {
    let dir = data_file(&app, "streak.json")?.with_file_name("backups");
    Ok(daily_copies(&dir)
        .into_iter()
        .filter_map(|day| {
            let text = read_text(&dir.join(format!("streak-{day}.json"))).ok()??;
            Some(DailyCopy { day, text })
        })
        .collect())
}

/// Where saved scoreboards go: the local (not roaming) data folder, as they're large and only
/// of use on this PC. Pictures from before are moved there the first time.
fn scoreboards(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("scoreboards");
    if !dir.exists() {
        if let Ok(old) = app.path().app_data_dir() {
            let old = old.join("scoreboards");
            if old.exists() && old != dir {
                if let Some(parent) = dir.parent() {
                    let _ = std::fs::create_dir_all(parent);
                }
                let _ = std::fs::rename(&old, &dir);
            }
        }
    }
    Ok(dir)
}

/// Saves one picture of the game's window as a PNG: what the scoreboard reader learns from.
#[tauri::command]
async fn save_scoreboard(app: AppHandle) -> Result<capture::Saved, String> {
    let dir = scoreboards(&app)?;
    tauri::async_runtime::spawn_blocking(move || capture::save_game_window(&dir))
        .await
        .map_err(|e| e.to_string())?
}

/// What capturing can do on this PC: whether the yellow capture border can be turned off.
#[tauri::command(async)]
fn capture_capabilities() -> capture::Capabilities {
    capture::capabilities()
}

/// Turns the scoreboard watcher on or off (watcher.rs): the window asks for it when the player's
/// setting is on and the site hasn't paused captures. `keep`: save each scoreboard seen, names
/// hidden, in the scoreboards folder's "seen" folder.
#[tauri::command]
fn set_watching(on: bool, keep: bool) {
    watcher::WATCH.set(on, keep);
}

/// What the watcher is doing now; its "watch" event says each change after that.
#[tauri::command]
fn watch_status() -> watcher::Status {
    watcher::WATCH.status()
}

/// The picture of the scoreboard the watcher last saw, `id` from its "scoreboard" event: the
/// left of the game's picture, RGBA. Handed over once, and never saved.
#[tauri::command]
fn watched_picture(id: u32) -> Result<tauri::ipc::Response, String> {
    watcher::WATCH
        .take(id)
        .map(tauri::ipc::Response::new)
        .ok_or_else(|| "That scoreboard's picture is gone.".into())
}

/// The newest saved scoreboard's file name, or None when there isn't one yet.
#[tauri::command(async)]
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
#[tauri::command(async)]
fn scoreboard_picture(app: AppHandle, name: String) -> Result<tauri::ipc::Response, String> {
    if !is_scoreboard_name(&name) {
        return Err(format!("Not a saved scoreboard: {name}"));
    }
    std::fs::read(scoreboards(&app)?.join(&name))
        .map(tauri::ipc::Response::new)
        .map_err(|e| e.to_string())
}

/// Whether `name` is one this helper gives its pictures: scoreboard-<digits and dashes>.png.
pub(crate) fn is_scoreboard_name(name: &str) -> bool {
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

/// The window is ready for hotkeys: hands it those pressed while it was starting (presses.rs).
/// Each one after that comes as a "hotkey" event.
#[tauri::command]
fn early_presses() -> Vec<presses::Early> {
    presses::PRESSES.take(std::time::Instant::now())
}

/// Lets go of every hotkey while the window listens for a new one, so pressing it doesn't act.
#[tauri::command]
fn pause_hotkeys(app: AppHandle, state: tauri::State<Shared>) {
    state.hotkeys.lock().unwrap().pause(&app);
}

/// Claims the hotkeys again, after a pause.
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

/// Puts the overlay in a corner at a size, and says how much of the screen's width it takes there.
#[tauri::command]
fn place_overlay(
    app: AppHandle,
    state: tauri::State<Shared>,
    corner: overlay::Corner,
    scale: f64,
) -> Result<Option<f64>, String> {
    let placement = overlay::Placement { corner, scale };
    *state.placement.lock().unwrap() = placement;
    let game = state.game.lock().unwrap().clone();
    overlay::place(&app, placement, &game)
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

/// A Steam profile's public Dead by Daylight stats page (steam.rs), when the player asks.
#[tauri::command(async)]
fn steam_achievements(profile: String) -> Result<String, String> {
    steam::achievements_xml(&profile)
}

/// Asks something of Twitch (twitch.rs), away from the threads the other commands share, as an
/// answer can take a while.
async fn ask_twitch<T: Send + 'static>(
    app: AppHandle,
    ask: impl FnOnce(&twitch::Twitch) -> T + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || ask(&app.state::<twitch::Twitch>()))
        .await
        .map_err(|e| e.to_string())
}

/// Whose Twitch chat can vote, as far as the helper knows.
#[tauri::command]
fn twitch_status(twitch: tauri::State<twitch::Twitch>) -> twitch::Status {
    twitch.status()
}

/// The same, after asking Twitch.
#[tauri::command]
async fn twitch_check(app: AppHandle) -> Result<twitch::Status, String> {
    ask_twitch(app, |twitch| twitch.check()).await
}

/// Begins signing in: returns the code to confirm on Twitch's page.
#[tauri::command]
async fn twitch_sign_in(app: AppHandle) -> Result<String, String> {
    ask_twitch(app, |twitch| twitch.sign_in()).await?
}

/// Returns once the code is confirmed, which can take minutes, or won't be any more.
#[tauri::command]
async fn twitch_confirmed(app: AppHandle) -> Result<twitch::Status, String> {
    ask_twitch(app, |twitch| twitch.confirmed()).await?
}

/// Has chat messages sent to the window's connection to Twitch, `session`.
#[tauri::command]
async fn twitch_listen(app: AppHandle, session: String) -> Result<(), String> {
    ask_twitch(app, move |twitch| twitch.listen(&session)).await?
}

#[tauri::command]
async fn twitch_sign_out(app: AppHandle) -> Result<(), String> {
    ask_twitch(app, |twitch| twitch.sign_out()).await?
}

/// The pages the window can open in the browser.
#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
enum Page {
    /// Twitch's, for the sign-in that's waiting.
    Twitch,
    /// What Fogroll does with people's data.
    Privacy,
}

#[tauri::command(async)]
fn open_page(twitch: tauri::State<twitch::Twitch>, page: Page) -> Result<(), String> {
    let address = match page {
        Page::Twitch => twitch.page().ok_or("That sign-in is over. Begin a new one.")?,
        Page::Privacy => "https://fogroll.catualus.dev/privacy/".into(),
    };
    if browse(&address) {
        Ok(())
    } else {
        Err("Windows couldn't open your browser.".into())
    }
}

/// Whether closing keeps the helper in the tray, and whether it starts with Windows.
#[tauri::command]
fn desktop_status(app: AppHandle) -> desktop::DesktopStatus {
    desktop::status(&app)
}

/// Saves what only the Rust side keeps (the window's place) before an update installs: the
/// installer ends the helper at once, without the usual exit.
#[tauri::command(async)]
fn prepare_update(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        desktop::remember(&window);
    }
    desktop::save(&app);
}

#[tauri::command]
fn set_close_to_tray(app: AppHandle, on: bool) -> desktop::DesktopStatus {
    desktop::set_close_to_tray(&app, on)
}

#[tauri::command]
fn set_start_with_windows(app: AppHandle, on: bool) -> Result<desktop::DesktopStatus, String> {
    desktop::set_start_with_windows(&app, on)
}

/// Set when another window comes to the front, to check the game at once.
static WAKE: (Mutex<bool>, Condvar) = (Mutex::new(false), Condvar::new());

fn wake_watch() {
    let (woken, signal) = &WAKE;
    *woken.lock().unwrap() = true;
    signal.notify_one();
}

/// Waits `most`, or until another window comes to the front.
fn wait_watch(most: Duration) {
    let (woken, signal) = &WAKE;
    let guard = woken.lock().unwrap();
    let (mut guard, _) = signal.wait_timeout_while(guard, most, |woken| !*woken).unwrap();
    *guard = false;
}

/// Checks the game and tells every window when that changes: at once when another window comes
/// to the front (the game starting, or the player switching away and back), and otherwise
/// every few seconds while it runs, less often while it doesn't. The hotkeys another program had
/// are asked for again each time.
fn watch_game(app: AppHandle) {
    game::on_foreground_change(wake_watch);
    std::thread::spawn(move || loop {
        let mut now = game::status();
        let shared = app.state::<Shared>();
        let changed = {
            let mut last = shared.game.lock().unwrap();
            // When the game's window closes, the overlay stays on the screen it was on.
            now.screen = now.screen.or(last.screen);
            let changed = *last != now;
            *last = now.clone();
            changed
        };
        // On the main thread, as every other change of the keys and the overlay's place is, so
        // none waits on another.
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let shared = handle.state::<Shared>();
            let game = shared.game.lock().unwrap().clone();
            let placement = *shared.placement.lock().unwrap();
            let mut hotkeys = shared.hotkeys.lock().unwrap();
            let news = hotkeys.set_playing(&handle, game.in_front).then(|| hotkeys.statuses());
            drop(hotkeys);
            if let Some(statuses) = news {
                let _ = handle.emit_to("main", "hotkeys", statuses);
            }
            overlay::follow(&handle, placement, &game);
        });
        if changed {
            let _ = app.emit("game", now.clone());
        }
        overlay::keep_on_top(&app);
        wait_watch(Duration::from_secs(if now.running { 3 } else { 10 }));
    });
}

/// One helper at a time for each Windows user: a second copy would draw a second overlay, find
/// every hotkey taken, and save over the first one's streak.
#[cfg(windows)]
mod only_one {
    use super::desktop;
    use tauri::AppHandle;
    use windows_sys::Win32::Foundation::{
        GetLastError, ERROR_ACCESS_DENIED, ERROR_ALREADY_EXISTS, WAIT_OBJECT_0,
    };
    use windows_sys::Win32::System::Threading::{
        CreateEventW, CreateMutexW, SetEvent, WaitForSingleObject, INFINITE,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY};

    /// The signal a second start gives the first copy to show its window.
    pub struct Show(isize);

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }

    /// The signal, when this is the only copy. Otherwise None, with the copy already running
    /// asked to come forward (out of the tray too), unless Windows is what started this one
    /// (`hidden`). It's asked rather than its window shown from here: shown by another program, a
    /// window goes on counting itself hidden, and its X button then does nothing.
    pub fn claim(hidden: bool) -> Option<Show> {
        claim_as("Local\\Fogroll.Helper", hidden)
    }

    pub(super) fn claim_as(name: &str, hidden: bool) -> Option<Show> {
        let (mutex, event) = (wide(name), wide(&format!("{name}.Show")));
        // SAFETY: a named event (reset by the one wait it wakes) and a named mutex, both held
        // (never closed) for as long as this process runs. The event comes first, so whoever
        // finds the mutex taken finds the event there too.
        unsafe {
            let show = CreateEventW(std::ptr::null(), 0, 0, event.as_ptr());
            CreateMutexW(std::ptr::null(), 0, mutex.as_ptr());
            // Denied: a copy run as administrator holds it.
            if !matches!(GetLastError(), ERROR_ALREADY_EXISTS | ERROR_ACCESS_DENIED) {
                return Some(Show(show as isize));
            }
            if !hidden && !show.is_null() {
                // Windows lets a program come to the front only when the one in front allows it.
                AllowSetForegroundWindow(ASFW_ANY);
                SetEvent(show);
            }
        }
        None
    }

    impl Show {
        /// Waits up to `most` ms for a second start; false when none came.
        pub(super) fn wait(&self, most: u32) -> bool {
            // SAFETY: waits on the event made in `claim_as`, which stays open.
            unsafe { WaitForSingleObject(self.0 as _, most) == WAIT_OBJECT_0 }
        }

        /// Shows the window each time the helper is started again.
        pub fn listen(self, app: AppHandle) {
            std::thread::spawn(move || {
                while self.wait(INFINITE) {
                    desktop::show_main(&app);
                }
            });
        }
    }
}

#[cfg(not(windows))]
mod only_one {
    pub struct Show;
    pub fn claim(_hidden: bool) -> Option<Show> {
        Some(Show)
    }
    impl Show {
        pub fn listen(self, _app: tauri::AppHandle) {}
    }
}

/// Opens a web page in the person's browser; false when Windows couldn't, which it then says too.
#[cfg(windows)]
fn browse(address: &str) -> bool {
    use windows::Win32::System::Com::{
        CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
    };
    use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOASYNC, SHELLEXECUTEINFOW};
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let page: Vec<u16> = address.encode_utf16().chain([0]).collect();
    // On a thread of its own, as Windows may start the browser through COM, which each thread has
    // to be made ready for in its own way.
    let opening = std::thread::spawn(move || {
        // SAFETY: opens that address, which ends in a zero; a zeroed struct means nothing else is
        // asked for. COM is let go of again if this got it.
        unsafe {
            let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
            let mut open: SHELLEXECUTEINFOW = std::mem::zeroed();
            open.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
            // Done before it returns, as the thread ends right after, and the program may too.
            open.fMask = SEE_MASK_NOASYNC;
            open.lpFile = page.as_ptr();
            open.nShow = SW_SHOWNORMAL;
            let opened = ShellExecuteExW(&mut open) != 0;
            if com.is_ok() {
                CoUninitialize();
            }
            opened
        }
    });
    opening.join().unwrap_or(false)
}

#[cfg(not(windows))]
fn browse(_address: &str) -> bool {
    false
}

/// Whether this PC has Microsoft's WebView2, which draws the windows. Without it, as some
/// clean-up tools leave a PC, says so and offers to download it.
#[cfg(windows)]
fn has_webview() -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{IDYES, MB_ICONWARNING, MB_YESNO};

    if tauri::webview_version().is_ok() {
        return true;
    }
    let text = "Fogroll Helper needs Microsoft Edge WebView2 to show its window, and this PC \
        doesn't have it.\n\nDownload it from Microsoft now? Run the file you get, then start \
        Fogroll Helper again.";
    if message::show("Fogroll Helper", text, MB_YESNO | MB_ICONWARNING) == IDYES {
        // The download the helper's own installer uses too.
        browse("https://go.microsoft.com/fwlink/p/?LinkId=2124703");
    }
    false
}

#[cfg(not(windows))]
fn has_webview() -> bool {
    true
}

/// `commands`, but only for the main window. The overlay shows what it's sent and calls none, so
/// nothing that goes wrong in its page reaches the streak's files or the hotkeys.
fn for_main<R: Runtime>(
    commands: impl Fn(Invoke<R>) -> bool + Send + Sync + 'static,
) -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
    move |invoke| {
        if invoke.message.webview_ref().label() == "main" {
            return commands(invoke);
        }
        invoke.resolver.reject("Only the helper's main window can ask for this.");
        true
    }
}

pub fn run() {
    // Started with Windows: wait in the tray rather than open the window.
    let hidden = std::env::args().any(|arg| arg == desktop::HIDDEN_ARG);
    let Some(show) = only_one::claim(hidden) else { return };
    #[cfg(windows)]
    message::tell_failed_start("Fogroll Helper");
    if !has_webview() {
        return;
    }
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
                        presses::press(app, action);
                    }
                })
                .build(),
        )
        .setup(move |app| {
            let handle = app.handle().clone();
            let game = game::status();
            let mut keys = hotkeys::Hotkeys::load(&handle, game.in_front);
            keys.register(&handle);
            let (desktop, updated) = desktop::load(&handle);
            // An update's installer starts the new version with what the one before was started
            // with: after a start with Windows it would wait in the tray too, with the person who
            // pressed "Install and restart" waiting for its window.
            let hidden = hidden && !updated;
            desktop::check_run_key(&desktop);
            let place = desktop.place;
            app.manage(desktop::DesktopState(Mutex::new(desktop)));
            if updated {
                desktop::save(&handle);
            }
            app.manage(Shared {
                hotkeys: Mutex::new(keys),
                game: Mutex::new(game),
                placement: Mutex::new(overlay::Placement::default()),
                stream: stream::Stream::start(&handle),
            });
            app.manage(twitch::Twitch::load(&handle));
            // The windows are made only now ("create": false in tauri.conf.json): made earlier,
            // a fast page could call a command before the state above exists. The main window
            // comes last, once the overlay is made and click-through, as it shows the overlay.
            let windows = &app.config().app.windows;
            let (main, others): (Vec<_>, Vec<_>) = windows.iter().partition(|w| w.label == "main");
            for window in others {
                tauri::WebviewWindowBuilder::from_config(app, window)?.build()?;
            }
            overlay::prepare(&handle)?;
            // Made hidden, put back where it was, then shown: no jump from the default place.
            for window in main {
                let made = tauri::WebviewWindowBuilder::from_config(app, window)?
                    .visible(false)
                    // Even a window nobody can see takes the keyboard as it's made: started with
                    // Windows, that would be from whatever the person is typing in.
                    .focused(!hidden)
                    .build()?;
                desktop::restore(&made, place);
                if !hidden {
                    made.show()?;
                }
            }
            desktop::tray(&handle)?;
            show.listen(handle.clone());
            let (tell, kept, say) = (handle.clone(), handle.clone(), handle.clone());
            watcher::start(
                &watcher::WATCH,
                move |seen| {
                    let _ = tell.emit_to("main", "scoreboard", seen);
                },
                move |strip, k| {
                    if let Ok(dir) = scoreboards(&kept) {
                        let _ = capture::keep_seen(&dir.join("seen"), strip, k);
                    }
                },
                move |status| {
                    let _ = say.emit_to("main", "watch", status);
                },
            );
            watch_game(handle);
            #[cfg(windows)]
            message::started();
            Ok(())
        })
        .invoke_handler(for_main(tauri::generate_handler![
            load_text,
            load_backup,
            set_aside,
            save_text,
            streak_copies,
            save_scoreboard,
            capture_capabilities,
            set_watching,
            watch_status,
            watched_picture,
            latest_scoreboard,
            scoreboard_picture,
            open_scoreboards,
            game_status,
            hotkey_status,
            early_presses,
            pause_hotkeys,
            resume_hotkeys,
            set_hotkey,
            reset_hotkeys,
            place_overlay,
            set_overlay_visible,
            stream_info,
            stream_view,
            stream_new_token,
            desktop_status,
            prepare_update,
            steam_achievements,
            twitch_status,
            twitch_check,
            twitch_sign_in,
            twitch_confirmed,
            twitch_listen,
            twitch_sign_out,
            open_page,
            set_close_to_tray,
            set_start_with_windows
        ]))
        .build(tauri::generate_context!())
        .unwrap_or_else(|e| panic!("{e}"));

    app.run(|app, event| {
        // However the helper ends (Quit, Windows signing out), the window's place is kept.
        if let RunEvent::Exit = event {
            desktop::save(app);
            return;
        }
        let RunEvent::WindowEvent { label, event, .. } = event else { return };
        if label != "main" {
            return;
        }
        match event {
            // Closing the main window hides it in the tray, or quits, overlay and all.
            WindowEvent::CloseRequested { api, .. } => {
                let to_tray = app.state::<desktop::DesktopState>().0.lock().unwrap().close_to_tray;
                if to_tray {
                    api.prevent_close();
                    desktop::hide_main(app);
                } else {
                    desktop::quit(app);
                }
            }
            WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                if let Some(window) = app.get_webview_window("main") {
                    desktop::moved(&window);
                }
            }
            _ => {}
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{daily_copies, is_scoreboard_name, keep_daily, read_patiently, read_text};

    #[cfg(windows)]
    #[test]
    fn waits_for_a_file_another_program_has() {
        use std::os::windows::fs::OpenOptionsExt;
        let file = std::env::temp_dir().join(format!("fogroll-held-{}", std::process::id()));
        std::fs::write(&file, "kept").unwrap();
        // Nobody else may open it meanwhile.
        let hold = || std::fs::OpenOptions::new().read(true).share_mode(0).open(&file).unwrap();
        let held = hold();
        assert!(read_text(&file).is_err());
        let done = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(400));
            drop(held);
        });
        assert_eq!(read_patiently(&file), Ok(Some("kept".into())));
        done.join().unwrap();
        // Not forever, and never as if there were no file.
        let held = hold();
        assert!(read_patiently(&file).is_err());
        drop(held);
        std::fs::remove_file(&file).unwrap();
        assert_eq!(read_patiently(&file), Ok(None));
    }

    /// What isn't text is damage to put right, as with half a file, and not a file in use.
    #[test]
    fn reads_what_is_left_of_a_damaged_file() {
        let file = std::env::temp_dir().join(format!("fogroll-damaged-{}", std::process::id()));
        std::fs::write(&file, b"{\"version\":1,\xff\xfe\0").unwrap();
        assert_eq!(read_text(&file), Ok(Some("{\"version\":1,\u{fffd}\u{fffd}\0".into())));
        std::fs::remove_file(&file).unwrap();
    }

    #[test]
    fn keeps_the_first_streak_of_each_day_for_two_weeks() {
        let folder = std::env::temp_dir().join(format!("fogroll-daily-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let (streak, copies) = (folder.join("streak.json"), folder.join("backups"));
        // Nothing saved yet, nothing to copy.
        keep_daily(&streak, "2026-11-30-200000-000");
        assert!(daily_copies(&copies).is_empty());
        for day in 1..=16 {
            for save in ["first", "second"] {
                std::fs::write(&streak, format!("{day} {save}")).unwrap();
                keep_daily(&streak, &format!("2026-12-{day:02}-200000-000"));
            }
        }
        // Files of other names are neither listed nor dropped.
        std::fs::write(copies.join("streak-mine.json"), "").unwrap();
        let days = daily_copies(&copies);
        assert_eq!(days.len(), 14);
        assert_eq!((days[0].as_str(), days[13].as_str()), ("2026-12-16", "2026-12-03"));
        let newest = std::fs::read_to_string(copies.join("streak-2026-12-16.json")).unwrap();
        assert_eq!(newest, "16 first");
        assert!(copies.join("streak-mine.json").exists());
        std::fs::remove_dir_all(&folder).unwrap();
    }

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

    #[cfg(windows)]
    #[test]
    fn a_second_start_asks_the_first_to_show_itself() {
        use super::only_one::claim_as;
        let name = format!("Local\\Fogroll.Test.{}", std::process::id());
        let first = claim_as(&name, false).expect("the only copy");
        assert!(!first.wait(0));
        // Started with Windows, it leaves the first one in the tray.
        assert!(claim_as(&name, true).is_none());
        assert!(!first.wait(0));
        assert!(claim_as(&name, false).is_none());
        assert!(first.wait(1000));
        // Once for each start.
        assert!(!first.wait(0));
    }
}
