//! Watches for the end scoreboard, when the player turns it on (off by default), so the helper
//! can offer the match's result without a key press. It runs only while the game is open and not
//! minimised, looks about once every 0.7 s on a background thread (session.rs reads back a few
//! small boxes, never the whole frame), and stops when the site pauses captures
//! (apps/web/helper-flags.json, through the window).
//!
//! It never enters a result: it tells the window, which offers it to the player. The picture is
//! kept in memory only, for the window to read the fates from, and never saved.

use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};

/// How long apart two looks must find the same scoreboard before it's offered: a frame passing
/// through on the way to another screen isn't.
const STEADY: Duration = Duration::from_millis(500);
/// How long the scoreboard must be gone before another one is offered.
const GONE: Duration = Duration::from_secs(10);
/// How often to look while the game is open.
const EVERY: Duration = Duration::from_millis(700);

/// What a look at the game finds, and what to do about it.
#[derive(Debug, PartialEq)]
pub enum Act {
    Nothing,
    /// Offer this scoreboard, `[bool; 4]` saying which survivors have a fate.
    Offer([bool; 4]),
}

/// Where the watcher is: looking, a scoreboard just seen, or one offered.
#[derive(Debug, Default, PartialEq)]
enum State {
    #[default]
    Idle,
    Seen { rows: [bool; 4], at: Instant },
    Offered { rows: [bool; 4], gone: Option<Instant> },
}

/// The watcher's states, apart from the capture, so they can be tested.
#[derive(Debug, Default)]
pub struct Steps {
    state: State,
}

impl Steps {
    /// After a look at `now`: `found` is which survivors have a fate when the scoreboard shows.
    pub fn after(&mut self, now: Instant, found: Option<[bool; 4]>) -> Act {
        match (&self.state, found) {
            (State::Idle, Some(rows)) => {
                self.state = State::Seen { rows, at: now };
                Act::Nothing
            }
            (State::Seen { rows: was, at }, Some(rows)) => {
                if *was != rows {
                    self.state = State::Seen { rows, at: now };
                    Act::Nothing
                } else if now.duration_since(*at) >= STEADY {
                    self.state = State::Offered { rows, gone: None };
                    Act::Offer(rows)
                } else {
                    Act::Nothing
                }
            }
            (State::Seen { .. }, None) => {
                self.state = State::Idle;
                Act::Nothing
            }
            // More fates than offered: a board still filling in (a survivor's fate shown late).
            // Offered again; a board losing fates is a tooltip or a passing frame, and isn't.
            (State::Offered { rows: was, .. }, Some(rows)) => {
                let more = rows != *was && (0..4).all(|i| rows[i] || !was[i]);
                self.state = State::Offered { rows: if more { rows } else { *was }, gone: None };
                if more {
                    Act::Offer(rows)
                } else {
                    Act::Nothing
                }
            }
            (State::Offered { rows, gone }, None) => {
                let gone = gone.unwrap_or(now);
                self.state = if now.duration_since(gone) >= GONE {
                    State::Idle
                } else {
                    State::Offered { rows: *rows, gone: Some(gone) }
                };
                Act::Nothing
            }
            (State::Idle, None) => Act::Nothing,
        }
    }

    /// Back to looking, as when the game closes.
    pub fn reset(&mut self) {
        self.state = State::Idle;
    }
}

/// What the window is told when the scoreboard shows: the picture waits, by `id`, for it to ask.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Seen {
    pub id: u32,
    pub width: u32,
    pub height: u32,
    pub marked: [bool; 4],
}

/// The watcher's shared state: whether it may run, and the last scoreboard seen.
pub struct Watch {
    on: AtomicBool,
    /// Whether the player keeps pictures of the scoreboards seen, names hidden.
    keep: AtomicBool,
    ids: AtomicU32,
    /// The last scoreboard's picture, RGBA, until the window takes it.
    picture: Mutex<Option<(u32, Vec<u8>)>>,
    wake: (Mutex<bool>, Condvar),
}

/// The one watcher; off until the window turns it on.
pub static WATCH: Watch = Watch::new();

