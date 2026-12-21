/**
 * Shapes of the dbd.tricky.lol API responses, as observed on 2026-12-19 (game 10.3.2).
 *
 * These schemas are deliberately lenient about extra fields (`looseObject`) so an upstream
 * addition never breaks the sync, but strict about the fields Fogroll relies on, so a removed
 * or retyped field fails the run loudly instead of producing a broken snapshot.
 */
import { z } from "zod";

const str = z.string();
/** Names can be null or unlocalized upstream; the normalizer drops or flags those entries. */
const displayName = str.nullable();

export const RawVersions = z.record(str, z.looseObject({ version: str, lastupdate: z.number() }));

export const RawCharacter = z.looseObject({
  /** Internal code name, e.g. "Dwight". The record key (e.g. "0", "268435456") is the id perks refer to. */
  id: str,
  name: displayName,
  role: str,
  difficulty: str.nullable().optional(),
  image: str.nullable(),
  /** The killer's power item id; null for survivors. */
  item: str.nullable(),
  dlc: str.nullable(),
  perks: z.array(str).nullable(),
});

export const RawPerk = z.looseObject({
  name: displayName,
  description: str,
  role: str,
  /** Record key of the owning character; null or -1 for general perks. */
  character: z.number().nullable(),
  categories: z.array(str).nullable(),
  /** Lower-cased tunable name → value per tier. */
  tunables: z.record(str, z.array(z.number())).nullable(),
  teachable: z.number().nullable(),
  image: str.nullable(),
});

export const RawItem = z.looseObject({
  /** "item" (survivor item), "power" (killer power) or "none" (in-match pickup). */
  type: str,
  item_type: str.nullable(),
  name: displayName,
  role: str.nullable(),
  rarity: str,
  bloodweb: z.number(),
  event: str.nullable(),
  image: str.nullable(),
});

export const RawAddon = z.looseObject({
  /** "itemaddon" (attaches by item_type) or "poweraddon" (attaches to the powers in parents). */
  type: str,
  item_type: str.nullable(),
  parents: z.array(str).nullable(),
  name: displayName,
  role: str.nullable(),
  rarity: str,
  bloodweb: z.number(),
  image: str.nullable(),
});

export const RawOffering = z.looseObject({
  type: str,
  tags: z.array(str).nullable(),
  name: displayName,
  /** null means either role. */
  role: str.nullable(),
  rarity: str,
  retired: z.number(),
  image: str.nullable(),
});

export const RawMap = z.looseObject({
  name: displayName,
  realm: str.nullable(),
  dlc: str.nullable(),
  image: str.nullable(),
});

export const RawDlc = z.looseObject({
  name: str.nullable(),
  steamid: z.number().nullable(),
  /** Unix seconds; 0 when unknown. */
  time: z.number().nullable(),
});

export const RawKillswitch = z.array(z.looseObject({ item: str, type: str }));

/** Every dataset the sync job downloads, keyed by its endpoint name. */
export const RawData = z.object({
  versions: RawVersions,
  characters: z.record(str, RawCharacter),
  perks: z.record(str, RawPerk),
  items: z.record(str, RawItem),
  addons: z.record(str, RawAddon),
  offerings: z.record(str, RawOffering),
  maps: z.record(str, RawMap),
  dlc: z.record(str, RawDlc),
  killswitch: RawKillswitch,
});
export type RawData = z.infer<typeof RawData>;
export type RawCharacter = z.infer<typeof RawCharacter>;
export type RawPerk = z.infer<typeof RawPerk>;

/** Endpoint names. `versions` and `killswitch` are fetched first: they decide whether anything changed. */
export const DATASETS = [
  "versions",
  "characters",
  "perks",
  "items",
  "addons",
  "offerings",
  "maps",
  "dlc",
  "killswitch",
] as const satisfies readonly (keyof RawData)[];
export type DatasetName = (typeof DATASETS)[number];

/** Datasets whose `versions` entry decides the snapshot's game version. */
export const VERSIONED_DATASETS = [
  "characters",
  "perks",
  "items",
  "addons",
  "offerings",
  "maps",
  "dlc",
] as const;
