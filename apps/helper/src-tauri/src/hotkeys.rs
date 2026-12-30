//! Global hotkeys: the defaults, the player's own choices (kept in hotkeys.json in the app's
//! data folder) and the checks on a new choice. Keys are written the way the shortcut library
//! writes them, e.g. "control+alt+KeyW", which is also how the window names them.

use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::str::FromStr;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut};

/// Every action, with its default keys, or "" for one that has none until the player picks some.
/// The order is the order the window lists them in.
const DEFAULTS: [(&str, &str); 17] = [
    ("win", "control+alt+KeyW"),
    ("loss", "control+alt+KeyL"),
    // Kills (killer) or survivors escaped (survivor); the win rules judge the count.
    ("count-0", "control+alt+Digit0"),
    ("count-1", "control+alt+Digit1"),
    ("count-2", "control+alt+Digit2"),
    ("count-3", "control+alt+Digit3"),
    ("count-4", "control+alt+Digit4"),
    // A hook during the match, for a rule that needs hooks; with Shift, take one back.
    ("hook", "control+alt+KeyK"),
    ("hook-minus", "shift+control+alt+KeyK"),
    ("hatch", "control+alt+KeyH"),
    ("gates", "control+alt+KeyG"),
    ("void", "control+alt+KeyV"),
    ("undo", "control+alt+KeyZ"),
    ("reroll", "control+alt+KeyR"),
    ("overlay", "control+alt+KeyO"),
    // Reads the end scoreboard, from a picture of the game's window.
    ("scoreboard", "control+alt+KeyS"),
    // Lets chat vote on a perk, or ends that vote. Only streamers need it, so by default no keys
    // are taken from anyone.
    ("vote", ""),
];

const FILE: &str = "hotkeys.json";

#[derive(Clone, Serialize)]
pub struct HotkeyStatus {
    action: &'static str,
    /// None when the player turned this hotkey off.
    keys: Option<String>,
    /// False when another program already holds these keys.
    registered: bool,
    /// The keys also type a character on one of the player's keyboard layouts, so they only
    /// work while the game is in front.
    typing: bool,
    /// What's on the key on the player's keyboard, for the punctuation keys, which differ.
    #[serde(skip_serializing_if = "Option::is_none")]
    sign: Option<char>,
}

struct Binding {
    action: &'static str,
    keys: Option<Shortcut>,
    /// See HotkeyStatus, for both.
    typing: bool,
    sign: Option<char>,
    /// Whether Windows gives the helper these keys now.
    claimed: bool,
    /// Another program had them when they were last asked for.
    taken: bool,
}

impl Binding {
    /// Asks Windows for the keys, which another program may have. Keys that also type a character
    /// go straight back outside the game: they're only asked for to tell.
    fn claim(&mut self, app: &AppHandle, playing: bool) {
        self.claimed = self.keys.is_some_and(|k| app.global_shortcut().register(k).is_ok());
        self.taken = self.keys.is_some() && !self.claimed;
        if self.typing && !playing {
            self.release(app);
        }
    }

    fn release(&mut self, app: &AppHandle) {
        if let (Some(keys), true) = (self.keys, self.claimed) {
            let _ = app.global_shortcut().unregister(keys);
        }
        self.claimed = false;
    }
}

pub struct Hotkeys {
    bindings: Vec<Binding>,
    /// True while the window is listening for a new key, so pressing it doesn't also act.
    paused: bool,
    /// The game is in front.
    playing: bool,
}

fn default_keys(action: &str) -> Option<Shortcut> {
    DEFAULTS
        .iter()
        .find(|(a, _)| *a == action)
        .and_then(|(_, keys)| Shortcut::from_str(keys).ok())
}

const FUNCTION_KEYS: [Code; 24] = [
    Code::F1, Code::F2, Code::F3, Code::F4, Code::F5, Code::F6, Code::F7, Code::F8,
    Code::F9, Code::F10, Code::F11, Code::F12, Code::F13, Code::F14, Code::F15, Code::F16,
    Code::F17, Code::F18, Code::F19, Code::F20, Code::F21, Code::F22, Code::F23, Code::F24,
];

