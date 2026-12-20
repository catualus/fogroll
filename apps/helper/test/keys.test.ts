import { describe, expect, it } from "vitest";
import { formatKeys, keysFromEvent, mayBlockAltGr, type KeyPress } from "../src/lib/keys.ts";

const press = (code: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  code,
  shiftKey: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  ...mods,
});

describe("hotkey names", () => {
  it("reads the Rust side's keys", () => {
    expect(formatKeys("control+alt+KeyW")).toBe("Ctrl+Alt+W");
    expect(formatKeys("shift+control+Digit3")).toBe("Ctrl+Shift+3");
    expect(formatKeys("alt+Numpad1")).toBe("Alt+Num 1");
    expect(formatKeys("F13")).toBe("F13");
    expect(formatKeys("control+alt+BracketLeft")).toBe("Ctrl+Alt+[");
  });

  it("writes a key press the way the Rust side does", () => {
    expect(keysFromEvent(press("KeyW", { ctrlKey: true, altKey: true }))).toBe("control+alt+KeyW");
    expect(keysFromEvent(press("Digit0", { shiftKey: true, ctrlKey: true }))).toBe(
      "shift+control+Digit0",
    );
    expect(keysFromEvent(press("F13"))).toBe("F13");
  });

  it("waits while only modifiers are down", () => {
    expect(keysFromEvent(press("ControlLeft", { ctrlKey: true }))).toBeNull();
    expect(keysFromEvent(press("AltRight", { ctrlKey: true, altKey: true }))).toBeNull();
  });

  it("flags Ctrl+Alt keys that type characters on AltGr keyboards", () => {
    expect(mayBlockAltGr("control+alt+KeyQ")).toBe(true);
    expect(mayBlockAltGr("control+alt+Digit7")).toBe(true);
    expect(mayBlockAltGr("control+alt+BracketRight")).toBe(true);
    expect(mayBlockAltGr("control+alt+Numpad1")).toBe(false);
    expect(mayBlockAltGr("control+alt+F5")).toBe(false);
    expect(mayBlockAltGr("shift+control+KeyQ")).toBe(false);
  });
});
