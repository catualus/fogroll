//! A plain Windows message box, for what can't be said in a window of our own because the window
//! is what couldn't be made. Release builds have no console either, so without it a start that
//! fails looks like nothing happening at all. Fogroll Setup (apps/setup) uses this file too.

use std::sync::atomic::{AtomicBool, Ordering};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    MessageBoxW, MB_ICONERROR, MB_SETFOREGROUND, MESSAGEBOX_RESULT, MESSAGEBOX_STYLE,
};

/// Shows a message box with the buttons and icon in `style`, and waits for the answer.
pub fn show(title: &str, text: &str, style: MESSAGEBOX_STYLE) -> MESSAGEBOX_RESULT {
    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (title, text) = (wide(title), wide(text));
    // On a thread of its own: a message box hands round the other messages of the thread it's on
    // while it's open, and a program that's half started mustn't act on those.
    let answer = std::thread::spawn(move || {
        let style = style | MB_SETFOREGROUND;
        // SAFETY: both texts end in a zero and outlive the call; no window owns the box.
        unsafe { MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), style) }
    });
    answer.join().unwrap_or(0)
}

/// Says what went wrong, with only an OK button.
pub fn tell(title: &str, text: &str) {
    show(title, text, MB_ICONERROR);
}

/// Set once the program is up.
static STARTED: AtomicBool = AtomicBool::new(false);

/// From now until `started`, an error that ends the program is shown before it does.
pub fn tell_failed_start(name: &'static str) {
    let usual = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |panic| {
        usual(panic);
        if !STARTED.load(Ordering::Relaxed) {
            let why = panic.payload_as_str().unwrap_or("Something unexpected went wrong.");
            let text = format!(
                "{name} couldn't start.\n\n{why}\n\nIf it keeps happening, please report it with \
                 this text (Ctrl+C copies it):\ngithub.com/catualus/fogroll/issues"
            );
            tell(name, &text);
        }
    }));
}

/// The program is up. What ends it after this isn't shown, as the box could take the keyboard
/// from the game in the middle of a match.
pub fn started() {
    STARTED.store(true, Ordering::Relaxed);
}
