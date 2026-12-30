/**
 * Hotkeys as the Rust side writes them ("control+alt+KeyW": modifiers in the order shift,
 * control, alt, then the key's code as the browser names it) and as people read them ("Ctrl+Alt+W").
 *
 * The browser means a place by its codes, named after a US keyboard: "KeyY" is where a German one
 * has Z. The Rust side asks Windows for keys by what's on them, so its "KeyY" is the Y, wherever
 * that is. `keyCode` is Windows' own number for the key, which goes by what's on it too.
 */
import type { HotkeyStatus } from "./bridge.ts";

/** Windows' numbers for the punctuation keys, which each layout puts signs of its own on. */
const PUNCTUATION: Record<number, string> = {
  186: "Semicolon",
  187: "Equal",
  188: "Comma",
  189: "Minus",
  190: "Period",
  191: "Slash",
  192: "Backquote",
  219: "BracketLeft",
  220: "Backslash",
  221: "BracketRight",
  222: "Quote",
};
/** Two more that some layouts have, which the shortcut library has no name for: it refuses these. */
const NAMELESS: Record<number, string> = { 223: "Oem8", 226: "IntlBackslash" };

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

/** "control+alt+KeyW" as "Ctrl+Alt+W". `sign`: what's on the key here, when the Rust side says. */
export function formatKeys(keys: string, sign?: string): string {
  const { mods, code } = split(keys);
  const names = [];
  if (mods.has("control")) names.push("Ctrl");
  if (mods.has("alt")) names.push("Alt");
  if (mods.has("shift")) names.push("Shift");
  if (mods.has("super")) names.push("Win");
  names.push(sign ?? keyLabel(code));
  return names.join("+");
}

/** An action's keys as people read them; null when it has none. */
export function shownKeys(hotkey: Pick<HotkeyStatus, "keys" | "sign"> | undefined): string | null {
  return hotkey?.keys ? formatKeys(hotkey.keys, hotkey.sign) : null;
}

/** Whether `keys` are `others` with Shift held too, as "take a hook off" usually is to counting one. */
export function withShift(keys: string | null, others: string | null): boolean {
  return !!keys && !!others && keys === `shift+${others}`;
}

/**
 * The keys that enter 0 to 4, in a few words: "Ctrl+Alt+0 to 4" when only the number on them goes
 * up, or else each one that has keys: "F6 for 0, F8 for 1". Null when none has any.
 */
export function countKeysLabel(hotkeys: readonly HotkeyStatus[]): string | null {
  const counts = [0, 1, 2, 3, 4].map((n) => hotkeys.find((h) => h.action === `count-${n}`));
  // "control+alt+Digit3": everything before the number, and the number.
  const parts = counts.map((h) => /^(.*(?:Digit|Numpad|F))(\d+)$/.exec(h?.keys ?? ""));
  const [, before, from] = parts[0] ?? [];
  const inRow = parts.every((p, n) => p && p[1] === before && Number(p[2]) === Number(from) + n);
  if (inRow) return `${shownKeys(counts[0])} to ${keyLabel(split(counts[4]!.keys!).code)}`;
  const each = counts.flatMap((h, n) => {
    const keys = shownKeys(h);
    return keys ? [`${keys} for ${n}`] : [];
  });
  return each.join(", ") || null;
}

/** The parts of a KeyboardEvent a hotkey is made of. */
export interface KeyPress {
  code: string;
  keyCode: number;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

/** The key pressed, by what's on it; by its place where Windows doesn't say (0, or 229 for an IME). */
function keyOf({ code, keyCode }: KeyPress): string {
  if (code.startsWith("Numpad")) return code;
  if (keyCode >= 65 && keyCode <= 90) return `Key${String.fromCharCode(keyCode)}`;
  if (keyCode >= 48 && keyCode <= 57) return `Digit${keyCode - 48}`;
  return PUNCTUATION[keyCode] ?? NAMELESS[keyCode] ?? code;
}

/**
 * Whether this is a numpad number that Windows takes for another key (End, Down, Delete), as it
 * does with Num Lock off and while Shift is held: it would never come as the number it's saved as.
 */
export function numpadIsOff({ code, keyCode }: KeyPress): boolean {
  if (code === "NumpadDecimal") return keyCode === 46;
  return /^Numpad\d$/.test(code) && keyCode !== 0 && (keyCode < 96 || keyCode > 105);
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
  return [...mods, keyOf(event)].join("+");
}
