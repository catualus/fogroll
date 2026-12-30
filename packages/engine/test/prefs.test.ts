import { describe, expect, it } from "vitest";
import {
  DEFAULT_PREFS,
  isDefaultPrefs,
  mergePrefs,
  parsePrefs,
  readsPrefs,
  recentIds,
  rollSettingsFrom,
  serializePrefs,
} from "../src/index.ts";

describe("roll preferences", () => {
  it("come back as they were saved", () => {
    const prefs = {
      owned: ["meg", "dwight"],
      perkPool: "owned" as const,
      banned: [],
      noRepeats: true,
      filters: { bloodwebOnly: false, skipRetired: true, skipEvents: false, allowNoItem: false },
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

  it("say which versions they can be read from, so sync leaves a newer one alone", () => {
    expect(readsPrefs(serializePrefs(DEFAULT_PREFS))).toBe(true);
    for (const raw of ["", "{", "null", '{"version":2}']) expect(readsPrefs(raw)).toBe(false);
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
    expect([...rollSettingsFrom(prefs, "killer").bannedIds!].sort()).toEqual(["a", "b"]);
  });

  it("carry no repeats only when it's on, and gather the recent rolls' ids", () => {
    expect(serializePrefs(DEFAULT_PREFS)).not.toContain("noRepeats");
    expect(parsePrefs(serializePrefs({ ...DEFAULT_PREFS, noRepeats: true })).noRepeats).toBe(true);
    const recent = [
      { characterId: "a", perkIds: ["p1", null] },
      null,
      { characterId: "b", perkIds: ["p2"] },
      { characterId: "too-old", perkIds: ["p9"] },
    ];
    const groups = [new Set(["a", "p1"]), new Set(), new Set(["b", "p2"])];
    expect(recentIds(recent)).toEqual(groups);
    expect(rollSettingsFrom(DEFAULT_PREFS, "any").avoidIds).toEqual([]);
    expect(rollSettingsFrom(DEFAULT_PREFS, "any", recentIds(recent)).avoidIds).toEqual(groups);
  });

  it("carry event offerings only when they're rolled, and leave them out as before without", () => {
    expect(serializePrefs(DEFAULT_PREFS)).not.toContain("skipEvents");
    expect(parsePrefs(serializePrefs(DEFAULT_PREFS)).filters.skipEvents).toBe(true);
    const rolled = { ...DEFAULT_PREFS, filters: { ...DEFAULT_PREFS.filters, skipEvents: false } };
    expect(parsePrefs(serializePrefs(rolled))).toEqual(rolled);
    expect(isDefaultPrefs(rolled)).toBe(false);
    expect(mergePrefs(DEFAULT_PREFS, DEFAULT_PREFS, rolled)).toEqual(rolled);
  });

  it("merge what two devices changed, one thing at a time", () => {
    const past = { ...DEFAULT_PREFS, owned: ["a", "b"], banned: ["p1", "p2"] };
    const ours = {
      ...past,
      owned: ["a", "b", "c"],
      banned: ["p1", "p2", "p3"],
      noRepeats: true,
      challenge: "fewer" as const,
    };
    const theirs = {
      ...past,
      owned: ["b"],
      banned: ["p2", "p4"],
      perkPool: "owned" as const,
      filters: { ...past.filters, skipRetired: !past.filters.skipRetired },
    };
    const merged = mergePrefs(past, ours, theirs);
    expect(merged).toEqual({
      owned: ["b", "c"],
      banned: ["p2", "p3", "p4"],
      noRepeats: true,
      challenge: "fewer",
      perkPool: "owned",
      filters: theirs.filters,
    });
    expect(mergePrefs(past, theirs, ours)).toEqual(merged);
    expect(mergePrefs(past, past, theirs)).toEqual(theirs);
  });

  it("merge owned characters when one side, or both before, had no list", () => {
    const all = DEFAULT_PREFS;
    const some = (...owned: string[]) => ({ ...all, owned });
    // All owned before, and each left some out: those are gone.
    expect(mergePrefs(all, some("a", "b"), some("b", "c")).owned).toEqual(["b"]);
    // Never nobody: then ours stays.
    expect(mergePrefs(all, some("a"), some("c")).owned).toEqual(["a"]);
    expect(mergePrefs(all, some("a"), all).owned).toEqual(["a"]);
    expect(mergePrefs(all, all, some("a")).owned).toEqual(["a"]);
    expect(mergePrefs(some("a", "b"), some("b", "a"), all).owned).toBeNull();
    // Both changed: ours.
    expect(mergePrefs(some("a"), all, some("a", "b")).owned).toBeNull();
    expect(mergePrefs(some("a"), some("a", "b"), all).owned).toEqual(["a", "b"]);
  });

  it("know the defaults, and turn into roll settings", () => {
    expect(isDefaultPrefs(parsePrefs(null))).toBe(true);
    expect(isDefaultPrefs({ ...DEFAULT_PREFS, perkPool: "owned" })).toBe(false);
    const settings = rollSettingsFrom({ ...DEFAULT_PREFS, owned: ["meg"] }, "survivor");
    expect(settings.role).toBe("survivor");
    expect([...settings.ownedCharacterIds!]).toEqual(["meg"]);
  });
});
