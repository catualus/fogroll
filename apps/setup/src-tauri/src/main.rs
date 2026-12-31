// No console window behind the setup in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Fogroll Setup: a window of our own over the helper's installer. It carries the installer
//! inside it, writes it to a fresh folder in Temp, runs it silently (for this user only, no
//! administrator rights), and can start the helper afterwards. On a PC without WebView2, which
//! draws the window, the installer shows itself instead: it gets WebView2 first.

#[cfg(windows)]
#[path = "../../../helper/src-tauri/src/message.rs"]
mod message;
#[path = "../../../helper/src-tauri/src/text_size.rs"]
mod text_size;

use serde::Serialize;
use std::{
    fs, io,
    path::{Path, PathBuf},
    process::Command,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

/// The helper's installer, put here by build.rs. Empty in a build made without it.
static INSTALLER: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/installer.exe"));
/// The version that installer installs.
const VERSION: &str = env!("HELPER_VERSION");
/// Where the installer records the helper (for this user), as Windows' Installed apps reads it.
const KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Fogroll Helper";
/// The size the window's page is drawn for (see Setup.svelte).
const PAGE: (f64, f64) = (760.0, 480.0);

/// The window's size on a screen with this much room, less the taskbar: as much bigger as Windows'
/// text size makes the page, but never more than nine tenths of the screen. The page fits itself to
/// what it gets.
fn window_size(room: (f64, f64), text: f64) -> (f64, f64) {
    let scale = text.min(0.9 * room.0 / PAGE.0).min(0.9 * room.1 / PAGE.1);
    (PAGE.0 * scale, PAGE.1 * scale)
}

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

/// The helper's program, if it's really there: its entry outlives a folder deleted by hand.
fn helper() -> Option<PathBuf> {
    let dir = read("InstallLocation")?;
    let name = read("MainBinaryName").unwrap_or_else(|| "fogroll-helper.exe".into());
    let exe = Path::new(dir.trim_matches('"')).join(name);
    exe.is_file().then_some(exe)
}

/// The version a program carries in itself, like 0.2.1.
#[cfg(windows)]
fn file_version(exe: &Path) -> Option<String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW, VS_FIXEDFILEINFO,
    };
    let path: Vec<u16> = exe.as_os_str().encode_wide().chain([0]).collect();
    // SAFETY: the path is NUL-terminated and outlives the calls. The second writes at most `size`
    // bytes into a buffer that big, and what the third points at lies in that buffer. It's read
    // only when it's as long as what it's read as, and wherever it lies.
    unsafe {
        let size = GetFileVersionInfoSizeW(path.as_ptr(), std::ptr::null_mut());
        if size == 0 {
            return None;
        }
        let mut block = vec![0u8; size as usize];
        if GetFileVersionInfoW(path.as_ptr(), 0, size, block.as_mut_ptr().cast()) == 0 {
            return None;
        }
        let mut at = std::ptr::null_mut();
        let mut long = 0u32;
        let root = [u16::from(b'\\'), 0];
        let found = VerQueryValueW(block.as_ptr().cast(), root.as_ptr(), &mut at, &mut long);
        if found == 0 || at.is_null() || (long as usize) < size_of::<VS_FIXEDFILEINFO>() {
            return None;
        }
        let info = at.cast::<VS_FIXEDFILEINFO>().read_unaligned();
        let (high, low) = (info.dwFileVersionMS, info.dwFileVersionLS);
        Some(format!("{}.{}.{}", high >> 16, high & 0xffff, low >> 16))
    }
}

#[cfg(not(windows))]
fn file_version(_exe: &Path) -> Option<String> {
    None
}

/// The version of the helper that's there. Its entry says the new one even when the installer
/// couldn't replace the program, so the program itself is asked.
fn installed() -> Option<String> {
    let exe = helper()?;
    file_version(&exe).or_else(|| read("DisplayVersion"))
}

/// Whether something keeps a program from being replaced: most often that it's running.
fn held(exe: &Path) -> bool {
    exe.is_file() && fs::OpenOptions::new().write(true).open(exe).is_err()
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
        installed: installed(),
    }
}

