import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Snapshot } from "@fogroll/schema";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  ADDON_SLOTS,
  addonPoolFor,
  addonSlot,
  createIndex,
  decodeLoadout,
  DEFAULT_FILTERS,
  describeRollError,
  encodeLoadout,
  NO_ITEM,
  offeringPoolFor,
  PERK_SLOTS,
  perkPoolFor,
  rerollSlot,
  roll,
  type Loadout,
  type RollResult,
  type RollSettings,
} from "../src/index.ts";
import {
  DISABLED_ADDON,
  DISABLED_KILLER,
  DISABLED_OFFERING,
  DISABLED_PERK,
  EVENT_ITEM,
  EVENT_OFFERING,
  GENERAL_SURVIVOR_PERKS,
  makeSnapshot,
  NO_ADDON_ITEM,
  NON_BLOODWEB_ITEM,
  RESTRICTED_OFFERING,
  RETIRED_OFFERING,
  SURVIVORS,
} from "./fixture.ts";

const index = createIndex(makeSnapshot());
const ALL: RollSettings = { role: "any", ownedCharacterIds: null, perkPool: "all" };

function expectOk(result: RollResult) {
  if (!result.ok) throw new Error(`roll failed: ${describeRollError(result.error)}`);
  return result;
}

/** A loadout's perks, all four of them: without a challenge no slot is ever empty. */
function filled(loadout: Loadout): string[] {
  if (loadout.perkIds.some((id) => id === null)) throw new Error("a perk slot is empty");
  return loadout.perkIds as string[];
}

