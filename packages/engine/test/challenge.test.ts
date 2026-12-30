import { describe, expect, it } from "vitest";
import {
  challengeLabel,
  createIndex,
  decodeLoadout,
  describeRollError,
  encodeLoadout,
  lockLoadout,
  locksAround,
  PERK_SLOTS,
  rerollSlot,
  roll,
  rollablePerks,
  type Challenge,
  type Loadout,
  type RollResult,
  type RollSettings,
} from "../src/index.ts";
import { makeSnapshot } from "./fixture.ts";

// The fixture's perks have no categories; give each one of three, so every theme has enough.
const snapshot = makeSnapshot();
Object.values(snapshot.perks).forEach((perk, i) => {
  perk.categories = [["alpha", "beta", "gamma"][i % 3] as string];
});
const index = createIndex(snapshot);

const settings = (challenge: Challenge, role: RollSettings["role"] = "any"): RollSettings => ({
  role,
  ownedCharacterIds: null,
  perkPool: "all",
  challenge,
});

function ok(result: RollResult): Loadout {
  if (!result.ok) throw new Error(describeRollError(result.error));
  return result.loadout;
}

const perksOf = (loadout: Loadout) =>
  loadout.perkIds.flatMap((id) => (id ? [snapshot.perks[id]!] : []));
const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919);

