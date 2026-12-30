/**
 * Roll preferences as they're synced between the website and the helper: the characters you own,
 * the perk pool, banned perks and the extra filters. Which side to roll stays on each device,
 * since it's a choice for the moment rather than a setting. Written the same way every time (ids
 * sorted), so the same preferences always give the same text.
 */
import {
  CHALLENGES,
  DEFAULT_FILTERS,
  type Challenge,
  type ExtraFilters,
  type Locks,
  type PerkPool,
  type RollSettings,
} from "./roll.ts";

export interface RollPrefs {
  /** Owned character ids; null means all of them. */
  owned: readonly string[] | null;
  perkPool: PerkPool;
  /** Ids never to roll: characters, perks, items, add-ons and offerings. */
  banned: readonly string[];
  /** Leave out the characters and perks of the last few rolls while there's enough else. */
  noRepeats: boolean;
  filters: ExtraFilters;
  challenge: Challenge;
}

export const DEFAULT_PREFS: Readonly<RollPrefs> = {
  owned: null,
  perkPool: "all",
  banned: [],
  noRepeats: false,
  filters: DEFAULT_FILTERS,
  challenge: "none",
};

const sortedIds = (ids: readonly string[]) => [...new Set(ids)].sort();

const isIdList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((id) => typeof id === "string");

export function serializePrefs(prefs: RollPrefs): string {
  return JSON.stringify({
    version: 1,
    owned: prefs.owned === null ? null : sortedIds(prefs.owned),
    perkPool: prefs.perkPool,
    // Left out when empty, so preferences without bans read exactly as they did before bans.
    ...(prefs.banned.length > 0 && { banned: sortedIds(prefs.banned) }),
    filters: {
      bloodwebOnly: prefs.filters.bloodwebOnly,
      skipRetired: prefs.filters.skipRetired,
      allowNoItem: prefs.filters.allowNoItem,
      // Only when they're rolled, so other preferences read exactly as they did before it.
      ...(!prefs.filters.skipEvents && { skipEvents: false }),
    },
    ...(prefs.noRepeats && { noRepeats: true }),
    // Left out with no challenge, for the same reason as bans.
    ...(prefs.challenge !== "none" && { challenge: prefs.challenge }),
  });
}

/** Whether `raw` is saved preferences of a version this one reads (parsePrefs defaults if not). */
export function readsPrefs(raw: string): boolean {
  try {
    return (JSON.parse(raw) as { version?: unknown } | null)?.version === 1;
  } catch {
    return false;
  }
}

/** Reads saved preferences; anything missing or malformed falls back to the default. */
export function parsePrefs(raw: string | null): RollPrefs {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<RollPrefs> & { version?: number };
    if (v?.version !== 1) return { ...DEFAULT_PREFS };
    const f = (v.filters ?? {}) as Partial<ExtraFilters>;
    const flag = (key: keyof ExtraFilters) =>
      typeof f[key] === "boolean" ? f[key] : DEFAULT_FILTERS[key];
    return {
      owned: isIdList(v.owned) ? v.owned : null,
      perkPool: v.perkPool === "owned" ? "owned" : "all",
      banned: isIdList(v.banned) ? v.banned : [],
      noRepeats: v.noRepeats === true,
      filters: {
        bloodwebOnly: flag("bloodwebOnly"),
        skipRetired: flag("skipRetired"),
        skipEvents: flag("skipEvents"),
        allowNoItem: flag("allowNoItem"),
      },
      challenge: CHALLENGES.includes(v.challenge as Challenge)
        ? (v.challenge as Challenge)
        : "none",
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

const sameIds = (a: readonly string[] | null, b: readonly string[] | null) =>
  JSON.stringify(a && sortedIds(a)) === JSON.stringify(b && sortedIds(b));

/** `past` with what `a` and `b` each added to it and took out of it. */
function mergeIds(past: readonly string[], a: readonly string[], b: readonly string[]): string[] {
  const [before, inA, inB] = [new Set(past), new Set(a), new Set(b)];
  // One that was there stays while both still have it; a new one is there once either has it.
  return sortedIds([...a, ...b]).filter((id) => !before.has(id) || (inA.has(id) && inB.has(id)));
}

/**
 * Two devices' preferences as one, from what both had before: each one's changes, and `ours` where
 * both changed the same thing. Characters and bans count one by one.
 */
export function mergePrefs(past: RollPrefs, ours: RollPrefs, theirs: RollPrefs): RollPrefs {
  const pick = <T>(before: T, our: T, their: T): T => (our === before ? their : our);
  const [filters, from, to] = [past.filters, ours.filters, theirs.filters];
  let { owned } = ours;
  if (ours.owned && theirs.owned) {
    // Without a list, all of them were owned before: those that either has left out are gone.
    const both = mergeIds(past.owned ?? [...ours.owned, ...theirs.owned], ours.owned, theirs.owned);
    // With none left there would be nobody to roll.
    if (both.length > 0) owned = both;
  } else if (sameIds(ours.owned, past.owned)) owned = theirs.owned;
  return {
    owned,
    perkPool: pick(past.perkPool, ours.perkPool, theirs.perkPool),
    banned: mergeIds(past.banned, ours.banned, theirs.banned),
    noRepeats: pick(past.noRepeats, ours.noRepeats, theirs.noRepeats),
    filters: {
      bloodwebOnly: pick(filters.bloodwebOnly, from.bloodwebOnly, to.bloodwebOnly),
      skipRetired: pick(filters.skipRetired, from.skipRetired, to.skipRetired),
      skipEvents: pick(filters.skipEvents, from.skipEvents, to.skipEvents),
      allowNoItem: pick(filters.allowNoItem, from.allowNoItem, to.allowNoItem),
    },
    challenge: pick(past.challenge, ours.challenge, theirs.challenge),
  };
}

/** Whether these are the defaults, as on a fresh install. */
export function isDefaultPrefs(prefs: RollPrefs): boolean {
  return serializePrefs(prefs) === serializePrefs(DEFAULT_PREFS);
}

/** How many recent rolls "no repeats" looks back over. */
export const REPEAT_WINDOW = 3;

/**
 * Each recent loadout's character and perks (newest first; only the first REPEAT_WINDOW count), to
 * leave out of the next roll when "no repeats" is on. The oldest gives way first.
 */
export function recentIds(
  recent: readonly (Pick<Locks, "characterId" | "perkIds"> | null)[],
): Set<string>[] {
  return recent
    .slice(0, REPEAT_WINDOW)
    .map(
      (locks) =>
        new Set([locks?.characterId, ...(locks?.perkIds ?? [])].filter((id) => id != null)),
    );
}

/**
 * The roll settings for a side, from these preferences. `avoid` is left out while there's
 * enough else, the most important first: what was skipped for now, and with "no repeats" the
 * recent rolls' ids.
 */
export function rollSettingsFrom(
  prefs: RollPrefs,
  role: RollSettings["role"],
  avoid: readonly ReadonlySet<string>[] = [],
): RollSettings {
  return {
    role,
    perkPool: prefs.perkPool,
    ownedCharacterIds: prefs.owned === null ? null : new Set(prefs.owned),
    bannedIds: new Set(prefs.banned),
    avoidIds: avoid,
    filters: prefs.filters,
    challenge: prefs.challenge,
  };
}