/// Writes the installer to a new folder of its own in Temp, runs it and waits; gives its exit
/// code.
fn run_installer(args: &[&str]) -> Result<Option<i32>, String> {
    if INSTALLER.is_empty() {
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
            Command::new(&path)
                .args(args)
                .status()
                .map_err(|e| format!("The installer couldn't start: {e}"))
        });
    let _ = fs::remove_dir_all(&dir);
    Ok(result?.code())
}

/// What came of the installer: its exit code, the version that's there after it, and whether
/// something holds the program. Running silently, it leaves out a file it can't replace and still
/// ends with 0, so the code alone doesn't say that it's installed.
fn outcome(code: Option<i32>, there: Option<&str>, held: bool) -> Result<(), String> {
    match code {
        Some(0) if there == Some(VERSION) => Ok(()),
        Some(0) if there.is_some() => Err(format!(
            "Another program is using the helper's file, so {VERSION} couldn't take its place. \
             Try again in a moment."
        )),
        Some(0) => Err("The helper isn't there after installing it. A virus scanner may have \
                        removed it."
            .into()),
        // Stopped by the installer itself.
        Some(2) if held => Err("Fogroll Helper is open and couldn't be closed. Quit it from its \
                                icon by the clock, then try again."
            .into()),
        Some(2) => Err("The installer couldn't finish. The disk may be full, or a virus scanner \
                        may have stopped it."
            .into()),
        code => Err(format!(
            "The installer stopped (code {}).",
            code.map_or("none".into(), |c| c.to_string())
        )),
    }
}

/// Installs the helper with nothing of the installer's showing.
fn install_silently() -> Result<(), String> {
    if INSTALLER.is_empty() && cfg!(debug_assertions) {
        // A build without the installer, to work on the window: pretend.
        std::thread::sleep(Duration::from_millis(2600));
        return Ok(());
    }
    // Already installed: leave the shortcuts as the person has them.
    let update = helper().is_some();
    let code = run_installer(if update { &["/S", "/UPDATE"] } else { &["/S"] })?;
    let held = helper().is_some_and(|exe| held(&exe));
    outcome(code, installed().as_deref(), held)
}

/// While the installer runs, the window stays: closed, it would leave the installer going on with
/// nobody to say how it went, or to clear up after it.
static INSTALLING: AtomicBool = AtomicBool::new(false);

#[tauri::command]
async fn install() -> Result<(), String> {
    INSTALLING.store(true, Ordering::Relaxed);
    let done = tauri::async_runtime::spawn_blocking(install_silently).await;
    INSTALLING.store(false, Ordering::Relaxed);
    done.map_err(|e| e.to_string())?
}

/// Whether the setup was started with administrator rights.
#[cfg(windows)]
fn as_administrator() -> bool {
    // SAFETY: it takes nothing and only reads the program's own rights.
    unsafe { windows_sys::Win32::UI::Shell::IsUserAnAdmin() != 0 }
}

#[cfg(not(windows))]
fn as_administrator() -> bool {
    false
}

/// Starts the helper with the person's usual rights. What the setup starts has the setup's own, and
/// an update without administrator rights couldn't close a helper that has them. The desktop
/// (Explorer) runs without, and so does what it's asked to open.
fn start(exe: &Path) -> io::Result<()> {
    let mut command = if as_administrator() {
        let windows = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
        let mut desktop = Command::new(Path::new(&windows).join("explorer.exe"));
        desktop.arg(exe);
        desktop
    } else {
        Command::new(exe)
    };
    if let Some(dir) = exe.parent() {
        command.current_dir(dir);
    }
    command.spawn().map(drop)
}

/// Starts the installed helper and closes the setup.
#[tauri::command]
fn launch(window: WebviewWindow) -> Result<(), String> {
    let exe = helper().ok_or("Fogroll Helper isn't there any more. Install it again.")?;
    start(&exe).map_err(|e| format!("Couldn't start Fogroll Helper: {e}"))?;
    // Not by ending the program: with its window gone, the browser behind it lets go of its files.
    window.destroy().map_err(|e| e.to_string())
}

/// Where the window's browser keeps its data: in Temp, a folder for each run.
fn browser_data() -> PathBuf {
    std::env::temp_dir().join(format!("fogroll-setup-webview-{}", std::process::id()))
}