/// The numpad's keys that Windows takes for others (End, Down, Delete) while Shift is held.
const NUMPAD_NUMBERS: [Code; 11] = [
    Code::Numpad0, Code::Numpad1, Code::Numpad2, Code::Numpad3, Code::Numpad4, Code::Numpad5,
    Code::Numpad6, Code::Numpad7, Code::Numpad8, Code::Numpad9, Code::NumpadDecimal,
];

const MODIFIER_KEYS: [Code; 8] = [
    Code::ControlLeft, Code::ControlRight, Code::AltLeft, Code::AltRight,
    Code::ShiftLeft, Code::ShiftRight, Code::MetaLeft, Code::MetaRight,
];

/// Whether these keys can be a hotkey. A hotkey takes its keys from every program, so a plain
/// letter would stop the player typing it anywhere; it needs Ctrl or Alt, or a function key.
fn check(keys: &Shortcut) -> Result<(), String> {
    if keys.mods.contains(Modifiers::SUPER) {
        return Err("Windows keeps the Windows key's shortcuts. Use Ctrl or Alt instead.".into());
    }
    if MODIFIER_KEYS.contains(&keys.key) {
        return Err("Add a key to the Ctrl, Alt or Shift.".into());
    }
    if keys.mods.contains(Modifiers::SHIFT) && NUMPAD_NUMBERS.contains(&keys.key) {
        return Err("With Shift held, Windows takes that for another key. Leave out Shift.".into());
    }
    let function_key = FUNCTION_KEYS.contains(&keys.key);
    if !function_key && !keys.mods.intersects(Modifiers::CONTROL | Modifiers::ALT) {
        return Err(
            "Hold Ctrl or Alt with that key (or use a function key), so it still types normally."
                .into(),
        );
    }
    Ok(())
}

/// Reads the player's choices from text. Their own choices come first; anything missing or
/// unusable gets its default, unless one of their choices already has those keys.
fn parse_saved(text: Option<&str>) -> Vec<(&'static str, Option<Shortcut>)> {
    let saved: HashMap<String, Option<String>> = text
        .and_then(|t| serde_json::from_str::<serde_json::Value>(t).ok())
        .and_then(|v| serde_json::from_value(v.get("keys")?.clone()).ok())
        .unwrap_or_default();
    let mut taken: Vec<Shortcut> = Vec::new();
    // None: not chosen yet. Some(None): turned off. Some(Some(k)): the player's keys.
    let mut chosen: Vec<Option<Option<Shortcut>>> = DEFAULTS
        .iter()
        .map(|(action, _)| match saved.get(*action) {
            Some(None) => Some(None),
            Some(Some(text)) => {
                let k = Shortcut::from_str(text)
                    .ok()
                    .filter(|k| check(k).is_ok() && !taken.contains(k))?;
                taken.push(k);
                Some(Some(k))
            }
            None => None,
        })
        .collect();
    DEFAULTS
        .iter()
        .zip(chosen.iter_mut())
        .map(|((action, _), choice)| {
            let keys = choice.take().unwrap_or_else(|| {
                let k = default_keys(action).filter(|k| !taken.contains(k));
                taken.extend(k);
                k
            });
            (*action, keys)
        })
        .collect()
}

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join(FILE))
}

