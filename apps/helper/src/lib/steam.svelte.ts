/**
 * The player's public Steam profile: its achievements, read when they ask, after the game closes,
 * and now and then once the last read is old. The Rust side fetches Steam's page, steam-profile.ts
 * reads it.
 */
import { steamAchievements } from "./bridge.ts";
import type { Helper } from "./helper.svelte.ts";
import type { SteamSaved } from "./settings.ts";
import { readSteamStats } from "./steam-profile.ts";

/** How old a read may get before the profile is read again (ms). */
const STALE = 6 * 60 * 60 * 1000;
/** The same once the game has closed, as there may be a new Adept: closing it twice asks once. */
const STALE_AFTER_PLAYING = 10 * 60 * 1000;

type Uses = Pick<Helper, "data" | "saveSettings">;

export class Steam {
  readonly #helper: Uses;
  /** The profile and what it said; null until the player gives one. */
  saved = $state.raw<SteamSaved | null>(null);
  /** True while Steam is being asked. */
  busy = $state(false);

  constructor(helper: Uses) {
    this.#helper = helper;
  }

  /**
   * Characters the Adept challenge leaves out while others remain: those Steam has no Adept for,
   * then those whose Adept is earned, who come back first when nobody else is left.
   */
  get skipped(): readonly ReadonlySet<string>[] {
    if (!this.saved?.skipAdepts) return [];
    const { adepts, adeptsListed } = this.saved.achievements;
    const listed = new Set(adeptsListed);
    const all = Object.keys(this.#helper.data?.index.snapshot.characters ?? {});
    return [new Set(all.filter((id) => !listed.has(id))), new Set(adepts)];
  }

  /**
   * Reads a profile's achievements and keeps them. Says what went wrong, or null when it worked; a
   * failed read keeps the last one.
   */
  async read(profile: string): Promise<string | null> {
    const { data } = this.#helper;
    // In English, as Steam is asked for its page in English.
    const characters = data ? Object.values(data.english.characters) : null;
    if (!characters) return "The game data isn't loaded yet. Try again in a moment.";
    this.busy = true;
    try {
      const read = readSteamStats(await steamAchievements(profile), characters);
      if (!read.ok) return read.message;
      this.saved = {
        profile: profile.trim(),
        achievements: read.achievements,
        checkedAt: Date.now(),
        skipAdepts: this.saved?.skipAdepts ?? true,
      };
      this.#helper.saveSettings();
      return null;
    } catch (e) {
      return typeof e === "string" ? e : "Couldn't reach Steam. Try again later.";
    } finally {
      this.busy = false;
    }
  }

  /**
   * New Adepts since last time, once that's long enough ago; `played`: the game has just closed.
   * Quietly, keeping the last read if Steam doesn't answer: the next time tries again.
   */
  refresh(played = false) {
    if (!this.saved || this.busy) return;
    const age = Date.now() - this.saved.checkedAt;
    if (age > (played ? STALE_AFTER_PLAYING : STALE)) void this.read(this.saved.profile);
  }

  setSkipAdepts(on: boolean) {
    if (!this.saved) return;
    this.saved = { ...this.saved, skipAdepts: on };
    this.#helper.saveSettings();
  }

  /** Forgets the profile and what it said. */
  forget() {
    this.saved = null;
    this.#helper.saveSettings();
  }
}
