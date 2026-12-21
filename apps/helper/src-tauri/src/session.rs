//! The watcher's capture of the game's window (capture.rs takes the hotkey's one picture). It
//! stays open while the watcher runs, and reads back only the few boxes the scoreboard check
//! needs (scoreboard.rs), about 50 KB a look at 1440p, never the whole frame; the left of the
//! game is read once, when the scoreboard is found.
//!
//! As capture.rs: Windows Graphics Capture hands over what it has already drawn of the window.
//! Nothing is sent to the game and its process is never opened. The device runs at a low GPU
//! priority, and the session asks Windows for at most two frames a second.

use crate::capture::{border_can_go, client_crop, d3d_device, runtime, window_edges};
use crate::scoreboard::{self, Layout, Rect, Regions};
use windows::core::{factory, Interface};
use windows::Foundation::TimeSpan;
use windows::Graphics::Capture::{
    Direct3D11CaptureFrame, Direct3D11CaptureFramePool, GraphicsCaptureItem,
    GraphicsCaptureSession,
};
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Graphics::SizeInt32;
use windows::Win32::Foundation::HWND;
use windows::Win32::Graphics::Direct3D11::{
    ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D, D3D11_BOX, D3D11_CPU_ACCESS_READ,
    D3D11_MAPPED_SUBRESOURCE, D3D11_MAP_READ, D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING,
};
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::System::WinRT::Direct3D11::{
    CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess,
};
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;

const FORMAT: DirectXPixelFormat = DirectXPixelFormat::B8G8R8A8UIntNormalized;

fn fail(what: &'static str) -> impl Fn(windows::core::Error) -> String {
    move |e| format!("{what}: {}", e.message())
}

/// One look at the newest frame.
pub struct Look {
    /// The end scoreboard's layout, and which survivors have a fate, when it shows.
    pub found: Option<(Layout, [bool; 4])>,
}

/// The left of the game's picture as the scoreboard showed, for the window to read the fates
/// from: RGBA, row by row. The game's picture starts at its top left corner and is `height` tall.
pub struct Strip {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

pub struct Session {
    hwnd: windows_sys::Win32::Foundation::HWND,
    device: ID3D11Device,
    context: ID3D11DeviceContext,
    d3d: IDirect3DDevice,
    pool: Direct3D11CaptureFramePool,
    session: GraphicsCaptureSession,
    size: SizeInt32,
    /// A texture the processor can read, reused while big enough: its width and height.
    staging: Option<(ID3D11Texture2D, u32, u32)>,
    /// The frame last looked at, and where the client area is in it, kept for `strip`.
    last: Option<(Direct3D11CaptureFrame, (u32, u32, u32, u32))>,
}

impl Session {
    /// Starts capturing `hwnd`. Refused where Windows would draw its yellow border round the
    /// game all the while (Windows 10).
    pub fn open(hwnd: windows_sys::Win32::Foundation::HWND) -> Result<Session, String> {
        // SAFETY: plain COM and Direct3D calls on objects made here; the window is only named,
        // by its handle, for Windows to capture.
        unsafe {
            runtime();
            if !border_can_go() {
                return Err("Windows would show a yellow border round the game.".into());
            }
            let (device, context) = d3d_device().map_err(fail("No Direct3D device"))?;
            let dxgi: IDXGIDevice = device.cast().map_err(fail("No DXGI device"))?;
            // The lowest priority the GPU gives a program: the game's work always comes first.
            let _ = dxgi.SetGPUThreadPriority(-7);
            let inspectable =
                CreateDirect3D11DeviceFromDXGIDevice(&dxgi).map_err(fail("No capture device"))?;
            let d3d: IDirect3DDevice = inspectable.cast().map_err(fail("No capture device"))?;
            let interop = factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()
                .map_err(fail("Windows Graphics Capture isn't available"))?;
            let item: GraphicsCaptureItem = interop
                .CreateForWindow(HWND(hwnd))
                .map_err(fail("Couldn't capture that window"))?;
            let size = item.Size().map_err(fail("Couldn't size the window"))?;
            let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(&d3d, FORMAT, 2, size)
                .map_err(fail("Couldn't start capturing"))?;
            let session =
                pool.CreateCaptureSession(&item).map_err(fail("Couldn't start capturing"))?;
            session.SetIsBorderRequired(false).map_err(fail("Couldn't hide the border"))?;
            let _ = session.SetIsCursorCaptureEnabled(false);
            // At most two frames a second, where Windows can say so (Windows 11 24H2); elsewhere
            // the frames between looks are never taken from the pool, so cost nothing to read.
            let _ = session.SetMinUpdateInterval(TimeSpan { Duration: 5_000_000 });
            session.StartCapture().map_err(fail("Couldn't start capturing"))?;
            Ok(Session { hwnd, device, context, d3d, pool, session, size, staging: None, last: None })
        }
    }

