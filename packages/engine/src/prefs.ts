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

/** Whether these are the defaults, as on a fresh install. */
export function isDefaultPrefs(prefs: RollPrefs): boolean {
  return serializePrefs(prefs) === serializePrefs(DEFAULT_PREFS);
}

/** How many recent rolls "no repeats" looks back over. */
export const REPEAT_WINDOW = 3;

/**
 * The characters and perks of recent loadouts (newest first; only the first REPEAT_WINDOW
 * count), to leave out of the next roll when "no repeats" is on.
 */
export function recentIds(
  recent: readonly (Pick<Locks, "characterId" | "perkIds"> | null)[],
): Set<string> {
  const ids = new Set<string>();
  for (const locks of recent.slice(0, REPEAT_WINDOW)) {
    if (locks?.characterId) ids.add(locks.characterId);
    for (const id of locks?.perkIds ?? []) if (id) ids.add(id);
  }
  return ids;
}

/**
 * The roll settings for a side, from these preferences. `avoid` is left out while there's
 * enough else: what was skipped for now, and with "no repeats" the recent rolls' ids.
 */
export function rollSettingsFrom(
  prefs: RollPrefs,
  role: RollSettings["role"],
  avoid?: ReadonlySet<string>,
): RollSettings {
  return {
    role,
    perkPool: prefs.perkPool,
    ownedCharacterIds: prefs.owned === null ? null : new Set(prefs.owned),
    bannedIds: new Set(prefs.banned),
    ...(avoid?.size && { avoidIds: avoid }),
    filters: prefs.filters,
    challenge: prefs.challenge,
  };
}
