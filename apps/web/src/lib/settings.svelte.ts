/**
 * The player's settings, kept in localStorage as versioned JSON so a future format change can
 * migrate old settings instead of losing them.
 */
import {
  CHALLENGES,
  DEFAULT_FILTERS,
  type Challenge,
  type ExtraFilters,
  type PerkPool,
  type RoleChoice,
  type RollPrefs,
  type RollSettings,
} from "@fogroll/engine";

const STORAGE_KEY = "fogroll:settings";

interface StoredV1 {
  version: 1;
  role: RoleChoice;
  perkPool: PerkPool;
  /** Owned character ids; null means all. */
  owned: string[] | null;
  /** Added in phase 4; older saved settings get the defaults. */
  filters?: ExtraFilters;
  /** Perk ids never to roll. Added with the perk browser; older saved settings have none. */
  banned?: string[];
  /** The perk challenge. Added with challenges; older saved settings have none. */
  challenge?: Challenge;
}

const ROLE_CHOICES: readonly RoleChoice[] = ["any", "survivor", "killer"];
const PERK_POOLS: readonly PerkPool[] = ["all", "owned"];

function parseFilters(value: unknown): ExtraFilters {
  const v = (typeof value === "object" && value !== null ? value : {}) as Partial<ExtraFilters>;
  const flag = (key: keyof ExtraFilters) =>
    typeof v[key] === "boolean" ? v[key] : DEFAULT_FILTERS[key];
  return {
    bloodwebOnly: flag("bloodwebOnly"),
    skipRetired: flag("skipRetired"),
    allowNoItem: flag("allowNoItem"),
  };
}

function parse(raw: string | null): StoredV1 | null {
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const v = value as Partial<StoredV1>;
    if (v.version !== 1) return null;
    return {
      version: 1,
      role: ROLE_CHOICES.includes(v.role as RoleChoice) ? (v.role as RoleChoice) : "any",
      perkPool: PERK_POOLS.includes(v.perkPool as PerkPool) ? (v.perkPool as PerkPool) : "all",
      owned:
        Array.isArray(v.owned) && v.owned.every((id) => typeof id === "string") ? v.owned : null,
      filters: parseFilters(v.filters),
      banned:
        Array.isArray(v.banned) && v.banned.every((id) => typeof id === "string") ? v.banned : [],
      challenge: CHALLENGES.includes(v.challenge as Challenge)
        ? (v.challenge as Challenge)
        : "none",
    };
  } catch {
    return null;
  }
}

export class Settings {
  role = $state<RoleChoice>("any");
  perkPool = $state<PerkPool>("all");
  /** Owned character ids; null means all. Replaced, never mutated. */
  owned = $state.raw<ReadonlySet<string> | null>(null);
  /** Replaced, never mutated. */
  filters = $state.raw<ExtraFilters>({ ...DEFAULT_FILTERS });
  /** Perk ids never to roll. Replaced, never mutated. */
  banned = $state.raw<ReadonlySet<string>>(new Set());
  challenge = $state<Challenge>("none");
  /** False until saved settings are read, so the page never shows a choice it's about to change. */
  ready = $state(false);
  /** Called after each change is saved; sync listens here. */
  onSaved: (() => void) | null = null;

  /** Owned characters, perk pool and filters, as sync carries them to other devices. */
  get prefs(): RollPrefs {
    return {
      owned: this.owned === null ? null : [...this.owned],
      perkPool: this.perkPool,
      banned: [...this.banned],
      filters: this.filters,
      challenge: this.challenge,
    };
  }

  /** Puts synced preferences in place, keeping the side to roll. */
  applyPrefs(prefs: RollPrefs): void {
    this.owned = prefs.owned === null ? null : new Set(prefs.owned);
    this.perkPool = prefs.perkPool;
    this.filters = { ...prefs.filters };
    this.banned = new Set(prefs.banned);
    this.challenge = prefs.challenge;
    this.save();
  }

  get rollSettings(): RollSettings {
    return {
      role: this.role,
      perkPool: this.perkPool,
      ownedCharacterIds: this.owned,
      bannedPerkIds: this.banned,
      filters: this.filters,
      challenge: this.challenge,
    };
  }

  /** Call once in the browser. */
  load(storage: Storage = localStorage): void {
    let stored: StoredV1 | null = null;
    try {
      stored = parse(storage.getItem(STORAGE_KEY));
    } catch {
      // Storage blocked: keep the defaults.
    }
    if (stored !== null) {
      this.role = stored.role;
      this.perkPool = stored.perkPool;
      this.owned = stored.owned === null ? null : new Set(stored.owned);
      this.filters = stored.filters ?? { ...DEFAULT_FILTERS };
      this.banned = new Set(stored.banned);
      this.challenge = stored.challenge ?? "none";
    }
    this.ready = true;
  }

  save(storage: Storage = localStorage): void {
    const stored: StoredV1 = {
      version: 1,
      role: this.role,
      perkPool: this.perkPool,
      owned: this.owned === null ? null : [...this.owned].sort(),
      filters: this.filters,
      banned: [...this.banned].sort(),
      challenge: this.challenge,
    };
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(stored));
    } catch {
      // Storage full or blocked (private mode): settings just won't persist.
    }
    this.onSaved?.();
  }

  isOwned(characterId: string): boolean {
    return this.owned === null || this.owned.has(characterId);
  }

  /** Sets ownership for some characters. `allIds` turns "everything owned" back into `null`. */
  setOwned(ids: Iterable<string>, owned: boolean, allIds: readonly string[]): void {
    const next = new Set(this.owned ?? allIds);
    for (const id of ids) {
      if (owned) next.add(id);
      else next.delete(id);
    }
    this.owned = allIds.every((id) => next.has(id)) ? null : next;
    this.save();
  }

  /** Owns exactly these characters and no others. */
  setOwnedExactly(ids: Iterable<string>, allIds: readonly string[]): void {
    const next = new Set(ids);
    this.owned = allIds.every((id) => next.has(id)) ? null : next;
    this.save();
  }

  setRole(role: RoleChoice): void {
    this.role = role;
    this.save();
  }

  setPerkPool(pool: PerkPool): void {
    this.perkPool = pool;
    this.save();
  }

  isBanned(perkId: string): boolean {
    return this.banned.has(perkId);
  }

  /** Bans or unbans some perks. */
  setBanned(ids: Iterable<string>, banned: boolean): void {
    const next = new Set(this.banned);
    for (const id of ids) {
      if (banned) next.add(id);
      else next.delete(id);
    }
    this.banned = next;
    this.save();
  }

  setChallenge(challenge: Challenge): void {
    this.challenge = challenge;
    this.save();
  }

  setFilter(key: keyof ExtraFilters, value: boolean): void {
    this.filters = { ...this.filters, [key]: value };
    this.save();
  }
}
