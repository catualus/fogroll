//! Whether Dead by Daylight is running, and whether it's in a window mode the overlay can show
//! over.
//!
//! The one rule: never touch the game. The process check reads the system's list
//! of running programs, the way Task Manager does, and never opens the game's process. Which
//! screen the game is on, and which window is the game's, come from the list of open windows, the
//! way Alt+Tab finds them. The display check reads the game's plain-text settings file, read-only.

use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::SystemTime;

/// The game's executable on each PC store.
const GAME_EXES: [(&str, &str); 3] = [
    ("DeadByDaylight-Win64-Shipping.exe", "steam"),
    ("DeadByDaylight-EGS-Shipping.exe", "epic"),
    // From a single public report; not yet confirmed.
    ("DeadByDaylight-WinGDK-Shipping.exe", "microsoft"),
];

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStatus {
    pub running: bool,
    /// steam, epic or microsoft, from the executable's name.
    pub store: Option<&'static str>,
    /// From GameUserSettings.ini: 0 exclusive fullscreen, 1 borderless, 2 windowed.
    pub fullscreen_mode: Option<u8>,
    /// Whether the game's window is the one in front (the one taking the keyboard), so the
    /// overlay can step aside when the player switches to another program.
    pub in_front: bool,
    /// The top-left corner of the screen the game's window is on, or was last on, in physical
    /// pixels, so the overlay can go on the same screen. None before the game's window opens.
    #[serde(skip)]
    pub screen: Option<(i32, i32)>,
}

pub fn status() -> GameStatus {
    let game = running_game();
    GameStatus {
        running: game.is_some(),
        store: game.map(|(store, _)| store),
        fullscreen_mode: fullscreen_mode(),
        in_front: game.is_some_and(|(_, id)| foreground_process() == Some(id)),
        screen: game.and_then(|(_, id)| screen_of(id)),
    }
}

/// The process owning the window in front, from the window list.
#[cfg(windows)]
fn foreground_process() -> Option<u32> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId,
    };
    // SAFETY: asks which window is in front and which process owns it; nothing is opened.
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }
        let mut owner = 0;
        GetWindowThreadProcessId(hwnd, &mut owner);
        (owner != 0).then_some(owner)
    }
}

#[cfg(not(windows))]
fn foreground_process() -> Option<u32> {
    None
}

/// Calls `changed` whenever another window comes to the front, anywhere, so the overlay can
/// follow at once rather than at the next check. An out-of-context event hook: Windows posts the
/// event to this app's own message loop; no code goes into any other program. Must be called on
/// a thread that runs a message loop (Tauri's main thread).
#[cfg(windows)]
pub fn on_foreground_change(changed: fn()) {
    use std::sync::OnceLock;
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::Accessibility::{SetWinEventHook, HWINEVENTHOOK};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EVENT_SYSTEM_FOREGROUND, WINEVENT_OUTOFCONTEXT,
    };

    static CHANGED: OnceLock<fn()> = OnceLock::new();
    if CHANGED.set(changed).is_err() {
        return;
    }
    unsafe extern "system" fn event(
        _hook: HWINEVENTHOOK,
        _event: u32,
        _hwnd: HWND,
        _object: i32,
        _child: i32,
        _thread: u32,
        _time: u32,
    ) {
        if let Some(changed) = CHANGED.get() {
            changed();
        }
    }
    // SAFETY: an out-of-context hook on this thread, kept for the life of the app.
    unsafe {
        SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_FOREGROUND,
            std::ptr::null_mut(),
            Some(event),
            0,
            0,
            WINEVENT_OUTOFCONTEXT,
        );
    }
}

#[cfg(not(windows))]
pub fn on_foreground_change(_changed: fn()) {}

/// The game's store and process id, if it's running.
#[cfg(windows)]
fn running_game() -> Option<(&'static str, u32)> {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    // SAFETY: a snapshot of the process list (names and ids only); every handle is closed.
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return None;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut found = None;
        let mut more = Process32FirstW(snapshot, &mut entry) != 0;
        while more {
            let len = entry
                .szExeFile
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(entry.szExeFile.len());
            let name = String::from_utf16_lossy(&entry.szExeFile[..len]);
            if let Some((_, store)) = GAME_EXES
                .iter()
                .find(|(exe, _)| exe.eq_ignore_ascii_case(&name))
            {
                found = Some((*store, entry.th32ProcessID));
                break;
            }
            more = Process32NextW(snapshot, &mut entry) != 0;
        }
        CloseHandle(snapshot);
        found
    }
}

#[cfg(not(windows))]
fn running_game() -> Option<(&'static str, u32)> {
    None
}

/// The game's main window: the largest visible one its process owns. None when the game isn't
/// running or its window is minimised.
#[cfg(windows)]
pub fn window() -> Option<windows_sys::Win32::Foundation::HWND> {
    running_game().and_then(|(_, id)| largest_window(id))
}

