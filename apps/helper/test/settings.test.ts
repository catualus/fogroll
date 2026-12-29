import { DEFAULT_PREFS } from "@fogroll/engine";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  parseSettings,
  serializeSettings,
  type Settings,
} from "../src/lib/settings.ts";

/** Nothing left at its default. */
const CHANGED: Settings = {
  overlay: { enabled: false, autoHide: false, corner: "bottom-left", scale: 1.25, opacity: 0.6 },
  phone: { enabled: true, secret: "s".repeat(43) },
  prefs: { ...DEFAULT_PREFS, owned: ["k0"], banned: ["kg1"], noRepeats: true, challenge: "adept" },
  welcomed: true,
  steam: {
    profile: "someone",
    achievements: {
      earned: 3,
      total: 300,
      adepts: ["k0"],
      adeptsListed: ["k0", "k1"],
      recentHours: 1.5,
    },
    checkedAt: 1000,
    skipAdepts: false,
  },
  watch: { on: true, keep: true },
  language: "pt-BR",
  newsSeen: "0.2.11",
  vote: { seconds: 90 },
};
const PARTS = [
  "overlay",
  "phone",
  "prefs",
  "welcomed",
  "steam",
  "watch",
  "language",
  "newsSeen",
  "vote",
] as const;

const file = (settings: Settings) =>
  JSON.parse(serializeSettings(settings)) as Record<string, unknown>;
const read = (fields: Record<string, unknown>) => parseSettings(JSON.stringify(fields));

describe("the saved settings", () => {
  it("come back as they were saved", () => {
    expect(read(file(CHANGED))).toEqual(CHANGED);
    expect(read(file(DEFAULT_SETTINGS))).toEqual(DEFAULT_SETTINGS);
  });

  it("are the defaults without a file, or with one that can't be read", () => {
    for (const text of [null, "", "{", "null", "5", '{"version":2,"welcomed":true}']) {
      expect(parseSettings(text)).toEqual(DEFAULT_SETTINGS);
    }
  });

  it("lose nothing but the part that's missing or damaged", () => {
    for (const part of PARTS) {
      // An older file doesn't have the part at all.
      for (const junk of [undefined, null, 5, "x", [], {}]) {
        const expected = { ...CHANGED, [part]: DEFAULT_SETTINGS[part] };
        expect(read({ ...file(CHANGED), [part]: junk })).toEqual(expected);
      }
    }
  });

  it("give a value that can't be right its default, and keep the ones beside it", () => {
    const overlay = { ...CHANGED.overlay, corner: "middle", scale: 9, opacity: 0.1 };
    expect(read({ ...file(CHANGED), overlay }).overlay).toEqual({
      ...DEFAULT_SETTINGS.overlay,
      enabled: false,
      autoHide: false,
    });
    const phone = { enabled: true, secret: "too short" };
    expect(read({ ...file(CHANGED), phone }).phone).toEqual({ enabled: true, secret: null });
    // Only the lengths there are to choose from.
    expect(read({ ...file(CHANGED), vote: { seconds: 5 } }).vote).toEqual(DEFAULT_SETTINGS.vote);
  });

  it("are written the way every version so far reads them", () => {
    expect(Object.keys(file(DEFAULT_SETTINGS))).toEqual(["version", "overlay", "phone", "prefs"]);
    expect(Object.keys(file(CHANGED))).toEqual(["version", ...PARTS]);
    expect(file(CHANGED).version).toBe(1);
    // The roll settings are a text of their own, the same one that's synced.
    expect(file(DEFAULT_SETTINGS).prefs).toMatch(/^\{"version":1,"owned":null,/);
  });
});