/// Telling hotkeys from typing. Windows makes AltGr out of Ctrl+Alt, so on many keyboards a
/// Ctrl+Alt hotkey also types a character: AltGr+L is ł in Polish, AltGr+1 is 1 in Lithuanian.
#[cfg(windows)]
mod typing {
    use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, GetKeyboardLayout, GetKeyboardLayoutList, MapVirtualKeyExW, ToUnicodeEx,
        HKL, MAPVK_VK_TO_CHAR, VK_CONTROL, VK_MENU, VK_OEM_1, VK_OEM_2, VK_OEM_3, VK_OEM_4,
        VK_OEM_5, VK_OEM_6, VK_OEM_7, VK_OEM_COMMA, VK_OEM_MINUS, VK_OEM_PERIOD, VK_OEM_PLUS,
        VK_RMENU, VK_SHIFT, VK_SPACE,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId,
    };

    /// The key Windows is asked for, as the shortcut library maps it; None for keys that never
    /// type a character with Ctrl+Alt.
    fn virtual_key(code: Code) -> Option<u16> {
        Some(match code {
            Code::Space => VK_SPACE,
            Code::Equal => VK_OEM_PLUS,
            Code::Comma => VK_OEM_COMMA,
            Code::Minus => VK_OEM_MINUS,
            Code::Period => VK_OEM_PERIOD,
            Code::Semicolon => VK_OEM_1,
            Code::Slash => VK_OEM_2,
            Code::Backquote => VK_OEM_3,
            Code::BracketLeft => VK_OEM_4,
            Code::Backslash => VK_OEM_5,
            Code::BracketRight => VK_OEM_6,
            Code::Quote => VK_OEM_7,
            _ => {
                let name = code.to_string();
                let key = name.strip_prefix("Key").or_else(|| name.strip_prefix("Digit"))?;
                match key.as_bytes() {
                    &[c] if c.is_ascii_uppercase() || c.is_ascii_digit() => c.into(),
                    _ => return None,
                }
            }
        })
    }

    fn layouts() -> Vec<HKL> {
        // SAFETY: asks how many layouts there are, then fills a list of that size.
        unsafe {
            let count = GetKeyboardLayoutList(0, std::ptr::null_mut()).max(0);
            let mut list = vec![std::ptr::null_mut(); count as usize];
            let filled = GetKeyboardLayoutList(count, list.as_mut_ptr()).max(0);
            list.truncate(filled as usize);
            list
        }
    }

    /// Whether these keys type a character on any keyboard layout the player has installed: each
    /// program can be on its own, and they can switch at any time.
    pub fn types_character(keys: &Shortcut) -> bool {
        if !keys.mods.contains(Modifiers::CONTROL | Modifiers::ALT) {
            return false;
        }
        let Some(key) = virtual_key(keys.key) else { return false };
        let mut held = [0u8; 256];
        held[usize::from(VK_CONTROL)] = 0x80;
        held[usize::from(VK_MENU)] = 0x80;
        if keys.mods.contains(Modifiers::SHIFT) {
            held[usize::from(VK_SHIFT)] = 0x80;
        }
        /// Leaves the keyboard's own state (a half-typed accent) as it is.
        const LOOK_ONLY: u32 = 1 << 2;
        layouts().into_iter().any(|layout| {
            let mut text = [0u16; 8];
            // SAFETY: reads the key state, and writes at most the buffer's length.
            let count = unsafe {
                ToUnicodeEx(
                    key.into(),
                    0,
                    held.as_ptr(),
                    text.as_mut_ptr(),
                    text.len() as i32,
                    LOOK_ONLY,
                    layout,
                )
            };
            // Below zero: an accent waiting for its letter, which is typing too.
            count < 0 || text[..count as usize].iter().any(|&c| c >= 0x20)
        })
    }

    /// The keyboard layout being typed on: the window's in front, which is the helper's own while a
    /// key is picked.
    fn layout_in_use() -> HKL {
        // SAFETY: asks for a window, its thread and that thread's layout. With no window in front
        // that's thread 0, which means this one.
        let layout = unsafe {
            let thread = GetWindowThreadProcessId(GetForegroundWindow(), std::ptr::null_mut());
            GetKeyboardLayout(thread)
        };
        if layout.is_null() { layouts().first().copied().unwrap_or(layout) } else { layout }
    }

    /// What's on this key for whoever types on it, if it's one of the punctuation keys: they're
    /// named after a US keyboard, and its ";" is Ü on a German one. None for every other key.
    pub fn sign(keys: &Shortcut) -> Option<char> {
        sign_on(keys.key, layout_in_use())
    }

    pub(super) fn sign_on(code: Code, layout: HKL) -> Option<char> {
        // Windows numbers them all after the letters, digits and space.
        let key = virtual_key(code).filter(|&key| key >= VK_OEM_1)?;
        // SAFETY: looks one key up in a layout.
        let found = unsafe { MapVirtualKeyExW(key.into(), MAPVK_VK_TO_CHAR, layout) };
        // The top bit marks an accent that waits for its letter.
        let sign = char::from_u32(found & 0xFFFF)?;
        if sign.is_control() || sign.is_whitespace() {
            return None;
        }
        // As on the key: Ü, but ß has no capital of one letter.
        let mut capital = sign.to_uppercase();
        if capital.len() == 1 { capital.next() } else { Some(sign) }
    }

    /// Whether the right Alt key, which is AltGr, is down now.
    pub fn alt_gr_down() -> bool {
        // SAFETY: asks about one key.
        unsafe { GetAsyncKeyState(VK_RMENU.into()) < 0 }
    }
}