/// The largest visible window a process owns. Only the window list is read (owner, visibility,
/// position); nothing is sent to the windows.
#[cfg(windows)]
fn largest_window(process: u32) -> Option<windows_sys::Win32::Foundation::HWND> {
    use windows_sys::core::BOOL;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible,
    };

    struct Search {
        process: u32,
        best: Option<(i64, HWND)>,
    }

    unsafe extern "system" fn visit(hwnd: HWND, data: LPARAM) -> BOOL {
        // SAFETY: data is the Search below, alive for the whole EnumWindows call.
        let search = unsafe { &mut *(data as *mut Search) };
        let mut owner = 0;
        // SAFETY: reads the window list only; the game's process is never opened.
        unsafe {
            GetWindowThreadProcessId(hwnd, &mut owner);
            if owner != search.process || IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
                return 1;
            }
            let mut rect: RECT = std::mem::zeroed();
            if GetWindowRect(hwnd, &mut rect) == 0 {
                return 1;
            }
            let area = i64::from(rect.right - rect.left) * i64::from(rect.bottom - rect.top);
            if search.best.is_none_or(|(best, _)| area > best) {
                search.best = Some((area, hwnd));
            }
        }
        1
    }

    let mut search = Search { process, best: None };
    // SAFETY: the callback only reads window facts; search outlives the call.
    unsafe { EnumWindows(Some(visit), &mut search as *mut Search as LPARAM) };
    search.best.map(|(_, hwnd)| hwnd)
}

/// The top-left corner of the screen holding the game's main window.
#[cfg(windows)]
fn screen_of(process: u32) -> Option<(i32, i32)> {
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };

    let hwnd = largest_window(process)?;
    // SAFETY: asks Windows which screen a window is on; the window itself isn't touched.
    unsafe {
        let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        let mut info: MONITORINFO = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(monitor, &mut info) == 0 {
            return None;
        }
        Some((info.rcMonitor.left, info.rcMonitor.top))
    }
}

#[cfg(not(windows))]
fn screen_of(_process: u32) -> Option<(i32, i32)> {
    None
}

/// The game's settings file. Newer installs use WindowsClient, older ones WindowsNoEditor.
fn settings_files() -> Vec<PathBuf> {
    let Some(local) = std::env::var_os("LOCALAPPDATA") else {
        return Vec::new();
    };
    let config = PathBuf::from(local).join("DeadByDaylight/Saved/Config");
    ["WindowsClient", "WindowsNoEditor"]
        .iter()
        .map(|dir| config.join(dir).join("GameUserSettings.ini"))
        .collect()
}

/// The settings file last read, when it was last changed, and the mode found in it.
type ReadMode = (PathBuf, SystemTime, Option<u8>);
static LAST_READ: Mutex<Option<ReadMode>> = Mutex::new(None);

/// The game's window mode from its settings file: 0 exclusive fullscreen, 1 borderless, 2
/// windowed. It's asked every few seconds while the game runs, so the file is read again only
/// when the game has written it since.
pub fn fullscreen_mode() -> Option<u8> {
    let (path, changed) = settings_files().into_iter().find_map(|path| {
        let changed = std::fs::metadata(&path).and_then(|m| m.modified()).ok()?;
        Some((path, changed))
    })?;
    let mut last = LAST_READ.lock().unwrap();
    if let Some((was, when, mode)) = last.as_ref() {
        if *was == path && *when == changed {
            return *mode;
        }
    }
    let mode = std::fs::read_to_string(&path)
        .ok()
        .and_then(|text| parse_fullscreen_mode(&text));
    *last = Some((path, changed, mode));
    mode
}

/// The last `FullscreenMode=` line wins, as in the game's own reader.
fn parse_fullscreen_mode(ini: &str) -> Option<u8> {
    ini.lines()
        .filter_map(|line| line.trim().strip_prefix("FullscreenMode="))
        .filter_map(|value| value.trim().parse().ok())
        .next_back()
}

#[cfg(test)]
mod tests {
    use super::parse_fullscreen_mode;

    #[test]
    fn reads_the_window_mode() {
        let ini = "[/Script/DeadByDaylight.DBDGameUserSettings]\r\nResolutionSizeX=2560\r\nFullscreenMode=1\r\nLastConfirmedFullscreenMode=1\r\n";
        assert_eq!(parse_fullscreen_mode(ini), Some(1));
    }

    #[test]
    fn ignores_other_keys_and_bad_values() {
        assert_eq!(parse_fullscreen_mode("LastConfirmedFullscreenMode=0\n"), None);
        assert_eq!(parse_fullscreen_mode("FullscreenMode=x\n"), None);
        assert_eq!(parse_fullscreen_mode(""), None);
    }
}
