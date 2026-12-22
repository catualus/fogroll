//! Pictures of the game's window, for the scoreboard reader.
//!
//! The picture comes from Windows Graphics Capture, the way OBS, Discord and the Snipping Tool
//! take one: Windows hands over what it has already drawn of the window. Nothing is sent to the
//! game, its process is never opened, and only one frame is taken, when the player asks.
//!
//! What may ever be read from these pictures: the end scoreboard, after the match. Never timers,
//! generators, hooks or anything else that could help mid-match, and never another player's
//! position or the killer's power.

use crate::scoreboard::Strip;
use serde::Serialize;
use std::path::{Path, PathBuf};

/// A saved picture of the scoreboard.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    pub path: PathBuf,
    pub width: u32,
    pub height: u32,
}

/// One frame of a window: its size and RGB pixels, row by row, three bytes a pixel.
pub struct Frame {
    pub width: u32,
    pub height: u32,
    pub rgb: Vec<u8>,
}

impl Frame {
    /// Whether every pixel is black or nearly: what a window Windows can't capture gives.
    fn is_blank(&self) -> bool {
        self.rgb.iter().all(|&v| v < 8)
    }
}

/// Takes one frame of the game's window and saves it in `dir` as a PNG named for the time.
pub fn save_game_window(dir: &Path) -> Result<Saved, String> {
    let hwnd = window_of_game()?;
    let frame = grab(hwnd)?;
    if frame.is_blank() {
        return Err(if crate::game::fullscreen_mode() == Some(0) {
            "The picture came out black: Windows can't capture exclusive fullscreen. Set the game to borderless (Fullscreen Windowed) in its graphics settings.".into()
        } else {
            "The picture came out black. Is the game minimised?".into()
        });
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    // The name carries the milliseconds, and create_new never writes into a picture already
    // there: two presses close together make two pictures, never one garbled one.
    let path = dir.join(format!("scoreboard-{}.png", local_time()));
    write_png(&path, &frame)?;
    prune(dir, KEEP);
    Ok(Saved { path, width: frame.width, height: frame.height })
}

/// How many pictures are kept: only the newest is read, and each is a few megabytes.
const KEEP: usize = 30;

/// How many of the watcher's pictures are kept, when the player asks for them.
const KEEP_SEEN: usize = 10;

/// Saves the left of a scoreboard the watcher saw (laid out at scale `k`) into `dir`, every
/// player's name blacked out first, keeping the newest few. Only when the player turns on
/// keeping them; otherwise the watcher's pictures are never written anywhere.
pub fn keep_seen(dir: &Path, mut strip: Strip, k: f64) -> Result<(), String> {
    crate::scoreboard::hide_names(&mut strip, k);
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("scoreboard-{}.png", local_time()));
    write_png(&path, &whole(&strip))?;
    prune(dir, KEEP_SEEN);
    Ok(())
}

/// `strip` as a picture as wide as the game's, black where it wasn't read, so the scoreboard is
/// laid out in it as in any other.
fn whole(Strip { width, height, across, rgba }: &Strip) -> Frame {
    let across = *across.max(width);
    let mut rgb = Vec::with_capacity(across as usize * *height as usize * 3);
    for row in rgba.chunks_exact(*width as usize * 4) {
        rgb.extend(row.as_chunks::<4>().0.iter().flat_map(|&[r, g, b, _]| [r, g, b]));
        rgb.resize(rgb.len() + (across - width) as usize * 3, 0);
    }
    Frame { width: across, height: *height, rgb }
}

/// Deletes all but the newest `keep` saved scoreboards in `dir`.
fn prune(dir: &Path, keep: usize) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let mut names: Vec<String> = entries
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter(|name| crate::is_scoreboard_name(name))
        .collect();
    // The names carry the date and time, so they sort oldest first.
    names.sort();
    let extra = names.len().saturating_sub(keep);
    for name in &names[..extra] {
        let _ = std::fs::remove_file(dir.join(name));
    }
}

