import { describe, expect, it } from "vitest";
import type { HotkeyAction, HotkeyStatus } from "../src/lib/bridge.ts";
import {
  countKeysLabel,
  formatKeys,
  keysFromEvent,
  numpadIsOff,
  shownKeys,
  withShift,
  type KeyPress,
} from "../src/lib/keys.ts";

/** The count hotkeys, from 0 on. */
const counts = (...keys: (string | null)[]) =>
  keys.map((k, n): HotkeyStatus => {
    const action = `count-${n}` as HotkeyAction;
    return { action, keys: k, registered: true, typing: false };
  });

describe("the keys on the result buttons", () => {
  it("are shortened when only the number goes up", () => {
    const row = (write: (n: number) => string) =>
      countKeysLabel(counts(...[0, 1, 2, 3, 4].map(write)));
    expect(row((n) => `control+alt+Digit${n}`)).toBe("Ctrl+Alt+0 to 4");
    expect(row((n) => `alt+Numpad${n}`)).toBe("Alt+Num 0 to Num 4");
    expect(row((n) => `F${n + 6}`)).toBe("F6 to F10");
  });

  it("are each named when they don't go up, and those without any left out", () => {
    const digits = ["control+Digit0", "control+Digit1", "control+Digit2", "control+Digit3"];
    expect(countKeysLabel(counts(...digits, "F9"))).toBe(
      "Ctrl+0 for 0, Ctrl+1 for 1, Ctrl+2 for 2, Ctrl+3 for 3, F9 for 4",
    );
    expect(countKeysLabel(counts(...digits, "alt+Digit4"))).toMatch(/, Alt\+4 for 4$/);
    expect(countKeysLabel(counts("F6", null, "F8", null, null))).toBe("F6 for 0, F8 for 2");
    expect(countKeysLabel(counts(null, null, null, null, null))).toBeNull();
    expect(countKeysLabel([])).toBeNull();
  });

  it("are the same with Shift only when nothing else differs", () => {
    expect(withShift("shift+control+alt+KeyK", "control+alt+KeyK")).toBe(true);
    expect(withShift("shift+F7", "F7")).toBe(true);
    expect(withShift("shift+control+alt+KeyK", "F7")).toBe(false);
    expect(withShift("shift+F7", null)).toBe(false);
    expect(withShift(null, "F7")).toBe(false);
  });
});

/** A key at the place a US keyboard calls `code`; `keyCode`, Windows' number for what's on it. */
const press = (code: string, keyCode: number, mods: Partial<KeyPress> = {}): KeyPress => ({
  code,
  keyCode,
  shiftKey: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  ...mods,
});
const CTRL = { ctrlKey: true };

describe("hotkey names", () => {
  it("reads the Rust side's keys", () => {
    expect(formatKeys("control+alt+KeyW")).toBe("Ctrl+Alt+W");
    expect(formatKeys("shift+control+Digit3")).toBe("Ctrl+Shift+3");
    expect(formatKeys("alt+Numpad1")).toBe("Alt+Num 1");
    expect(formatKeys("F13")).toBe("F13");
    expect(formatKeys("control+alt+BracketLeft")).toBe("Ctrl+Alt+[");
  });

  it("calls a punctuation key what's on it here", () => {
    expect(shownKeys({ keys: "control+alt+Semicolon", sign: "Ü" })).toBe("Ctrl+Alt+Ü");
    expect(shownKeys({ keys: "control+alt+KeyW" })).toBe("Ctrl+Alt+W");
    expect(shownKeys({ keys: null })).toBeNull();
    expect(shownKeys(undefined)).toBeNull();
  });

  it("writes a key press the way the Rust side does", () => {
    expect(keysFromEvent(press("KeyW", 87, { ctrlKey: true, altKey: true }))).toBe(
      "control+alt+KeyW",
    );
    expect(keysFromEvent(press("Digit0", 48, { shiftKey: true, ctrlKey: true }))).toBe(
      "shift+control+Digit0",
    );
    expect(keysFromEvent(press("F13", 124))).toBe("F13");
    expect(keysFromEvent(press("Numpad1", 97, CTRL))).toBe("control+Numpad1");
    expect(keysFromEvent(press("NumpadAdd", 107, CTRL))).toBe("control+NumpadAdd");
    expect(keysFromEvent(press("ArrowUp", 38, CTRL))).toBe("control+ArrowUp");
  });

  it("goes by what's on the key, wherever the keyboard has it", () => {
    // German: Z where a US keyboard has Y, and Ü on its [, which Windows numbers like the US ;.
    expect(keysFromEvent(press("KeyY", 90, CTRL))).toBe("control+KeyZ");
    expect(keysFromEvent(press("BracketLeft", 186, CTRL))).toBe("control+Semicolon");
    // French: A on Q, M on the semicolon, and the digits where they are.
    expect(keysFromEvent(press("KeyQ", 65, CTRL))).toBe("control+KeyA");
    expect(keysFromEvent(press("Semicolon", 77, CTRL))).toBe("control+KeyM");
    expect(keysFromEvent(press("Digit1", 49, CTRL))).toBe("control+Digit1");
    // Two keys the shortcut library can't ask for, whatever their place.
    expect(keysFromEvent(press("Slash", 223, CTRL))).toBe("control+Oem8");
    expect(keysFromEvent(press("IntlBackslash", 226, CTRL))).toBe("control+IntlBackslash");
  });

  it("goes by the key's place when Windows doesn't say what's on it", () => {
    expect(keysFromEvent(press("KeyW", 0, CTRL))).toBe("control+KeyW");
    expect(keysFromEvent(press("KeyW", 229, CTRL))).toBe("control+KeyW");
  });

  it("waits while only modifiers are down", () => {
    expect(keysFromEvent(press("ControlLeft", 17, CTRL))).toBeNull();
    expect(keysFromEvent(press("AltRight", 18, { ctrlKey: true, altKey: true }))).toBeNull();
  });

  it("knows a numpad number that Windows takes for another key", () => {
    // As End and Delete, with Num Lock off or Shift held.
    expect(numpadIsOff(press("Numpad1", 35, CTRL))).toBe(true);
    expect(numpadIsOff(press("NumpadDecimal", 46, CTRL))).toBe(true);
    expect(numpadIsOff(press("Numpad1", 97, CTRL))).toBe(false);
    expect(numpadIsOff(press("NumpadDecimal", 110, CTRL))).toBe(false);
    // The real End and Delete, and a numpad key that's never another.
    expect(numpadIsOff(press("End", 35, CTRL))).toBe(false);
    expect(numpadIsOff(press("Delete", 46, CTRL))).toBe(false);
    expect(numpadIsOff(press("NumpadAdd", 107, CTRL))).toBe(false);
  });
});