impl Watch {
    pub const fn new() -> Self {
        Watch {
            on: AtomicBool::new(false),
            keep: AtomicBool::new(false),
            ids: AtomicU32::new(0),
            picture: Mutex::new(None),
            wake: (Mutex::new(false), Condvar::new()),
        }
    }

    /// Turns the watcher on or off (the player's setting, unless the site has paused captures),
    /// and whether it keeps pictures.
    pub fn set(&self, on: bool, keep: bool) {
        self.keep.store(keep, Ordering::SeqCst);
        self.on.store(on, Ordering::SeqCst);
        if !on {
            *self.picture.lock().unwrap() = None;
        }
        self.wake();
    }

    /// The picture of scoreboard `id`, once: None if it's gone or another came since.
    pub fn take(&self, id: u32) -> Option<Vec<u8>> {
        let mut picture = self.picture.lock().unwrap();
        match picture.take() {
            Some((kept, rgba)) if kept == id => Some(rgba),
            other => {
                *picture = other;
                None
            }
        }
    }

    fn wake(&self) {
        let (woken, signal) = &self.wake;
        *woken.lock().unwrap() = true;
        signal.notify_all();
    }

    /// Waits `most`, or until the watcher is turned on or off.
    fn wait(&self, most: Duration) {
        let (woken, signal) = &self.wake;
        let guard = woken.lock().unwrap();
        let (mut guard, _) = signal.wait_timeout_while(guard, most, |woken| !*woken).unwrap();
        *guard = false;
    }
}

/// Starts the watcher's thread: it sleeps while turned off, and `tell` hands each scoreboard
/// seen to the window. `keep` saves one (width, height, RGBA, scale) when the player keeps them.
#[cfg(windows)]
pub fn start(
    watch: &'static Watch,
    tell: impl Fn(Seen) + Send + 'static,
    keep: impl Fn(u32, u32, &[u8], f64) + Send + 'static,
) {
    use crate::session::Session;
    std::thread::spawn(move || {
        // SAFETY: lowers this thread's own priority, its disk and memory use with it.
        unsafe {
            use windows_sys::Win32::System::Threading::{
                GetCurrentThread, SetThreadPriority, THREAD_MODE_BACKGROUND_BEGIN,
            };
            SetThreadPriority(GetCurrentThread(), THREAD_MODE_BACKGROUND_BEGIN);
        }
        let mut session: Option<Session> = None;
        let mut steps = Steps::default();
        // A session that wouldn't open isn't tried again for a while.
        let mut refused: Option<Instant> = None;
        loop {
            // The process list is read only to find the game; once watching, the window alone
            // says whether it's still there and not minimised.
            let window = if !watch.on.load(Ordering::SeqCst) {
                None
            } else if let Some(live) = session.as_ref().filter(|s| showing(s.window())) {
                Some(live.window())
            } else {
                crate::game::window()
            };
            let Some(hwnd) = window else {
                session = None;
                steps.reset();
                watch.wait(Duration::from_secs(if watch.on.load(Ordering::SeqCst) { 3 } else { 60 }));
                continue;
            };
            if session.as_ref().is_some_and(|s| s.window() != hwnd) {
                session = None;
                steps.reset();
            }
            if session.is_none() && refused.is_none_or(|at| at.elapsed() > Duration::from_secs(60)) {
                match Session::open(hwnd) {
                    Ok(opened) => session = Some(opened),
                    Err(_) => refused = Some(Instant::now()),
                }
            }
            if let Some(live) = session.as_mut() {
                match live.look() {
                    Ok(Some(look)) => {
                        let act = steps.after(Instant::now(), look.found.map(|(_, rows)| rows));
                        if let (Act::Offer(marked), Some((layout, _))) = (act, look.found) {
                            if let Ok(strip) = live.strip(layout) {
                                let kept = watch.keep.load(Ordering::SeqCst).then(|| strip.rgba.clone());
                                let id = watch.ids.fetch_add(1, Ordering::SeqCst) + 1;
                                *watch.picture.lock().unwrap() = Some((id, strip.rgba));
                                tell(Seen { id, width: strip.width, height: strip.height, marked });
                                // After telling: writing the file at this priority can take seconds.
                                if let Some(rgba) = kept {
                                    keep(strip.width, strip.height, &rgba, layout.k);
                                }
                            }
                        }
                    }
                    Ok(None) => {}
                    // The window closed or changed under it: open a new one, in a while.
                    Err(_) => {
                        session = None;
                        refused = Some(Instant::now());
                    }
                }
            }
            watch.wait(EVERY);
        }
    });
}

