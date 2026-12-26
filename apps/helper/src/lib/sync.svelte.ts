/**
 * Sync for the helper: its streak, and the roll preferences set on the website, kept in step with
 * other PCs and browsers through one sync code (packages/remote/src/sync.ts). The helper carries
 * the website's roll history along without using it.
 */
import { isDefaultPrefs, parsePrefs, readsPrefs, serializePrefs } from "@fogroll/engine";
import {
  forgetSection,
  parseSyncSaved,
  SyncError,
  Syncer,
  syncLink,
  type Conflict,
  type SectionName,
  type SyncSide,
  type SyncStatus,
} from "@fogroll/remote";
import { parseState, readsState, serializeState, type StreakState } from "@fogroll/streak";
import { loadText, saveText } from "./bridge.ts";
import { readChecked, whyNot, withRetries } from "./recover.ts";
import { SITE } from "./data.ts";
import type { Helper } from "./helper.svelte.ts";

/**
 * A streak as synced text. Read back and written again first, so the text is the same however
 * the state was built: otherwise two devices would keep resending one streak with its fields in a
 * different order.
 */
export const streakText = (state: StreakState) => serializeState(parseState(serializeState(state)));

/** No matches at all: a fresh install, which a synced streak simply replaces. */
export function isEmptyStreak(state: StreakState): boolean {
  const c = state.carry;
  return state.log.length === 0 && c.best === 0 && c.run === 0 && c.lost === 0;
}

export class HelperSync {
  code = $state<string | null>(null);
  status = $state.raw<SyncStatus>({ state: "off" });
  conflicts = $state.raw<Conflict[]>([]);
  /** Sections a newer version of Fogroll saved, not synced until this helper is updated. */
  outdated = $state.raw<readonly SectionName[]>([]);
  readonly #syncer: Syncer;

  constructor(helper: Helper) {
    const streak: SyncSide = {
      name: "streak",
      read: () => streakText(helper.streak),
      empty: (text) => isEmptyStreak(parseState(text)),
      knows: readsState,
      apply: (text) => helper.replaceStreak(parseState(text)),
      // Two different streaks can't be merged sensibly: the person chooses.
      merge: () => null,
    };
    const settings: SyncSide = {
      name: "settings",
      read: () => serializePrefs(helper.prefs),
      empty: (text) => isDefaultPrefs(parsePrefs(text)),
      knows: readsPrefs,
      apply: (text) => helper.setPrefs(parsePrefs(text)),
      // The helper can't change them, so a difference here is always the website's change.
      merge: (_local, remote) => remote.data,
    };
    this.#syncer = new Syncer({
      relay: `${SITE}/relay`,
      sides: [streak, settings],
      // No looking for other devices' changes while the game runs; this PC's own still go out
      // a moment after each result (soon), and the looking picks up again after the game.
      awake: () => !helper.game.running,
      load: async () => {
        const text = await withRetries(() => loadText("sync.json")).catch((error: unknown) => {
          const why = whyNot(error);
          throw new SyncError(
            "unread",
            `Couldn't read the sync code saved on this PC (${why}). The helper keeps trying.`,
          );
        });
        const checked = await readChecked("sync.json", text, {
          // An empty file is how leaving sync is saved.
          valid: (text) => text === "" || parseSyncSaved(text) !== null,
          what: "sync code",
          otherwise: "so this PC has stopped syncing. Enter your code on the Sync page to carry on",
        });
        helper.tell(checked.note);
        // A streak lost this start (it and its backup unreadable) must not be sent over the
        // good synced copy: this PC counts as never having met it, so sync takes the copy.
        return helper.file.lost ? forgetSection(checked.text, "streak") : checked.text;
      },
      save: (text) => this.#save(text),
      changed: () => {
        this.code = this.#syncer.code;
        this.status = this.#syncer.status;
        this.conflicts = this.#syncer.conflicts;
        this.outdated = this.#syncer.outdated;
      },
    });
  }

  /**
   * Saves the code and what was last synced, or an empty file once this PC doesn't sync: leaving
   * deletes nothing on disk. Tried a few times, as the helper's next start goes by it: it would be
   * without a new code, or go on with one that was given up and save a deleted copy again.
   */
  #save(text: string | null) {
    return withRetries(async () => {
      // Unless there's something newer by now, which is saved by itself.
      const { saved } = this.#syncer;
      if (text === (saved && JSON.stringify(saved))) await saveText("sync.json", text ?? "");
    });
  }

  /** The link that opens the website syncing with this code. */
  get link(): string | null {
    return this.code ? syncLink(SITE, this.code) : null;
  }

  start = () => this.#syncer.start();
  stop = () => this.#syncer.stop();
  /**
   * Starts syncing with a new code. Rejects when that couldn't be saved, or there may be one that
   * can't be read just now (a SyncError then): nothing changed.
   */
  create = () => this.#syncer.create();
  /** Joins other devices; returns what's wrong with the code, if anything. Rejects if unsaved. */
  join = (input: string) => this.#syncer.join(input);
  /** Stops syncing. Rejects when that couldn't be saved: it's off then, until the next start. */
  leave = () => this.#syncer.leave();
  /**
   * Deletes the synced copy and stops syncing; false, and syncing as before, when the copy couldn't
   * be deleted. Rejects as `leave` does.
   */
  forget = () => this.#syncer.forget();
  now = () => this.#syncer.sync();
  soon = () => this.#syncer.soon();
  choose = (name: SectionName, keep: "local" | "remote") => this.#syncer.choose(name, keep);
}
