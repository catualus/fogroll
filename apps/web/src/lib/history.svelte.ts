/** The roll history (see history.ts), kept in localStorage on this device. */
import { parseHistory, remember, serializeHistory, type HistoryEntry } from "./history.ts";

const STORAGE_KEY = "fogroll:history";

export class RollHistory {
  /** Newest first. Replaced, never mutated. */
  entries = $state.raw<HistoryEntry[]>([]);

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

  clear() {
    this.entries = [];
    this.#save();
  }

  #save() {
    try {
      localStorage.setItem(STORAGE_KEY, serializeHistory(this.entries));
    } catch {
      // Private mode or full storage: keep it for this visit.
    }
  }
}
