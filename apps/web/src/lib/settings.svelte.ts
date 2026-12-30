/**
 * The player's settings, kept in localStorage as versioned JSON so a future format change can
 * migrate old settings instead of losing them. Every change starts from what's saved now and touches
 * only its own field, so what another tab changed stays.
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
import { SETTINGS_KEY } from "./owned.svelte.ts";

/** What's skipped for now, in the tab's own storage: a reload keeps it, closing the tab ends it. */
const SKIPPED_KEY = "fogroll:skipped";

interface StoredV1 {
  version: 1;
  role: RoleChoice;
  perkPool: PerkPool;
  /** Owned character ids; null means all. */
  owned: string[] | null;
  /** Added in phase 4; older saved settings get the defaults. */
  filters?: ExtraFilters;
  /**
   * Ids never to roll. Perks only at first (with the perk browser); later any kind. Older saved
   * settings have none.
   */
  banned?: string[];
  /** The perk challenge. Added with challenges; older saved settings have none. */
  challenge?: Challenge;
  /** Leave out the last few rolls' characters and perks. Older saved settings have it off. */
  noRepeats?: boolean;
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
    skipEvents: flag("skipEvents"),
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
      noRepeats: v.noRepeats === true,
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
  /** Ids never to roll, of any kind. Replaced, never mutated. */
  banned = $state.raw<ReadonlySet<string>>(new Set());
  /**
   * Ids skipped for now: left out while there's anything else, never synced and only kept by this
   * tab, so they come back once it's closed. Replaced, never mutated.
   */
  avoided = $state.raw<ReadonlySet<string>>(new Set());
  challenge = $state<Challenge>("none");
  noRepeats = $state(false);
  /** False until saved settings are read, so the page never shows a choice it's about to change. */
  ready = $state(false);
  /** Called after each change is saved; sync listens here. */
  onSaved: (() => void) | null = null;
  /** Whether the browser saved the last change. */
  stored = true;
  /** The saved text these settings came from or went to. */
  #text: string | null = null;

  /** Owned characters, perk pool and filters, as sync carries them to other devices. */
  get prefs(): RollPrefs {
    return {
      owned: this.owned === null ? null : [...this.owned],
      perkPool: this.perkPool,
      banned: [...this.banned],
      noRepeats: this.noRepeats,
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
    this.noRepeats = prefs.noRepeats;
    this.#save();
  }

  get rollSettings(): RollSettings {
    return this.rollSettingsAvoiding([]);
  }

  /**
   * The roll settings, also leaving out `recent` (each of the last rolls' ids, newest first) while
   * there's enough else.
   */
  rollSettingsAvoiding(recent: readonly ReadonlySet<string>[]): RollSettings {
    return {
      role: this.role,
      perkPool: this.perkPool,
      ownedCharacterIds: this.owned,
      bannedIds: this.banned,
      // What was skipped by hand gives way last.
      avoidIds: [this.avoided, ...recent],
      filters: this.filters,
      challenge: this.challenge,
    };
  }

  /**
   * Takes what's saved now: on arriving in the browser, and when another tab has changed it. The
   * side to roll is only taken the first time, as each tab has its own loadout on screen.
   */
  load(): void {
    let text: string | null = null;
    try {
      text = localStorage.getItem(SETTINGS_KEY);
    } catch {
      // Storage blocked: keep the defaults.
    }
    const stored = text === this.#text ? null : parse(text);
    if (stored !== null) {
      this.#text = text;
      if (!this.ready) this.role = stored.role;
      this.perkPool = stored.perkPool;
      this.owned = stored.owned === null ? null : new Set(stored.owned);
      this.filters = stored.filters ?? { ...DEFAULT_FILTERS };
      this.banned = new Set(stored.banned);
      this.challenge = stored.challenge ?? "none";
      this.noRepeats = stored.noRepeats ?? false;
    }
    if (!this.ready) this.#loadSkipped();
    this.ready = true;
  }

  /** Takes back what this tab had skipped before it was loaded again. */
  #loadSkipped(): void {
    try {
      const ids: unknown = JSON.parse(sessionStorage.getItem(SKIPPED_KEY) ?? "[]");
      if (Array.isArray(ids)) this.avoided = new Set(ids.filter((id) => typeof id === "string"));
    } catch {
      // Storage blocked: skips last until the page is loaded again.
    }
  }

  /** Makes one change to what's saved now. */
  #change(edit: () => void): void {
    this.load();
    edit();
    this.#save();
  }

  #save(): void {
    const stored: StoredV1 = {
      version: 1,
      role: this.role,
      perkPool: this.perkPool,
      owned: this.owned === null ? null : [...this.owned].sort(),
      filters: this.filters,
      banned: [...this.banned].sort(),
      challenge: this.challenge,
      noRepeats: this.noRepeats,
    };
    const text = JSON.stringify(stored);
    try {
      localStorage.setItem(SETTINGS_KEY, text);
      this.#text = text;
      this.stored = true;
    } catch {
      // Storage full or blocked (private mode): settings just won't persist.
      this.stored = false;
    }
    this.onSaved?.();
  }

  isOwned(characterId: string): boolean {
    return this.owned === null || this.owned.has(characterId);
  }

  /** Sets ownership for some characters. `allIds` turns "everything owned" back into `null`. */
  setOwned(ids: Iterable<string>, owned: boolean, allIds: readonly string[]): void {
    this.#change(() => {
      const next = new Set(this.owned ?? allIds);
      for (const id of ids) {
        if (owned) next.add(id);
        else next.delete(id);
      }
      this.owned = allIds.every((id) => next.has(id)) ? null : next;
    });
  }

  /** Owns exactly these characters and no others. */
  setOwnedExactly(ids: Iterable<string>, allIds: readonly string[]): void {
    const next = new Set(ids);
    this.#change(() => (this.owned = allIds.every((id) => next.has(id)) ? null : next));
  }

  setRole(role: RoleChoice): void {
    this.#change(() => (this.role = role));
  }

  setPerkPool(pool: PerkPool): void {
    this.#change(() => (this.perkPool = pool));
  }

  isBanned(id: string): boolean {
    return this.banned.has(id);
  }

  /** Skips something for now, or stops skipping it. It lasts until the tab closes. */
  setAvoided(id: string, avoided: boolean): void {
    const next = new Set(this.avoided);
    if (avoided) next.add(id);
    else next.delete(id);
    this.avoided = next;
    try {
      sessionStorage.setItem(SKIPPED_KEY, JSON.stringify([...next]));
    } catch {
      // Storage full or blocked: as in #loadSkipped.
    }
  }

  setNoRepeats(on: boolean): void {
    this.#change(() => (this.noRepeats = on));
  }

  /** Bans or unbans some ids: perks, characters, items, add-ons or offerings. */
  setBanned(ids: Iterable<string>, banned: boolean): void {
    this.#change(() => {
      const next = new Set(this.banned);
      for (const id of ids) {
        if (banned) next.add(id);
        else next.delete(id);
      }
      this.banned = next;
    });
  }

  setChallenge(challenge: Challenge): void {
    this.#change(() => (this.challenge = challenge));
  }

  setFilter(key: keyof ExtraFilters, value: boolean): void {
    this.#change(() => (this.filters = { ...this.filters, [key]: value }));
  }
}
