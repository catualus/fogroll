import { describe, expect, it } from "vitest";
import {
  droppedEntries,
  olderThan,
  parseHistory,
  serializeHistory,
  withHistory,
} from "../src/history.ts";
import {
  correctMatch,
  initialState,
  LOG_LIMIT,
  parseState,
  record,
  removeMatch,
  serializeState,
  summarize,
  undo,
  type Entry,
  type StreakState,
} from "../src/index.ts";
import { stats } from "../src/stats.ts";

let clock = 1;
const play = (state: StreakState, judged: "win" | "loss") =>
  record(state, { side: null, judged }, clock++)!;

/** Plays `count` matches, two wins to a loss, keeping what the log drops as the helper does. */
function played(count: number, from = initialState(), kept: Entry[] = []) {
  let state = from;
  let history = kept;
  for (let i = 0; i < count; i++) {
    const next = play(state, i % 3 === 2 ? "loss" : "win");
    history = withHistory(history, droppedEntries(state, next));
    state = next;
  }
  return { state, history };
}

describe("matches past the log's limit", () => {
  it("keeps every one, so the counts go on", () => {
    const { state, history } = played(900);
    expect(state.log).toHaveLength(LOG_LIMIT);
    expect(history).toHaveLength(900 - LOG_LIMIT);
    const older = olderThan(state, history);
    expect(summarize(state)).toMatchObject({ wins: 333, losses: 167 });
    expect(summarize(state, older)).toMatchObject({ wins: 600, losses: 300, best: 2 });
    // The same read back from disk.
    const s = stats(parseState(serializeState(state)), {
      older: parseHistory(serializeHistory(older)),
    });
    expect(s.all).toMatchObject({ matches: 900, wins: 600, losses: 300 });
    expect(s.from).toBe(history[0]!.at);
  });

  it("keeps nothing when a match is fixed, taken out or undone", () => {
    const { state } = played(LOG_LIMIT);
    const first = state.log[0]!.at;
    expect(droppedEntries(state, removeMatch(state, first)!)).toEqual([]);
    expect(droppedEntries(state, correctMatch(state, first, "void")!)).toEqual([]);
    expect(droppedEntries(state, undo(state)!.state)).toEqual([]);
  });

  it("keeps none of a different streak's matches", () => {
    const mine = played(LOG_LIMIT).state;
    const other = played(LOG_LIMIT + 20).state;
    expect(droppedEntries(mine, other)).toEqual([]);
  });

  it("counts no match twice after going back to an older copy", () => {
    const early = played(LOG_LIMIT + 10);
    const later = played(50, early.state, early.history);
    // Back to the copy: what it still holds itself isn't older than it.
    expect(olderThan(early.state, later.history)).toHaveLength(10);
    const again = played(50, early.state, later.history);
    const total = stats(again.state, { older: olderThan(again.state, again.history) });
    expect(total.all.matches).toBe(LOG_LIMIT + 60);
  });

  it("leaves the history out of a streak that began since", () => {
    const { history } = played(LOG_LIMIT + 10);
    expect(olderThan(played(3).state, history)).toEqual([]);
    expect(olderThan(initialState(), history)).toEqual([]);
  });

  it("reads a damaged or newer file as empty, and leaves out entries that don't read", () => {
    for (const raw of [null, "", "[]", '{"version":2,"entries":[]}', '{"version":1}']) {
      expect(parseHistory(raw)).toEqual([]);
    }
    const [entry] = played(1).state.log;
    const raw = JSON.stringify({ version: 1, entries: [{ kind: "match" }, entry] });
    expect(parseHistory(raw)).toEqual([entry]);
  });
});