#[cfg(windows)]
fn window_of_game() -> Result<windows_sys::Win32::Foundation::HWND, String> {
    crate::game::window().ok_or_else(|| "Dead by Daylight isn't open, or it's minimised.".into())
}

#[cfg(not(windows))]
fn window_of_game() -> Result<(), String> {
    Err("Saving the scoreboard needs Windows.".into())
}

fn write_png(path: &Path, frame: &Frame) -> Result<(), String> {
    let file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|e| e.to_string())?;
    let mut encoder = png::Encoder::new(std::io::BufWriter::new(file), frame.width, frame.height);
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_depth(png::BitDepth::Eight);
    // Saved while the game runs: a quick save matters more than a smaller file.
    encoder.set_compression(png::Compression::Fast);
    let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
    writer.write_image_data(&frame.rgb).map_err(|e| e.to_string())?;
    writer.finish().map_err(|e| e.to_string())
}

/// The local date and time as 2026-12-21-031522-047 (to the millisecond), for a file name that
/// sorts by time.
#[cfg(windows)]
pub(crate) fn local_time() -> String {
    use windows_sys::Win32::System::SystemInformation::GetLocalTime;
    // SAFETY: fills in a plain struct.
    let t = unsafe {
        let mut t = std::mem::zeroed();
        GetLocalTime(&mut t);
        t
    };
    format!(
        "{:04}-{:02}-{:02}-{:02}{:02}{:02}-{:03}",
        t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond, t.wMilliseconds
    )
}

#[cfg(not(windows))]
pub(crate) fn local_time() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    secs.to_string()
}

#[cfg(not(windows))]
pub fn grab(_hwnd: ()) -> Result<Frame, String> {
    Err("Saving the scoreboard needs Windows.".into())
}

/// A rectangle in screen pixels, edges as Windows gives them (right and bottom just outside).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Edges {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

/// The part of a captured frame (`width` × `height`, showing the window's `frame` on screen) that
/// is the window's `client` area, the game's own picture: a window in windowed mode is captured
/// with its title bar and borders. As x, y, width and height in the frame; the whole frame when
/// the client area doesn't fit inside it, as a window being moved or resized can give.
pub fn client_crop(frame: Edges, client: Edges, width: u32, height: u32) -> (u32, u32, u32, u32) {
    let whole = (0, 0, width, height);
    let x = client.left - frame.left;
    let y = client.top - frame.top;
    let w = client.right - client.left;
    let h = client.bottom - client.top;
    if x < 0 || y < 0 || w <= 0 || h <= 0 {
        return whole;
    }
    let (x, y, w, h) = (x as u32, y as u32, w as u32, h as u32);
    if x + w > width || y + h > height {
        return whole;
    }
    (x, y, w, h)
}

