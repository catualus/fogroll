//! The in-game overlay: a separate, transparent desktop window kept on top of the game.
//!
//! It must never take focus or a click from the game mid-match, so it's made click-through and
//! never activated: shown and raised with the Win32 "no activate" flags, not Tauri's own show(),
//! which would bring it to the foreground.

use crate::game::GameStatus;
use crate::text_size;
use serde::Deserialize;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewWindow};

pub const LABEL: &str = "overlay";

/// The overlay's size in logical pixels; the page is laid out for it.
const WIDTH: f64 = 360.0;
const HEIGHT: f64 = 176.0;
/// Gap to the screen's edge, in logical pixels.
const MARGIN: f64 = 24.0;

#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Corner {
    TopLeft,
    #[default]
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

/// Where the player wants the overlay; kept so it can follow the game to another screen.
#[derive(Clone, Copy, Debug)]
pub struct Placement {
    pub corner: Corner,
    pub scale: f64,
}

impl Default for Placement {
    fn default() -> Self {
        Placement { corner: Corner::default(), scale: 1.0 }
    }
}

/// A rectangle in physical pixels.
type Rect = (PhysicalPosition<i32>, PhysicalSize<u32>);

/// A screen, as far as placing the overlay on it goes.
#[derive(Clone, Copy, Debug)]
struct Screen {
    whole: Rect,
    /// Without the taskbar.
    work: Rect,
    dpi: f64,
}

impl From<&Monitor> for Screen {
    fn from(monitor: &Monitor) -> Self {
        let work = monitor.work_area();
        Screen {
            whole: (*monitor.position(), *monitor.size()),
            work: (work.position, work.size),
            dpi: monitor.scale_factor(),
        }
    }
}

/// Where the overlay goes and how big it is.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Spot {
    /// The corner of the screen it goes on, or of that screen less the taskbar.
    on: PhysicalPosition<i32>,
    at: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    /// How much of the screen's width it takes, for the preview in the main window.
    share: f64,
}

/// A corner of the screen the game is on, or of the main screen if that's unknown or gone. Over a
/// fullscreen game (borderless or exclusive) that's the whole screen, as the game covers the
/// taskbar; otherwise the screen less the taskbar. `text` is Windows' text size.
fn spot(
    screens: &[Screen],
    main: Option<Screen>,
    placement: Placement,
    text: f64,
    game: &GameStatus,
) -> Option<Spot> {
    let of_game = game
        .screen
        .and_then(|corner| screens.iter().find(|s| (s.whole.0.x, s.whole.0.y) == corner));
    let covers_taskbar = of_game.is_some() && game.fullscreen_mode != Some(2);
    let screen = of_game.copied().or(main)?;
    let (on, area) = if covers_taskbar { screen.whole } else { screen.work };

    let width = area.width as f64;
    let picked = placement.scale.clamp(0.75, 1.5) * screen.dpi;
    // Larger text makes the card bigger, but by itself never wider than half the screen: past
    // that, the page fits the card to the window (Overlay.svelte).
    let scale = (picked * text).min(width / 2.0 / WIDTH).max(picked);
    let (w, h) = (WIDTH * scale, HEIGHT * scale);
    let margin = MARGIN * screen.dpi;
    let (left, top) = (on.x as f64 + margin, on.y as f64 + margin);
    let right = on.x as f64 + width - w - margin;
    let bottom = on.y as f64 + area.height as f64 - h - margin;
    let (x, y) = match placement.corner {
        Corner::TopLeft => (left, top),
        Corner::TopRight => (right, top),
        Corner::BottomLeft => (left, bottom),
        Corner::BottomRight => (right, bottom),
    };
    Some(Spot {
        on,
        at: PhysicalPosition::new(x.round() as i32, y.round() as i32),
        size: PhysicalSize::new(w.round() as u32, h.round() as u32),
        share: w / width,
    })
}

/// Where the overlay was last put, and where its window really was right after.
static PUT: Mutex<Option<(Spot, Rect)>> = Mutex::new(None);

fn whereabouts(overlay: &WebviewWindow) -> tauri::Result<Rect> {
    Ok((overlay.outer_position()?, overlay.outer_size()?))
}

/// Sizes the overlay and puts it where the player wants it (see `spot`), and says how much of the
/// screen's width it takes. Run on the main thread, which owns the window, so each step is done
/// before the next.
pub fn place(
    app: &AppHandle,
    placement: Placement,
    game: &GameStatus,
) -> Result<Option<f64>, String> {
    put(app, placement, game, true).map_err(|e| e.to_string())
}

/// Puts the overlay back in place if it no longer is: the game went to another screen, or a
/// screen changed its resolution, scaling or taskbar, or went away (Windows then moves windows
/// by itself), or Windows' text size changed. On the main thread, as `place`.
pub fn follow(app: &AppHandle, placement: Placement, game: &GameStatus) {
    let _ = put(app, placement, game, false);
}