describe("roll", () => {
  it("gives the same loadout for the same seed and settings", () => {
    for (let seed = 0; seed < 50; seed++) {
      expect(roll(index, ALL, seed)).toEqual(roll(index, ALL, seed));
    }
  });

  it("matches golden vectors (update only on a deliberate algorithm change)", () => {
    // Share links carry the loadout, not the seed, so a change here breaks no link; it does
    // change what every seed rolls, so it must still be intentional. The extras are drawn after
    // the perks, so adding them left the character and perks of each seed as they were.
    expect(expectOk(roll(index, ALL, 1)).loadout).toEqual({
      role: "survivor",
      characterId: "s0",
      perkIds: ["sps1_0", "sps1_2", "sps2_2", "sg8"],
      itemId: "toolbox",
      addonIds: ["toolbox_a1", "toolbox_a0"],
      offeringId: "both_o0",
    });
    expect(expectOk(roll(index, { ...ALL, role: "killer" }, 2026)).loadout).toEqual({
      role: "killer",
      characterId: "k0",
      perkIds: ["kpk1_0", "kg0", "kg3", "kg4"],
      itemId: null,
      addonIds: ["power_k0_a0", "power_k0_a2"],
      offeringId: "killer_o1",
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

  it("never rolls a banned perk, unless you lock it yourself", () => {
    const banned = new Set(["sps0_0", "sg0"]);
    const settings: RollSettings = { ...ALL, role: "survivor", bannedIds: banned };
    const pool = perkPoolFor(index, settings, "survivor").map((p) => p.id);
    expect(pool).not.toContain("sps0_0");
    expect(pool).not.toContain("sg0");
    expect(pool).toHaveLength(perkPoolFor(index, ALL, "survivor").length - 2);
    for (let seed = 0; seed < 200; seed++) {
      const { loadout } = expectOk(roll(index, settings, seed));
      expect(filled(loadout).some((id) => banned.has(id))).toBe(false);
    }
    const locked = expectOk(roll(index, settings, 3, { perkIds: ["sps0_0"] }));
    expect(locked.loadout.perkIds[0]).toBe("sps0_0");
    expect(locked.ignoredLocks).toEqual([]);
  });

  it("explains when no character of the role is selected", () => {
    const result = roll(index, { ...ALL, role: "killer", ownedCharacterIds: new Set(["s0"]) }, 1);
    expect(result).toEqual({ ok: false, error: { code: "no-characters", role: "killer" } });
    if (!result.ok) expect(describeRollError(result.error)).toContain("No killer can be rolled");
  });

  it("never rolls a banned character, item, add-on or offering, unless you lock it", () => {
    const first = expectOk(roll(index, { ...ALL, role: "survivor" }, 5)).loadout;
    const banned = new Set(
      [first.characterId, first.itemId, ...first.addonIds, first.offeringId].filter(
        (id): id is string => id !== null,
      ),
    );
    const settings: RollSettings = { ...ALL, role: "survivor", bannedIds: banned };
    for (let seed = 0; seed < 200; seed++) {
      const { loadout } = expectOk(roll(index, settings, seed));
      const ids = [loadout.characterId, loadout.itemId, ...loadout.addonIds, loadout.offeringId];
      expect(ids.some((id) => id !== null && banned.has(id))).toBe(false);
    }
    const locked = expectOk(roll(index, settings, 3, { characterId: first.characterId }));
    expect(locked.loadout.characterId).toBe(first.characterId);
  });

  it("avoids what it's asked to while there's anything else, then gives way", () => {
    const survivors = index.characters.survivor.map((c) => c.id);
    const [keep, ...rest] = survivors;
    const avoiding: RollSettings = { ...ALL, role: "survivor", avoidIds: [new Set(rest)] };
    for (let seed = 0; seed < 50; seed++) {
      expect(expectOk(roll(index, avoiding, seed)).loadout.characterId).toBe(keep);
    }
    // Every survivor avoided: the roll still works, from all of them.
    const all: RollSettings = { ...ALL, role: "survivor", avoidIds: [new Set(survivors)] };
    expect(survivors).toContain(expectOk(roll(index, all, 1)).loadout.characterId);
  });

  it("allows avoided ids back group by group, the last first", () => {
    const three: RollSettings = {
      ...ALL,
      role: "killer",
      ownedCharacterIds: new Set(["k0", "k1", "k2"]),
    };
    // k0 is skipped; k1 and then k2 came up lately, k2 longest ago.
    const avoidIds = [new Set(["k0", "kg0", "killer_o1"]), new Set(["k1", "kg1"]), new Set(["k2"])];
    for (let seed = 0; seed < 100; seed++) {
      const { loadout } = expectOk(roll(index, { ...three, avoidIds }, seed));
      expect(loadout.characterId).toBe("k2");
      // Only the characters were short: the perks and the offering stay out.
      expect(loadout.perkIds).not.toContain("kg0");
      expect(loadout.perkIds).not.toContain("kg1");
      expect(loadout.offeringId).not.toBe("killer_o1");
    }
  });

  it("allows only avoided perks back when only perks are short", () => {
    const general = index.perks.survivor.filter((p) => p.ownerId === null).map((p) => p.id);
    const settings: RollSettings = {
      ...ALL,
      role: "survivor",
      challenge: "general",
      avoidIds: [new Set(["s0", ...general.slice(0, 4)]), new Set(["s1", ...general.slice(4, 8)])],
    };
    for (let seed = 0; seed < 100; seed++) {
      const { loadout } = expectOk(roll(index, settings, seed));
      expect(["s0", "s1"]).not.toContain(loadout.characterId);
      for (const id of general.slice(0, 4)) expect(loadout.perkIds).not.toContain(id);
    }
  });

  it("rolls the other side before something avoided", () => {
    const settings: RollSettings = {
      ...ALL,
      ownedCharacterIds: new Set(["s0", "k0"]),
      avoidIds: [new Set(["k0"])],
    };
    for (let seed = 0; seed < 50; seed++) {
      expect(expectOk(roll(index, settings, seed)).loadout.role).toBe("survivor");
    }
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

describe("extras", () => {
  const SURVIVOR: RollSettings = { ...ALL, role: "survivor" };
  const KILLER: RollSettings = { ...ALL, role: "killer" };
  const rolls = (settings: RollSettings, count = 400, locks = {}) =>
    Array.from(
      { length: count },
      (_, seed) => expectOk(roll(index, settings, seed, locks)).loadout,
    );
  const itemsSeen = (settings: RollSettings) => new Set(rolls(settings).map((l) => l.itemId));

  it("gives survivors an item and add-ons that fit it, and killers their power's add-ons", () => {
    for (const loadout of rolls(ALL)) {
      const character = index.snapshot.characters[loadout.characterId]!;
      const addons = loadout.addonIds.flatMap((id) => (id ? [index.snapshot.addons[id]!] : []));
      expect(new Set(addons.map((a) => a.id)).size).toBe(addons.length);
      if (loadout.role === "killer") {
        expect(loadout.itemId).toBeNull();
        expect(addons).toHaveLength(ADDON_SLOTS);
        for (const a of addons) expect(a.parentIds).toEqual([character.powerId]);
      } else {
        const item = loadout.itemId ? index.snapshot.items[loadout.itemId]! : null;
        for (const a of addons) expect(a.itemType).toBe(item?.itemType);
        if (item === null || item.itemType === "firecracker") expect(addons).toEqual([]);
        else expect(addons).toHaveLength(ADDON_SLOTS);
      }
    }
  });

  it("keeps event and non-bloodweb items out unless the filter is off", () => {
    expect(itemsSeen(SURVIVOR)).toEqual(new Set(["medkit", "toolbox", NO_ADDON_ITEM, null]));
    const open = itemsSeen({ ...SURVIVOR, filters: { ...DEFAULT_FILTERS, bloodwebOnly: false } });
    expect(open).toContain(EVENT_ITEM);
    expect(open).toContain(NON_BLOODWEB_ITEM);
  });

  it("only rolls no item when that's allowed", () => {
    const strict = { ...SURVIVOR, filters: { ...DEFAULT_FILTERS, allowNoItem: false } };
    expect(itemsSeen(strict)).not.toContain(null);
  });

  it("never rolls disabled ones, and skips retired and event offerings by default", () => {
    const seen = rolls(ALL, 1000);
    const addonIds = new Set(seen.flatMap((l) => l.addonIds));
    const offeringIds = new Set(seen.map((l) => l.offeringId));
    expect(addonIds).not.toContain(DISABLED_ADDON);
    expect(offeringIds).not.toContain(DISABLED_OFFERING);
    expect(offeringIds).not.toContain(RETIRED_OFFERING);
    expect(offeringIds).not.toContain(EVENT_OFFERING);
    const withThem = (filter: "skipRetired" | "skipEvents") => {
      const open = rolls({ ...ALL, filters: { ...DEFAULT_FILTERS, [filter]: false } });
      return new Set(open.map((l) => l.offeringId));
    };
    expect(withThem("skipRetired")).toContain(RETIRED_OFFERING);
    expect(withThem("skipRetired")).not.toContain(EVENT_OFFERING);
    expect(withThem("skipEvents")).toContain(EVENT_OFFERING);
    expect(withThem("skipEvents")).not.toContain(RETIRED_OFFERING);
  });

  it("gives each role offerings for that role or both, never one the killer can't burn", () => {
    for (const loadout of rolls(ALL, 1000)) {
      const offering = index.snapshot.offerings[loadout.offeringId!]!;
      expect(["both", loadout.role]).toContain(offering.role);
      expect(offering.unavailableFor).not.toContain(loadout.characterId);
    }
    const k0 = rolls(KILLER, 300, { characterId: "k0" });
    expect(new Set(k0.map((l) => l.offeringId))).not.toContain(RESTRICTED_OFFERING);
  });

  describe("locks", () => {
    it("takes the killer from a locked power add-on, even one you don't own", () => {
      const settings: RollSettings = { ...ALL, ownedCharacterIds: new Set(["s0"]) };
      for (let seed = 0; seed < 20; seed++) {
        const { loadout, ignoredLocks } = expectOk(
          roll(index, settings, seed, { addonIds: [null, "power_k2_a3"] }),
        );
        expect(loadout.characterId).toBe("k2");
        expect(loadout.addonIds[1]).toBe("power_k2_a3");
        expect(ignoredLocks).toEqual([]);
      }
    });

    it("drops a power add-on that isn't the locked killer's", () => {
      const { loadout, ignoredLocks } = expectOk(
        roll(index, ALL, 4, { characterId: "k1", addonIds: ["power_k2_a0"] }),
      );
      expect(ignoredLocks).toEqual(["power_k2_a0"]);
      expect(loadout.addonIds.every((id) => id?.startsWith("power_k1_"))).toBe(true);
    });

    it("rolls an item that fits a locked item add-on", () => {
      for (let seed = 0; seed < 30; seed++) {
        const { loadout } = expectOk(roll(index, ALL, seed, { addonIds: ["toolbox_a1"] }));
        expect(loadout.role).toBe("survivor");
        expect(loadout.itemId).toBe("toolbox");
      }
    });

    it("drops add-on locks when the locked item is none or doesn't fit", () => {
      const none = expectOk(roll(index, ALL, 2, { itemId: NO_ITEM, addonIds: ["medkit_a0"] }));
      expect(none.loadout.itemId).toBeNull();
      expect(none.loadout.addonIds).toEqual([null, null]);
      expect(none.ignoredLocks).toEqual(["medkit_a0"]);

      const wrong = expectOk(roll(index, ALL, 2, { itemId: "toolbox", addonIds: ["medkit_a0"] }));
      expect(wrong.ignoredLocks).toEqual(["medkit_a0"]);
    });

    it("drops item locks for killers and offerings for the other role", () => {
      const { ignoredLocks } = expectOk(
        roll(index, ALL, 1, { characterId: "k0", itemId: "medkit", offeringId: "survivor_o0" }),
      );
      expect(ignoredLocks.sort()).toEqual(["medkit", "survivor_o0"]);
    });

    it("drops a locked offering the killer can't burn", () => {
      const { loadout, ignoredLocks } = expectOk(
        roll(index, ALL, 1, { characterId: "k0", offeringId: RESTRICTED_OFFERING }),
      );
      expect(ignoredLocks).toEqual([RESTRICTED_OFFERING]);
      expect(loadout.offeringId).not.toBe(RESTRICTED_OFFERING);
    });
  });

  describe("rerollSlot", () => {
    const survivor = rolls(SURVIVOR).find((l) => l.itemId === "medkit")!;
    const killer = rolls(KILLER)[0]!;

    it("changes the item and re-rolls its add-ons", () => {
      for (let seed = 0; seed < 30; seed++) {
        const { loadout } = expectOk(rerollSlot(index, SURVIVOR, survivor, "item", seed));
        expect(loadout.itemId).not.toBe("medkit");
        expect(loadout.perkIds).toEqual(survivor.perkIds);
        expect(loadout.offeringId).toBe(survivor.offeringId);
        for (const id of loadout.addonIds) if (id) expect(id).not.toMatch(/^medkit_/);
      }
    });

    it("keeps a pinned add-on, so the item stays the same type", () => {
      const pinned = new Set([addonSlot(0)]);
      const { loadout } = expectOk(rerollSlot(index, SURVIVOR, survivor, "item", 5, pinned));
      expect(loadout.addonIds[0]).toBe(survivor.addonIds[0]);
      // The only other med-kit is an event item, which the filters leave out.
      expect(loadout.itemId).toBe("medkit");
    });

    it("re-rolls a killer's add-ons with the killer, unless one is pinned", () => {
      const { loadout } = expectOk(rerollSlot(index, KILLER, killer, "character", 3));
      expect(loadout.characterId).not.toBe(killer.characterId);
      const power = index.snapshot.characters[loadout.characterId]!.powerId;
      for (const id of loadout.addonIds) expect(id).toMatch(new RegExp(`^${power}_`));

      const pinned = new Set([addonSlot(1)]);
      const kept = expectOk(rerollSlot(index, KILLER, killer, "character", 3, pinned)).loadout;
      expect(kept.characterId).toBe(killer.characterId);
      expect(kept.addonIds[1]).toBe(killer.addonIds[1]);
    });

    it("changes only the chosen add-on, or only the offering", () => {
      const addon = expectOk(rerollSlot(index, KILLER, killer, addonSlot(0), 8)).loadout;
      expect(addon.addonIds[0]).not.toBe(killer.addonIds[0]);
      expect({ ...addon, addonIds: [] }).toEqual({ ...killer, addonIds: [] });
      expect(addon.addonIds[1]).toBe(killer.addonIds[1]);

      const offering = expectOk(rerollSlot(index, KILLER, killer, "offering", 8)).loadout;
      expect(offering.offeringId).not.toBe(killer.offeringId);
      expect({ ...offering, offeringId: null }).toEqual({ ...killer, offeringId: null });
    });
  });
});

describe("share links", () => {
  it("reopen exactly the same loadout", () => {
    for (let seed = 0; seed < 300; seed++) {
      const loadout = expectOk(roll(index, ALL, seed)).loadout;
      const locks = decodeLoadout(encodeLoadout(loadout));
      expect(locks).not.toBeNull();
      const reopened = expectOk(roll(index, ALL, seed + 1, locks!));
      expect(reopened.loadout).toEqual(loadout);
      expect(reopened.ignoredLocks).toEqual([]);
    }
  });

  it("are readable without escaping", () => {
    const link = encodeLoadout({
      role: "survivor",
      characterId: "s0",
      perkIds: ["sg0", "sg1", "sg2", "sg3"],
      itemId: null,
      addonIds: [null, null],
      offeringId: "both_o0",
    });
    expect(link).toBe("c=s0&p=sg0.sg1.sg2.sg3&i=none&o=both_o0");
  });

  it("re-roll the parts a game update removed", () => {
    const locks = decodeLoadout("c=s0&p=sg0.gone_perk.sg2.sg3&i=gone_item&o=both_o0")!;
    const { loadout, ignoredLocks } = expectOk(roll(index, ALL, 1, locks));
    expect(ignoredLocks.sort()).toEqual(["gone_item", "gone_perk"]);
    expect(loadout.perkIds[1]).not.toBe("gone_perk");
    expect(loadout.characterId).toBe("s0");
  });

  it("aren't recognized without a valid character", () => {
    expect(decodeLoadout("")).toBeNull();
    expect(decodeLoadout("utm_source=x")).toBeNull();
    expect(decodeLoadout("c=<script>&p=a.b")).toBeNull();
    expect(decodeLoadout("c=s0&p=<x>.sg1")?.perkIds).toEqual([null, "sg1"]);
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
    bannedIds: fc.subarray(perkIds, { maxLength: 12 }).map((ids) => new Set(ids)),
  });
  const addonIds = Object.keys(index.snapshot.addons);
  const locksArb = fc.record({
    characterId: fc.option(fc.constantFrom(...characterIds), { nil: null }),
    perkIds: fc.array(fc.option(fc.constantFrom(...perkIds), { nil: null }), {
      maxLength: PERK_SLOTS,
    }),
    itemId: fc.option(fc.constantFrom(NO_ITEM, ...Object.keys(index.snapshot.items)), {
      nil: null,
    }),
    addonIds: fc.array(fc.option(fc.constantFrom(...addonIds), { nil: null }), {
      maxLength: ADDON_SLOTS,
    }),
    offeringId: fc.option(fc.constantFrom(...Object.keys(index.snapshot.offerings)), {
      nil: null,
    }),
  });
  const seedArb = fc.integer({ min: 0, max: 0xffff_ffff });

  it("every successful roll is a valid loadout that respects settings and locks", () => {
    fc.assert(
      fc.property(settingsArb, locksArb, seedArb, (settings, locks, seed) => {
        const result = roll(index, settings, seed, locks);
        if (!result.ok) return;
        const { loadout } = result;
        const character = index.snapshot.characters[loadout.characterId]!;

        expect(character.role).toBe(loadout.role);
        expect(index.disabled.has(character.id)).toBe(false);
        expect(loadout.perkIds).toHaveLength(PERK_SLOTS);
        expect(new Set(loadout.perkIds).size).toBe(PERK_SLOTS);

        const pool = new Set(perkPoolFor(index, settings, loadout.role).map((p) => p.id));
        filled(loadout).forEach((id, slot) => {
          const perk = index.snapshot.perks[id]!;
          expect(perk.role).toBe(loadout.role);
          expect(index.disabled.has(id)).toBe(false);
          // A dropped lock can never be drawn back into its slot (wrong role, disabled, unknown,
          // or already used elsewhere), so a slot holding its locked id means the lock held.
          const lockedHere = locks.perkIds[slot] === id;
          if (!lockedHere) expect(pool.has(id)).toBe(true);
        });

        // A locked power add-on brings its killer, like a character lock does.
        const characterLocked =
          locks.characterId === loadout.characterId ||
          loadout.addonIds.some((id, slot) => id !== null && locks.addonIds[slot] === id);
        if (!characterLocked && settings.ownedCharacterIds !== null) {
          expect(settings.ownedCharacterIds.has(loadout.characterId)).toBe(true);
        }

        // Extras: everything fits the character and item, locked or drawn.
        const item = loadout.itemId === null ? null : index.snapshot.items[loadout.itemId]!;
        if (loadout.role === "killer") expect(item).toBeNull();
        expect(loadout.addonIds).toHaveLength(ADDON_SLOTS);
        const fitting = new Set(
          addonPoolFor(
            index,
            { ...settings, filters: { ...DEFAULT_FILTERS, bloodwebOnly: false } },
            character,
            item,
          ).map((a) => a.id),
        );
        const chosenAddons = loadout.addonIds.filter((id) => id !== null);
        expect(new Set(chosenAddons).size).toBe(chosenAddons.length);
        for (const id of chosenAddons) {
          expect(fitting.has(id)).toBe(true);
          expect(index.disabled.has(id)).toBe(false);
        }
        const offering = index.snapshot.offerings[loadout.offeringId!]!;
        expect(["both", loadout.role]).toContain(offering.role);
        expect(offering.unavailableFor).not.toContain(character.id);
        expect(index.disabled.has(offering.id)).toBe(false);
        if (locks.offeringId !== loadout.offeringId) {
          expect(offeringPoolFor(index, settings, character).map((o) => o.id)).toContain(
            offering.id,
          );
        }
        // Any lock that belongs to one side decides the role over the settings.
        const lockedOffering = locks.offeringId && index.snapshot.offerings[locks.offeringId];
        const roleLocked =
          locks.characterId ||
          locks.perkIds.some(Boolean) ||
          locks.itemId ||
          locks.addonIds.some(Boolean) ||
          (lockedOffering && lockedOffering.role !== "both");
        if (!roleLocked && settings.role !== "any") expect(loadout.role).toBe(settings.role);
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
      for (const id of filled(expectOk(roll(index, settings, seed)).loadout)) {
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
      const character = real.snapshot.characters[loadout.characterId]!;
      expect(new Set(loadout.perkIds).size).toBe(PERK_SLOTS);
      expect(character.role).toBe(loadout.role);

      // Killers always have two add-ons for their power; every roll has an offering it can burn.
      if (loadout.role === "killer") {
        for (const id of loadout.addonIds) {
          expect(real.snapshot.addons[id!]?.parentIds).toContain(character.powerId);
        }
      }
      const offering = real.snapshot.offerings[loadout.offeringId!]!;
      expect(offering.unavailableFor).not.toContain(character.id);

      const reopened = expectOk(roll(real, ALL, seed + 1, decodeLoadout(encodeLoadout(loadout))!));
      expect(reopened.loadout).toEqual(loadout);
    }
  });
});
