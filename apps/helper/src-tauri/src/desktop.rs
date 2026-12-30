//! Living beside the game: a tray icon, starting with Windows (waiting in the tray), closing the
//! window into the tray, and putting the window back where it was.

use crate::text_size;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

/// Given by the Run key, so a start with Windows waits in the tray instead of opening.
pub const HIDDEN_ARG: &str = "--hidden";
/// Kept beside the web side's files, but only this side reads or writes it.
const FILE: &str = "desktop.json";

/// Where the main window was, in screen pixels: its outer corner and its inner size.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Desktop {
    /// Closing the window keeps the helper running in the tray, hotkeys and overlay included.
    pub close_to_tray: bool,
    /// Whether the person asked to start with Windows. The Run key is put back from this if
    /// something (an update's reinstall) took it away.
    pub start_with_windows: bool,
    pub place: Option<Place>,
    /// The version that saved this; empty for those up to 0.2.10, which didn't say.
    pub version: String,
    /// The file couldn't be read, so these are the defaults. It's left as it is, for the next
    /// start, until the person changes one of them.
    #[serde(skip)]
    pub unread: bool,
}

impl Default for Desktop {
    fn default() -> Self {
        Self {
            close_to_tray: true,
            start_with_windows: false,
            place: None,
            version: String::new(),
            unread: false,
        }
    }
}

impl Desktop {
    /// The file's new text, if it's to be written.
    fn to_save(&self) -> Option<String> {
        if self.unread { None } else { serde_json::to_string(self).ok() }
    }
}

pub struct DesktopState(pub Mutex<Desktop>);

/// What the window shows of these settings.
#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopStatus {
    pub close_to_tray: bool,
    pub start_with_windows: bool,
}

fn file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join(FILE))
}

/// What's saved, and whether this is the first start after an update.
pub fn load(app: &AppHandle) -> (Desktop, bool) {
    let text = file(app).map_or(Ok(None), |path| crate::read_patiently(&path));
    read(text, &app.package_info().version.to_string())
}

/// What the file's `text` says to a helper of this `version`, and whether another version saved it.
fn read(text: Result<Option<String>, String>, version: &str) -> (Desktop, bool) {
    let unread = text.is_err();
    let text = text.ok().flatten();
    let saved = text.and_then(|text| serde_json::from_str::<Desktop>(&text).ok());
    let updated = saved.as_ref().is_some_and(|saved| saved.version != version);
    (Desktop { version: version.into(), unread, ..saved.unwrap_or_default() }, updated)
}

/// Writes the settings and the window's place. Losing this to a crash only loses the place.
pub fn save(app: &AppHandle) {
    let Some(state) = app.try_state::<DesktopState>() else { return };
    let Some(text) = state.0.lock().unwrap().to_save() else { return };
    if let Some(path) = file(app) {
        let _ = crate::write_atomic(&path, &text, || {});
    }
}

/// Changes a setting as the person asked, and saves them all as they are now.
fn change(app: &AppHandle, set: impl FnOnce(&mut Desktop)) {
    let state = app.state::<DesktopState>();
    let mut desktop = state.0.lock().unwrap();
    set(&mut desktop);
    desktop.unread = false;
    drop(desktop);
    save(app);
}

pub fn status(app: &AppHandle) -> DesktopStatus {
    let desktop = app.state::<DesktopState>().0.lock().unwrap().clone();
    DesktopStatus {
        close_to_tray: desktop.close_to_tray,
        start_with_windows: desktop.start_with_windows
            && run_key::get().is_some()
            && !run_key::switched_off(),
    }
}

pub fn set_close_to_tray(app: &AppHandle, on: bool) -> DesktopStatus {
    change(app, |desktop| desktop.close_to_tray = on);
    status(app)
}

pub fn set_start_with_windows(app: &AppHandle, on: bool) -> Result<DesktopStatus, String> {
    run_key::set(if on { Some(run_command()?) } else { None })?;
    if on {
        run_key::switch_on()?;
    }
    change(app, |desktop| desktop.start_with_windows = on);
    Ok(status(app))
}

/// The Run key's command: this program, waiting in the tray.
fn run_command() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(format!("\"{}\" {HIDDEN_ARG}", exe.display()))
}

/// At start: the Run key follows what the person chose, and points at this copy of the helper
/// (an update or a move to another folder changes the path). Switched off in Task Manager, it
/// stays off: only ticking the box in the window switches it on again.
pub fn check_run_key(desktop: &Desktop) {
    if !desktop.start_with_windows {
        return;
    }
    if let Ok(command) = run_command() {
        if run_key::get().as_deref() != Some(command.as_str()) {
            let _ = run_key::set(Some(command));
        }
    }
}

