// No console window behind the setup in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Fogroll Setup: a window of our own over the helper's installer. It carries the installer
//! inside it, writes it to a fresh folder in Temp, runs it silently (for this user only, no
//! administrator rights), and can start the helper afterwards.

use serde::Serialize;
use std::{
    fs,
    path::PathBuf,
    process::Command,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, WebviewUrl, WebviewWindowBuilder};

/// The helper's installer, put here by build.rs. Empty in a build made without it.
static INSTALLER: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/installer.exe"));
/// The version that installer installs.
const VERSION: &str = env!("HELPER_VERSION");
/// Where the installer records the helper (for this user), as Windows' Installed apps reads it.
const KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Fogroll Helper";

/// Reads one text value from the helper's uninstall entry.
#[cfg(windows)]
fn read(name: &str) -> Option<String> {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
    let key: Vec<u16> = KEY.encode_utf16().chain([0]).collect();
    let value: Vec<u16> = name.encode_utf16().chain([0]).collect();
    let mut size: u32 = 0;
    // SAFETY: both names are NUL-terminated and outlive the calls; the first call only measures,
    // and the second writes at most `size` bytes into a buffer at least that big.
    let found = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            key.as_ptr(),
            value.as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &mut size,
        )
    };
    if found != 0 || size == 0 {
        return None;
    }
    let mut text = vec![0u16; (size as usize).div_ceil(2)];
    let read = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            key.as_ptr(),
            value.as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            text.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if read != 0 {
        return None;
    }
    let end = text.iter().position(|&c| c == 0).unwrap_or(text.len());
    Some(String::from_utf16_lossy(&text[..end]))
}

#[cfg(not(windows))]
fn read(_name: &str) -> Option<String> {
    None
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    /// The version this setup installs.
    version: &'static str,
    /// The version already installed, if any.
    installed: Option<String>,
}

#[tauri::command]
fn status() -> Status {
    Status {
        version: VERSION,
        installed: read("DisplayVersion"),
    }
}

/// Writes the installer to a new folder of its own in Temp, runs it silently and waits.
fn run_installer() -> Result<(), String> {
    if INSTALLER.is_empty() {
        if cfg!(debug_assertions) {
            // A build without the installer, to work on the window: pretend.
            std::thread::sleep(std::time::Duration::from_millis(2600));
            return Ok(());
        }
        return Err("This copy of Fogroll Setup has nothing to install. Download it again.".into());
    }
    // A folder nobody else made: creating it fails if it already exists, so nothing can be
    // planted beside the installer before it runs.
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    let dir = std::env::temp_dir().join(format!("fogroll-setup-{}-{stamp}", std::process::id()));
    fs::create_dir(&dir).map_err(|e| format!("Couldn't make a folder in Temp: {e}"))?;
    let path = dir.join("Fogroll-Helper-setup.exe");
    let result = fs::write(&path, INSTALLER)
        .map_err(|e| format!("Couldn't unpack the installer: {e}"))
        .and_then(|()| {
            let mut installer = Command::new(&path);
            installer.arg("/S");
            // Already installed: leave the shortcuts as the person has them.
            if read("DisplayVersion").is_some() {
                installer.arg("/UPDATE");
            }
            installer
                .status()
                .map_err(|e| format!("The installer couldn't start: {e}"))
        })
        .and_then(|status| match status.code() {
            Some(0) => Ok(()),
            // Stopped by the installer itself: most often the helper is open and wouldn't close.
            Some(2) => Err(
                "The installer couldn't finish. If Fogroll Helper is open, close it and try again."
                    .into(),
            ),
            code => Err(format!(
                "The installer stopped (code {}).",
                code.map_or("none".into(), |c| c.to_string())
            )),
        });
    let _ = fs::remove_dir_all(&dir);
    result
}

#[tauri::command]
async fn install() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(run_installer)
        .await
        .map_err(|e| e.to_string())?
}

/// Starts the installed helper and closes the setup.
#[tauri::command]
fn launch(app: AppHandle) -> Result<(), String> {
    let dir = read("InstallLocation").ok_or("Fogroll Helper isn't installed.")?;
    let dir = PathBuf::from(dir.trim_matches('"'));
    let exe = read("MainBinaryName").unwrap_or_else(|| "fogroll-helper.exe".into());
    Command::new(dir.join(exe))
        .current_dir(&dir)
        .spawn()
        .map_err(|e| format!("Couldn't start Fogroll Helper: {e}"))?;
    app.exit(0);
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![status, install, launch])
        .setup(|app| {
            // The window's browser data goes to Temp, not to a folder of its own in AppData that
            // would outlive the setup.
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Fogroll Setup")
                .inner_size(760.0, 480.0)
                .resizable(false)
                .maximizable(false)
                .decorations(false)
                .shadow(true)
                .center()
                .background_color(tauri::window::Color(7, 9, 10, 255))
                .data_directory(std::env::temp_dir().join("fogroll-setup-webview"))
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Fogroll Setup failed to start");
}
