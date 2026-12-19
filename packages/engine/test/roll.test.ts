import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Snapshot } from "@fogroll/schema";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  createIndex,
  describeRollError,
  PERK_SLOTS,
  perkPoolFor,
  rerollSlot,
  roll,
  type RollResult,
  type RollSettings,
} from "../src/index.ts";
import {
  DISABLED_KILLER,
  DISABLED_PERK,
  GENERAL_SURVIVOR_PERKS,
  makeSnapshot,
  SURVIVORS,
} from "./fixture.ts";

const index = createIndex(makeSnapshot());
const ALL: RollSettings = { role: "any", ownedCharacterIds: null, perkPool: "all" };

function expectOk(result: RollResult) {
  if (!result.ok) throw new Error(`roll failed: ${describeRollError(result.error)}`);
  return result;
}

describe("roll", () => {
  it("gives the same loadout for the same seed and settings", () => {
    for (let seed = 0; seed < 50; seed++) {
      expect(roll(index, ALL, seed)).toEqual(roll(index, ALL, seed));
    }
  });

  it("matches golden vectors (update only on a deliberate algorithm change)", () => {
    // A change here breaks every shared link, so it must be intentional.
    expect(expectOk(roll(index, ALL, 1)).loadout).toEqual({
      role: "survivor",
      characterId: "s0",
      perkIds: ["sps1_0", "sps1_2", "sps2_2", "sg8"],
    });
    expect(expectOk(roll(index, { ...ALL, role: "killer" }, 2026)).loadout).toEqual({
      role: "killer",
      characterId: "k0",
      perkIds: ["kpk1_0", "kg0", "kg3", "kg4"],
    });
  });

  it("rolls both roles when the role is open", () => {
    const roles = new Set(
      Array.from({ length: 100 }, (_, seed) => expectOk(roll(index, ALL, seed)).loadout.role),
    );
    expect(roles).toEqual(new Set(["survivor", "killer"]));
  });

  it("only rolls the role you can play when you own one side only", () => {
    const settings: RollSettings = { ...ALL, ownedCharacterIds: new Set(["s0"]) };
    for (let seed = 0; seed < 50; seed++) {
      const { loadout } = expectOk(roll(index, settings, seed));
      expect(loadout.role).toBe("survivor");
      expect(loadout.characterId).toBe("s0");
    }
  });

  it("never rolls disabled content", () => {
    for (let seed = 0; seed < 2000; seed++) {
      const { loadout } = expectOk(roll(index, ALL, seed));
      expect(loadout.characterId).not.toBe(DISABLED_KILLER);
      expect(loadout.perkIds).not.toContain(DISABLED_PERK);
    }
  });

  it("limits perks to owned characters' perks plus general perks", () => {
    const settings: RollSettings = {
      role: "survivor",
      ownedCharacterIds: new Set(["s0", "s1"]),
      perkPool: "owned",
    };
    const pool = perkPoolFor(index, settings, "survivor").map((p) => p.id);
    // 2 owned × 3 perks + the enabled general perks.
    expect(pool).toHaveLength(6 + GENERAL_SURVIVOR_PERKS - 1);
    expect(pool).not.toContain("sps2_0");
  });

  it("explains when no character of the role is selected", () => {
    const result = roll(index, { ...ALL, role: "killer", ownedCharacterIds: new Set(["s0"]) }, 1);
    expect(result).toEqual({ ok: false, error: { code: "no-characters", role: "killer" } });
    if (!result.ok) expect(describeRollError(result.error)).toContain("no killers selected");
  });

  it("explains when too few perks are left", () => {
    const tiny = makeSnapshot();
    for (const id of Object.keys(tiny.perks)) {
      if (id.startsWith("sg")) delete tiny.perks[id];
    }
    const settings: RollSettings = {
      role: "survivor",
      ownedCharacterIds: new Set(["s0"]),
      perkPool: "owned",
    };
    const result = roll(createIndex(tiny), settings, 1);
    expect(result).toEqual({
      ok: false,
      error: { code: "not-enough-perks", role: "survivor", available: 3, needed: 4 },
    });
  });

  describe("locks", () => {
    it("keeps locked slots and fills the rest", () => {
      const { loadout, ignoredLocks } = expectOk(
        roll(index, ALL, 5, { characterId: "s3", perkIds: [null, "sg0", undefined, "sps0_0"] }),
      );
      expect(loadout.characterId).toBe("s3");
      expect(loadout.perkIds[1]).toBe("sg0");
      expect(loadout.perkIds[3]).toBe("sps0_0");
      expect(new Set(loadout.perkIds).size).toBe(PERK_SLOTS);
      expect(ignoredLocks).toEqual([]);
    });

    it("takes the role from a locked perk", () => {
      for (let seed = 0; seed < 30; seed++) {
        const { loadout } = expectOk(roll(index, ALL, seed, { perkIds: ["kg0"] }));
        expect(loadout.role).toBe("killer");
      }
    });

    it("drops unknown, disabled, duplicate and other-role locks and says so", () => {
      const { loadout, ignoredLocks } = expectOk(
        roll(index, ALL, 9, { characterId: "s0", perkIds: ["nope", DISABLED_PERK, "sg1", "kg0"] }),
      );
      expect(loadout.role).toBe("survivor");
      expect(ignoredLocks.sort()).toEqual(["kg0", "nope", DISABLED_PERK].sort());

      const duplicate = expectOk(roll(index, ALL, 9, { perkIds: ["sg1", "sg1"] }));
      expect(duplicate.ignoredLocks).toEqual(["sg1"]);
      expect(duplicate.loadout.perkIds[0]).toBe("sg1");
    });

    it("lets a locked character through even if not owned", () => {
      const settings: RollSettings = { ...ALL, ownedCharacterIds: new Set(["s0"]) };
      const { loadout } = expectOk(roll(index, settings, 3, { characterId: "s5" }));
      expect(loadout.characterId).toBe("s5");
    });
  });

  describe("rerollSlot", () => {
    const current = expectOk(roll(index, ALL, 11)).loadout;

    it("changes only the chosen perk slot", () => {
      for (let slot = 0; slot < PERK_SLOTS; slot++) {
        const { loadout } = expectOk(rerollSlot(index, ALL, current, slot, 100 + slot));
        expect(loadout.characterId).toBe(current.characterId);
        loadout.perkIds.forEach((id, i) => {
          if (i === slot) expect(id).not.toBe(current.perkIds[i]);
          else expect(id).toBe(current.perkIds[i]);
        });
      }
    });

    it("changes only the character, within the same role", () => {
      const { loadout } = expectOk(rerollSlot(index, ALL, current, "character", 77));
      expect(loadout.characterId).not.toBe(current.characterId);
      expect(loadout.role).toBe(current.role);
      expect(loadout.perkIds).toEqual(current.perkIds);
    });

    it("keeps the slot when nothing else is available", () => {
      const settings: RollSettings = { ...ALL, ownedCharacterIds: new Set(["s0"]) };
      const only = expectOk(roll(index, settings, 1)).loadout;
      const { loadout } = expectOk(rerollSlot(index, settings, only, "character", 2));
      expect(loadout.characterId).toBe("s0");
    });
  });
});

