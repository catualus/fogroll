/**
 * The normalized game-data snapshot.
 *
 * This is Fogroll's own contract. The sync job turns upstream data into this shape, and
 * everything else (randomizer engine, website, desktop helper) reads only this shape. If the
 * upstream API changes, only the sync job's adapter has to change.
 *
 * Bump SCHEMA_VERSION on any breaking change, so readers can refuse a snapshot they don't
 * understand instead of misreading it.
 */
import { z } from "zod";

export const SCHEMA_VERSION = 1;

/** Entity ids are opaque strings. Never assume they are small numbers: killer ids are not. */
const Id = z.string().min(1);
const Name = z.string().min(1);
/** A game asset path such as `/Game/UI/UMGAssets/Icons/Perks/iconPerks_adrenaline`. Mapped to a hosted image in a later phase. */
const Asset = z.string().min(1).nullable();

export const Role = z.enum(["survivor", "killer"]);
export type Role = z.infer<typeof Role>;

export const Rarity = z.enum(["common", "uncommon", "rare", "veryrare", "visceral", "none"]);
export type Rarity = z.infer<typeof Rarity>;

export const Character = z.object({
  id: Id,
  name: Name,
  role: Role,
  difficulty: z.string(),
  portraitAsset: Asset,
  /** Exactly three unique perks per character. */
  perkIds: z.array(Id),
  /** The killer's power; always null for survivors. */
  powerId: Id.nullable(),
  dlcId: Id.nullable(),
  /** Third-party IP: shown by name only, with a generic portrait (Behaviour's fan-content guidelines). */
  licensed: z.boolean(),
});
export type Character = z.infer<typeof Character>;

export const Perk = z.object({
  id: Id,
  name: Name,
  role: Role,
  /** Null for general perks that every character of the role can use. */
  ownerId: Id.nullable(),
  /**
   * What the game calls it for those without its character, once the character is no longer sold:
   * they have it as a general perk (the engine's `asOwned`). In English only.
   */
  generalName: Name.optional(),
  categories: z.array(z.string()),
  /** Upstream's `teachable` value for the perk, kept as provided. */
  teachableLevel: z.number().int().nullable(),
  /**
   * Description with numbers filled in (tiers as `8/10/12`). Contains only the tags
   * b, em, br, ul and li, with no attributes. `em` marks status effects and inputs.
   */
  descriptionHtml: z.string(),
  iconAsset: Asset,
});
export type Perk = z.infer<typeof Perk>;

/** A survivor item that can be brought into a trial. */
export const Item = z.object({
  id: Id,
  name: Name,
  /** e.g. toolbox, medkit, flashlight. Item add-ons attach by this type. */
  itemType: z.string().min(1),
  rarity: Rarity,
  inBloodweb: z.boolean(),
  /** Event code for limited-time items, e.g. `Halloween2026`; null for regular items. */
  event: z.string().nullable(),
  iconAsset: Asset,
});
export type Item = z.infer<typeof Item>;

/** A killer's power. Power add-ons attach by power id. */
export const Power = z.object({
  id: Id,
  name: Name,
  killerId: Id.nullable(),
  iconAsset: Asset,
});
export type Power = z.infer<typeof Power>;

export const Addon = z.object({
  id: Id,
  name: Name,
  role: Role,
  /** `item` add-ons attach to every item of `itemType`; `power` add-ons attach to the powers in `parentIds`. */
  kind: z.enum(["item", "power"]),
  itemType: z.string().nullable(),
  parentIds: z.array(Id),
  rarity: Rarity,
  inBloodweb: z.boolean(),
  iconAsset: Asset,
});
export type Addon = z.infer<typeof Addon>;

export const Offering = z.object({
  id: Id,
  name: Name,
  /** `both` means either role can burn it. */
  role: z.enum(["survivor", "killer", "both"]),
  /** Upstream's offering type, e.g. points, world, luck. */
  category: z.string(),
  rarity: Rarity,
  /** Can't be had or used in the game anymore. */
  retired: z.boolean(),
  /** Only comes with an event, such as an anniversary cake. */
  event: z.boolean(),
  tags: z.array(z.string()),
  /** Killers who can't burn it (from upstream's `not_available_for_<codename>` tags). */
  unavailableFor: z.array(Id),
  iconAsset: Asset,
});
export type Offering = z.infer<typeof Offering>;

export const GameMap = z.object({
  id: Id,
  name: Name,
  realm: z.string().nullable(),
  dlcId: Id.nullable(),
  iconAsset: Asset,
});
export type GameMap = z.infer<typeof GameMap>;