/// Brings the main window back from the tray, a minimised state or behind other windows. Only
/// ever from the person's own action: a tray click, or starting the helper a second time.
pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Closes the window into the tray, keeping its place.
pub fn hide_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        remember(&window);
        let _ = window.hide();
    }
    save(app);
}

pub fn tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Fogroll Helper", true, None::<&str>)?;
    let reroll = MenuItem::with_id(app, "reroll", "New loadout", true, None::<&str>)?;
    let line = PredefinedMenuItem::separator(app)?;
    let leave = MenuItem::with_id(app, "quit", "Quit Fogroll Helper", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &reroll, &line, &leave])?;
    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("Fogroll Helper")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            // The same as the hotkey, so the window says what it rolled.
            "reroll" => crate::presses::press(app, "reroll"),
            "quit" => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

pub fn quit(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        remember(&window);
    }
    save(app);
    app.exit(0);
}

/// When the window last moved or changed size, while a thread waits for it to stop.
static MOVED: Mutex<Option<Instant>> = Mutex::new(None);
/// How long the window has to be still before its place is saved.
const STILL: Duration = Duration::from_secs(1);

/// Notes where the window is, and saves it a second after it stops moving or changing size:
/// an update installs by ending the helper at once, and Windows can end it at sign-out, so
/// waiting for Quit to save could lose the place.
pub fn moved(window: &WebviewWindow) {
    remember(window);
    // A drag is hundreds of moves: the first starts the wait, the others only make it longer.
    if MOVED.lock().unwrap().replace(Instant::now()).is_some() {
        return;
    }
    let app = window.app_handle().clone();
    std::thread::spawn(move || {
        loop {
            // On its own line, so the lock is let go before the sleep: the next move takes it on
            // the window's own thread.
            let left = still_to_wait(&mut MOVED.lock().unwrap(), Instant::now());
            let Some(left) = left else { break };
            std::thread::sleep(left);
        }
        save(&app);
    });
}

/// How much longer to wait for a window that last moved at `moved`; None, clearing it, once it
/// has been still for long enough.
fn still_to_wait(moved: &mut Option<Instant>, now: Instant) -> Option<Duration> {
    let left = moved.map(|at| STILL.saturating_sub(now.saturating_duration_since(at)));
    let left = left.filter(|left| !left.is_zero());
    if left.is_none() {
        *moved = None;
    }
    left
}

/// Notes where the window is, unless it's minimised or hidden (where its place means nothing).
/// While maximised, the place it had before is kept, to go back to.
pub fn remember(window: &WebviewWindow) {
    if window.is_minimized().unwrap_or(true) || !window.is_visible().unwrap_or(false) {
        return;
    }
    let maximized = window.is_maximized().unwrap_or(false);
    let (Ok(corner), Ok(size)) = (window.outer_position(), window.inner_size()) else { return };
    let state = window.state::<DesktopState>();
    let mut desktop = state.0.lock().unwrap();
    desktop.place = Some(match (maximized, desktop.place) {
        (true, Some(before)) => Place { maximized: true, ..before },
        _ => Place { x: corner.x, y: corner.y, width: size.width, height: size.height, maximized },
    });
}

/// Whether a window at `place` would show its title bar on one of these screens (given as
/// corner and size), so it can be dragged; a screen since unplugged doesn't count.
pub fn on_a_screen(place: &Place, screens: &[(i32, i32, u32, u32)]) -> bool {
    // A point in the title bar, a little in from the left.
    let (x, y) = (place.x.saturating_add(80), place.y.saturating_add(16));
    screens.iter().any(|&(left, top, width, height)| {
        x >= left
            && y >= top
            && i64::from(x) < i64::from(left) + i64::from(width)
            && i64::from(y) < i64::from(top) + i64::from(height)
    })
}

