/**
 * Rolling a loadout: a role, a character and four perks, then the extras: a survivor's item and
 * its add-ons or a killer's power add-ons, and an offering.
 *
 * Order of draws (fixed, so a seed always reproduces the same loadout):
 *   1. role, only when it isn't decided by the settings or a lock
 *   2. character, unless locked
 *   3. the unlocked perk slots, filled in slot order
 *   4. survivors: the item, unless locked
 *   5. the unlocked add-on slots, filled in slot order
 *   6. the offering, unless locked
 */
import type { Addon, Character, Item, Offering, Perk, Role } from "@fogroll/schema";
import { itemAddonKey, powerAddonKey, type EngineIndex } from "./index-data.ts";
import { createRng, pickOne, sample, type Rng } from "./rng.ts";

export const PERK_SLOTS = 4;
export const ADDON_SLOTS = 2;
export const ROLES: readonly Role[] = ["survivor", "killer"];

/** The item lock (and link value) for going in with no item. */
export const NO_ITEM = "none";

export type RoleChoice = Role | "any";

/**
 * Which perks can be rolled:
 * - `all`: every perk of the role.
 * - `owned`: what you can actually equip: your owned characters' perks plus the general perks.
 */
export type PerkPool = "all" | "owned";

export interface ExtraFilters {
  /** Only items and add-ons from the bloodweb, so no event items. */
  bloodwebOnly: boolean;
  /** Leave out offerings that are no longer in the game. */
  skipRetired: boolean;
  /** Leave out offerings that only come with an event. */
  skipEvents: boolean;
  /** A survivor may roll no item at all (and so no add-ons), as often as any one item. */
  allowNoItem: boolean;
}

export const DEFAULT_FILTERS: Readonly<ExtraFilters> = {
  bloodwebOnly: true,
  skipRetired: true,
  skipEvents: true,
  allowNoItem: true,
};

/**
 * A challenge for the perks:
 * - `themed`: all four from one perk category, drawn each roll.
 * - `adept`: only the character's own perks (three), the fourth slot empty, as for the game's
 *   Adept achievements.
 * - `general`: only the perks every character starts with.
 * - `fewer`: 0 to 3 perks, the number drawn each roll.
 */
export type Challenge = "none" | "themed" | "adept" | "general" | "fewer";
export const CHALLENGES: readonly Challenge[] = ["none", "themed", "adept", "general", "fewer"];

/** What a challenge came to in one loadout: the theme, or how many perks. */
export type RolledChallenge =
  | { kind: "themed"; category: string }
  | { kind: "adept" }
  | { kind: "general" }
  | { kind: "fewer"; count: number };

/** The most perks the `fewer` challenge rolls. */
export const FEWER_MAX = 3;

export interface RollSettings {
  role: RoleChoice;
  /** Characters you own. `null` means all of them. */
  ownedCharacterIds: ReadonlySet<string> | null;
  perkPool: PerkPool;
  /**
   * Ids never to roll: characters, perks, items, add-ons and offerings alike. Something you lock
   * yourself is kept all the same.
   */
  bannedIds?: ReadonlySet<string>;
  /**
   * Ids to leave out when there's enough else (skipped for now, or rolled recently), in groups with
   * the most important first. Unlike a ban, these give way when leaving them out would make the
   * roll impossible: the last group first, and only its characters or its perks when only those are
   * short.
   */
  avoidIds?: readonly ReadonlySet<string>[];
  /** Defaults to DEFAULT_FILTERS. */
  filters?: ExtraFilters;
  /** Defaults to "none". */
  challenge?: Challenge;
}

/** Slots to keep. A perk or add-on lock's array index is its slot. */
export interface Locks {
  characterId?: string | null;
  perkIds?: readonly (string | null | undefined)[];
  /**
   * The challenge to roll under, with its theme or perk count, instead of the settings' one: a
   * share link's, or the current loadout's when re-rolling one slot. Null means no challenge;
   * left out (undefined), the settings decide.
   */
  challenge?: RolledChallenge | null;
  /** An item id, or NO_ITEM to keep going in empty-handed. Survivors only. */
  itemId?: string | null;
  addonIds?: readonly (string | null | undefined)[];
  offeringId?: string | null;
}