export const Dlc = z.object({
  id: Id,
  /** Null when upstream has no usable (localized) name. */
  name: z.string().nullable(),
  steamAppId: z.number().int().nullable(),
  /** ISO date of release, when known. */
  releasedAt: z.string().nullable(),
});
export type Dlc = z.infer<typeof Dlc>;

/** Content Behaviour has temporarily disabled ("killswitched"). The randomizer must never pick it. */
export const DisabledEntry = z.object({
  id: Id,
  type: z.string(),
});
export type DisabledEntry = z.infer<typeof DisabledEntry>;

export const UpstreamVersion = z.object({
  version: z.string(),
  lastUpdate: z.number(),
});

export const Snapshot = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  /** Highest game version among the upstream datasets used. */
  gameVersion: z.string(),
  generatedAt: z.string(),
  upstreamVersions: z.record(z.string(), UpstreamVersion),
  disabled: z.array(DisabledEntry),
  characters: z.record(Id, Character),
  perks: z.record(Id, Perk),
  items: z.record(Id, Item),
  powers: z.record(Id, Power),
  addons: z.record(Id, Addon),
  offerings: z.record(Id, Offering),
  maps: z.record(Id, GameMap),
  dlc: z.record(Id, Dlc),
});
export type Snapshot = z.infer<typeof Snapshot>;

/** The collections of a snapshot that hold game entities, in a stable order. */
export const COLLECTIONS = [
  "characters",
  "perks",
  "items",
  "powers",
  "addons",
  "offerings",
  "maps",
  "dlc",
] as const;
export type CollectionName = (typeof COLLECTIONS)[number];

/** Small file written beside the snapshot, so the app can show the game version and data date cheaply. */
export const Manifest = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  gameVersion: z.string(),
  generatedAt: z.string(),
  upstreamVersions: z.record(z.string(), UpstreamVersion),
  counts: z.record(z.string(), z.number().int()),
  /** Hash of the hand-kept override files; an edit to them triggers a rebuild even if upstream didn't change. */
  overridesHash: z.string(),
  /**
   * The languages with a translation, by code: "behind" while one of its lists is from before the
   * last update, as upstream couldn't be asked.
   */
  languages: z.record(z.string(), z.enum(["current", "behind"])).default({}),
  sources: z.array(z.object({ name: z.string(), url: z.string() })),
});
export type Manifest = z.infer<typeof Manifest>;

const Names = z.record(Id, Name);

/**
 * generated/languages/<code>.json: the game's own names and perk texts in one language, to lay over
 * the snapshot (the engine's `translate`). What isn't in it is as in English.
 */
export const Translation = z.object({
  version: z.literal(1),
  /** One of LANGUAGES (languages.ts). */
  language: z.string().min(1),
  /** The names that differ from the English ones, by id. */
  names: z.object({
    characters: Names,
    perks: Names,
    items: Names,
    powers: Names,
    addons: Names,
    offerings: Names,
    dlc: Names,
  }),
  /** Perk id → its text, as `descriptionHtml`. */
  texts: z.record(Id, z.string().min(1)),
});
export type Translation = z.infer<typeof Translation>;

/**
 * generated/icons/index.json, written by `pnpm icons`: perk or character id → converted image
 * file (named by content hash). Licensed characters and unresolved icons have no entry.
 */
const IconFiles = z.record(z.string(), z.string());

/**
 * generated/icons/index.json: entity id → converted icon file, per kind. Beside each portrait's is
 * a larger file, which isn't in here as its name follows from the other's (portraits.ts).
 */
export const IconIndex = z.object({
  version: z.literal(3),
  perks: IconFiles,
  characters: IconFiles,
  items: IconFiles,
  addons: IconFiles,
  offerings: IconFiles,
  powers: IconFiles,
  source: z.object({ name: z.string(), url: z.string() }),
});
export type IconIndex = z.infer<typeof IconIndex>;

/**
 * generated/shrine.json, written by `pnpm shrine`: this week's Shrine of Secrets. Kept apart
 * from the snapshot (and its lock) because it changes every week.
 */
export const Shrine = z.object({
  /** The perks on sale, by perk id, with their price in Iridescent Shards. */
  perks: z
    .array(z.object({ id: Id, shards: z.number().int().nonnegative() }))
    .min(1)
    .max(4),
  /** ISO times the shrine opened and closes. */
  start: z.iso.datetime(),
  end: z.iso.datetime(),
});
export type Shrine = z.infer<typeof Shrine>;
