//! The in-game overlay: a separate, transparent desktop window kept on top of the game.
//!
//! It must never take focus or a click from the game mid-match, so it's made click-through and
//! never activated: shown and raised with the Win32 "no activate" flags, not Tauri's own show(),
//! which would bring it to the foreground.

use serde::Deserialize;
use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, WebviewWindow};

pub const LABEL: &str = "overlay";

/// The overlay's size in logical pixels; the page is laid out for it.
const WIDTH: f64 = 360.0;
const HEIGHT: f64 = 176.0;
/// Gap to the screen's edge, in logical pixels.
const MARGIN: f64 = 24.0;

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Corner {
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
}

fn window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window(LABEL)
        .ok_or_else(|| "The overlay window is missing.".to_string())
}

/// Click-through, no taskbar button, never activated.
pub fn prepare(app: &AppHandle) -> Result<(), String> {
    let overlay = window(app)?;
    overlay
        .set_ignore_cursor_events(true)
        .map_err(|e| e.to_string())?;
    #[cfg(windows)]
    win::make_inert(&overlay)?;
    Ok(())
}

/// Sizes the overlay for `scale` and puts it in a corner of the main screen's work area.
pub fn place(app: &AppHandle, corner: Corner, scale: f64) -> Result<(), String> {
    let overlay = window(app)?;
    let monitor = overlay
        .primary_monitor()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "No screen found.".to_string())?;
    let dpi = monitor.scale_factor();
    let scale = scale.clamp(0.75, 1.5);
    let size = LogicalSize::new(WIDTH * scale, HEIGHT * scale);
    overlay.set_size(size).map_err(|e| e.to_string())?;

    let area = monitor.work_area();
    let (w, h) = (size.width * dpi, size.height * dpi);
    let margin = MARGIN * dpi;
    let left = area.position.x as f64 + margin;
    let top = area.position.y as f64 + margin;
    let right = area.position.x as f64 + area.size.width as f64 - w - margin;
    let bottom = area.position.y as f64 + area.size.height as f64 - h - margin;
    let (x, y) = match corner {
        Corner::TopLeft => (left, top),
        Corner::TopRight => (right, top),
        Corner::BottomLeft => (left, bottom),
        Corner::BottomRight => (right, bottom),
    };
    overlay
        .set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32))
        .map_err(|e| e.to_string())
}

pub fn set_visible(app: &AppHandle, visible: bool) -> Result<(), String> {
    let overlay = window(app)?;
    #[cfg(windows)]
    return win::set_visible(&overlay, visible);
    #[cfg(not(windows))]
    return if visible { overlay.show() } else { overlay.hide() }.map_err(|e| e.to_string());
}

/// Puts the overlay back on top if it's showing. A game going fullscreen-borderless can end up
/// above other topmost windows, so this runs on every game check.
pub fn keep_on_top(app: &AppHandle) {
    #[cfg(windows)]
    if let Ok(overlay) = window(app) {
        win::raise_if_visible(&overlay);
    }
    #[cfg(not(windows))]
    let _ = app;
}

#[cfg(windows)]
mod win {
    use tauri::WebviewWindow;
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, IsWindowVisible, SetWindowLongPtrW, SetWindowPos, ShowWindow,
        GWL_EXSTYLE, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW,
        SW_HIDE, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
    };

    fn hwnd(window: &WebviewWindow) -> Result<HWND, String> {
        Ok(window.hwnd().map_err(|e| e.to_string())?.0 as HWND)
    }

    pub fn make_inert(window: &WebviewWindow) -> Result<(), String> {
        let hwnd = hwnd(window)?;
        // SAFETY: this app's own window; only its extended style bits change.
        unsafe {
            let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let inert = (WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT | WS_EX_LAYERED)
                as isize;
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style | inert);
        }
        Ok(())
    }

    fn raise(hwnd: HWND) {
        // SAFETY: this app's own window. No move, no resize, never activated.
        unsafe {
            SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
        }
    }

    pub fn set_visible(window: &WebviewWindow, visible: bool) -> Result<(), String> {
        let hwnd = hwnd(window)?;
        if visible {
            raise(hwnd);
        } else {
            // SAFETY: this app's own window.
            unsafe {
                ShowWindow(hwnd, SW_HIDE);
            }
        }
        Ok(())
    }

    pub fn raise_if_visible(window: &WebviewWindow) {
        if let Ok(hwnd) = hwnd(window) {
            // SAFETY: this app's own window.
            if unsafe { IsWindowVisible(hwnd) } != 0 {
                raise(hwnd);
            }
        }
    }
}