/// Where the window opens the first time, with no place to go back to: `made` by Tauri at its
/// usual size, wherever Windows puts a new window, `frame` being what its edges and title bar add
/// to that, on a screen with `room` (corner and size) less the taskbar. Windows' larger text makes
/// the page bigger, so the window grows as much; it opens smaller where the screen has no room for
/// it, and in the middle where part of it would be off the screen or under the taskbar. None when
/// it's right as made.
fn first_place(
    made: Place,
    frame: (u32, u32),
    room: (i32, i32, u32, u32),
    text: f64,
) -> Option<Place> {
    let (left, top, across, down) = room;
    let fit = |usual: u32, frame: u32, room: u32| {
        ((f64::from(usual) * text).round() as u32).min(room.saturating_sub(frame))
    };
    let (width, height) = (fit(made.width, frame.0, across), fit(made.height, frame.1, down));
    let inside = |at: i32, size: u32, start: i32, room: u32| {
        at >= start && i64::from(at) + i64::from(size) <= i64::from(start) + i64::from(room)
    };
    if (width, height) == (made.width, made.height)
        && inside(made.x, width + frame.0, left, across)
        && inside(made.y, height + frame.1, top, down)
    {
        return None;
    }
    let x = left + (across.saturating_sub(width + frame.0) / 2) as i32;
    let y = top + (down.saturating_sub(height + frame.1) / 2) as i32;
    Some(Place { x, y, width, height, maximized: false })
}

/// `first_place` for this window, on the screen it was made on.
fn opens_at(window: &WebviewWindow) -> Option<Place> {
    let (outer, inner) = (window.outer_size().ok()?, window.inner_size().ok()?);
    let corner = window.outer_position().ok()?;
    let screen = window.current_monitor().ok()??;
    let room = screen.work_area();
    let (width, height) = (inner.width, inner.height);
    first_place(
        Place { x: corner.x, y: corner.y, width, height, maximized: false },
        (outer.width.saturating_sub(width), outer.height.saturating_sub(height)),
        (room.position.x, room.position.y, room.size.width, room.size.height),
        text_size::get(),
    )
}

/// Puts the window back as it was: its size always, its place when that's still on a screen. The
/// first time it only makes sure the window suits its page and its screen (see `first_place`).
pub fn restore(window: &WebviewWindow, place: Option<Place>) {
    let Some(place) = place.or_else(|| opens_at(window)) else { return };
    let size = PhysicalSize::new(place.width, place.height);
    let screens: Vec<_> = window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| (m.position().x, m.position().y, m.size().width, m.size().height))
        .collect();
    if on_a_screen(&place, &screens) {
        // Windows rescales a window that crosses to a screen with other scaling, so: onto its
        // screen, then the size in that screen's pixels, then the place again (as overlay.rs).
        let corner = PhysicalPosition::new(place.x, place.y);
        let _ = window.set_position(corner);
        let _ = window.set_size(size);
        let _ = window.set_position(corner);
    } else {
        let _ = window.set_size(size);
    }
    if place.maximized {
        let _ = window.maximize();
    }
}

