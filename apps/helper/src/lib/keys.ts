/**
 * Hotkeys as the Rust side writes them ("control+alt+KeyW": modifiers in the order shift,
 * control, alt, then the key's code as the browser names it) and as people read them ("Ctrl+Alt+W").
 */

const NAMES: Record<string, string> = {
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  IntlBackslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  PageUp: "Page Up",
  PageDown: "Page Down",
  NumpadAdd: "Num +",
  NumpadSubtract: "Num -",
  NumpadMultiply: "Num *",
  NumpadDivide: "Num /",
  NumpadDecimal: "Num .",
  NumpadEnter: "Num Enter",
  ScrollLock: "Scroll Lock",
};

const MODIFIER_CODES = new Set([
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
  "ShiftLeft",
  "ShiftRight",
  "MetaLeft",
  "MetaRight",
]);

/** Keys that type a character, which AltGr layouts may also use with Ctrl+Alt. */
const CHARACTER_KEY =
  /^(Key[A-Z]|Digit\d|Intl\w+)$|^(Backquote|Minus|Equal|Bracket\w+|Backslash|Semicolon|Quote|Comma|Period|Slash)$/;

export function keyLabel(code: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`;
  return NAMES[code] ?? code;
}

function split(keys: string): { mods: Set<string>; code: string } {
  const parts = keys.split("+");
  const code = parts.pop() ?? "";
  return { mods: new Set(parts.map((p) => p.toLowerCase())), code };
}

/** "control+alt+KeyW" as "Ctrl+Alt+W". */
export function formatKeys(keys: string): string {
  const { mods, code } = split(keys);
  const names = [];
  if (mods.has("control")) names.push("Ctrl");
  if (mods.has("alt")) names.push("Alt");
  if (mods.has("shift")) names.push("Shift");
  if (mods.has("super")) names.push("Win");
  names.push(keyLabel(code));
  return names.join("+");
}

/** The parts of a KeyboardEvent a hotkey is made of. */
export interface KeyPress {
  code: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

/** The keys a key press names, written the Rust side's way; null while only modifiers are down. */
export function keysFromEvent(event: KeyPress): string | null {
  if (!event.code || MODIFIER_CODES.has(event.code)) return null;
  const mods = [
    event.shiftKey && "shift",
    event.ctrlKey && "control",
    event.altKey && "alt",
    event.metaKey && "super",
  ].filter(Boolean);
  return [...mods, event.code].join("+");
}

/**
 * Whether these keys may stop someone typing a character: on keyboards with an AltGr key,
 * Windows treats Ctrl+Alt as AltGr, so Ctrl+Alt+Q can be "@" on a German layout.
 */
export function mayBlockAltGr(keys: string): boolean {
  const { mods, code } = split(keys);
  return mods.has("control") && mods.has("alt") && CHARACTER_KEY.test(code);
}
