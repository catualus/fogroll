/**
 * Sync for the helper: its streak, and the roll preferences set on the website, kept in step with
 * other PCs and browsers through one sync code (packages/remote/src/sync.ts). The helper carries
 * the website's roll history along without using it.
 */
import {
  isDefaultPrefs,
  mergePrefs,
  parsePrefs,
  readsPrefs,
  serializePrefs,
} from "@fogroll/engine";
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
import {
  goesOnFrom,
  parseState,
  readsState,
  serializeState,
  type StreakState,
} from "@fogroll/streak";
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

/** Of two streaks, the one that's the other played on; null when they're different ones. */
function longer(local: string, remote: string): string | null {
  const [here, there] = [parseState(local), parseState(remote)];
  if (goesOnFrom(there, here)) return remote;
  return goesOnFrom(here, there) ? local : null;
}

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
  /** The streak chosen to keep, until that can be settled with the copy. */
  chosen = $state<"local" | "remote" | null>(null);
  readonly #syncer: Syncer;

  constructor(helper: Helper) {
    const streak: SyncSide = {
      name: "streak",
      read: () => streakText(helper.streak),
      empty: (text) => isEmptyStreak(parseState(text)),
      knows: readsState,
      apply: (text) => helper.replaceStreak(parseState(text)),
      // Two different streaks can't be merged sensibly: the person chooses. Met for the first time,
      // or again after this PC's file was lost, it can still be one streak, longer on one side.
      merge: (local, remote, first) => (first ? longer(local, remote.data) : null),
      stored: () => helper.file.stored(),
    };
    const settings: SyncSide = {
      name: "settings",
      read: () => serializePrefs(helper.prefs),
      empty: (text) => isDefaultPrefs(parsePrefs(text)),
      knows: readsPrefs,
      apply: (text) => helper.setPrefs(parsePrefs(text)),
      // Joining takes the synced ones, as the website is where most of them are set. Afterwards the
      // changes of both count: bans are made here too.
      merge: (local, remote, first, past) =>
        first || past === null
          ? remote.data
          : serializePrefs(
              mergePrefs(parsePrefs(past), parsePrefs(remote.data), parsePrefs(local)),
            ),
      remembers: true,
      stored: () => helper.settingsStored(),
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
        // A streak or settings lost this start (unreadable, with an older copy or none in their
        // place) must not be sent over the good synced ones: this PC counts as never having met
        // them, so sync takes the copy, or asks.
        let kept = checked.text;
        if (helper.file.lost) kept = forgetSection(kept, "streak");
        if (helper.settingsLost) kept = forgetSection(kept, "settings");
        return kept;
      },
      save: (text) => this.#save(text),
      changed: () => {
        this.code = this.#syncer.code;
        this.status = this.#syncer.status;
        this.conflicts = this.#syncer.conflicts;
        this.outdated = this.#syncer.outdated;
        this.chosen = this.#syncer.chosen("streak");
      },
    });
  }

  /**
   * Saves the code and what was last synced, or an empty file once this PC doesn't sync: leaving
   * deletes nothing on disk. Tried a few times, as the helper's next start goes by it: it would be
   * without a new code, or go on with one that was given up and save a deleted copy again.
   */
  #save(text: string | null) {
    const id = ++this.#saves;
    return withRetries(async () => {
      // Unless there's something newer by now, which is saved by itself.
      if (id === this.#saves) await saveText("sync.json", text ?? "");
    });
  }

  /** How many saves were asked for so far: only the last one counts. */
  #saves = 0;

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