describe("roll properties", () => {
  const characterIds = Object.keys(index.snapshot.characters);
  const perkIds = Object.keys(index.snapshot.perks);

  const settingsArb = fc.record({
    role: fc.constantFrom("any" as const, "survivor" as const, "killer" as const),
    ownedCharacterIds: fc.option(
      fc.subarray(characterIds).map((ids) => new Set(ids)),
      { nil: null },
    ),
    perkPool: fc.constantFrom("all" as const, "owned" as const),
  });
  const locksArb = fc.record({
    characterId: fc.option(fc.constantFrom(...characterIds), { nil: null }),
    perkIds: fc.array(fc.option(fc.constantFrom(...perkIds), { nil: null }), {
      maxLength: PERK_SLOTS,
    }),
  });
  const seedArb = fc.integer({ min: 0, max: 0xffff_ffff });

  it("every successful roll is a valid loadout that respects settings and locks", () => {
    fc.assert(
      fc.property(settingsArb, locksArb, seedArb, (settings, locks, seed) => {
        const result = roll(index, settings, seed, locks);
        if (!result.ok) return;
        const { loadout, ignoredLocks } = result;
        const character = index.snapshot.characters[loadout.characterId]!;

        expect(character.role).toBe(loadout.role);
        expect(index.disabled.has(character.id)).toBe(false);
        expect(loadout.perkIds).toHaveLength(PERK_SLOTS);
        expect(new Set(loadout.perkIds).size).toBe(PERK_SLOTS);

        const pool = new Set(perkPoolFor(index, settings, loadout.role).map((p) => p.id));
        loadout.perkIds.forEach((id, slot) => {
          const perk = index.snapshot.perks[id]!;
          expect(perk.role).toBe(loadout.role);
          expect(index.disabled.has(id)).toBe(false);
          // A dropped lock can never be drawn back into its slot (wrong role, disabled, unknown,
          // or already used elsewhere), so a slot holding its locked id means the lock held.
          const lockedHere = locks.perkIds[slot] === id;
          if (!lockedHere) expect(pool.has(id)).toBe(true);
        });

        const characterLocked = locks.characterId === loadout.characterId;
        if (!characterLocked && settings.ownedCharacterIds !== null) {
          expect(settings.ownedCharacterIds.has(loadout.characterId)).toBe(true);
        }
        if (!locks.characterId && !locks.perkIds.some(Boolean) && settings.role !== "any") {
          expect(loadout.role).toBe(settings.role);
        }
      }),
      { numRuns: 2000 },
    );
  });

  it("a roll only fails when the settings really leave nothing to roll", () => {
    fc.assert(
      fc.property(settingsArb, seedArb, (settings, seed) => {
        const result = roll(index, settings, seed);
        if (result.ok) return;
        const { error } = result;
        if (error.code === "no-characters") {
          const owned = settings.ownedCharacterIds;
          const any = index.characters[error.role].some((c) => owned === null || owned.has(c.id));
          expect(any).toBe(false);
        } else {
          expect(perkPoolFor(index, settings, error.role).length).toBeLessThan(PERK_SLOTS);
        }
      }),
      { numRuns: 1000 },
    );
  });
});