#[cfg(windows)]
mod run_key {
    //! The current user's Run key: what Windows starts at sign-in. No administrator rights.
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ,
        RRF_RT_REG_BINARY, RRF_RT_REG_SZ,
    };

    const KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
    const NAME: &str = "Fogroll Helper";
    /// Where Task Manager and Windows' settings keep which of those are switched off.
    const APPROVED: &str =
        "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run";

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }

    pub fn get() -> Option<String> {
        let (key, name) = (wide(KEY), wide(NAME));
        let mut buffer = [0u16; 1024];
        let mut bytes = std::mem::size_of_val(&buffer) as u32;
        // SAFETY: reads one string value into a buffer whose size in bytes is passed with it.
        let result = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                key.as_ptr(),
                name.as_ptr(),
                RRF_RT_REG_SZ,
                std::ptr::null_mut(),
                buffer.as_mut_ptr().cast(),
                &mut bytes,
            )
        };
        if result != ERROR_SUCCESS {
            return None;
        }
        let chars = (bytes as usize / 2).saturating_sub(1);
        Some(String::from_utf16_lossy(&buffer[..chars.min(buffer.len())]))
    }

    /// Sets the value to `command`, or removes it with None.
    pub fn set(command: Option<String>) -> Result<(), String> {
        let (key, name) = (wide(KEY), wide(NAME));
        // SAFETY: writes or deletes one value under the current user's Run key; the data is a
        // NUL-terminated UTF-16 string whose size in bytes is passed with it.
        let result = unsafe {
            match &command {
                Some(command) => {
                    let data = wide(command);
                    RegSetKeyValueW(
                        HKEY_CURRENT_USER,
                        key.as_ptr(),
                        name.as_ptr(),
                        REG_SZ,
                        data.as_ptr().cast(),
                        (data.len() * 2) as u32,
                    )
                }
                None => RegDeleteKeyValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr()),
            }
        };
        // Removing a value that isn't there is fine.
        if result == ERROR_SUCCESS || (command.is_none() && get().is_none()) {
            Ok(())
        } else {
            Err(format!("Windows wouldn't change the startup list (error {result})."))
        }
    }

    /// Whether the person switched it off in Task Manager or Windows' settings, which leave the
    /// Run key as it is.
    pub fn switched_off() -> bool {
        off_in(APPROVED)
    }

    /// Takes that back.
    pub fn switch_on() -> Result<(), String> {
        on_in(APPROVED)
    }

    /// Windows notes a few bytes for each program once it was switched: the first is even for on
    /// and odd for off. One it has no note on is on.
    pub(super) fn off_in(approved: &str) -> bool {
        let (key, name) = (wide(approved), wide(NAME));
        let mut note = [0u8; 64];
        let mut bytes = note.len() as u32;
        // SAFETY: reads one binary value into a buffer whose size is passed with it.
        let result = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                key.as_ptr(),
                name.as_ptr(),
                RRF_RT_REG_BINARY,
                std::ptr::null_mut(),
                note.as_mut_ptr().cast(),
                &mut bytes,
            )
        };
        result == ERROR_SUCCESS && bytes > 0 && note[0] % 2 == 1
    }

    pub(super) fn on_in(approved: &str) -> Result<(), String> {
        if !off_in(approved) {
            return Ok(());
        }
        let (key, name) = (wide(approved), wide(NAME));
        // SAFETY: deletes one value under the current user's keys.
        let result = unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr()) };
        if result == ERROR_SUCCESS {
            Ok(())
        } else {
            Err("It's switched off in Task Manager, under Startup apps. Switch it on there.".into())
        }
    }

    /// Windows' note as it leaves one, in a key of the test's own.
    #[cfg(test)]
    pub(super) fn note_in(approved: &str, note: &[u8]) {
        use windows_sys::Win32::System::Registry::REG_BINARY;
        let (key, name) = (wide(approved), wide(NAME));
        // SAFETY: writes one binary value, its size passed with it.
        let result = unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                key.as_ptr(),
                name.as_ptr(),
                REG_BINARY,
                note.as_ptr().cast(),
                note.len() as u32,
            )
        };
        assert_eq!(result, ERROR_SUCCESS);
    }

    #[cfg(test)]
    pub(super) fn drop_key(key: &str) {
        use windows_sys::Win32::System::Registry::RegDeleteTreeW;
        // SAFETY: deletes the test's own key.
        unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, wide(key).as_ptr()) };
    }
}

#[cfg(not(windows))]
mod run_key {
    pub fn get() -> Option<String> {
        None
    }
    pub fn set(_command: Option<String>) -> Result<(), String> {
        Err("Starting with the system is only offered on Windows.".into())
    }
    pub fn switched_off() -> bool {
        false
    }
    pub fn switch_on() -> Result<(), String> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREENS: [(i32, i32, u32, u32); 2] = [(0, 0, 1920, 1080), (-1280, 100, 1280, 1024)];

    fn at(x: i32, y: i32) -> Place {
        Place { x, y, width: 960, height: 780, maximized: false }
    }

    #[test]
    fn keeps_a_place_whose_title_bar_is_on_a_screen() {
        assert!(on_a_screen(&at(100, 100), &SCREENS));
        assert!(on_a_screen(&at(-1200, 200), &SCREENS));
        // Mostly off the right edge, but the title bar's grip is still on the screen.
        assert!(on_a_screen(&at(1800, 900), &SCREENS));
    }

    #[test]
    fn drops_a_place_on_an_unplugged_screen() {
        assert!(!on_a_screen(&at(2000, 100), &SCREENS));
        assert!(!on_a_screen(&at(-1200, 0), &SCREENS));
        assert!(!on_a_screen(&at(i32::MAX, i32::MAX), &SCREENS));
        assert!(!on_a_screen(&at(100, 100), &[]));
    }

    #[test]
    fn opens_the_first_time_at_a_size_its_page_and_screen_suit() {
        let made = at(300, 200);
        let opens = |room, text| first_place(made, (16, 39), room, text);
        // Room enough and the usual text size: left as it was made.
        assert_eq!(opens((0, 0, 1920, 1032), 1.0), None);
        // Put where its foot is under the taskbar: in the middle of its screen.
        let low = first_place(at(300, 230), (16, 39), (0, 0, 1920, 1032), 1.0);
        assert_eq!(low, Some(at(472, 106)));
        // Larger text: as much bigger, and in the middle too.
        let bigger = Place { x: 552, y: 175, width: 1440, height: 1170, maximized: false };
        assert_eq!(opens((0, 0, 2560, 1560), 1.5), Some(bigger));
        // Never bigger than its screen has room for, whether for the larger text or at all.
        let filling = Place { x: -1920, y: 40, width: 1904, height: 953, maximized: false };
        assert_eq!(opens((-1920, 40, 1920, 992), 2.25), Some(filling));
        let lower = Place { x: 152, y: 0, width: 960, height: 633, maximized: false };
        assert_eq!(opens((0, 0, 1280, 672), 1.0), Some(lower));
    }