fn put(
    app: &AppHandle,
    placement: Placement,
    game: &GameStatus,
    always: bool,
) -> tauri::Result<Option<f64>> {
    let overlay = app.get_webview_window(LABEL).ok_or(tauri::Error::WindowNotFound)?;
    let screens: Vec<Screen> = overlay.available_monitors()?.iter().map(Screen::from).collect();
    let main = overlay.primary_monitor()?.as_ref().map(Screen::from);
    // No screen at all for a moment, as when the only one is switched off: it's put once one is back.
    let Some(spot) = spot(&screens, main, placement, text_size::get(), game) else {
        return Ok(None);
    };
    let in_place = *PUT.lock().unwrap() == Some((spot, whereabouts(&overlay)?));
    if in_place && !always {
        return Ok(Some(spot.share));
    }
    // Screens can have different scaling, and Windows rescales a window that crosses to one.
    // So: first onto the target screen, then the size in that screen's pixels, then the corner.
    overlay.set_position(spot.on)?;
    overlay.set_size(spot.size)?;
    overlay.set_position(spot.at)?;
    *PUT.lock().unwrap() = Some((spot, whereabouts(&overlay)?));
    Ok(Some(spot.share))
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

#[cfg(test)]
mod tests {
    use super::*;

    /// A screen with a 48-pixel taskbar (at 100% scaling) along the bottom.
    fn screen(x: i32, y: i32, width: u32, height: u32, dpi: f64) -> Screen {
        let corner = PhysicalPosition::new(x, y);
        let work = PhysicalSize::new(width, height - (48.0 * dpi) as u32);
        Screen { whole: (corner, PhysicalSize::new(width, height)), work: (corner, work), dpi }
    }

    fn game(screen: Option<(i32, i32)>, fullscreen_mode: Option<u8>) -> GameStatus {
        let (running, in_front, store, language) = (true, true, Some("steam"), None);
        GameStatus { running, store, fullscreen_mode, language, in_front, screen }
    }

    fn at(corner: Corner, scale: f64) -> Placement {
        Placement { corner, scale }
    }

    /// The overlay's left, top, right and bottom edges.
    fn edges(spot: Spot) -> (i32, i32, i32, i32) {
        let (x, y) = (spot.at.x, spot.at.y);
        (x, y, x + spot.size.width as i32, y + spot.size.height as i32)
    }

    #[test]
    fn follows_a_change_of_resolution_and_scaling() {
        let playing = game(Some((0, 0)), Some(1));
        let on = |s: Screen| spot(&[s], Some(s), at(Corner::TopRight, 1.0), 1.0, &playing).unwrap();
        assert_eq!(edges(on(screen(0, 0, 2560, 1440, 1.0))), (2176, 24, 2536, 200));
        // The same corner of a smaller screen, and of a scaled one.
        assert_eq!(edges(on(screen(0, 0, 1920, 1080, 1.0))), (1536, 24, 1896, 200));
        assert_eq!(edges(on(screen(0, 0, 3840, 2160, 1.5))), (3264, 36, 3804, 300));
    }

    #[test]
    fn grows_with_windows_text_size() {
        let playing = game(Some((0, 0)), Some(1));
        let on = |width, scale, text| {
            let s = screen(0, 0, width, 1080, 1.0);
            spot(&[s], Some(s), at(Corner::TopRight, scale), text, &playing).unwrap()
        };
        assert_eq!(edges(on(1920, 1.0, 1.5)), (1356, 24, 1896, 288));
        assert_eq!(on(1920, 1.0, 1.5).share, 0.28125);
        // By itself it stops at half the screen's width, but it's never smaller than was picked.
        assert_eq!(edges(on(1920, 1.5, 2.25)), (936, 24, 1896, 493));
        assert_eq!(on(1920, 1.5, 2.25).share, 0.5);
        assert_eq!(edges(on(900, 1.5, 2.25)), (336, 24, 876, 288));
        assert_eq!(on(900, 1.5, 2.25), on(900, 1.5, 1.0));
    }

    #[test]
    fn keeps_off_the_taskbar_unless_the_game_covers_it() {
        let s = screen(0, 0, 1920, 1080, 1.0);
        let bottom = |mode| {
            let playing = game(Some((0, 0)), mode);
            edges(spot(&[s], Some(s), at(Corner::BottomLeft, 1.0), 1.0, &playing).unwrap())
        };
        assert_eq!(bottom(Some(1)), (24, 880, 384, 1056));
        assert_eq!(bottom(None), (24, 880, 384, 1056));
        assert_eq!(bottom(Some(2)), (24, 832, 384, 1008));
    }

    #[test]
    fn goes_on_the_games_screen_or_the_main_one_when_thats_gone() {
        let (main, left) = (screen(0, 0, 1920, 1080, 1.0), screen(-2560, 100, 2560, 1440, 1.25));
        let placement = at(Corner::BottomRight, 2.0);
        let on = |screens: &[Screen], corner| {
            spot(screens, Some(main), placement, 1.0, &game(corner, Some(1)))
        };
        // The most it's scaled to is 1.5.
        let there = on(&[main, left], Some((-2560, 100))).unwrap();
        assert_eq!(there.on, PhysicalPosition::new(-2560, 100));
        assert_eq!(edges(there), (-705, 1180, -30, 1510));
        for elsewhere in [on(&[main], Some((-2560, 100))), on(&[main, left], None)] {
            assert_eq!(edges(elsewhere.unwrap()), (1356, 744, 1896, 1008));
        }
        assert_eq!(spot(&[], None, placement, 1.0, &game(None, None)), None);
    }
}
