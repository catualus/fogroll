/**
 * The roll history (see history.ts), kept in localStorage on this device. Every change starts from
 * what's saved now, so rolls made in another tab stay.
 */
import {
  amendEntry,
  parseHistory,
  remember,
  serializeHistory,
  type HistoryEntry,
} from "./history.ts";

export const HISTORY_KEY = "fogroll:history";

export class RollHistory {
  /** Newest first. Replaced, never mutated. */
  entries = $state.raw<HistoryEntry[]>([]);
  /** Called after each change is saved; sync listens here. */
  onSaved: (() => void) | null = null;
  /** Whether the browser saved the last change. */
  stored = true;
  /** The saved text these entries came from or went to. */
  #text: string | null = null;

  /** Takes what's saved now: on arriving, and when another tab has rolled. */
  load() {
    try {
      const text = localStorage.getItem(HISTORY_KEY);
      if (text === null || text === this.#text) return;
      this.#text = text;
      this.entries = parseHistory(text);
    } catch {
      // Storage blocked: the history lasts for this visit only.
    }
  }

  /** Records a loadout by its link code. */
  add(code: string) {
    this.load();
    this.#save(remember(this.entries, code, Date.now()));
  }

  /** Puts a tuned version of a loadout (one slot re-rolled) in its place. */
  amend(from: string, code: string) {
    this.load();
    this.#save(amendEntry(this.entries, from, code, Date.now()));
  }

  clear() {
    this.#save([]);
  }

  /** Puts a synced history in place. */
  replace(entries: HistoryEntry[]) {
    this.#save(entries);
  }

  #save(entries: HistoryEntry[]) {
    this.entries = entries;
    const text = serializeHistory(entries);
    try {
      localStorage.setItem(HISTORY_KEY, text);
      this.#text = text;
      this.stored = true;
    } catch {
      // Private mode or full storage: keep it for this visit.
      this.stored = false;
    }
    this.onSaved?.();
  }
}