export interface Loadout {
  role: Role;
  characterId: string;
  /** Always PERK_SLOTS long, in slot order, no perk twice; null for a slot a challenge left empty. */
  perkIds: (string | null)[];
  /** Left out when there's no challenge. */
  challenge?: RolledChallenge;
  /** The survivor's item; null for no item. Always null for killers, whose power is their item. */
  itemId: string | null;
  /** Always ADDON_SLOTS long, in slot order; null where there's no add-on to give. */
  addonIds: (string | null)[];
  /** Null only when no offering can be rolled. */
  offeringId: string | null;
}

export type RollError =
  | { code: "no-characters"; role: Role }
  | { code: "not-enough-perks"; role: Role; available: number; needed: number }
  | { code: "no-theme"; role: Role; needed: number };

export type RollResult =
  | {
      ok: true;
      loadout: Loadout;
      /**
       * Locks that were dropped: unknown or disabled ids, duplicates, the other role's things, or
       * an add-on or offering that doesn't fit the rest of the loadout.
       */
      ignoredLocks: string[];
    }
  | { ok: false; error: RollError };

export interface RollOptions {
  /** Ids not to roll this time (used to make a single-slot re-roll actually change the slot). */
  exclude?: ReadonlySet<string>;
}

const filtersOf = (settings: RollSettings) => settings.filters ?? DEFAULT_FILTERS;

/** Leaves out banned ids; the same array when nothing is banned. */
function unbanned<T extends { id: string }>(settings: RollSettings, values: readonly T[]): T[] {
  const banned = settings.bannedIds;
  return banned?.size ? values.filter((v) => !banned.has(v.id)) : [...values];
}

/** The perks the settings allow for a role. */
export function perkPoolFor(index: EngineIndex, settings: RollSettings, role: Role): Perk[] {
  const perks = unbanned(settings, index.perks[role]);
  if (settings.perkPool === "all" || settings.ownedCharacterIds === null) return perks;

  const owned = settings.ownedCharacterIds;
  const allowed = new Set<string>();
  // All characters, not just rollable ones: a disabled character's perks are still yours.
  for (const character of Object.values(index.snapshot.characters)) {
    if (character.role === role && owned.has(character.id)) {
      for (const id of character.perkIds) allowed.add(id);
    }
  }
  return perks.filter((p) => p.ownerId === null || allowed.has(p.id));
}

/** The characters the settings allow for a role. */
export function characterPoolFor(
  index: EngineIndex,
  settings: RollSettings,
  role: Role,
): Character[] {
  const owned = settings.ownedCharacterIds;
  return unbanned(settings, index.characters[role]).filter(
    (c) => owned === null || owned.has(c.id),
  );
}

/**
 * The perks a roll can bring for a role, going by the challenge too, and what a roll would lack, if
 * anything: enough perks for its slots, or a theme with as many.
 */
export function rollablePerks(
  index: EngineIndex,
  settings: RollSettings,
  role: Role,
): { perks: Perk[]; lacks: "perks" | "theme" | null } {
  const pool = perkPoolFor(index, settings, role);
  const lacks = (perks: Perk[]) => (perks.length < PERK_SLOTS ? "perks" : null);
  switch (settings.challenge) {
    case "adept": {
      // They come with the character, banned or not.
      const own = new Set(characterPoolFor(index, settings, role).flatMap((c) => c.perkIds));
      return { perks: index.perks[role].filter((p) => own.has(p.id)), lacks: null };
    }
    case "general": {
      const perks = pool.filter((p) => p.ownerId === null);
      return { perks, lacks: lacks(perks) };
    }
    case "themed": {
      const themes = themesFor(pool, PERK_SLOTS);
      const perks = pool.filter((p) => p.categories.some((category) => themes.has(category)));
      return { perks, lacks: themes.size === 0 ? "theme" : null };
    }
    case "fewer":
      return { perks: pool, lacks: null };
    default:
      return { perks: pool, lacks: lacks(pool) };
  }
}

/** The survivor items the settings allow. */
export function itemPoolFor(index: EngineIndex, settings: RollSettings): Item[] {
  const { bloodwebOnly } = filtersOf(settings);
  return unbanned(settings, index.items).filter(
    (i) => !bloodwebOnly || (i.inBloodweb && i.event === null),
  );
}