/// Where the window is drawn on screen (without its invisible resize margin, as the capture
/// shows it) and where its client area is, both in real pixels.
#[cfg(windows)]
pub(crate) fn window_edges(
    hwnd: windows_sys::Win32::Foundation::HWND,
) -> Option<(Edges, Edges)> {
    use windows_sys::Win32::Foundation::{POINT, RECT};
    use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows_sys::Win32::Graphics::Gdi::ClientToScreen;
    use windows_sys::Win32::UI::HiDpi::{
        SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::GetClientRect;

    // SAFETY: reads two rectangles of a window by its handle into locals. The thread is made
    // aware of display scaling for the moment, so both are in real pixels as the capture is.
    unsafe {
        let before = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let mut frame: RECT = std::mem::zeroed();
        let framed = DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS as u32,
            (&mut frame as *mut RECT).cast(),
            std::mem::size_of::<RECT>() as u32,
        ) == 0;
        let mut client: RECT = std::mem::zeroed();
        let mut origin = POINT { x: 0, y: 0 };
        let found = GetClientRect(hwnd, &mut client) != 0 && ClientToScreen(hwnd, &mut origin) != 0;
        if !before.is_null() {
            SetThreadDpiAwarenessContext(before);
        }
        if !framed || !found {
            return None;
        }
        let edges = |r: RECT| Edges { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        let client = Edges {
            left: origin.x,
            top: origin.y,
            right: origin.x + client.right,
            bottom: origin.y + client.bottom,
        };
        Some((edges(frame), client))
    }
}

/// One frame of a window, through Windows Graphics Capture. Waits up to two seconds for it.
#[cfg(windows)]
pub fn grab(hwnd: windows_sys::Win32::Foundation::HWND) -> Result<Frame, String> {
    use std::time::{Duration, Instant};
    use windows::core::{factory, Interface};
    use windows::Graphics::Capture::{Direct3D11CaptureFramePool, GraphicsCaptureItem};
    use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
    use windows::Graphics::DirectX::DirectXPixelFormat;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Direct3D11::{
        ID3D11Texture2D, D3D11_CPU_ACCESS_READ, D3D11_MAPPED_SUBRESOURCE, D3D11_MAP_READ,
        D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING,
    };
    use windows::Win32::Graphics::Dxgi::IDXGIDevice;
    use windows::Win32::System::WinRT::Direct3D11::{
        CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess,
    };
    use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;

    /// What went wrong, for the player, with Windows' own words after it.
    fn fail(what: &'static str) -> impl Fn(windows::core::Error) -> String {
        move |e| format!("{what}: {}", e.message())
    }

    // SAFETY: plain COM and Direct3D calls on objects made here; the window is only named, by
    // its handle, for Windows to capture. Every object is released when it goes out of scope.
    unsafe {
        runtime();
        let (device, context) = d3d_device().map_err(fail("No Direct3D device"))?;
        let dxgi: IDXGIDevice = device.cast().map_err(fail("No DXGI device"))?;
        let inspectable =
            CreateDirect3D11DeviceFromDXGIDevice(&dxgi).map_err(fail("No capture device"))?;
        let d3d: IDirect3DDevice = inspectable.cast().map_err(fail("No capture device"))?;

        let interop = factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()
            .map_err(fail("Windows Graphics Capture isn't available"))?;
        let item: GraphicsCaptureItem = interop
            .CreateForWindow(HWND(hwnd))
            .map_err(fail("Couldn't capture that window"))?;
        let size = item.Size().map_err(fail("Couldn't size the window"))?;
        let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &d3d,
            DirectXPixelFormat::B8G8R8A8UIntNormalized,
            1,
            size,
        )
        .map_err(fail("Couldn't start capturing"))?;
        let session = pool.CreateCaptureSession(&item).map_err(fail("Couldn't start capturing"))?;

        if border_can_go() {
            let _ = session.SetIsBorderRequired(false);
        }
        let _ = session.SetIsCursorCaptureEnabled(false);
        session.StartCapture().map_err(fail("Couldn't start capturing"))?;

        let started = Instant::now();
        let frame = loop {
            if let Ok(frame) = pool.TryGetNextFrame() {
                break Some(frame);
            }
            if started.elapsed() > Duration::from_secs(2) {
                break None;
            }
            std::thread::sleep(Duration::from_millis(10));
        };
        let _ = session.Close();
        let _ = pool.Close();
        let frame = frame.ok_or("Windows sent no picture of the window. Try again.")?;

        let surface = frame.Surface().map_err(fail("No picture"))?;
        let access: IDirect3DDxgiInterfaceAccess = surface.cast().map_err(fail("No picture"))?;
        let texture: ID3D11Texture2D = access.GetInterface().map_err(fail("No picture"))?;
        let mut desc = D3D11_TEXTURE2D_DESC::default();
        texture.GetDesc(&mut desc);
        // The frame can be bigger than the window when the window has just shrunk.
        let content = frame.ContentSize().map_err(fail("No picture"))?;
        let width = (content.Width.max(0) as u32).min(desc.Width);
        let height = (content.Height.max(0) as u32).min(desc.Height);
        if width == 0 || height == 0 {
            return Err("The window has no size. Is the game minimised?".into());
        }
        let _ = frame.Close();
        // Only the game's own picture: in windowed mode, not the title bar and borders.
        let (left, top, width, height) = match window_edges(hwnd) {
            Some((frame, client)) => client_crop(frame, client, width, height),
            None => (0, 0, width, height),
        };

        // Copied to a texture the processor can read, then out row by row.
        desc.Usage = D3D11_USAGE_STAGING;
        desc.BindFlags = 0;
        desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ.0 as u32;
        desc.MiscFlags = 0;
        let mut staging = None;
        device
            .CreateTexture2D(&desc, None, Some(&mut staging))
            .map_err(fail("Couldn't copy the picture"))?;
        let staging = staging.ok_or("Couldn't copy the picture")?;
        context.CopyResource(&staging, &texture);
        let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
        context
            .Map(&staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped))
            .map_err(fail("Couldn't read the picture"))?;
        let pitch = mapped.RowPitch as usize;
        let rows = (top + height) as usize;
        let bytes = std::slice::from_raw_parts(mapped.pData as *const u8, pitch * rows);
        let mut rgb = Vec::with_capacity(width as usize * height as usize * 3);
        let (from, to) = (left as usize * 4, (left + width) as usize * 4);
        for row in bytes.chunks_exact(pitch).skip(top as usize).take(height as usize) {
            for [b, g, r, _] in row[from..to].as_chunks::<4>().0 {
                rgb.extend_from_slice(&[*r, *g, *b]);
            }
        }
        context.Unmap(&staging, 0);
        Ok(Frame { width, height, rgb })
    }
}

