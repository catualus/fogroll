/**
 * A synthetic snapshot: 6 survivors and 4 killers with 3 perks each, plus general perks.
 * One general survivor perk and one killer are disabled (killswitched).
 */
import {
  SCHEMA_VERSION,
  type Character,
  type Perk,
  type Role,
  type Snapshot,
} from "@fogroll/schema";

export const SURVIVORS = 6;
export const KILLERS = 4;
export const GENERAL_SURVIVOR_PERKS = 10;
export const GENERAL_KILLER_PERKS = 6;
export const DISABLED_PERK = "sg9";
export const DISABLED_KILLER = "k3";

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

  return {
    schemaVersion: SCHEMA_VERSION,
    gameVersion: "1.0.0",
    generatedAt: "2026-01-01T00:00:00.000Z",
    upstreamVersions: {},
    disabled: [
      { id: DISABLED_PERK, type: "perk" },
      { id: DISABLED_KILLER, type: "character" },
    ],
    characters,
    perks,
    items: {},
    powers: {},
    addons: {},
    offerings: {},
    maps: {},
    dlc: {},
  };
}