/** The add-ons that fit a survivor's item, or a killer's power. */
export function addonPoolFor(
  index: EngineIndex,
  settings: RollSettings,
  character: Character,
  item: Item | null,
): Addon[] {
  const key =
    character.role === "survivor"
      ? item && itemAddonKey(item.itemType)
      : character.powerId && powerAddonKey(character.powerId);
  const { bloodwebOnly } = filtersOf(settings);
  return unbanned(settings, key ? (index.addons.get(key) ?? []) : []).filter(
    (a) => !bloodwebOnly || a.inBloodweb,
  );
}

/** The offerings a character can burn under the settings. */
export function offeringPoolFor(
  index: EngineIndex,
  settings: RollSettings,
  character: Character,
): Offering[] {
  const { skipRetired, skipEvents } = filtersOf(settings);
  return unbanned(settings, index.offerings).filter(
    (o) =>
      (o.role === "both" || o.role === character.role) &&
      !(skipRetired && o.retired) &&
      !(skipEvents && o.event) &&
      !o.unavailableFor.includes(character.id),
  );
}

interface Plan {
  role: Role;
  character: Character | undefined;
  characterCandidates: Character[];
  perkCandidates: Perk[];
  lockedPerks: (Perk | undefined)[];
  needed: number;
  /** How many groups of avoided ids had to be allowed back, for characters and perks together. */
  gaveWay: number;
}

/** What a side is planned from. */
interface PlanFor {
  challenge: Challenge;
  /** The theme the perks must have; undefined when any will do. */
  theme: string | undefined;
  lockedCharacter: Character | undefined;
  lockedPerks: (Perk | undefined)[];
  /** Ids not to roll at all this time. */
  exclude: ReadonlySet<string>;
  /** Ids to leave out while there's enough else (see `RollSettings.avoidIds`). */
  avoid: readonly ReadonlySet<string>[];
}

/**
 * The perk categories that could fill `needed` slots on their own, each with its perks, in a
 * fixed order so a seed always draws the same theme. With no slot to fill, those of the `locked`
 * perks count too.
 */
