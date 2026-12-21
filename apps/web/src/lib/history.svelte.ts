/** The roll history (see history.ts), kept in localStorage on this device. */
import {
  amendNewest,
  parseHistory,
  remember,
  serializeHistory,
  type HistoryEntry,
} from "./history.ts";

const STORAGE_KEY = "fogroll:history";

export class RollHistory {
  /** Newest first. Replaced, never mutated. */
  entries = $state.raw<HistoryEntry[]>([]);
  /** Called after each change is saved; sync listens here. */
  onSaved: (() => void) | null = null;

  load() {
    try {
      this.entries = parseHistory(localStorage.getItem(STORAGE_KEY));
    } catch {
      // Storage blocked: the history lasts for this visit only.
    }
  }

  /** Records a loadout by its link code. */
  add(code: string) {
    this.entries = remember(this.entries, code, Date.now());
    this.#save();
  }

  /** Puts a tuned version of the newest loadout (one slot re-rolled) in its place. */
  amend(code: string) {
    this.entries = amendNewest(this.entries, code, Date.now());
    this.#save();
  }

  clear() {
    this.entries = [];
    this.#save();
  }

  /** Puts a synced history in place. */
  replace(entries: HistoryEntry[]) {
    this.entries = entries;
    this.#save();
  }

  #save() {
    try {
      localStorage.setItem(STORAGE_KEY, serializeHistory(this.entries));
    } catch {
      // Private mode or full storage: keep it for this visit.
    }
    this.onSaved?.();
  }
}
