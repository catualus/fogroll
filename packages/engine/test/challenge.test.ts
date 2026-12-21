import { describe, expect, it } from "vitest";
import {
  challengeLabel,
  createIndex,
  decodeLoadout,
  describeRollError,
  encodeLoadout,
  lockLoadout,
  PERK_SLOTS,
  rerollSlot,
  roll,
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

  it("follow the settings again when they change before a slot re-roll", () => {
    const themed = ok(roll(index, settings("themed"), 5));
    const after = ok(rerollSlot(index, settings("general"), themed, 0, 6));
    expect(after.challenge).toEqual({ kind: "general" });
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

  it("have short labels", () => {
    expect(challengeLabel({ kind: "themed", category: "tracking" })).toBe("Themed: Tracking");
    expect(challengeLabel({ kind: "fewer", count: 0 })).toBe("No perks");
    expect(challengeLabel({ kind: "fewer", count: 1 })).toBe("Fewer perks: 1");
    expect(challengeLabel({ kind: "general" })).toBe("General perks only");
  });
});
