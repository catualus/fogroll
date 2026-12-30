/**
 * A synthetic snapshot: 6 survivors and 4 killers with 3 perks each, plus general perks.
 * One general survivor perk and one killer are disabled (killswitched).
 *
 * Extras: med-kits (one regular, one event-only), a toolbox, a firecracker (no add-ons) and an
 * item outside the bloodweb; add-ons for med-kits, toolboxes and each killer's power; offerings
 * for each role and both, one retired, one of an event, one unusable by k0, and some disabled.
 */
import {
  SCHEMA_VERSION,
  type Addon,
  type Character,
  type Item,
  type Offering,
  type Perk,
  type Power,
  type Role,
  type Snapshot,
} from "@fogroll/schema";

export const SURVIVORS = 6;
export const KILLERS = 4;
export const GENERAL_SURVIVOR_PERKS = 10;
export const GENERAL_KILLER_PERKS = 6;
export const DISABLED_PERK = "sg9";
export const DISABLED_KILLER = "k3";
export const POWER_ADDONS = 5;
export const EVENT_ITEM = "medkit_event";
export const NON_BLOODWEB_ITEM = "grenade";
export const NO_ADDON_ITEM = "firecracker";
export const DISABLED_ADDON = "toolbox_a2";
export const DISABLED_OFFERING = "survivor_o1";
export const RETIRED_OFFERING = "both_retired";
export const EVENT_OFFERING = "both_event";
/** A killer offering that k0 can't burn. */
export const RESTRICTED_OFFERING = "killer_o0";

function item(id: string, itemType: string, extra: Partial<Item> = {}): Item {
  return {
    id,
    name: `Item ${id}`,
    itemType,
    rarity: "common",
    inBloodweb: true,
    event: null,
    iconAsset: null,
    ...extra,
  };
}

function addon(id: string, role: Role, parent: { itemType: string } | { powerId: string }): Addon {
  return {
    id,
    name: `Add-on ${id}`,
    role,
    kind: "itemType" in parent ? "item" : "power",
    itemType: "itemType" in parent ? parent.itemType : null,
    parentIds: "powerId" in parent ? [parent.powerId] : [],
    rarity: "common",
    inBloodweb: true,
    iconAsset: null,
  };
}

function offering(id: string, role: Offering["role"], extra: Partial<Offering> = {}): Offering {
  return {
    id,
    name: `Offering ${id}`,
    role,
    category: "points",
    rarity: "common",
    retired: false,
    event: false,
    tags: [],
    unavailableFor: [],
    iconAsset: null,
    ...extra,
  };
}

function perk(id: string, role: Role, ownerId: string | null): Perk {
  return {
    id,
    name: `Perk ${id}`,
    role,
    ownerId,
    categories: [],
    teachableLevel: null,
    descriptionHtml: "",
    iconAsset: null,
  };
}

function character(id: string, role: Role): Character {
  const prefix = role === "survivor" ? "sp" : "kp";
  return {
    id,
    name: `Character ${id}`,
    role,
    difficulty: "none",
    portraitAsset: null,
    perkIds: [0, 1, 2].map((j) => `${prefix}${id}_${j}`),
    powerId: role === "killer" ? `power_${id}` : null,
    dlcId: null,
    licensed: false,
  };
}

export function makeSnapshot(): Snapshot {
  const characters: Record<string, Character> = {};
  const perks: Record<string, Perk> = {};
  const add = (role: Role, count: number, idPrefix: string) => {
    for (let i = 0; i < count; i++) {
      const c = character(`${idPrefix}${i}`, role);
      characters[c.id] = c;
      for (const perkId of c.perkIds) perks[perkId] = perk(perkId, role, c.id);
    }
  };
  add("survivor", SURVIVORS, "s");
  add("killer", KILLERS, "k");
  for (let i = 0; i < GENERAL_SURVIVOR_PERKS; i++)
    perks[`sg${i}`] = perk(`sg${i}`, "survivor", null);
  for (let i = 0; i < GENERAL_KILLER_PERKS; i++) perks[`kg${i}`] = perk(`kg${i}`, "killer", null);

  const byId = <T extends { id: string }>(list: T[]) =>
    Object.fromEntries(list.map((entry) => [entry.id, entry]));

  const items = [
    item("medkit", "medkit"),
    item(EVENT_ITEM, "medkit", { event: "Halloween2026" }),
    item("toolbox", "toolbox"),
    item(NO_ADDON_ITEM, "firecracker"),
    item(NON_BLOODWEB_ITEM, "firecracker", { inBloodweb: false }),
  ];
  const powers: Power[] = Object.values(characters)
    .filter((c) => c.powerId !== null)
    .map((c) => ({
      id: c.powerId as string,
      name: `Power ${c.id}`,
      killerId: c.id,
      iconAsset: null,
    }));
  const addons = [
    ...[0, 1, 2].map((i) => addon(`medkit_a${i}`, "survivor", { itemType: "medkit" })),
    ...[0, 1, 2].map((i) => addon(`toolbox_a${i}`, "survivor", { itemType: "toolbox" })),
    ...powers.flatMap((p) =>
      Array.from({ length: POWER_ADDONS }, (_, i) =>
        addon(`${p.id}_a${i}`, "killer", { powerId: p.id }),
      ),
    ),
  ];
  const offerings = [
    offering("survivor_o0", "survivor"),
    offering(DISABLED_OFFERING, "survivor"),
    offering(RESTRICTED_OFFERING, "killer", { unavailableFor: ["k0"] }),
    offering("killer_o1", "killer"),
    offering("both_o0", "both"),
    offering(RETIRED_OFFERING, "both", { retired: true }),
    offering(EVENT_OFFERING, "both", { event: true }),
  ];

  return {
    schemaVersion: SCHEMA_VERSION,
    gameVersion: "1.0.0",
    generatedAt: "2026-01-01T00:00:00.000Z",
    upstreamVersions: {},
    disabled: [
      { id: DISABLED_PERK, type: "perk" },
      { id: DISABLED_KILLER, type: "character" },
      { id: DISABLED_ADDON, type: "addon" },
      { id: DISABLED_OFFERING, type: "offering" },
    ],
    characters,
    perks,
    items: byId(items),
    powers: byId(powers),
    addons: byId(addons),
    offerings: byId(offerings),
    maps: {},
    dlc: {},
  };
}
