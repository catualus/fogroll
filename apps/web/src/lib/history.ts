/**
 * Roll history: the last loadouts rolled on this device, so a good build isn't lost to the next
 * press of Roll. Each is kept as its share-link code (the part of the link after "?"), which the
 * roller can open again like any link. Stored in localStorage as versioned JSON.
 */

/** One loadout from the history: its link code and when it was rolled (ms since the epoch). */
export interface HistoryEntry {
  code: string;
  at: number;
}

/** How many loadouts are kept. */
export const HISTORY_LIMIT = 20;

/**
 * Puts `code` first, dropping any older copy of it (rolling the same loadout twice, or a re-roll
 * that changed nothing, doesn't fill the list), and keeps at most `limit`.
 */
export function remember(
  entries: readonly HistoryEntry[],
  code: string,
  at: number,
  limit = HISTORY_LIMIT,
): HistoryEntry[] {
  return [{ code, at }, ...entries.filter((e) => e.code !== code)].slice(0, limit);
}

/**
 * The build `from` changed to `code`: a single re-roll or ban tunes the build on screen, so it takes
 * that build's place rather than pushing older builds out. It's found by its code, as another tab
 * may have rolled since. When it's no longer listed, the new one is simply added.
 */
export function amendEntry(
  entries: readonly HistoryEntry[],
  from: string,
  code: string,
  at: number,
  limit = HISTORY_LIMIT,
): HistoryEntry[] {
  return remember(
    entries.filter((e) => e.code !== from),
    code,
    at,
    limit,
  );
}

/**
 * Two devices' histories as one, for sync: every loadout from either, each once at its latest
 * time, newest first, at most `limit`. One that was in `past`, which both had before, and is gone
 * from one of them was cleared there, or tuned into another: it stays gone, unless rolled again.
 */
export function mergeHistories(
  a: readonly HistoryEntry[],
  b: readonly HistoryEntry[],
  past: readonly HistoryEntry[] = [],
  limit = HISTORY_LIMIT,
): HistoryEntry[] {
  const latest = new Map<string, number>();
  for (const { code, at } of [...a, ...b]) latest.set(code, Math.max(at, latest.get(code) ?? at));
  const has = (list: readonly HistoryEntry[], code: string) => list.some((e) => e.code === code);
  for (const { code, at } of past) {
    if (latest.get(code) === at && !(has(a, code) && has(b, code))) latest.delete(code);
  }
  return [...latest]
    .map(([code, at]) => ({ code, at }))
    .sort((x, y) => y.at - x.at || (x.code < y.code ? -1 : 1))
    .slice(0, limit);
}

interface StoredV1 {
  version: 1;
  entries: HistoryEntry[];
}

export function serializeHistory(entries: readonly HistoryEntry[]): string {
  const stored: StoredV1 = { version: 1, entries: [...entries] };
  return JSON.stringify(stored);
}

/** Whether `raw` is a saved history of a version this one reads (parseHistory is empty if not). */
export function readsHistory(raw: string): boolean {
  try {
    return (JSON.parse(raw) as { version?: unknown } | null)?.version === 1;
  } catch {
    return false;
  }
}

/** Reads a saved history, leaving out anything malformed. */
export function parseHistory(raw: string | null): HistoryEntry[] {
  if (raw === null) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return [];
    const v = value as Partial<StoredV1>;
    if (v.version !== 1 || !Array.isArray(v.entries)) return [];
    return v.entries
      .filter(
        (e): e is HistoryEntry =>
          typeof e === "object" &&
          e !== null &&
          typeof e.code === "string" &&
          e.code.length > 0 &&
          typeof e.at === "number" &&
          Number.isFinite(e.at),
      )
      .map(({ code, at }) => ({ code, at }))
      .slice(0, HISTORY_LIMIT);
  } catch {
    return [];
  }
}

/** How long ago, in a few words: "just now", "5 min ago", "3 h ago", "2 days ago". */
export function ago(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}