describe("fairness", () => {
  it("picks every perk equally often (chi-square, 100k rolls)", () => {
    const settings: RollSettings = { role: "survivor", ownedCharacterIds: null, perkPool: "all" };
    const pool = perkPoolFor(index, settings, "survivor").map((p) => p.id);
    const counts = new Map(pool.map((id) => [id, 0]));
    const rolls = 100_000;
    for (let seed = 0; seed < rolls; seed++) {
      for (const id of expectOk(roll(index, settings, seed)).loadout.perkIds) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    const expected = (rolls * PERK_SLOTS) / pool.length;
    const chiSquare = [...counts.values()].reduce(
      (sum, n) => sum + (n - expected) ** 2 / expected,
      0,
    );
    // 26 degrees of freedom (27 perks); 54.05 is the p = 0.001 critical value.
    expect(pool).toHaveLength(SURVIVORS * 3 + GENERAL_SURVIVOR_PERKS - 1);
    expect(chiSquare).toBeLessThan(54.05);
  });

  it("picks every owned character equally often", () => {
    const settings: RollSettings = { role: "survivor", ownedCharacterIds: null, perkPool: "all" };
    const counts = new Map<string, number>();
    const rolls = 30_000;
    for (let seed = 0; seed < rolls; seed++) {
      const id = expectOk(roll(index, settings, seed)).loadout.characterId;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    expect(counts.size).toBe(SURVIVORS);
    for (const n of counts.values()) expect(Math.abs(n / rolls - 1 / SURVIVORS)).toBeLessThan(0.01);
  });
});

// Runs against the real data when `pnpm sync` has been run; skipped otherwise (e.g. in CI).
const realSnapshotPath = resolve(import.meta.dirname, "../../../generated/snapshot.json");
describe.skipIf(!existsSync(realSnapshotPath))("with the real snapshot", () => {
  it("rolls valid loadouts for both roles", () => {
    const real = createIndex(Snapshot.parse(JSON.parse(readFileSync(realSnapshotPath, "utf8"))));
    for (let seed = 0; seed < 500; seed++) {
      const { loadout } = expectOk(roll(real, ALL, seed));
      expect(new Set(loadout.perkIds).size).toBe(PERK_SLOTS);
      expect(real.snapshot.characters[loadout.characterId]?.role).toBe(loadout.role);
    }
  });
});