/// Whether `hwnd` is still a window, shown and not minimised. Reads the window list only.
#[cfg(windows)]
fn showing(hwnd: windows_sys::Win32::Foundation::HWND) -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{IsIconic, IsWindow, IsWindowVisible};
    // SAFETY: asks about a window by its handle; a stale handle is answered with false.
    unsafe { IsWindow(hwnd) != 0 && IsWindowVisible(hwnd) != 0 && IsIconic(hwnd) == 0 }
}

#[cfg(not(windows))]
pub fn start(
    _watch: &'static Watch,
    _tell: impl Fn(Seen) + Send + 'static,
    _keep: impl Fn(u32, u32, &[u8], f64) + Send + 'static,
) {
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL: [bool; 4] = [true; 4];
    const THREE: [bool; 4] = [true, true, false, true];

    fn at(base: Instant, ms: u64) -> Instant {
        base + Duration::from_millis(ms)
    }

    #[test]
    fn offers_a_scoreboard_seen_twice_half_a_second_apart() {
        let t = Instant::now();
        let mut steps = Steps::default();
        assert_eq!(steps.after(t, Some(ALL)), Act::Nothing);
        assert_eq!(steps.after(at(t, 300), Some(ALL)), Act::Nothing);
        assert_eq!(steps.after(at(t, 700), Some(ALL)), Act::Offer(ALL));
        // Once.
        assert_eq!(steps.after(at(t, 1400), Some(ALL)), Act::Nothing);
    }

    #[test]
    fn offers_nothing_for_a_frame_passing_through() {
        let t = Instant::now();
        let mut steps = Steps::default();
        steps.after(t, Some(ALL));
        assert_eq!(steps.after(at(t, 700), None), Act::Nothing);
        assert_eq!(steps.after(at(t, 1400), Some(ALL)), Act::Nothing);
        // Rows changing start the wait again.
        assert_eq!(steps.after(at(t, 2100), Some(THREE)), Act::Nothing);
        assert_eq!(steps.after(at(t, 2800), Some(THREE)), Act::Offer(THREE));
    }

    #[test]
    fn offers_again_when_a_board_fills_in_but_not_when_it_loses_fates() {
        let t = Instant::now();
        let mut steps = Steps::default();
        steps.after(t, Some(THREE));
        assert_eq!(steps.after(at(t, 700), Some(THREE)), Act::Offer(THREE));
        assert_eq!(steps.after(at(t, 1400), Some(ALL)), Act::Offer(ALL));
        assert_eq!(steps.after(at(t, 2100), Some(THREE)), Act::Nothing);
    }

    #[test]
    fn offers_the_next_match_only_once_the_scoreboard_was_gone_a_while() {
        let t = Instant::now();
        let mut steps = Steps::default();
        steps.after(t, Some(ALL));
        steps.after(at(t, 700), Some(ALL));
        // Away briefly (the details page and back): still the same scoreboard.
        steps.after(at(t, 1400), None);
        steps.after(at(t, 5000), Some(ALL));
        assert_eq!(steps.after(at(t, 5700), Some(ALL)), Act::Nothing);
        // Gone for good, then the next match's.
        steps.after(at(t, 6000), None);
        steps.after(at(t, 17_000), None);
        steps.after(at(t, 600_000), Some(ALL));
        assert_eq!(steps.after(at(t, 600_700), Some(ALL)), Act::Offer(ALL));
    }

    #[test]
    fn hands_each_picture_over_once() {
        let watch = Watch::new();
        watch.set(true, false);
        *watch.picture.lock().unwrap() = Some((7, vec![1, 2, 3, 4]));
        assert_eq!(watch.take(6), None);
        assert_eq!(watch.take(7), Some(vec![1, 2, 3, 4]));
        assert_eq!(watch.take(7), None);
        *watch.picture.lock().unwrap() = Some((8, vec![0]));
        watch.set(false, false);
        assert_eq!(watch.take(8), None);
    }
}