/// Deletes that data once the window is gone. The browser ends a moment after it, and holds its
/// files until then.
fn clear_browser_data(most: Duration) {
    // The folder setups up to 0.2.20 left behind.
    let _ = fs::remove_dir_all(std::env::temp_dir().join("fogroll-setup-webview"));
    let end = Instant::now() + most;
    let dir = browser_data();
    while dir.exists() && fs::remove_dir_all(&dir).is_err() && Instant::now() < end {
        std::thread::sleep(Duration::from_millis(100));
    }
}

fn main() {
    #[cfg(windows)]
    {
        const NAME: &str = "Fogroll Setup";
        message::tell_failed_start(NAME);
        // Not as an update, which leaves WebView2 out.
        if tauri::webview_version().is_err() {
            if let Err(why) = run_installer(&[]) {
                message::tell(NAME, &why);
            }
            return;
        }
    }
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![status, install, launch])
        .setup(|app| {
            let (width, height) = app.primary_monitor()?.map_or(PAGE, |screen| {
                let room = screen.work_area().size.to_logical::<f64>(screen.scale_factor());
                window_size((room.width, room.height), text_size::get())
            });
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Fogroll Setup")
                .inner_size(width, height)
                .resizable(false)
                .maximizable(false)
                .decorations(false)
                .shadow(true)
                .center()
                .background_color(tauri::window::Color(7, 9, 10, 255))
                .data_directory(browser_data())
                .build()?;
            #[cfg(windows)]
            message::started();
            Ok(())
        })
        .build(tauri::generate_context!())
        .unwrap_or_else(|e| panic!("{e}"))
        .run(|_, event| match event {
            // The page's own Close is off meanwhile, but Alt+F4 and the taskbar close it too.
            RunEvent::WindowEvent { event: WindowEvent::CloseRequested { api, .. }, .. }
                if INSTALLING.load(Ordering::Relaxed) =>
            {
                api.prevent_close();
            }
            RunEvent::Exit => clear_browser_data(Duration::from_secs(5)),
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grows_with_windows_text_size_as_far_as_the_screen_lets_it() {
        assert_eq!(window_size((1920.0, 1032.0), 1.0), PAGE);
        assert_eq!(window_size((2560.0, 1392.0), 1.5), (1140.0, 720.0));
        // Nine tenths of a screen too low for it, whatever the text size.
        let (width, height) = window_size((1280.0, 672.0), 2.25);
        assert_eq!((width.round(), height.round()), (958.0, 605.0));
        let (width, height) = window_size((853.0, 432.0), 1.0);
        assert_eq!((width.round(), height.round()), (616.0, 389.0));
    }

    #[test]
    fn says_installed_only_when_the_new_version_is_there() {
        assert_eq!(outcome(Some(0), Some(VERSION), false), Ok(()));
        // Already running again, started by the person meanwhile.
        assert_eq!(outcome(Some(0), Some(VERSION), true), Ok(()));
        let why = |code, there, held| outcome(code, there, held).unwrap_err();
        // The installer left the old program where it was, and said all was well.
        assert!(why(Some(0), Some("0.0.1"), false).contains("using the helper's file"));
        assert!(why(Some(0), None, false).contains("isn't there"));
    }

    #[test]
    fn blames_an_open_helper_only_when_it_is_open() {
        let why = |code, held| outcome(code, Some("0.0.1"), held).unwrap_err();
        assert!(why(Some(2), true).contains("is open"));
        assert!(!why(Some(2), false).contains("open"));
        assert_eq!(why(Some(5), false), "The installer stopped (code 5).");
        assert_eq!(why(None, false), "The installer stopped (code none).");
    }

    #[cfg(windows)]
    #[test]
    fn reads_the_version_in_a_program_and_sees_when_it_is_held() {
        let windows = PathBuf::from(std::env::var_os("SystemRoot").unwrap());
        // Which one depends on the Windows, and on what it tells a program of its own files.
        let version = file_version(&windows.join("explorer.exe")).unwrap();
        let parts: Vec<u32> = version.split('.').map(|part| part.parse().unwrap()).collect();
        assert!(parts.len() == 3 && parts[0] >= 6, "{version}");
        let running = std::env::current_exe().unwrap();
        assert!(held(&running));

        let dir = std::env::temp_dir().join(format!("fogroll-setup-test-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let file = dir.join("program.exe");
        assert!(!held(&file));
        fs::write(&file, "not a program").unwrap();
        assert!(!held(&file));
        assert_eq!(file_version(&file), None);
        fs::remove_dir_all(&dir).unwrap();
    }
}
