/**
 * The streak and its files: streak.json, saved after every change, and history.json, the matches
 * the streak's log has let go of on this PC (packages/streak/src/history.ts).
 */
import {
  initialState,
  parseState,
  readsState,
  serializeState,
  type Entry,
  type StreakState,
} from "@fogroll/streak";
import {
  droppedEntries,
  olderThan,
  parseHistory,
  serializeHistory,
  withHistory,
} from "@fogroll/streak/history";
import { loadText, saveText, streakCopies } from "./bridge.ts";
import type { Helper } from "./helper.svelte.ts";
import { readChecked, versioned, withRetries } from "./recover.ts";

/** How long after a failed save it's tried once more (ms). */
const RETRY = 5000;

/** Nothing is saved until the helper has `loaded`: it would go over the real files. */
type Uses = Pick<Helper, "announcement" | "loaded" | "tell">;

export class StreakFile {
  readonly #helper: Uses;
  streak = $state.raw<StreakState>(initialState());
  /** True when the saved streak and its backup were both unreadable this start. */
  lost = false;
  /** Every match the streak's log has let go of on this PC, oldest first. */
  #history = $state.raw<readonly Entry[]>([]);
  /** The saved history was read, so saving over it loses nothing. */
  #historyRead = false;
  /** Those from before what the log holds now: for the counts and the match list. */
  older = $derived(olderThan(this.streak, this.#history));

  constructor(helper: Uses) {
    this.#helper = helper;
  }

  /**
   * Opens the saved streak, `text`. A file that can't be read (a crash or power cut mid-save, or a
   * bad edit) is never saved over: it's renamed aside, and the copy from before the last save is
   * used if that one reads.
   */
  async open(text: string | null) {
    const checked = await readChecked("streak.json", text, {
      valid: readsState,
      what: "streak",
      otherwise: "so it starts again",
      older: streakCopies,
    });
    // With neither the file nor its backup readable, sync mustn't send the empty or older streak
    // over the good copy other devices hold: it treats this one as new, and asks.
    if (checked.older || (checked.note && checked.text === null)) this.lost = true;
    this.#helper.tell(checked.note);
    this.streak = parseState(checked.text);
  }

  /**
   * Reads the matches the streak's log no longer holds. Only stats and the match list use them,
   * so a file that can't be read holds nothing up; it's just not saved.
   */
  async openHistory() {
    try {
      const text = await withRetries(() => loadText("history.json"));
      const checked = await readChecked("history.json", text, {
        valid: versioned(1),
        what: "list of older matches",
        otherwise: "so the stats count from the matches the streak still holds",
      });
      this.#helper.tell(checked.note);
      this.#history = parseHistory(checked.text);
      this.#historyRead = true;
    } catch (error) {
      this.#helper.tell(
        `Your older matches couldn't be read (${String(error)}), so the stats miss them.`,
      );
    }
  }

  /** Puts `next` in place of the streak and saves it; false when it's the same one. */
  set(next: StreakState): boolean {
    if (next === this.streak) return false;
    this.#keepOlder(droppedEntries(this.streak, next));
    this.streak = next;
    // A result also rolls the next loadout, a second change: both go to disk as one write.
    if (!this.#due) {
      this.#due = true;
      queueMicrotask(() => {
        this.#due = false;
        this.#save(this.streak, true);
      });
    }
    return true;
  }

  #due = false;

  /** Saves the matches the streak's log let go of; each save holds all of them, so none is retried. */
  #keepOlder(entries: readonly Entry[]) {
    if (entries.length === 0 || !this.#helper.loaded) return;
    this.#history = withHistory(this.#history, entries);
    if (!this.#historyRead) return;
    saveText("history.json", serializeHistory(this.#history)).catch((error: unknown) => {
      this.#helper.announcement = `Couldn't save your older matches (${String(error)}). The next result saves them again.`;
    });
  }

  /** Saves the streak; a failed save is said, and tried once more a few seconds later. */
  #save(state: StreakState, retry: boolean) {
    if (!this.#helper.loaded) return;
    saveText("streak.json", serializeState(state)).catch((error: unknown) => {
      // A newer streak has its own save coming.
      if (this.streak !== state) return;
      if (retry) {
        setTimeout(() => {
          if (this.streak === state) this.#save(state, false);
        }, RETRY);
        return;
      }
      this.#helper.announcement = `Couldn't save the streak (${String(error)}). It's still here, and the next result saves it again.`;
    });
  }
}