#[cfg(not(windows))]
mod typing {
    pub fn types_character(_keys: &tauri_plugin_global_shortcut::Shortcut) -> bool {
        false
    }
    pub fn sign(_keys: &tauri_plugin_global_shortcut::Shortcut) -> Option<char> {
        None
    }
    pub fn alt_gr_down() -> bool {
        false
    }
}

impl Hotkeys {
    /// The saved choices, not yet registered. `playing`: the game is in front.
    pub fn load(app: &AppHandle, playing: bool) -> Self {
        let text = file(app).and_then(|path| crate::read_patiently(&path)).ok().flatten();
        let bindings = parse_saved(text.as_deref())
            .into_iter()
            .map(|(action, keys)| Binding {
                action,
                keys,
                typing: false,
                sign: None,
                claimed: false,
                taken: false,
            })
            .collect();
        Hotkeys { bindings, paused: false, playing }
    }

    pub fn statuses(&self) -> Vec<HotkeyStatus> {
        self.bindings
            .iter()
            .map(|b| HotkeyStatus {
                action: b.action,
                keys: b.keys.map(|k| k.into_string()),
                registered: b.keys.is_some() && !b.taken,
                typing: b.typing,
                sign: b.sign,
            })
            .collect()
    }

    /// The action these keys are set to, if any. None when they were typing a character.
    pub fn action_for(&self, pressed: &Shortcut) -> Option<&'static str> {
        self.action_with(pressed, typing::alt_gr_down())
    }

    fn action_with(&self, pressed: &Shortcut, alt_gr: bool) -> Option<&'static str> {
        if self.paused {
            return None;
        }
        self.bindings
            .iter()
            .find(|b| b.claimed && b.keys.as_ref() == Some(pressed))
            .filter(|b| !(b.typing && alt_gr))
            .map(|b| b.action)
    }

    /// Takes every key back from Windows, then claims the current ones. A key another program
    /// holds isn't fatal: the window lists it, and the buttons still work. Keys that also type a
    /// character are only kept while the game is in front, so they still type everywhere else.
    pub fn register(&mut self, app: &AppHandle) {
        let _ = app.global_shortcut().unregister_all();
        self.paused = false;
        for b in &mut self.bindings {
            b.typing = b.keys.is_some_and(|k| typing::types_character(&k));
            b.sign = b.keys.and_then(|k| typing::sign(&k));
            b.claim(app, self.playing);
        }
    }

    /// Claims the keys that also type a character while the game is in front, and gives them back
    /// when it isn't. Told at every look at the game, not only when that changes: what another
    /// program had is asked for again each time, until that's done with it. True when which keys
    /// those are has changed.
    pub fn set_playing(&mut self, app: &AppHandle, playing: bool) -> bool {
        self.playing = playing;
        if self.paused {
            return false;
        }
        let mut changed = false;
        for b in &mut self.bindings {
            let (wanted, taken) = (playing || !b.typing, b.taken);
            if b.claimed && !wanted {
                b.release(app);
            } else if !b.claimed && (wanted || taken) {
                b.claim(app, playing);
            }
            changed |= b.taken != taken;
        }
        changed
    }

    pub fn pause(&mut self, app: &AppHandle) {
        let _ = app.global_shortcut().unregister_all();
        self.paused = true;
        for b in &mut self.bindings {
            b.claimed = false;
        }
    }

    /// Sets one action's keys (None turns it off), claims them, and saves. Keeps the old keys
    /// if the new ones can't be used.
    pub fn set(&mut self, app: &AppHandle, action: &str, keys: Option<&str>) -> Result<(), String> {
        let keys = match keys {
            Some(text) => {
                let k = Shortcut::from_str(text).map_err(|_| "That key can't be a hotkey.")?;
                check(&k)?;
                if self.bindings.iter().any(|b| b.action != action && b.keys == Some(k)) {
                    return Err("Another action already uses those keys.".into());
                }
                Some(k)
            }
            None => None,
        };
        let index = self
            .bindings
            .iter()
            .position(|b| b.action == action)
            .ok_or_else(|| format!("Not a hotkey action: {action}"))?;
        let old = std::mem::replace(&mut self.bindings[index].keys, keys);
        self.register(app);
        if self.bindings[index].taken {
            self.bindings[index].keys = old;
            self.register(app);
            return Err("Another program already uses those keys. Pick different ones.".into());
        }
        self.save(app)
    }

    /// Puts every hotkey back to its default, and saves.
    pub fn reset(&mut self, app: &AppHandle) -> Result<(), String> {
        for b in &mut self.bindings {
            b.keys = default_keys(b.action);
        }
        self.register(app);
        self.save(app)
    }

    fn save(&self, app: &AppHandle) -> Result<(), String> {
        let keys: serde_json::Map<String, serde_json::Value> = self
            .bindings
            .iter()
            .map(|b| (b.action.to_string(), b.keys.map(|k| k.into_string()).into()))
            .collect();
        let text = serde_json::json!({ "version": 1, "keys": keys }).to_string();
        crate::write_atomic(&file(app)?, &text, || {})
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(text: &str) -> Shortcut {
        Shortcut::from_str(text).unwrap()
    }

    #[test]
    fn defaults_parse_and_pass_the_checks() {
        for (action, text) in DEFAULTS {
            let Some(k) = default_keys(action) else {
                assert_eq!((action, text), ("vote", ""));
                continue;
            };
            assert!(check(&k).is_ok(), "{action}");
            assert_eq!(k.into_string(), text, "{action} isn't written the library's way");
        }
    }

    #[test]
    fn a_typed_character_is_not_a_hotkey() {
        let bound = |typing, claimed| Hotkeys {
            bindings: vec![Binding {
                action: "loss",
                keys: Some(keys("control+alt+KeyL")),
                typing,
                sign: None,
                claimed,
                taken: false,
            }],
            paused: false,
            playing: true,
        };
        let pressed = keys("control+alt+KeyL");
        assert_eq!(bound(true, true).action_with(&pressed, false), Some("loss"));
        assert_eq!(bound(true, true).action_with(&pressed, true), None);
        // On a layout where these keys type nothing, either Alt will do.
        assert_eq!(bound(false, true).action_with(&pressed, true), Some("loss"));
        assert_eq!(bound(true, false).action_with(&pressed, false), None);
    }

    #[cfg(windows)]
    #[test]
    fn keys_that_never_type_are_told_apart_on_any_layout() {
        for text in ["control+alt+Numpad1", "control+alt+F5", "control+shift+KeyL", "alt+Digit1"] {
            assert!(!typing::types_character(&keys(text)), "{text}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn only_punctuation_keys_are_named_after_the_keyboard() {
        // Whatever the layout: letters and digits are asked for by what's on them already.
        for text in ["control+KeyZ", "control+Digit1", "alt+Numpad1", "alt+Space", "F9"] {
            assert_eq!(typing::sign(&keys(text)), None, "{text}");
        }
    }

    /// Lists what's on the punctuation keys on this PC's keyboard.
    #[cfg(windows)]
    #[test]
    #[ignore = "the answer depends on this PC's keyboard layouts"]
    fn shows_the_signs_here() {
        for text in ["BracketLeft", "Semicolon", "Quote", "Backquote", "Equal", "Slash"] {
            println!("{text}: {:?}", typing::sign(&keys(&format!("control+{text}"))));
        }
    }

    /// Lists the default keys that type a character on this PC's own keyboard layouts.
    #[cfg(windows)]
    #[test]
    #[ignore = "the answer depends on this PC's keyboard layouts"]
    fn shows_which_defaults_type_here() {
        for (action, text) in DEFAULTS {
            let types = default_keys(action).map(|keys| typing::types_character(&keys));
            println!("{action} {text}: {types:?}");
        }
    }

    /// Takes the default keys from Windows for a moment, as the running helper does, so close the
    /// helper first. It presses nothing and makes no window: whether Windows would still give a
    /// key to someone else says who has it.
    #[cfg(windows)]
    #[test]
    #[ignore = "takes real hotkeys, and needs a keyboard layout with AltGr"]
    fn typing_keys_are_held_only_while_the_game_is_in_front() {
        use windows_sys::Win32::Foundation::{GetLastError, ERROR_HOTKEY_ALREADY_REGISTERED};
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
            RegisterHotKey, UnregisterHotKey, MOD_ALT, MOD_CONTROL, MOD_SHIFT,
        };

        const PROBE: i32 = 0xB0F;
        /// Takes these keys the way another program would; false when they're held already.
        fn take(keys: &Shortcut) -> bool {
            let shift = if keys.mods.contains(Modifiers::SHIFT) { MOD_SHIFT } else { 0 };
            // The defaults are letters and digits, whose key codes are their characters.
            let key = keys.key.to_string().bytes().last().unwrap();
            // SAFETY: asks for one hotkey, for this thread.
            unsafe {
                let mods = MOD_CONTROL | MOD_ALT | shift;
                let took = RegisterHotKey(std::ptr::null_mut(), PROBE, mods, key.into()) != 0;
                assert!(took || GetLastError() == ERROR_HOTKEY_ALREADY_REGISTERED);
                took
            }
        }
        fn give_back() {
            // SAFETY: gives back what `take` took.
            unsafe { UnregisterHotKey(std::ptr::null_mut(), PROBE) };
        }

        let app = tauri::Builder::default()
            .any_thread()
            .plugin(tauri_plugin_global_shortcut::Builder::new().build())
            .build(tauri::generate_context!())
            .unwrap();
        let app = app.handle();
        let mut hotkeys = Hotkeys { bindings: Vec::new(), paused: false, playing: false };
        for (action, keys) in parse_saved(None).into_iter().filter(|(_, keys)| keys.is_some()) {
            let (typing, claimed, taken) = (false, false, false);
            hotkeys.bindings.push(Binding { action, keys, typing, sign: None, claimed, taken });
        }
        let defaults: Vec<_> = hotkeys.bindings.iter().map(|b| (b.action, b.keys.unwrap())).collect();
        let typed: Vec<_> =
            defaults.iter().filter(|(_, k)| typing::types_character(k)).map(|&(a, _)| a).collect();
        println!("also type a character here: {typed:?}");
        assert!(!typed.is_empty() && typed.len() < defaults.len(), "nothing to tell apart here");

        // Which actions' keys are held now, asked key by key.
        let held = || -> Vec<&str> {
            let holds = |keys: &Shortcut| {
                let free = take(keys);
                if free {
                    give_back();
                }
                !free
            };
            defaults.iter().filter(|(_, k)| holds(k)).map(|&(a, _)| a).collect()
        };
        let all: Vec<_> = defaults.iter().map(|&(a, _)| a).collect();
        let plain: Vec<_> = all.iter().copied().filter(|a| !typed.contains(a)).collect();
        assert!(held().is_empty(), "held before the test: {:?}", held());

        hotkeys.register(app);
        assert_eq!(held(), plain, "outside the game");
        assert!(hotkeys.statuses().iter().all(|s| s.registered), "none is another program's");
        assert!(!hotkeys.set_playing(app, false), "and that's no news");
        for round in 1..=3 {
            hotkeys.set_playing(app, true);
            assert_eq!(held(), all, "in the game, time {round}");
            for (action, keys) in &defaults {
                assert_eq!(hotkeys.action_for(keys), Some(*action), "a press in the game");
            }
            hotkeys.set_playing(app, false);
            assert_eq!(held(), plain, "after leaving it, time {round}");
        }

        // Another program takes one while the game is behind: only that one is lost, until it's
        // given back and the helper next looks at the game.
        let theirs = |hotkeys: &Hotkeys| -> Vec<&str> {
            hotkeys.statuses().iter().filter(|s| !s.registered).map(|s| s.action).collect()
        };
        let (lost, lost_keys) = *defaults.iter().find(|(a, _)| typed.contains(a)).unwrap();
        assert!(take(&lost_keys));
        assert!(hotkeys.set_playing(app, true));
        assert_eq!(theirs(&hotkeys), [lost]);
        assert_eq!(hotkeys.action_for(&lost_keys), None);
        assert!(!hotkeys.set_playing(app, true), "nothing new");
        give_back();
        assert!(hotkeys.set_playing(app, true));
        assert_eq!(held(), all, "once the other program is done with it");
        assert!(theirs(&hotkeys).is_empty(), "none is another program's again");
        assert_eq!(hotkeys.action_for(&lost_keys), Some(lost));

        // It has one before the helper starts, with no game about: the next look after it's done
        // with that one says so. Keys that type are still not held.
        let plain_one = *defaults.iter().find(|(a, _)| plain.contains(a)).unwrap();
        for (action, keys) in [plain_one, (lost, lost_keys)] {
            hotkeys.pause(app);
            assert!(take(&keys));
            hotkeys.register(app);
            for _ in 0..2 {
                assert!(!hotkeys.set_playing(app, false), "nothing new");
                assert_eq!(theirs(&hotkeys), [action]);
            }
            give_back();
            assert!(hotkeys.set_playing(app, false));
            assert!(theirs(&hotkeys).is_empty());
            assert_eq!(held(), plain, "once {action} is free");
        }
        hotkeys.set_playing(app, true);

        // Nothing is held while a new key is picked, whatever the game does meanwhile.
        hotkeys.pause(app);
        hotkeys.set_playing(app, false);
        hotkeys.set_playing(app, true);
        assert!(held().is_empty());
        hotkeys.register(app);
        assert_eq!(held(), all);
        hotkeys.pause(app);
        assert!(held().is_empty(), "nothing is left behind");
    }

    #[test]
    fn checks_keep_typing_working() {
        assert!(check(&keys("control+shift+KeyW")).is_ok());
        assert!(check(&keys("alt+Numpad1")).is_ok());
        assert!(check(&keys("F13")).is_ok());
        assert!(check(&keys("shift+F9")).is_ok());
        assert!(check(&keys("KeyW")).is_err());
        assert!(check(&keys("shift+KeyW")).is_err());
        assert!(check(&keys("super+KeyW")).is_err());
        // Windows never sends these.
        assert!(check(&keys("control+shift+Numpad1")).is_err());
        assert!(check(&keys("control+shift+NumpadAdd")).is_ok());
        // The parser refuses these itself; the check covers keys built another way.
        assert!(check(&Shortcut::new(Some(Modifiers::CONTROL), Code::ShiftLeft)).is_err());
    }

    #[test]
    fn saved_choices_override_defaults_and_bad_ones_are_dropped() {
        let text = r#"{"version":1,"keys":{
            "win":"control+shift+KeyW", "loss":null, "hatch":"KeyQ", "void":"control+shift+KeyW",
            "undo":"not a key"
        }}"#;
        let saved: HashMap<_, _> = parse_saved(Some(text)).into_iter().collect();
        assert_eq!(saved["win"], Some(keys("control+shift+KeyW")));
        assert_eq!(saved["loss"], None);
        // Not allowed, or already used: back to the default.
        assert_eq!(saved["hatch"], default_keys("hatch"));
        assert_eq!(saved["void"], default_keys("void"));
        assert_eq!(saved["undo"], default_keys("undo"));
        assert_eq!(saved["reroll"], default_keys("reroll"));
    }

    #[test]
    fn a_choice_beats_a_default_wherever_it_is_listed() {
        // Re-roll moved onto W, and Win (listed first) has no saved choice: Re-roll keeps W.
        let text = r#"{"keys":{"reroll":"control+alt+KeyW"}}"#;
        let saved: HashMap<_, _> = parse_saved(Some(text)).into_iter().collect();
        assert_eq!(saved["reroll"], Some(keys("control+alt+KeyW")));
        assert_eq!(saved["win"], None);
        assert_eq!(saved["loss"], default_keys("loss"));
    }

    #[test]
    fn unreadable_files_mean_defaults() {
        for text in [None, Some(""), Some("[]"), Some("{\"keys\":3}")] {
            let saved = parse_saved(text);
            assert!(saved.iter().all(|(a, k)| *k == default_keys(a)));
        }
    }
}
