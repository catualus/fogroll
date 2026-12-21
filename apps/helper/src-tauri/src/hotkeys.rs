//! Global hotkeys: the defaults, the player's own choices (kept in hotkeys.json in the app's
//! data folder) and the checks on a new choice. Keys are written the way the shortcut library
//! writes them, e.g. "control+alt+KeyW", which is also how the window names them.

use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::str::FromStr;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut};

/// Every action, with its default keys. The order is the order the window lists them in.
const DEFAULTS: [(&str, &str); 16] = [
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
    // A picture of the game's window, for the scoreboard reader to learn from.
    ("scoreboard", "control+alt+KeyS"),
];

const FILE: &str = "hotkeys.json";

#[derive(Clone, Serialize)]
pub struct HotkeyStatus {
    action: &'static str,
    /// None when the player turned this hotkey off.
    keys: Option<String>,
    /// False when another program already holds these keys.
    registered: bool,
}

struct Binding {
    action: &'static str,
    keys: Option<Shortcut>,
    registered: bool,
}

pub struct Hotkeys {
    bindings: Vec<Binding>,
    /// True while the window is listening for a new key, so pressing it doesn't also act.
    paused: bool,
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

impl Hotkeys {
    /// The saved choices, not yet registered.
    pub fn load(app: &AppHandle) -> Self {
        let text = file(app).ok().and_then(|path| std::fs::read_to_string(path).ok());
        let bindings = parse_saved(text.as_deref())
            .into_iter()
            .map(|(action, keys)| Binding { action, keys, registered: false })
            .collect();
        Hotkeys { bindings, paused: false }
    }

    pub fn statuses(&self) -> Vec<HotkeyStatus> {
        self.bindings
            .iter()
            .map(|b| HotkeyStatus {
                action: b.action,
                keys: b.keys.map(|k| k.into_string()),
                registered: b.registered,
            })
            .collect()
    }

    /// The action these keys are set to, if any.
    pub fn action_for(&self, pressed: &Shortcut) -> Option<&'static str> {
        if self.paused {
            return None;
        }
        self.bindings
            .iter()
            .find(|b| b.registered && b.keys.as_ref() == Some(pressed))
            .map(|b| b.action)
    }

    /// Takes every key back from Windows, then claims the current ones. A key another program
    /// holds isn't fatal: the window lists it, and the buttons still work.
    pub fn register(&mut self, app: &AppHandle) {
        let shortcuts = app.global_shortcut();
        let _ = shortcuts.unregister_all();
        self.paused = false;
        for b in &mut self.bindings {
            b.registered = b.keys.is_some_and(|k| shortcuts.register(k).is_ok());
        }
    }

    pub fn pause(&mut self, app: &AppHandle) {
        let _ = app.global_shortcut().unregister_all();
        self.paused = true;
        for b in &mut self.bindings {
            b.registered = false;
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
        if keys.is_some() && !self.bindings[index].registered {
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
        let path = file(app)?;
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let temp = path.with_extension("json.tmp");
        std::fs::write(&temp, text).map_err(|e| e.to_string())?;
        std::fs::rename(&temp, &path).map_err(|e| e.to_string())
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
            let k = default_keys(action).unwrap_or_else(|| panic!("{action} didn't parse"));
            assert!(check(&k).is_ok(), "{action}");
            assert_eq!(k.into_string(), text, "{action} isn't written the library's way");
        }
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