    pub fn window(&self) -> windows_sys::Win32::Foundation::HWND {
        self.hwnd
    }

    /// Looks for the end scoreboard on the newest frame; None when there's no new frame (the
    /// window hasn't changed, or has just changed size). An error ends the session's use: after
    /// the graphics driver restarts, nothing made on the old device works again.
    pub fn look(&mut self) -> Result<Option<Look>, String> {
        let mut newest = None;
        loop {
            match self.pool.TryGetNextFrame() {
                Ok(frame) => {
                    if let Some(older) = newest.replace(frame) {
                        let _ = older.Close();
                    }
                }
                // No frame waiting comes as an error that says "OK".
                Err(e) if e.code().is_ok() => break,
                Err(e) => return Err(fail("Windows stopped the capture")(e)),
            }
        }
        let Some(frame) = newest else {
            // SAFETY: asks this session's own device whether it still works.
            unsafe { self.device.GetDeviceRemovedReason() }
                .map_err(fail("The graphics driver restarted"))?;
            return Ok(None);
        };
        let content = frame.ContentSize().map_err(fail("No picture"))?;
        if content != self.size {
            let _ = frame.Close();
            self.size = content;
            self.pool
                .Recreate(&self.d3d, FORMAT, 2, content)
                .map_err(fail("Couldn't follow the window's new size"))?;
            return Ok(None);
        }
        let texture = texture_of(&frame)?;
        let (width, height) = frame_size(&texture, content);
        // Only the game's own picture: in windowed mode, not the title bar and borders.
        let client = match window_edges(self.hwnd) {
            Some((edges, client)) => client_crop(edges, client, width, height),
            None => (0, 0, width, height),
        };
        let mut failed = None;
        let found = scoreboard::find_in_parts(client.2, client.3, |regions, boxes| {
            if failed.is_some() {
                return;
            }
            let spans: Vec<_> = boxes.iter().filter_map(|&r| regions.span(r)).collect();
            match self.read(&texture, (client.0, client.1), &spans) {
                Ok(parts) => spans.into_iter().zip(parts).for_each(|(s, rgb)| regions.add(s, rgb)),
                Err(e) => failed = Some(e),
            }
        });
        if let Some((older, _)) = self.last.replace((frame, client)) {
            let _ = older.Close();
        }
        match failed {
            Some(e) => Err(e),
            None => Ok(Some(Look { found })),
        }
    }

    /// The left of the game's picture (KEEP of its height across) on the frame last looked at,
    /// laid out as `layout` says.
    pub fn strip(&mut self, layout: Layout) -> Result<Strip, String> {
        let (frame, client) = self.last.as_ref().ok_or("No frame to read")?;
        let (frame, client) = (frame.clone(), *client);
        let texture = texture_of(&frame)?;
        let tall = scoreboard::MEASURED * layout.k;
        let r = Rect { x: layout.x, y: layout.y, w: tall * scoreboard::KEEP, h: tall };
        let span @ (x0, y0, x1, y1) =
            Regions::new(client.2, client.3).span(r).ok_or("The game's picture is empty")?;
        let rgb = self.read(&texture, (client.0, client.1), &[span])?.remove(0);
        let rgba = rgb.as_chunks::<3>().0.iter().flat_map(|&[r, g, b]| [r, g, b, 255]).collect();
        Ok(Strip { width: x1 - x0, height: y1 - y0, rgba })
    }

