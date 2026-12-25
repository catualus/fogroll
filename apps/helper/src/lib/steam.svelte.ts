/**
 * The player's public Steam profile: its achievements, read when they ask and again at a start
 * once the last read is old. The Rust side fetches Steam's page, steam-profile.ts reads it.
 */
import { steamAchievements } from "./bridge.ts";
import type { Helper } from "./helper.svelte.ts";
import type { SteamSaved } from "./settings.ts";
import { readSteamStats } from "./steam-profile.ts";

/** How old a read may get before starting the helper reads the profile again. */
const STALE = 6 * 60 * 60 * 1000;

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

  /** Characters the Adept challenge leaves out while others remain, as theirs is earned. */
  get skipped(): readonly string[] {
    return this.saved?.skipAdepts ? this.saved.achievements.adepts : [];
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

  /** New Adepts since last time; quietly, keeping the last read if Steam doesn't answer. */
  refresh() {
    if (this.saved && Date.now() - this.saved.checkedAt > STALE) void this.read(this.saved.profile);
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