export function themesFor(
  perks: readonly Perk[],
  needed: number,
  locked: readonly Perk[] = [],
): Map<string, Perk[]> {
  const byCategory = new Map<string, Perk[]>(
    locked.flatMap((perk) => perk.categories.map((category) => [category, []])),
  );
  for (const perk of perks) {
    for (const category of perk.categories) {
      byCategory.set(category, [...(byCategory.get(category) ?? []), perk]);
    }
  }
  return new Map(
    [...byCategory]
      .filter(([, members]) => members.length >= needed)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

const isError = (value: Plan | RollError): value is RollError => "code" in value;

/** Plans a side, allowing back as few of the avoided ids as it takes. */
function plan(
  index: EngineIndex,
  settings: RollSettings,
  role: Role,
  wanted: PlanFor,
): Plan | RollError {
  const { avoid, challenge, exclude, lockedCharacter, lockedPerks, theme } = wanted;
  const characterPool = lockedCharacter ? [] : characterPoolFor(index, settings, role);
  const locked = lockedPerks.filter((p): p is Perk => p !== undefined);
  const lockedIds = new Set(locked.map((p) => p.id));
  const perkPool = perkPoolFor(index, settings, role).filter(
    (p) => !lockedIds.has(p.id) && (challenge !== "general" || p.ownerId === null),
  );
  const needed = PERK_SLOTS - lockedIds.size;

  /** With only the first so many groups of avoided ids left out. */
  const attempt = (groupsOfCharacters: number, groupsOfPerks: number): Plan | RollError => {
    const without = <T extends { id: string }>(pool: readonly T[], groups: number) => {
      const out = [exclude, ...avoid.slice(0, groups)];
      return pool.filter((v) => !out.some((ids) => ids.has(v.id)));
    };
    const characterCandidates = lockedCharacter
      ? [lockedCharacter]
      : without(characterPool, groupsOfCharacters);
    if (characterCandidates.length === 0) return { code: "no-characters", role };

    const perkCandidates = without(perkPool, groupsOfPerks);
    // Adept's perks come with the character, and `fewer` takes as many as there are.
    if ((challenge === "none" || challenge === "general") && perkCandidates.length < needed) {
      return { code: "not-enough-perks", role, available: perkCandidates.length, needed };
    }
    if (challenge === "themed") {
      const themes = themesFor(perkCandidates, needed, locked);
      if (theme === undefined ? themes.size === 0 : !themes.has(theme)) {
        return { code: "no-theme", role, needed };
      }
    }
    return {
      role,
      character: lockedCharacter,
      characterCandidates,
      perkCandidates,
      lockedPerks,
      needed,
      gaveWay: 2 * avoid.length - groupsOfCharacters - groupsOfPerks,
    };
  };

  let characters = avoid.length;
  let perks = avoid.length;
  for (;;) {
    const planned = attempt(characters, perks);
    if (!isError(planned)) return planned;
    if (planned.code === "no-characters" && characters > 0) characters -= 1;
    else if (planned.code !== "no-characters" && perks > 0) perks -= 1;
    else return planned;
  }
}

/** One option, avoiding excluded ones while there's anything else. */
function pickFresh<T>(
  rng: Rng,
  options: readonly T[],
  exclude: ReadonlySet<string>,
  key: (option: T) => string,
): T | undefined {
  const fresh = options.filter((o) => !exclude.has(key(o)));
  return pickOne(rng, fresh.length > 0 ? fresh : options);
}

/** `count` distinct options, avoiding excluded ones while there are enough others. */
function sampleFresh<T extends { id: string }>(
  rng: Rng,
  options: readonly T[],
  count: number,
  exclude: ReadonlySet<string>,
): T[] {
  const drawn = sample(
    rng,
    options.filter((o) => !exclude.has(o.id)),
    count,
  );
  if (drawn.length < count) {
    const excluded = options.filter((o) => exclude.has(o.id));
    drawn.push(...sample(rng, excluded, count - drawn.length));
  }
  return drawn;
}

export function roll(
  index: EngineIndex,
  settings: RollSettings,
  seed: number,
  locks: Locks = {},
  options: RollOptions = {},
): RollResult {
  const rng = createRng(seed);
  const exclude = options.exclude ?? new Set<string>();
  const avoid = settings.avoidIds ?? [];
  /** For the item, add-ons and offering, which each give way on their own. */
  const unwanted = new Set([exclude, ...avoid].flatMap((ids) => [...ids]));
  const ignoredLocks: string[] = [];
  const { snapshot } = index;

  // Resolve locks against the snapshot; anything unusable is dropped and reported.
  const usable = <T extends { id: string }>(
    record: Readonly<Record<string, T>>,
    id: string | null | undefined,
  ): T | undefined => {
    if (!id) return undefined;
    const value = record[id];
    if (value && !index.disabled.has(value.id)) return value;
    ignoredLocks.push(id);
    return undefined;
  };
  const keepIf = <T extends { id: string }>(value: T | undefined, keep: (v: T) => boolean) => {
    if (value === undefined || keep(value)) return value;
    ignoredLocks.push(value.id);
    return undefined;
  };
  const unique = <T extends { id: string }>(values: (T | undefined)[]) => {
    const seen = new Set<string>();
    return values.map((value) =>
      keepIf(value, (v) => {
        if (seen.has(v.id)) return false;
        seen.add(v.id);
        return true;
      }),
    );
  };
  const slots = <T>(count: number, at: (slot: number) => T) =>
    Array.from({ length: count }, (_, i) => at(i));

  // A link's or the current loadout's challenge wins over the settings', so both come back as
  // they were.
  const challenge: Challenge =
    locks.challenge === undefined
      ? (settings.challenge ?? "none")
      : (locks.challenge?.kind ?? "none");

  let lockedCharacter = usable(snapshot.characters, locks.characterId);
  // Adept's perks come with the character, so perk locks have nothing to keep.
  let lockedPerks =
    challenge === "adept"
      ? slots<Perk | undefined>(PERK_SLOTS, () => undefined)
      : unique(slots(PERK_SLOTS, (i) => usable(snapshot.perks, locks.perkIds?.[i])));
  /** undefined: not locked; null: locked to no item. */
  let lockedItem: Item | null | undefined =
    locks.itemId === NO_ITEM ? null : usable(snapshot.items, locks.itemId);
  let lockedAddons = unique(
    slots(ADDON_SLOTS, (i) => usable(snapshot.addons, locks.addonIds?.[i])),
  );
  let lockedOffering = usable(snapshot.offerings, locks.offeringId);

  // A lock decides the role (the first in slot order); then the settings; then a draw between
  // the roles that can roll. Locks for the other role are dropped.
  let role: Role | undefined =
    lockedCharacter?.role ??
    lockedPerks.find((p) => p !== undefined)?.role ??
    (lockedItem !== undefined ? "survivor" : undefined) ??
    lockedAddons.find((a) => a !== undefined)?.role ??
    (lockedOffering?.role === "both" ? undefined : lockedOffering?.role);
  if (role !== undefined) {
    const forRole = role;
    lockedPerks = lockedPerks.map((p) => keepIf(p, (v) => v.role === forRole));
    if (forRole === "killer" && lockedItem !== undefined) {
      ignoredLocks.push(lockedItem?.id ?? NO_ITEM);
      lockedItem = undefined;
    }
    lockedAddons = lockedAddons.map((a) => keepIf(a, (v) => v.role === forRole));
    lockedOffering = keepIf(lockedOffering, (o) => o.role === "both" || o.role === forRole);
  } else if (settings.role !== "any") {
    role = settings.role;
  }

  // Locked add-ons must fit together: a power add-on brings its killer, an item add-on its type.
  let itemType: string | undefined;
  lockedAddons = lockedAddons.map((addon) => {
    if (addon === undefined) return undefined;
    if (addon.kind === "power") {
      lockedCharacter ??= addon.parentIds
        .map((id) => index.killerByPower.get(id))
        .find((k) => k !== undefined && !index.disabled.has(k.id));
      const power = lockedCharacter?.powerId;
      return keepIf(addon, (a) => power != null && a.parentIds.includes(power));
    }
    if (lockedItem !== undefined) return keepIf(addon, (a) => a.itemType === lockedItem?.itemType);
    itemType ??= addon.itemType ?? undefined;
    return keepIf(addon, (a) => a.itemType === itemType);
  });

  const planWith = (theme: string | undefined): Plan | RollError => {
    const wanted: PlanFor = { challenge, theme, lockedCharacter, lockedPerks, exclude, avoid };
    if (role !== undefined) return plan(index, settings, role, wanted);
    const plans = ROLES.map((r) => plan(index, settings, r, wanted));
    const viable = plans.filter((p): p is Plan => !isError(p));
    // The other side comes before something avoided.
    const least = Math.min(...viable.map((p) => p.gaveWay));
    const best = viable.filter((p) => p.gaveWay === least);
    return pickOne(rng, best) ?? (plans[0] as RollError);
  };
  const theme = locks.challenge?.kind === "themed" ? locks.challenge.category : undefined;
  let chosen = planWith(theme);
  // A theme that can't be filled anymore gives way to another. Not when a slot is asked to change
  // (`exclude`), though: it had better stay as it is than leave the theme.
  if (isError(chosen) && theme !== undefined && !options.exclude) chosen = planWith(undefined);
  if (isError(chosen)) return { ok: false, error: chosen };

  const character = chosen.character ?? (pickOne(rng, chosen.characterCandidates) as Character);
  const { perkIds, rolled } = drawPerks(rng, index, chosen, character, challenge, locks.challenge);
  if (challenge === "adept") {
    ignoredLocks.push(
      ...(locks.perkIds ?? []).filter((id): id is string => !!id && !perkIds.includes(id)),
    );
  }

  // The item: survivors only. "No item" is one more option, when allowed and no add-on is locked.
  let item: Item | null = null;
  if (chosen.role === "survivor") {
    if (lockedItem !== undefined) {
      item = lockedItem;
    } else {
      let pool = itemPoolFor(index, settings);
      if (itemType !== undefined) {
        const typed = pool.filter((i) => i.itemType === itemType);
        if (typed.length > 0) {
          pool = typed;
        } else {
          // The filters allow no item the locked add-ons fit, so the add-ons give way.
          lockedAddons = lockedAddons.map((a) => keepIf(a, () => false));
          itemType = undefined;
        }
      }
      const choices: (Item | null)[] = [...pool];
      if (filtersOf(settings).allowNoItem && itemType === undefined) choices.push(null);
      item = pickFresh(rng, choices, unwanted, (i) => i?.id ?? NO_ITEM) ?? null;
    }
  }

  const lockedAddonIds = new Set(lockedAddons.flatMap((a) => (a ? [a.id] : [])));
  const addonChoices = addonPoolFor(index, settings, character, item).filter(
    (a) => !lockedAddonIds.has(a.id),
  );
  const open = lockedAddons.filter((a) => a === undefined).length;
  const drawnAddons = sampleFresh(rng, addonChoices, open, unwanted);
  const addonIds = lockedAddons.map((addon) => addon?.id ?? drawnAddons.shift()?.id ?? null);

  const offering =
    keepIf(lockedOffering, (o) => !o.unavailableFor.includes(character.id)) ??
    pickFresh(rng, offeringPoolFor(index, settings, character), unwanted, (o) => o.id);

  return {
    ok: true,
    loadout: {
      role: chosen.role,
      characterId: character.id,
      perkIds,
      ...(rolled && { challenge: rolled }),
      itemId: item?.id ?? null,
      addonIds,
      offeringId: offering?.id ?? null,
    },
    ignoredLocks,
  };
}

/**
 * Fills the perk slots under a challenge. A `kept` theme or count (from a link, or the loadout a
 * slot is re-rolled in) is used when it still fits; otherwise it's drawn. With no challenge this
 * draws exactly as it always has, so old seeds give the same loadouts.
 */
function drawPerks(
  rng: Rng,
  index: EngineIndex,
  chosen: Plan,
  character: Character,
  challenge: Challenge,
  kept: RolledChallenge | null | undefined,
): { perkIds: (string | null)[]; rolled: RolledChallenge | null } {
  const fill = (drawn: Perk[]) => chosen.lockedPerks.map((p) => p?.id ?? drawn.shift()?.id ?? null);

  switch (challenge) {
    case "adept": {
      const own = character.perkIds.filter(
        (id) => index.snapshot.perks[id] && !index.disabled.has(id),
      );
      return {
        perkIds: Array.from({ length: PERK_SLOTS }, (_, i) => own[i] ?? null),
        rolled: { kind: "adept" },
      };
    }
    case "themed": {
      const locked = chosen.lockedPerks.filter((p): p is Perk => p !== undefined);
      const themes = themesFor(chosen.perkCandidates, chosen.needed, locked);
      // Locked perks steer the theme to one they all share, when there's one to fill.
      const shared = (c: string) => locked.every((p) => p.categories.includes(c));
      const fitting = [...themes.keys()].filter(shared);
      const category =
        kept?.kind === "themed" && themes.has(kept.category)
          ? kept.category
          : (pickOne(rng, fitting.length > 0 ? fitting : [...themes.keys()]) as string);
      const drawn = sample(rng, themes.get(category) ?? [], chosen.needed);
      // Not called a theme's when a locked perk isn't of it.
      return {
        perkIds: fill(drawn),
        rolled: shared(category) ? { kind: "themed", category } : null,
      };
    }
    case "fewer": {
      const locked = PERK_SLOTS - chosen.needed;
      const wanted =
        kept?.kind === "fewer" && kept.count >= 0 && kept.count <= PERK_SLOTS
          ? kept.count
          : (pickOne(
              rng,
              Array.from({ length: FEWER_MAX + 1 }, (_, n) => n),
            ) as number);
      // Locked perks stay, even past the count; the rest fill the first open slots.
      const toDraw = Math.max(0, Math.min(wanted - locked, chosen.perkCandidates.length));
      const perkIds = fill(sample(rng, chosen.perkCandidates, toDraw));
      return { perkIds, rolled: { kind: "fewer", count: perkIds.filter((id) => id).length } };
    }
    default: {
      const drawn = sample(rng, chosen.perkCandidates, chosen.needed);
      return { perkIds: fill(drawn), rolled: challenge === "general" ? { kind: "general" } : null };
    }
  }
}

/** A perk slot is its index; add-on slots are `addon-0` and `addon-1`. */
export type Slot = "character" | number | "item" | AddonSlot | "offering";
export type AddonSlot = `addon-${number}`;
export const addonSlot = (index: number): AddonSlot => `addon-${index}`;

/** Locks that keep every slot of a loadout except the `free` ones. */
export function lockLoadout(loadout: Loadout, free: ReadonlySet<Slot> = new Set()): Locks {
  return {
    characterId: free.has("character") ? null : loadout.characterId,
    perkIds: loadout.perkIds.map((id, i) => (free.has(i) ? null : id)),
    itemId: free.has("item") || loadout.role !== "survivor" ? null : (loadout.itemId ?? NO_ITEM),
    addonIds: loadout.addonIds.map((id, i) => (free.has(addonSlot(i)) ? null : id)),
    offeringId: free.has("offering") ? null : loadout.offeringId,
  };
}

function valueAt(loadout: Loadout, slot: Slot): string | null {
  if (slot === "character") return loadout.characterId;
  if (slot === "item") return loadout.role === "survivor" ? (loadout.itemId ?? NO_ITEM) : null;
  if (slot === "offering") return loadout.offeringId;
  if (typeof slot === "number") return loadout.perkIds[slot] ?? null;
  return loadout.addonIds[Number(slot.slice("addon-".length))] ?? null;
}

/**
 * The locks to roll a loadout around one perk. Under a challenge that leaves the perk out there's
 * another way to it: with Adept its own character, when they can be rolled. Failing that, the
 * challenge is dropped for this roll (`without` says which).
 */
export function locksAround(
  index: EngineIndex,
  settings: RollSettings,
  perk: Perk,
): { locks: Locks; without: Challenge | null } {
  const challenge = settings.challenge ?? "none";
  if (challenge === "adept") {
    const able = characterPoolFor(index, settings, perk.role);
    const owner = able.find((c) => c.id === perk.ownerId);
    if (owner) return { locks: { characterId: owner.id }, without: null };
  }
  const leavesOut = challenge === "adept" || (challenge === "general" && perk.ownerId !== null);
  return {
    locks: { perkIds: [perk.id], ...(leavesOut && { challenge: null }) },
    without: leavesOut ? challenge : null,
  };
}

/**
 * Re-rolls one slot and keeps everything else, the loadout's own challenge too: a shared build
 * stays what it is whatever the settings say. The slot gets a different value when there is one to
 * give; otherwise it may come back unchanged.
 *
 * Add-ons belong to the item, or to the killer's power, so re-rolling the item or a killer
 * re-rolls the add-ons too, except those in `pinned` (the slots the person locked). A pinned
 * power add-on keeps its killer, so the character can't change then. The side never changes, not
 * even when nothing left in the loadout says which it is (Adept's perks go with the character).
 */
export function rerollSlot(
  index: EngineIndex,
  settings: RollSettings,
  current: Loadout,
  slot: Slot,
  seed: number,
  pinned: ReadonlySet<Slot> = new Set(),
): RollResult {
  const free = new Set<Slot>([slot]);
  if (slot === "item" || (slot === "character" && current.role === "killer")) {
    current.addonIds.forEach((_, i) => {
      if (!pinned.has(addonSlot(i))) free.add(addonSlot(i));
    });
  }
  const locks: Locks = { ...lockLoadout(current, free), challenge: current.challenge ?? null };
  const sameSide: RollSettings = { ...settings, role: current.role };
  const currentValue = valueAt(current, slot);
  if (currentValue !== null) {
    const changed = roll(index, sameSide, seed, locks, { exclude: new Set([currentValue]) });
    if (changed.ok) return changed;
  }
  return roll(index, sameSide, seed, locks);
}

/** A short, human explanation of why a roll couldn't be made. */
export function describeRollError(error: RollError): string {
  switch (error.code) {
    case "no-characters":
      return `No ${error.role} can be rolled. Mark at least one ${error.role} you own in your settings, or unban one.`;
    case "not-enough-perks":
      return `Only ${error.available} ${error.role} perk${error.available === 1 ? "" : "s"} can be rolled, but ${error.needed} ${error.needed === 1 ? "is" : "are"} needed. Select more ${error.role}s, allow all perks, or unban some.`;
    case "no-theme":
      return `No perk category has ${error.needed} ${error.role} perks you can roll, so there's no theme to give. Select more ${error.role}s, allow all perks, unban some, or pick another challenge.`;
  }
}

/** Upstream spells one of them "hinderance". */
const CATEGORY_SPELLING: Record<string, string> = { hinderance: "hindrance" };

/** A perk category's display name: "tracking" is "Tracking". */
export function categoryLabel(category: string): string {
  const word = CATEGORY_SPELLING[category] ?? category;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** A short name for what a challenge came to, e.g. "Themed: Tracking" or "Fewer perks: 2". */
export function challengeLabel(rolled: RolledChallenge): string {
  switch (rolled.kind) {
    case "themed":
      return `Themed: ${categoryLabel(rolled.category)}`;
    case "adept":
      return "Adept: their own perks";
    case "general":
      return "General perks only";
    case "fewer":
      return rolled.count === 0 ? "No perks" : `Fewer perks: ${rolled.count}`;
  }
}