    /// Reads back `spans` of `texture` (in the client area, which starts at `offset`), each as
    /// RGB rows: copied together into one texture the processor can read, then read at once.
    fn read(
        &mut self,
        texture: &ID3D11Texture2D,
        offset: (u32, u32),
        spans: &[(u32, u32, u32, u32)],
    ) -> Result<Vec<Vec<u8>>, String> {
        if spans.is_empty() {
            return Ok(Vec::new());
        }
        let wide = spans.iter().map(|s| s.2 - s.0).max().unwrap_or(0);
        let tall = spans.iter().map(|s| s.3 - s.1).sum();
        let staging = self.staging(wide, tall)?;
        let mut parts = Vec::with_capacity(spans.len());
        // SAFETY: copies between textures made on this device, then reads the staging one's
        // mapped rows, within the sizes it was made with, before unmapping it.
        unsafe {
            let mut top = 0;
            for &(x0, y0, x1, y1) in spans {
                let from = D3D11_BOX {
                    left: x0 + offset.0,
                    top: y0 + offset.1,
                    front: 0,
                    right: x1 + offset.0,
                    bottom: y1 + offset.1,
                    back: 1,
                };
                self.context.CopySubresourceRegion(&staging, 0, 0, top, 0, texture, 0, Some(&from));
                top += y1 - y0;
            }
            let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
            self.context
                .Map(&staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped))
                .map_err(fail("Couldn't read the picture"))?;
            let pitch = mapped.RowPitch as usize;
            let bytes = std::slice::from_raw_parts(mapped.pData as *const u8, pitch * tall as usize);
            let mut top = 0usize;
            for &(x0, y0, x1, y1) in spans {
                let (w, h) = ((x1 - x0) as usize, (y1 - y0) as usize);
                let mut rgb = Vec::with_capacity(w * h * 3);
                for row in bytes[top * pitch..].chunks(pitch).take(h) {
                    for [b, g, r, _] in row[..w * 4].as_chunks::<4>().0 {
                        rgb.extend_from_slice(&[*r, *g, *b]);
                    }
                }
                parts.push(rgb);
                top += h;
            }
            self.context.Unmap(&staging, 0);
        }
        Ok(parts)
    }

    /// A staging texture at least `width` × `height`, made again only to grow.
    fn staging(&mut self, width: u32, height: u32) -> Result<ID3D11Texture2D, String> {
        if let Some((texture, w, h)) = &self.staging {
            if *w >= width && *h >= height {
                return Ok(texture.clone());
            }
        }
        let (w, h) = match &self.staging {
            Some((_, w, h)) => ((*w).max(width), (*h).max(height)),
            None => (width, height),
        };
        let desc = D3D11_TEXTURE2D_DESC {
            Width: w,
            Height: h,
            MipLevels: 1,
            ArraySize: 1,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
            Usage: D3D11_USAGE_STAGING,
            BindFlags: 0,
            CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
            MiscFlags: 0,
        };
        let mut texture = None;
        // SAFETY: makes a texture on this device into the local.
        unsafe { self.device.CreateTexture2D(&desc, None, Some(&mut texture)) }
            .map_err(fail("Couldn't make room to read"))?;
        let texture = texture.ok_or("Couldn't make room to read")?;
        self.staging = Some((texture.clone(), w, h));
        Ok(texture)
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        if let Some((frame, _)) = self.last.take() {
            let _ = frame.Close();
        }
        let _ = self.session.Close();
        let _ = self.pool.Close();
    }
}

fn texture_of(frame: &Direct3D11CaptureFrame) -> Result<ID3D11Texture2D, String> {
    let surface = frame.Surface().map_err(fail("No picture"))?;
    let access: IDirect3DDxgiInterfaceAccess = surface.cast().map_err(fail("No picture"))?;
    // SAFETY: asks the frame's surface for its Direct3D texture.
    unsafe { access.GetInterface() }.map_err(fail("No picture"))
}

