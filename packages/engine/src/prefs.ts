/**
 * Roll preferences as they're synced between the website and the helper: the characters you own,
 * the perk pool, banned perks and the extra filters. Which side to roll stays on each device,
 * since it's a choice for the moment rather than a setting. Written the same way every time (ids
 * sorted), so the same preferences always give the same text.
 */
import { DEFAULT_FILTERS, type ExtraFilters, type PerkPool, type RollSettings } from "./roll.ts";

export interface RollPrefs {
  /** Owned character ids; null means all of them. */
  owned: readonly string[] | null;
  perkPool: PerkPool;
  /** Perk ids never to roll. */
  banned: readonly string[];
  filters: ExtraFilters;
}

export const DEFAULT_PREFS: Readonly<RollPrefs> = {
  owned: null,
  perkPool: "all",
  banned: [],
  filters: DEFAULT_FILTERS,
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
  });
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
      filters: {
        bloodwebOnly: flag("bloodwebOnly"),
        skipRetired: flag("skipRetired"),
        allowNoItem: flag("allowNoItem"),
      },
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

/** Whether these are the defaults, as on a fresh install. */
export function isDefaultPrefs(prefs: RollPrefs): boolean {
  return serializePrefs(prefs) === serializePrefs(DEFAULT_PREFS);
}

/** The roll settings for a side, from these preferences. */
export function rollSettingsFrom(prefs: RollPrefs, role: RollSettings["role"]): RollSettings {
  return {
    role,
    perkPool: prefs.perkPool,
    ownedCharacterIds: prefs.owned === null ? null : new Set(prefs.owned),
    bannedPerkIds: new Set(prefs.banned),
    filters: prefs.filters,
  };
}
