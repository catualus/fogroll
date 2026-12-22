//! Hotkeys pressed while the helper is still starting. The window reads the saved streak before
//! it can count anything, which takes a second or two, and a press in that time used to be lost.
//! They're kept here, with when each was pressed, until the window asks for them; from then on a
//! press goes straight to it.

use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

/// More than anyone presses while the helper starts; any after that are dropped.
const MOST: usize = 20;
/// A press this old isn't acted on any more: a window that couldn't start, opened again minutes
/// later, mustn't enter results the player has since entered by hand.
const OLDEST: Duration = Duration::from_secs(60);

/// A press from before the window was ready.
#[derive(Debug, PartialEq, Serialize)]
pub struct Early {
    pub action: &'static str,
    /// How long ago it was, in milliseconds.
    pub ago: u64,
}

/// The presses kept while the window isn't ready; None once it is.
pub struct Presses(Mutex<Option<Vec<(&'static str, Instant)>>>);

/// The one list; the window isn't ready until it asks for it.
pub static PRESSES: Presses = Presses::new();

impl Presses {
    pub const fn new() -> Self {
        Presses(Mutex::new(Some(Vec::new())))
    }

    /// Keeps a press while the window isn't ready. False once it is: the press goes to it then.
    fn keep(&self, action: &'static str, now: Instant) -> bool {
        let mut kept = self.0.lock().unwrap();
        let Some(list) = kept.as_mut() else { return false };
        if list.len() < MOST {
            list.push((action, now));
        }
        true
    }

    /// The window is ready: hands it what was pressed before, oldest first, once.
    pub fn take(&self, now: Instant) -> Vec<Early> {
        let kept = self.0.lock().unwrap().take().unwrap_or_default();
        kept.into_iter()
            .map(|(action, at)| (action, now.duration_since(at)))
            .filter(|(_, ago)| *ago <= OLDEST)
            .map(|(action, ago)| Early { action, ago: ago.as_millis() as u64 })
            .collect()
    }
}

/// Does what a hotkey or the tray's menu asked: the window acts on it, once it's ready.
pub fn press(app: &AppHandle, action: &'static str) {
    if !PRESSES.keep(action, Instant::now()) {
        let _ = app.emit_to("main", "hotkey", action);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(base: Instant, ms: u64) -> Instant {
        base + Duration::from_millis(ms)
    }

    #[test]
    fn keeps_presses_until_the_window_is_ready() {
        let t = Instant::now();
        let presses = Presses::new();
        assert!(presses.keep("win", t));
        assert!(presses.keep("hatch", at(t, 1200)));
        let early = presses.take(at(t, 2000));
        assert_eq!(
            early,
            [Early { action: "win", ago: 2000 }, Early { action: "hatch", ago: 800 }]
        );
        // From here on each goes to the window, and nothing is handed over twice.
        assert!(!presses.keep("loss", at(t, 2100)));
        assert_eq!(presses.take(at(t, 2200)), []);
    }

    #[test]
    fn drops_old_presses_and_too_many() {
        let t = Instant::now();
        let presses = Presses::new();
        assert!(presses.keep("win", t));
        assert!(presses.keep("loss", at(t, 1000)));
        assert_eq!(presses.take(at(t, 60_500)), [Early { action: "loss", ago: 59_500 }]);
        let presses = Presses::new();
        for _ in 0..50 {
            assert!(presses.keep("hook", t));
        }
        assert_eq!(presses.take(t).len(), MOST);
    }
}
