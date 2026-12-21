/**
 * Every match, past the streak log's limit. The log keeps the last LOG_LIMIT entries, as it's
 * saved and synced whole after each match; the ones it drops go in a file of their own, which
 * stays on one PC. The streak's numbers never come from here: they're in the log and `carry`.
 */
import { LOG_LIMIT, parseEntry, type Entry, type StreakState } from "./index.ts";

const same = (a: Entry, b: Entry) => a.at === b.at && a.kind === b.kind;

/** The entries the log let go of between `before` and `next`, to add to the history. */
export function droppedEntries(before: StreakState, next: StreakState): readonly Entry[] {
  const first = next.log[0];
  // Shorter than the limit, the log dropped nothing: a missing first match was taken out.
  if (!first || next.log.length < LOG_LIMIT) return [];
  // Two logs with nothing in common are different streaks.
  const start = before.log.findIndex((entry) => same(entry, first));
  return before.log.slice(0, Math.max(0, start));
}

/** The history with `entries` added, oldest first; one that's already there is replaced. */
export function withHistory(history: readonly Entry[], entries: readonly Entry[]): Entry[] {
  const all = new Map(
    [...history, ...entries].map((entry) => [`${entry.kind} ${entry.at}`, entry]),
  );
  return [...all.values()].sort((a, b) => a.at - b.at);
}

/** Whether matches were dropped from this streak's log, or are about to be. */
export function isTrimmed({ log, carry }: StreakState): boolean {
  return log.length >= LOG_LIMIT || carry.best > 0 || carry.run > 0 || carry.lost > 0;
}

/** The part of the history that comes before this streak's log. */
export function olderThan(state: StreakState, history: readonly Entry[]): readonly Entry[] {
  const first = state.log[0];
  // A log that never dropped anything is the whole story: a new streak, begun since.
  if (!first || !isTrimmed(state)) return [];
  return history.filter((entry) => entry.at < first.at);
}

/** Reads a saved history, leaving out anything malformed. */
export function parseHistory(raw: string | null): Entry[] {
  if (raw === null) return [];
  try {
    const value = JSON.parse(raw) as { version?: unknown; entries?: unknown } | null;
    if (value?.version !== 1 || !Array.isArray(value.entries)) return [];
    return value.entries
      .map((entry) => parseEntry(entry, 2))
      .filter((entry): entry is Entry => entry !== null);
  } catch {
    return [];
  }
}

export function serializeHistory(entries: readonly Entry[]): string {
  return JSON.stringify({ version: 1, entries });
}