/// What capturing can do on this PC, for the settings to explain.
#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    /// False where Windows draws a yellow border around the game for the moment a picture is
    /// taken (Windows 10: only Windows 11 lets a program turn it off).
    pub borderless: bool,
}

pub fn capabilities() -> Capabilities {
    Capabilities { borderless: border_can_go() }
}

/// Sets up the Windows Runtime on this thread, before any capture call, and keeps it up for the
/// whole helper. Without that, once the last thread using it ends, Windows takes it down and
/// unloads the capture's libraries while their own work is still queued, which crashes.
#[cfg(windows)]
pub(crate) fn runtime() {
    use std::sync::Once;
    use windows::Win32::System::Com::CoIncrementMTAUsage;
    use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};
    static KEPT: Once = Once::new();
    // SAFETY: plain calls with no pointers; the usage is never given back, on purpose.
    KEPT.call_once(|| {
        let _ = unsafe { CoIncrementMTAUsage() };
    });
    // Already set up on this thread is fine.
    let _ = unsafe { RoInitialize(RO_INIT_MULTITHREADED) };
}

/// Whether Windows lets the helper capture without the yellow border. Windows 11 allows it once
/// asked, with no prompt; Windows 10 hasn't the call at all. Asked once: the answer holds while
/// the helper runs.
#[cfg(windows)]
pub(crate) fn border_can_go() -> bool {
    use std::sync::OnceLock;
    use windows::Graphics::Capture::{GraphicsCaptureAccess, GraphicsCaptureAccessKind};
    use windows::Security::Authorization::AppCapabilityAccess::AppCapabilityAccessStatus;
    static ANSWER: OnceLock<bool> = OnceLock::new();
    *ANSWER.get_or_init(|| {
        runtime();
        let kind = GraphicsCaptureAccessKind::Borderless;
        let asked = GraphicsCaptureAccess::RequestAccessAsync(kind).and_then(|op| op.join());
        matches!(asked, Ok(AppCapabilityAccessStatus::Allowed))
    })
}

