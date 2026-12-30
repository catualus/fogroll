import { DEFAULT_PREFS, REPEAT_WINDOW, type RoleChoice, type RollPrefs } from "@fogroll/engine";
import { characterOf, initialState, type StreakState } from "@fogroll/streak";
import { describe, expect, it } from "vitest";
import type { Helper } from "./helper.svelte.ts";
import { lookUp, type ShownLoadout } from "./loadout.ts";
import { Roller } from "./roller.svelte.ts";
import { DATA } from "./test-data.ts";

const KILLERS = ["k0", "k1", "k2"];

/** A roller with as much of the helper as it uses. */
function rolling(role: RoleChoice, prefs: Partial<RollPrefs> = {}) {
  const helper = {
    announcement: "",
    data: DATA,
    ironman: null,
    prefs: { ...DEFAULT_PREFS, ...prefs } as RollPrefs,
    shown: null as ShownLoadout | null,
    steam: { skipped: [] as Set<string>[] },
    streak: { ...initialState(), role } as StreakState,
    setPrefs(next: RollPrefs) {
      helper.prefs = next;
    },
    setStreak(next: StreakState) {
      helper.streak = next;
      helper.shown = lookUp(DATA, next.loadout);
    },
  };
  const roller = new Roller(helper as unknown as Helper);
  /** Who comes up in `times` rolls. */
  const met = (times = 25) => {
    const ids = Array.from({ length: times }, () => {
      roller.reroll();
      return characterOf(helper.streak.loadout)!;
    });
    return [...new Set(ids)].sort();
  };
  return { helper, roller, met };
}

describe("the first loadout", () => {
  it("is rolled only when nothing is on show, and said", () => {
    const { helper, roller } = rolling("killer");
    roller.first();
    const { loadout } = helper.streak;
    expect(helper.announcement).toMatch(/^New loadout: Character k\d, with Perk /);
    helper.announcement = "";
    roller.first();
    expect(helper.streak.loadout).toBe(loadout);
    expect(helper.announcement).toBe("");
  });

  it("isn't announced when there can't be one: the page says why", () => {
    const { helper, roller } = rolling("killer", { banned: KILLERS });
    roller.first();
    expect(helper.announcement).toBe("");
    expect(roller.problem).toMatch(/^No killer can be rolled\./);
    helper.setPrefs(DEFAULT_PREFS);
    roller.reroll();
    expect(roller.problem).toBeNull();
  });

  it("no longer can't be there once a killer is unbanned, or the side changed", () => {
    const { helper, roller } = rolling("killer", { banned: KILLERS });
    roller.reroll();
    expect(roller.problem).not.toBeNull();
    roller.unban("k1");
    expect(roller.problem).toBeNull();
    helper.setPrefs({ ...DEFAULT_PREFS, banned: KILLERS });
    roller.reroll();
    expect(roller.problem).not.toBeNull();
    helper.streak = { ...helper.streak, role: "any" };
    expect(roller.problem).toBeNull();
  });
});

describe("banning and skipping", () => {
  it("rolls something else there, and can be taken back", () => {
    const { helper, roller, met } = rolling("killer");
    roller.reroll();
    const { id, name } = helper.shown!.character;
    const perks = helper.shown!.perks.map((p) => p.id);
    roller.dropFrom("character", id, name, "ban");
    expect(helper.prefs.banned).toEqual([id]);
    expect(roller.lastDrop).toMatchObject({ id, name, how: "ban" });
    expect(helper.shown!.character.id).not.toBe(id);
    // The rest of the build stays.
    expect(helper.shown!.perks.map((p) => p.id)).toEqual(perks);
    expect(met()).not.toContain(id);
    roller.unban(id);
    expect(helper.prefs.banned).toEqual([]);
    expect(met(60)).toContain(id);
  });

  it("only this session for a skip, which gives way when nothing else is left", () => {
    const { helper, roller, met } = rolling("killer");
    roller.reroll();
    roller.dropFrom("character", "k0", "Character k0", "skip");
    expect(helper.prefs.banned).toEqual([]);
    expect(roller.lastDrop?.how).toBe("skip");
    expect(met()).toEqual(["k1", "k2"]);
    roller.avoided = new Set(KILLERS);
    expect(met(60)).toEqual(KILLERS);
    roller.unban("k0");
    expect([...roller.avoided]).toEqual(["k1", "k2"]);
    expect(met()).toEqual(["k0"]);
  });

  it("brings the loadout back when it's undone", () => {
    const { helper, roller } = rolling("killer");
    for (const how of ["ban", "skip"] as const) {
      roller.reroll();
      const { loadout } = helper.streak;
      const { id, name } = helper.shown!.perks[1]!;
      roller.dropFrom(1, id, name, how);
      expect(helper.streak.loadout).not.toBe(loadout);
      roller.undoDrop();
      expect(helper.streak.loadout).toBe(loadout);
      expect(helper.announcement).toBe(
        `Took back the ${how}, and ${name} is in your loadout again.`,
      );
      expect(helper.prefs.banned).toEqual([]);
      expect(roller.avoided.size).toBe(0);
      expect(roller.lastDrop).toBeNull();
    }
  });

  it("leaves a loadout that changed since when it's undone", () => {
    const { helper, roller } = rolling("killer");
    roller.reroll();
    const { id, name } = helper.shown!.perks[1]!;
    roller.dropFrom(1, id, name, "ban");
    // As from another device.
    helper.setStreak({ ...helper.streak, loadout: "c=k1" });
    roller.undoDrop();
    expect(helper.streak.loadout).toBe("c=k1");
    expect(helper.announcement).toBe("Took back the ban.");
    expect(helper.prefs.banned).toEqual([]);
  });

  it("is one or the other, and once", () => {
    const { helper, roller } = rolling("killer");
    const drop = (how: "ban" | "skip") => {
      helper.setStreak({ ...helper.streak, loadout: "c=k0&p=kg0.kg1" });
      roller.dropFrom(0, "kg0", "Perk kg0", how);
    };
    drop("skip");
    drop("ban");
    expect(helper.prefs.banned).toEqual(["kg0"]);
    expect(roller.avoided.size).toBe(0);
    // Taken back, it's skipped as it was.
    roller.undoDrop();
    expect(helper.prefs.banned).toEqual([]);
    expect([...roller.avoided]).toEqual(["kg0"]);
    drop("ban");
    // On show again though it's banned, as in an older loadout: nothing new to take back.
    for (const how of ["ban", "skip"] as const) {
      drop(how);
      expect(helper.prefs.banned).toEqual(["kg0"]);
      expect(roller.avoided.size).toBe(0);
      expect(roller.lastDrop).toBeNull();
    }
  });

  it("isn't for an empty slot, or the killer Ironman picked", () => {
    const { helper, roller } = rolling("killer");
    roller.reroll();
    const { loadout } = helper.streak;
    roller.dropFrom("item", "none", "No item", "ban");
    helper.streak = { ...helper.streak, mode: "ironman" };
    expect(roller.canChange("character")).toBe(false);
    expect(roller.canChange(0)).toBe(true);
    roller.dropFrom("character", helper.shown!.character.id, "", "ban");
    roller.rerollSlot("character");
    expect(helper.streak.loadout).toBe(loadout);
    expect(helper.prefs.banned).toEqual([]);
  });

  it("isn't for the perks of an Adept build, which come with the character", () => {
    const { helper, roller } = rolling("killer", { challenge: "adept" });
    roller.reroll();
    const { loadout } = helper.streak;
    const { id, name } = helper.shown!.perks[0]!;
    expect(roller.canChange(0)).toBe(false);
    expect(roller.canChange("offering")).toBe(true);
    roller.dropFrom(0, id, name, "ban");
    roller.rerollSlot(0);
    expect(helper.streak.loadout).toBe(loadout);
    expect(helper.prefs.banned).toEqual([]);
    expect(roller.canChange("character")).toBe(true);
  });
});