describe("challenges", () => {
  it("leave the loadout as before with no challenge", () => {
    const loadout = ok(roll(index, settings("none"), 1));
    expect("challenge" in loadout).toBe(false);
    expect(loadout.perkIds.every((id) => id !== null)).toBe(true);
  });

  it("themed: four perks of one category, kept when one slot is re-rolled", () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const loadout = ok(roll(index, settings("themed"), seed));
      if (loadout.challenge?.kind !== "themed") throw new Error("no theme");
      const category = loadout.challenge.category;
      expect(perksOf(loadout)).toHaveLength(PERK_SLOTS);
      expect(perksOf(loadout).every((p) => p.categories.includes(category))).toBe(true);

      const again = ok(rerollSlot(index, settings("themed"), loadout, 2, seed + 1));
      expect(again.challenge).toEqual(loadout.challenge);
      expect(perksOf(again).every((p) => p.categories.includes(category))).toBe(true);
    }
  });

  it("themed: says so when no category has enough perks", () => {
    const owned = new Set(["s0"]);
    const result = roll(
      index,
      { ...settings("themed", "survivor"), ownedCharacterIds: owned, perkPool: "owned" },
      1,
      {},
    );
    // s0's three perks plus the general ones still make a theme; banning the generals doesn't.
    expect(result.ok).toBe(true);
    const banned = new Set(Object.keys(snapshot.perks).filter((id) => id.startsWith("sg")));
    const none = roll(
      index,
      {
        ...settings("themed", "survivor"),
        ownedCharacterIds: owned,
        perkPool: "owned",
        bannedIds: banned,
      },
      1,
    );
    expect(none).toEqual({ ok: false, error: { code: "no-theme", role: "survivor", needed: 4 } });
  });

  it("adept: the character's own perks and an empty fourth slot, whatever the locks", () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const loadout = ok(roll(index, settings("adept"), seed, { perkIds: ["sg0"] }));
      const character = snapshot.characters[loadout.characterId]!;
      expect(loadout.perkIds).toEqual([...character.perkIds, null]);
      expect(loadout.challenge).toEqual({ kind: "adept" });

      // Another character, but never of the other side, though nothing locked says which it is.
      const other = ok(rerollSlot(index, settings("adept"), loadout, "character", seed + 1));
      expect(other.role).toBe(loadout.role);
      expect(other.perkIds).toEqual([...snapshot.characters[other.characterId]!.perkIds, null]);
    }
  });

  it("general: only perks without an owner", () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const loadout = ok(roll(index, settings("general"), seed));
      expect(perksOf(loadout)).toHaveLength(PERK_SLOTS);
      expect(perksOf(loadout).every((p) => p.ownerId === null)).toBe(true);
      expect(loadout.challenge).toEqual({ kind: "general" });
    }
  });

  it("fewer: 0 to 3 perks from the first slot on, each count turning up", () => {
    const counts = new Set<number>();
    for (const seed of SEEDS) {
      const loadout = ok(roll(index, settings("fewer"), seed));
      if (loadout.challenge?.kind !== "fewer") throw new Error("no count");
      const { count } = loadout.challenge;
      counts.add(count);
      expect(loadout.perkIds.slice(0, count).every((id) => id !== null)).toBe(true);
      expect(loadout.perkIds.slice(count).every((id) => id === null)).toBe(true);
      if (count > 0) {
        const again = ok(rerollSlot(index, settings("fewer"), loadout, 0, seed + 1));
        expect(again.challenge).toEqual(loadout.challenge);
      }
    }
    expect([...counts].sort()).toEqual([0, 1, 2, 3]);
  });

  it("draw afresh on a full roll with locks, following the settings", () => {
    const themed = ok(roll(index, settings("themed"), 5));
    const adept = ok(roll(index, settings("adept"), 6, lockLoadout(themed, new Set([0, 1, 2]))));
    expect(adept.challenge).toEqual({ kind: "adept" });

    // A locked perk keeps its slot, and the theme is one it belongs to.
    for (const seed of SEEDS.slice(0, 30)) {
      const again = ok(
        roll(index, settings("themed"), seed, lockLoadout(themed, new Set(["character", 1, 2, 3]))),
      );
      if (again.challenge?.kind !== "themed") throw new Error("no theme");
      expect(again.perkIds[0]).toBe(themed.perkIds[0]);
      const category = again.challenge.category;
      expect(perksOf(again).every((p) => p.categories.includes(category))).toBe(true);
    }
  });

  it("stay the loadout's own when one slot is re-rolled, whatever the settings say", () => {
    for (const own of ["none", "themed", "adept", "general", "fewer"] as const) {
      for (const set of ["none", "themed", "adept", "general", "fewer"] as const) {
        for (const seed of SEEDS.slice(0, 20)) {
          const before = ok(roll(index, settings(own), seed));
          const after = ok(rerollSlot(index, settings(set), before, "offering", seed + 1));
          expect(after).toEqual({ ...before, offeringId: after.offeringId });
          const other = ok(rerollSlot(index, settings(set), before, "character", seed + 1));
          expect(other.challenge).toEqual(before.challenge);
          if (own !== "adept") expect(other.perkIds).toEqual(before.perkIds);
        }
      }
    }
  });

  it("themed: hold with only as many perks as slots", () => {
    // All of alpha's survivor perks but these four are banned.
    const alpha = index.perks.survivor.filter((p) => p.categories.includes("alpha")).slice(0, 4);
    const banned = new Set(
      index.perks.survivor
        .filter((p) => p.categories.includes("alpha") && !alpha.includes(p))
        .map((p) => p.id),
    );
    const few = { ...settings("themed", "survivor"), bannedIds: banned };
    const locks = { perkIds: alpha.map((p) => p.id), challenge: null };
    const before = {
      ...ok(roll(index, few, 1, locks)),
      challenge: { kind: "themed", category: "alpha" } as const,
    };
    for (const seed of SEEDS.slice(0, 50)) {
      // Neither another slot nor the perk itself, for which there's no other, changes the theme.
      const offering = ok(rerollSlot(index, few, before, "offering", seed));
      expect(offering).toEqual({ ...before, offeringId: offering.offeringId });
      expect(ok(rerollSlot(index, few, before, 1, seed))).toEqual(before);
      // Nor does a skipped perk, but a banned one has to go.
      const avoidIds = [new Set([before.perkIds[1]!])];
      expect(ok(rerollSlot(index, { ...few, avoidIds }, before, 1, seed))).toEqual(before);
      const bannedIds = new Set([...banned, before.perkIds[1]!]);
      const without = ok(rerollSlot(index, { ...few, bannedIds }, before, 1, seed));
      expect(without.perkIds[1]).not.toBe(before.perkIds[1]);
      expect(without.challenge).toBeUndefined();
    }
  });

  it("themed: isn't called a theme when the locked perks share none", () => {
    const [a, b] = ["alpha", "beta"].map(
      (c) => index.perks.killer.find((p) => p.categories.includes(c))!.id,
    );
    for (const seed of SEEDS.slice(0, 20)) {
      const loadout = ok(roll(index, settings("themed"), seed, { perkIds: [a, b] }));
      expect(loadout.perkIds.slice(0, 2)).toEqual([a, b]);
      expect(loadout.challenge).toBeUndefined();
    }
  });

  it("adept: say which locked perks it left out", () => {
    const own = snapshot.characters["s0"]!.perkIds;
    const result = roll(index, settings("adept"), 1, {
      characterId: "s0",
      perkIds: ["sg0", own[0]],
    });
    expect(result.ok && result.ignoredLocks).toEqual(["sg0"]);
  });

  it("make way for a perk to roll around", () => {
    const own = snapshot.perks[snapshot.characters["s0"]!.perkIds[0]!]!;
    const general = snapshot.perks["sg0"]!;
    const around = (challenge: Challenge, perk = own, more: Partial<RollSettings> = {}) => {
      const using = { ...settings(challenge), ...more };
      const { locks, without } = locksAround(index, using, perk);
      const loadout = ok(roll(index, using, 1, locks));
      expect(loadout.perkIds).toContain(perk.id);
      return { loadout, without };
    };
    for (const challenge of ["none", "themed", "fewer"] as const) {
      expect(around(challenge).without).toBeNull();
      expect(around(challenge, general).without).toBeNull();
    }
    // Adept has it with its own character, unless they can't be rolled.
    expect(around("adept")).toMatchObject({
      loadout: { characterId: "s0", challenge: { kind: "adept" } },
      without: null,
    });
    const elsewhere = around("adept", own, { ownedCharacterIds: new Set(["s1"]) });
    expect(elsewhere).toMatchObject({ loadout: { characterId: "s1" }, without: "adept" });
    expect(elsewhere.loadout.challenge).toBeUndefined();
    expect(around("adept", general).without).toBe("adept");
    expect(around("general").without).toBe("general");
    expect(around("general", general).loadout.challenge).toEqual({ kind: "general" });
  });

  it("come back the same from a share link, and an old link comes back without one", () => {
    for (const challenge of ["themed", "adept", "general", "fewer"] as const) {
      for (const seed of SEEDS.slice(0, 20)) {
        const loadout = ok(roll(index, settings(challenge), seed));
        const locks = decodeLoadout(encodeLoadout(loadout));
        // Opened under other settings, the link still wins.
        expect(ok(roll(index, settings("none"), seed + 1, locks ?? {}))).toEqual(loadout);
      }
    }
    const plain = ok(roll(index, settings("none"), 3));
    expect(
      ok(roll(index, settings("fewer"), 4, decodeLoadout(encodeLoadout(plain)) ?? {})),
    ).toEqual(plain);
  });

  it("count the perks a roll can bring, and tell when one would fail", () => {
    const all = Object.values(snapshot.perks).filter((p) => p.role === "survivor");
    const general = all.filter((p) => p.ownerId === null).map((p) => p.id);
    const count = (challenge: Challenge, more: Partial<RollSettings> = {}) => {
      const using = { ...settings(challenge, "survivor"), ...more };
      const { perks, lacks } = rollablePerks(index, using, "survivor");
      // What it says is what a roll does.
      const results = SEEDS.slice(0, 50).map((seed) => roll(index, using, seed));
      const error = { perks: "not-enough-perks", theme: "no-theme" };
      for (const result of results) {
        expect(result.ok ? null : result.error.code).toBe(lacks && error[lacks]);
        const ids = result.ok ? result.loadout.perkIds.filter((id) => id !== null) : [];
        expect(perks.map((p) => p.id)).toEqual(expect.arrayContaining(ids));
      }
      return [perks.length, lacks];
    };
    // The fixture has 18 of characters and 10 general ones, one of those turned off.
    expect(count("none")).toEqual([27, null]);
    expect(count("general")).toEqual([9, null]);
    expect(count("adept")).toEqual([18, null]);
    expect(count("themed")).toEqual([27, null]);

    // With two general perks left there's no build of general ones, but one of any.
    expect(count("general", { bannedIds: new Set(general.slice(2)) })).toEqual([2, "perks"]);
    expect(count("none", { bannedIds: new Set(general.slice(2)) })).toEqual([20, null]);

    // With two of any kind left, Adept and Fewer still work.
    const bannedIds = new Set(all.slice(2).map((p) => p.id));
    expect(count("none", { bannedIds })).toEqual([2, "perks"]);
    expect(count("fewer", { bannedIds })).toEqual([2, null]);
    expect(count("adept", { bannedIds })).toEqual([18, null]);
    expect(count("themed", { bannedIds })).toEqual([0, "theme"]);
    expect(count("adept", { ownedCharacterIds: new Set(["s0"]) })).toEqual([3, null]);
  });

  it("have short labels", () => {
    expect(challengeLabel({ kind: "themed", category: "tracking" })).toBe("Themed: Tracking");
    expect(challengeLabel({ kind: "fewer", count: 0 })).toBe("No perks");
    expect(challengeLabel({ kind: "fewer", count: 1 })).toBe("Fewer perks: 1");
    expect(challengeLabel({ kind: "general" })).toBe("General perks only");
  });
});
