/**
 * Roll preferences as they're synced between the website and the helper: the characters you own,
 * the perk pool and the extra filters. Which side to roll stays on each device, since it's a
 * choice for the moment rather than a setting. Written the same way every time (owned ids
 * sorted), so the same preferences always give the same text.
 */
import { DEFAULT_FILTERS, type ExtraFilters, type PerkPool, type RollSettings } from "./roll.ts";

export interface RollPrefs {
  /** Owned character ids; null means all of them. */
  owned: readonly string[] | null;
  perkPool: PerkPool;
  filters: ExtraFilters;
}

export const DEFAULT_PREFS: Readonly<RollPrefs> = {
  owned: null,
  perkPool: "all",
  filters: DEFAULT_FILTERS,
};

export function serializePrefs(prefs: RollPrefs): string {
  return JSON.stringify({
    version: 1,
    owned: prefs.owned === null ? null : [...new Set(prefs.owned)].sort(),
    perkPool: prefs.perkPool,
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
      owned:
        Array.isArray(v.owned) && v.owned.every((id) => typeof id === "string") ? v.owned : null,
      perkPool: v.perkPool === "owned" ? "owned" : "all",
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
    filters: prefs.filters,
  };
}
