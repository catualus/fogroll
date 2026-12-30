import { describe, expect, it } from "vitest";
import {
  formatKeys,
  keysFromEvent,
  numpadIsOff,
  shownKeys,
  type KeyPress,
} from "../src/lib/keys.ts";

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
