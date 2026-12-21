//! Pictures of the game's window, for the scoreboard reader (PLAN.md §8.8).
//!
//! The picture comes from Windows Graphics Capture, the way OBS, Discord and the Snipping Tool
//! take one: Windows hands over what it has already drawn of the window. Nothing is sent to the
//! game, its process is never opened, and only one frame is taken, when the player asks.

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

/// One frame of a window, through Windows Graphics Capture. Waits up to two seconds for it.
#[cfg(windows)]
pub fn grab(hwnd: windows_sys::Win32::Foundation::HWND) -> Result<Frame, String> {
    use std::time::{Duration, Instant};
    use windows::core::{factory, Interface};
    use windows::Graphics::Capture::{
        Direct3D11CaptureFramePool, GraphicsCaptureAccess, GraphicsCaptureItem,
    };
    use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
    use windows::Graphics::DirectX::DirectXPixelFormat;
    use windows::Security::Authorization::AppCapabilityAccess::AppCapabilityAccessStatus;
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
    use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};

    /// What went wrong, for the player, with Windows' own words after it.
    fn fail(what: &'static str) -> impl Fn(windows::core::Error) -> String {
        move |e| format!("{what}: {}", e.message())
    }

    // SAFETY: plain COM and Direct3D calls on objects made here; the window is only named, by
    // its handle, for Windows to capture. Every object is released when it goes out of scope.
    unsafe {
        // Already set up on this thread is fine too.
        let _ = RoInitialize(RO_INIT_MULTITHREADED);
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

        // Windows 11 lets a program capture without the yellow border, once it asks; Windows 10
        // can't, and keeps the border for the moment the capture takes.
        let borderless = GraphicsCaptureAccess::RequestAccessAsync(
            windows::Graphics::Capture::GraphicsCaptureAccessKind::Borderless,
        )
        .and_then(|op| op.join());
        if matches!(borderless, Ok(AppCapabilityAccessStatus::Allowed)) {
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
        let bytes = std::slice::from_raw_parts(mapped.pData as *const u8, pitch * height as usize);
        let mut rgb = Vec::with_capacity(width as usize * height as usize * 3);
        for row in bytes.chunks_exact(pitch).take(height as usize) {
            for [b, g, r, _] in row[..width as usize * 4].as_chunks::<4>().0 {
                rgb.extend_from_slice(&[*r, *g, *b]);
            }
        }
        context.Unmap(&staging, 0);
        Ok(Frame { width, height, rgb })
    }
}

/// A Direct3D 11 device: the graphics card's, or Windows' own software one if there's none.
#[cfg(windows)]
unsafe fn d3d_device() -> windows::core::Result<(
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
        WS_EX_TRANSPARENT, WS_POPUP,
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

    /// Captures a window this test makes: a plain green one that can't be seen (all but fully
    /// transparent, and behind every other window), clicked, focused or found on the taskbar.
    /// Windows doesn't draw a window off every screen, so it sits on one. Needs a desktop
    /// session, so it runs only when asked: `cargo test -- --ignored capture`.
    #[test]
    #[ignore]
    fn captures_a_window() {
        let name: Vec<u16> = "FogrollCaptureTest\0".encode_utf16().collect();
        // SAFETY: makes, shows and later destroys a window of this test's own.
        let hwnd = unsafe {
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
                WS_POPUP,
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
        };
        pump();
        let handle = hwnd as usize;
        let grabbing = std::thread::spawn(move || grab(handle as HWND));
        while !grabbing.is_finished() {
            pump();
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        let frame = grabbing.join().unwrap().expect("the capture failed");
        // SAFETY: the window made above.
        unsafe { DestroyWindow(hwnd) };

        // In real pixels: a test isn't told about display scaling, so 320 × 200 may come out
        // larger, but always that shape.
        assert!(frame.width >= 320, "{} wide", frame.width);
        assert_eq!(frame.width * 200, frame.height * 320, "{}×{}", frame.width, frame.height);
        let middle = ((frame.height / 2 * frame.width + frame.width / 2) * 3) as usize;
        assert_eq!(&frame.rgb[middle..middle + 3], &[10, 200, 48]);
        assert!(!frame.is_blank());

        let dir = std::env::temp_dir().join("fogroll-capture-test");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("frame.png");
        write_png(&path, &frame).unwrap();
        assert!(std::fs::metadata(&path).unwrap().len() > 0);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