describe("a challenge chosen on the website since the roll", () => {
  it("waits for the next loadout, and changes nothing with one slot", () => {
    const { helper, roller } = rolling("killer");
    roller.reroll();
    const { perks } = helper.shown!;
    helper.prefs = { ...helper.prefs, challenge: "adept" };
    roller.rerollSlot("offering");
    expect(helper.shown).toMatchObject({ perks, challenge: null });
    roller.rerollSlot(0);
    expect(helper.shown!.perks.slice(1)).toEqual(perks.slice(1));
    expect(helper.shown!.challenge).toBeNull();
    const now = helper.shown!.perks;
    roller.rerollSlot("character");
    expect(helper.shown).toMatchObject({ perks: now, challenge: null });
    roller.reroll();
    expect(helper.shown!.adept).toBe(true);
  });
});

describe("what a roll leaves out", () => {
  it("is the last few characters, with no repeats", () => {
    const { helper, roller } = rolling("survivor", { noRepeats: true });
    const last: string[] = [];
    for (let i = 0; i < 40; i++) {
      roller.reroll();
      const { id } = helper.shown!.character;
      expect(last.slice(0, REPEAT_WINDOW)).not.toContain(id);
      last.unshift(id);
    }
  });

  it("stays the last loadouts' characters after single re-rolls, with no repeats", () => {
    const { helper, roller } = rolling("killer", { noRepeats: true });
    for (let i = 0; i < 40; i++) {
      roller.reroll();
      const first = helper.shown!.character.id;
      roller.reroll();
      const second = helper.shown!.character.id;
      for (const slot of [0, 1, 2, "offering"] as const) roller.rerollSlot(slot);
      expect(helper.shown!.character.id).toBe(second);
      roller.reroll();
      // With three killers, the one that's left.
      expect([first, second]).not.toContain(helper.shown!.character.id);
    }
  });

  it("is what's skipped for now, though no repeats can't be kept", () => {
    const { helper, roller, met } = rolling("killer", { noRepeats: true });
    roller.reroll();
    const { id, name } = helper.shown!.character;
    roller.dropFrom("character", id, name, "skip");
    expect(met(60)).toEqual(KILLERS.filter((k) => k !== id));
  });

  it("is whoever has no Adept to earn, in the Adept challenge and while there's anyone else", () => {
    const { helper, met } = rolling("killer", { challenge: "adept" });
    const without = new Set(["k0"]);
    helper.steam.skipped = [without, new Set(["k1"])];
    expect(met()).toEqual(["k2"]);
    // All earned: those come back, and whoever has no Adept at all still doesn't.
    helper.steam.skipped = [without, new Set(["k1", "k2"])];
    expect(met(60)).toEqual(["k1", "k2"]);
    helper.steam.skipped = [new Set(KILLERS), new Set()];
    expect(met(60)).toEqual(KILLERS);
    helper.steam.skipped = [without, new Set(["k1"])];
    helper.setPrefs(DEFAULT_PREFS);
    expect(met(60)).toEqual(KILLERS);
  });
});