    #[cfg(windows)]
    #[test]
    fn knows_when_windows_has_it_switched_off() {
        use run_key::{drop_key, note_in, off_in, on_in};
        // Not the list Windows goes by: a key of this test's own, gone after it.
        const LIST: &str = "Software\\Fogroll Helper tests\\StartupApproved";
        struct Gone;
        impl Drop for Gone {
            fn drop(&mut self) {
                drop_key("Software\\Fogroll Helper tests");
            }
        }
        let _gone = Gone;
        assert!(!off_in(LIST), "never switched");
        assert_eq!(on_in(LIST), Ok(()));
        // On since it was switched, as Task Manager and as the settings write it.
        for on in [2, 6] {
            note_in(LIST, &[on, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            assert!(!off_in(LIST), "{on}");
        }
        // Off, with when.
        for off in [3, 7] {
            note_in(LIST, &[off, 0, 0, 0, 0x5A, 0xC1, 0x0E, 0x7B, 0x21, 0xD4, 0xDB, 0x01]);
            assert!(off_in(LIST), "{off}");
            assert_eq!(on_in(LIST), Ok(()));
            assert!(!off_in(LIST), "switched on again");
        }
    }

    #[test]
    fn waits_for_a_drag_to_end_before_saving() {
        let start = Instant::now();
        let after = |ms| start + Duration::from_millis(ms);
        let mut moved = Some(start);
        assert_eq!(still_to_wait(&mut moved, after(0)), Some(STILL));
        // Moved again while waiting: the wait counts from there.
        moved = Some(after(900));
        assert_eq!(still_to_wait(&mut moved, after(1000)), Some(Duration::from_millis(900)));
        assert!(moved.is_some());
        assert_eq!(still_to_wait(&mut moved, after(1900)), None);
        // Cleared, so the next move starts a wait of its own.
        assert!(moved.is_none());
        assert_eq!(still_to_wait(&mut moved, after(2000)), None);
    }

    #[test]
    fn reads_old_or_partial_settings() {
        let read = |text: &str| read(Ok(Some(text.into())), "").0;
        assert_eq!(read("{}"), Desktop::default());
        assert!(!read(r#"{"closeToTray":false}"#).close_to_tray);
        let place = read(r#"{"place":{"x":1,"y":2,"width":3,"height":4,"maximized":true}}"#).place;
        assert_eq!(place, Some(Place { x: 1, y: 2, width: 3, height: 4, maximized: true }));
    }

    #[test]
    fn knows_the_first_start_after_an_update() {
        let read = |text: Option<&str>| read(Ok(text.map(Into::into)), "0.2.11");
        // Saved by a version that didn't say which it is yet, and by one that did.
        assert!(read(Some(r#"{"closeToTray":true}"#)).1);
        assert!(read(Some(r#"{"version":"0.2.10"}"#)).1);
        // This one again, someone new, and a file cut off halfway.
        assert!(!read(Some(r#"{"version":"0.2.11"}"#)).1);
        assert!(!read(None).1);
        assert!(!read(Some(r#"{"version":"0.2"#)).1);
        // Whoever saved it before, this version does from now on.
        assert_eq!(read(Some(r#"{"version":"0.2.10"}"#)).0.version, "0.2.11");
        assert_eq!(read(None).0.version, "0.2.11");
    }

    #[test]
    fn leaves_a_file_it_couldnt_read_alone() {
        let (mut desktop, updated) = read(Err("in use".into()), "0.2.11");
        assert!(!updated && desktop.close_to_tray);
        // The window's place is noted all the same, but isn't worth the settings in the file.
        desktop.place = Some(at(100, 100));
        assert_eq!(desktop.to_save(), None);
        // Until the person changes one.
        desktop.unread = false;
        let saved = desktop.to_save().unwrap();
        assert_eq!(read(Ok(Some(saved)), "0.2.11").0, desktop);
        // One that isn't there, or can't be made sense of, is written as ever.
        for text in [None, Some("{".to_string())] {
            assert!(read(Ok(text), "0.2.11").0.to_save().is_some());
        }
    }
}
