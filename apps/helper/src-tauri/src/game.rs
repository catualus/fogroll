//! Whether Dead by Daylight is running, and whether it's in a window mode the overlay can show
//! over.
//!
//! The one rule (PLAN.md §8.1): never touch the game. The process check reads the system's list
//! of running programs, the way Task Manager does, and never opens the game's process. The
//! display check reads the game's plain-text settings file, read-only.

use serde::Serialize;
use std::path::PathBuf;

/// The game's executable on each PC store.
const GAME_EXES: [(&str, &str); 3] = [
    ("DeadByDaylight-Win64-Shipping.exe", "steam"),
    ("DeadByDaylight-EGS-Shipping.exe", "epic"),
    // From a single public report; not yet confirmed (PLAN.md §10, still open).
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
}

pub fn status() -> GameStatus {
    let store = running_store();
    GameStatus {
        running: store.is_some(),
        store,
        fullscreen_mode: fullscreen_mode(),
    }
}

#[cfg(windows)]
fn running_store() -> Option<&'static str> {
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
                found = Some(*store);
                break;
            }
            more = Process32NextW(snapshot, &mut entry) != 0;
        }
        CloseHandle(snapshot);
        found
    }
}

#[cfg(not(windows))]
fn running_store() -> Option<&'static str> {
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

fn fullscreen_mode() -> Option<u8> {
    settings_files()
        .into_iter()
        .find_map(|path| std::fs::read_to_string(path).ok())
        .and_then(|text| parse_fullscreen_mode(&text))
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