#[cfg(not(windows))]
pub(crate) fn border_can_go() -> bool {
    false
}

/// A Direct3D 11 device: the graphics card's, or Windows' own software one if there's none.
#[cfg(windows)]
pub(crate) unsafe fn d3d_device() -> windows::core::Result<(
    windows::Win32::Graphics::Direct3D11::ID3D11Device,
    windows::Win32::Graphics::Direct3D11::ID3D11DeviceContext,
)> {
    use windows::Win32::Foundation::HMODULE;
    use windows::Win32::Graphics::Direct3D::{D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP};
    use windows::Win32::Graphics::Direct3D11::{
        D3D11CreateDevice, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_SDK_VERSION,
    };

    let mut last = None;
    for driver in [D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP] {
        let mut device = None;
        let mut context = None;
        // SAFETY: the out-pointers are the locals above.
        let made = unsafe {
            D3D11CreateDevice(
                None,
                driver,
                HMODULE::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                Some(&mut context),
            )
        };
        match (made, device, context) {
            (Ok(()), Some(device), Some(context)) => return Ok((device, context)),
            (Err(e), _, _) => last = Some(e),
            _ => {}
        }
    }
    Err(last.unwrap_or_else(windows::core::Error::empty))
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::CreateSolidBrush;
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, PeekMessageW,
        RegisterClassW, SetLayeredWindowAttributes, SetWindowPos, ShowWindow, TranslateMessage,
        HWND_BOTTOM, LWA_ALPHA, MSG, PM_REMOVE, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
        SW_SHOWNOACTIVATE, WNDCLASSW, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        WS_EX_TRANSPARENT, WS_OVERLAPPEDWINDOW, WS_POPUP,
    };

    unsafe extern "system" fn proc(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
        // SAFETY: the default handling, for a window this test made.
        unsafe { DefWindowProcW(hwnd, msg, w, l) }
    }

    fn pump() {
        // SAFETY: handles this thread's own window messages.
        unsafe {
            let mut msg: MSG = std::mem::zeroed();
            while PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
    }

    const GREEN: [u8; 3] = [10, 200, 48];

    /// A plain green window of `style`, 320 × 200 outside, that can't be seen (all but fully
    /// transparent, and behind every other window), clicked, focused or found on the taskbar.
    /// Windows doesn't draw a window off every screen, so it sits on one.
    fn test_window(style: u32) -> HWND {
        let name: Vec<u16> = "FogrollCaptureTest\0".encode_utf16().collect();
        // SAFETY: makes and shows a window of this test's own; the caller destroys it. A second
        // test registering the class again is refused, and the first registration serves.
        unsafe {
            let instance = GetModuleHandleW(std::ptr::null());
            let class = WNDCLASSW {
                lpfnWndProc: Some(proc),
                hInstance: instance,
                lpszClassName: name.as_ptr(),
                hbrBackground: CreateSolidBrush(0x00_30_C8_0A), // BGR: rgb(10, 200, 48)
                ..std::mem::zeroed()
            };
            RegisterClassW(&class);
            let hwnd = CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED | WS_EX_TRANSPARENT,
                name.as_ptr(),
                name.as_ptr(),
                style,
                0,
                0,
                320,
                200,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                instance,
                std::ptr::null(),
            );
            assert!(!hwnd.is_null(), "couldn't make the test window");
            // 1 of 255: drawn, so it can be captured, but not to be seen.
            SetLayeredWindowAttributes(hwnd, 0, 1, LWA_ALPHA);
            SetWindowPos(
                hwnd,
                HWND_BOTTOM,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
            ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            hwnd
        }
    }

    /// Captures `hwnd`, answering its messages meanwhile, then destroys it.
    fn capture(hwnd: HWND) -> Frame {
        pump();
        let handle = hwnd as usize;
        let grabbing = std::thread::spawn(move || grab(handle as HWND));
        while !grabbing.is_finished() {
            pump();
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        let frame = grabbing.join().unwrap();
        // SAFETY: a window this test made.
        unsafe { DestroyWindow(hwnd) };
        frame.expect("the capture failed")
    }

    fn pixel(frame: &Frame, x: u32, y: u32) -> &[u8] {
        let at = ((y * frame.width + x) * 3) as usize;
        &frame.rgb[at..at + 3]
    }

    // These need a desktop session, so they run only when asked:
    // `cargo test -- --ignored captures`.

    #[test]
    #[ignore]
    fn captures_a_window() {
        let frame = capture(test_window(WS_POPUP));
        // In real pixels: a test isn't told about display scaling, so 320 × 200 may come out
        // larger, but always that shape.
        assert!(frame.width >= 320, "{} wide", frame.width);
        assert_eq!(frame.width * 200, frame.height * 320, "{}×{}", frame.width, frame.height);
        assert_eq!(pixel(&frame, frame.width / 2, frame.height / 2), GREEN);
        assert!(!frame.is_blank());

        let dir = std::env::temp_dir().join("fogroll-capture-test");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("frame.png");
        write_png(&path, &frame).unwrap();
        assert!(std::fs::metadata(&path).unwrap().len() > 0);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// A window with a title bar and borders, as the game in windowed mode: only its client area,
    /// all green to the corners, is kept. Checked 2 pixels in: Windows stretches this test's
    /// window for display scaling (the game it doesn't), which blends the outermost pixels.
    #[test]
    #[ignore]
    fn captures_only_the_client_area() {
        let frame = capture(test_window(WS_OVERLAPPEDWINDOW));
        let (right, bottom) = (frame.width - 3, frame.height - 3);
        for (x, y) in [(2, 2), (right, 2), (2, bottom), (right, bottom)] {
            assert_eq!(pixel(&frame, x, y), GREEN, "at {x}, {y} of {}×{}", frame.width, frame.height);
        }
    }
}

#[cfg(test)]
mod crop_tests {
    use super::{client_crop, whole, Edges, Strip};

    #[test]
    fn keeps_a_strip_as_wide_as_the_game_was() {
        let rgba = vec![1, 2, 3, 255, 4, 5, 6, 255];
        let frame = whole(&Strip { width: 1, height: 2, across: 3, rgba });
        assert_eq!((frame.width, frame.height), (3, 2));
        assert_eq!(frame.rgb, [1, 2, 3, 0, 0, 0, 0, 0, 0, 4, 5, 6, 0, 0, 0, 0, 0, 0]);
    }

    fn edges(left: i32, top: i32, right: i32, bottom: i32) -> Edges {
        Edges { left, top, right, bottom }
    }

    #[test]
    fn keeps_a_borderless_window_whole() {
        let screen = edges(0, 0, 2560, 1440);
        assert_eq!(client_crop(screen, screen, 2560, 1440), (0, 0, 2560, 1440));
    }

    #[test]
    fn cuts_off_the_title_bar_and_borders() {
        // A 1920 × 1080 game in a window at 100, 50: a 1-pixel border, a 31-pixel title bar.
        let frame = edges(100, 50, 2022, 1162);
        let client = edges(101, 81, 2021, 1161);
        assert_eq!(client_crop(frame, client, 1922, 1112), (1, 31, 1920, 1080));
    }

    #[test]
    fn keeps_the_whole_frame_when_the_client_area_doesnt_fit() {
        let frame = edges(0, 0, 800, 600);
        // Moved between the two reads, or not inside at all.
        assert_eq!(client_crop(frame, edges(10, 40, 810, 640), 800, 600), (0, 0, 800, 600));
        assert_eq!(client_crop(frame, edges(-5, 0, 795, 600), 800, 600), (0, 0, 800, 600));
        // A minimised window's empty client area.
        assert_eq!(client_crop(frame, edges(30, 30, 30, 30), 800, 600), (0, 0, 800, 600));
    }
}