/// The frame's picture size: its content, within the texture (bigger just after a shrink).
fn frame_size(texture: &ID3D11Texture2D, content: SizeInt32) -> (u32, u32) {
    let mut desc = D3D11_TEXTURE2D_DESC::default();
    // SAFETY: fills in a plain struct.
    unsafe { texture.GetDesc(&mut desc) };
    ((content.Width.max(0) as u32).min(desc.Width), (content.Height.max(0) as u32).min(desc.Height))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scoreboard::tests::open;
    use crate::scoreboard::Image;
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::{
        BeginPaint, EndPaint, SetDIBitsToDevice, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
        DIB_RGB_COLORS, PAINTSTRUCT,
    };
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::HiDpi::{
        SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, PeekMessageW,
        RegisterClassW, SetLayeredWindowAttributes, SetWindowPos, ShowWindow, TranslateMessage,
        HWND_BOTTOM, LWA_ALPHA, MSG, PM_REMOVE, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
        SW_SHOWNOACTIVATE, WM_PAINT, WNDCLASSW, WS_EX_LAYERED, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT, WS_POPUP,
    };

    /// What the test window paints: width, height and blue-green-red-x pixels.
    static PAINTED: Mutex<Option<(u32, u32, Vec<u8>)>> = Mutex::new(None);

    unsafe extern "system" fn proc(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
        if msg != WM_PAINT {
            // SAFETY: the default handling, for a window this test made.
            return unsafe { DefWindowProcW(hwnd, msg, w, l) };
        }
        // SAFETY: paints this test's own window from the picture above, within its size.
        unsafe {
            let mut paint: PAINTSTRUCT = std::mem::zeroed();
            let dc = BeginPaint(hwnd, &mut paint);
            if let Some((width, height, bgrx)) = PAINTED.lock().unwrap().as_ref() {
                let mut info: BITMAPINFO = std::mem::zeroed();
                info.bmiHeader = BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: *width as i32,
                    biHeight: -(*height as i32),
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB,
                    ..std::mem::zeroed()
                };
                SetDIBitsToDevice(
                    dc, 0, 0, *width, *height, 0, 0, 0, *height,
                    bgrx.as_ptr().cast(), &info, DIB_RGB_COLORS,
                );
            }
            EndPaint(hwnd, &paint);
        }
        0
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

    /// A borderless window showing `image` pixel for pixel, as the game in full screen, that
    /// can't be seen (all but fully transparent, behind every other window), clicked, focused
    /// or found on the taskbar. Aware of display scaling, so Windows doesn't stretch it.
    fn show(image: &Image) -> HWND {
        let bgrx = image.rgba.as_chunks::<4>().0.iter().flat_map(|&[r, g, b, _]| [b, g, r, 0]);
        *PAINTED.lock().unwrap() = Some((image.width, image.height, bgrx.collect()));
        let name: Vec<u16> = "FogrollWatchTest\0".encode_utf16().collect();
        // SAFETY: makes and shows a window of this test's own; the caller destroys it.
        unsafe {
            SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            let instance = GetModuleHandleW(std::ptr::null());
            let class = WNDCLASSW {
                lpfnWndProc: Some(proc),
                hInstance: instance,
                lpszClassName: name.as_ptr(),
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
                image.width as i32,
                image.height as i32,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                instance,
                std::ptr::null(),
            );
            assert!(!hwnd.is_null(), "couldn't make the test window");
            SetLayeredWindowAttributes(hwnd, 0, 1, LWA_ALPHA);
            SetWindowPos(hwnd, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            hwnd
        }
    }

    type Seen = (Option<[bool; 4]>, Option<Strip>);

    /// Watches `hwnd` until a frame comes, answering its messages meanwhile, then destroys it.
    fn watch(hwnd: HWND) -> Seen {
        pump();
        let handle = hwnd as usize;
        let watching = std::thread::spawn(move || -> Result<Seen, String> {
            let mut session = Session::open(handle as _)?;
            let start = Instant::now();
            while start.elapsed() < Duration::from_secs(5) {
                if let Some(look) = session.look()? {
                    let strip = look.found.map(|(layout, _)| session.strip(layout)).transpose()?;
                    return Ok((look.found.map(|(_, rows)| rows), strip));
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Err("no frame came".into())
        });
        while !watching.is_finished() {
            pump();
            std::thread::sleep(Duration::from_millis(5));
        }
        // SAFETY: a window this test made.
        unsafe { DestroyWindow(hwnd) };
        watching.join().unwrap().expect("watching failed")
    }

    // Needs a desktop session (and Windows 11, for no border), so it runs only when asked:
    // `cargo test -- --ignored captures`.
    #[test]
    #[ignore]
    fn captures_a_drawn_scoreboard() {
        let three = [true, true, false, true];
        for (name, want) in [("four-fates.png", Some([true; 4])), ("three-fates.png", Some(three))] {
            let image = open(name);
            let (found, strip) = watch(show(&image));
            assert_eq!(found, want, "{name}");
            // The left of the picture, as drawn: 1060/1440 of its height across.
            let strip = strip.unwrap();
            assert_eq!((strip.width, strip.height), (530, 720), "{name}");
            for (x, y) in [(5, 5), (75, 90), (145, 198), (300, 400), (529, 719)] {
                let at = |w: u32| ((y * w + x) * 4) as usize;
                let (got, drawn) = (&strip.rgba[at(530)..][..3], &image.rgba[at(1280)..][..3]);
                assert_eq!(got, drawn, "{name} at {x}, {y}");
            }
        }
        let (found, strip) = watch(show(&open("no-fates.png")));
        assert!(found.is_none() && strip.is_none());
    }
}
