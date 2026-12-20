import { describe, expect, it } from "vitest";
import {
  DEFAULT_PREFS,
  isDefaultPrefs,
  parsePrefs,
  rollSettingsFrom,
  serializePrefs,
} from "../src/index.ts";

describe("roll preferences", () => {
  it("come back as they were saved", () => {
    const prefs = {
      owned: ["meg", "dwight"],
      perkPool: "owned" as const,
      banned: [],
      filters: { bloodwebOnly: false, skipRetired: true, allowNoItem: false },
      challenge: "themed" as const,
    };
    expect(parsePrefs(serializePrefs(prefs))).toEqual({ ...prefs, owned: ["dwight", "meg"] });
  });

  it("carry the challenge, and read as before without one", () => {
    expect(serializePrefs(DEFAULT_PREFS)).not.toContain("challenge");
    expect(parsePrefs(serializePrefs({ ...DEFAULT_PREFS, challenge: "adept" })).challenge).toBe(
      "adept",
    );
    expect(parsePrefs(JSON.stringify({ version: 1, challenge: "hard" })).challenge).toBe("none");
    expect(rollSettingsFrom({ ...DEFAULT_PREFS, challenge: "fewer" }, "any").challenge).toBe(
      "fewer",
    );
  });

  it("give the same text for the same preferences, whatever the order", () => {
    const a = serializePrefs({ ...DEFAULT_PREFS, owned: ["b", "a", "a"] });
    const b = serializePrefs({ ...DEFAULT_PREFS, owned: ["a", "b"] });
    expect(a).toBe(b);
  });

  it("fall back to the defaults for anything missing or malformed", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("{")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs(JSON.stringify({ version: 2, perkPool: "owned" }))).toEqual(DEFAULT_PREFS);
    expect(
      parsePrefs(
        JSON.stringify({ version: 1, owned: [1], perkPool: "x", filters: { skipRetired: false } }),
      ),
    ).toEqual({ ...DEFAULT_PREFS, filters: { ...DEFAULT_PREFS.filters, skipRetired: false } });
  });

  it("carry banned perks, sorted, and read as before when there are none", () => {
    const prefs = { ...DEFAULT_PREFS, banned: ["b", "a", "b"] };
    expect(parsePrefs(serializePrefs(prefs)).banned).toEqual(["a", "b"]);
    expect(serializePrefs(DEFAULT_PREFS)).not.toContain("banned");
    expect(parsePrefs(JSON.stringify({ version: 1, banned: [3] })).banned).toEqual([]);
    expect(isDefaultPrefs({ ...DEFAULT_PREFS, banned: ["a"] })).toBe(false);
    expect([...rollSettingsFrom(prefs, "killer").bannedPerkIds!].sort()).toEqual(["a", "b"]);
  });

  it("know the defaults, and turn into roll settings", () => {
    expect(isDefaultPrefs(parsePrefs(null))).toBe(true);
    expect(isDefaultPrefs({ ...DEFAULT_PREFS, perkPool: "owned" })).toBe(false);
    const settings = rollSettingsFrom({ ...DEFAULT_PREFS, owned: ["meg"] }, "survivor");
    expect(settings.role).toBe("survivor");
    expect([...settings.ownedCharacterIds!]).toEqual(["meg"]);
  });
});
