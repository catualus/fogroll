import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  initialState,
  LOG_LIMIT,
  parseState,
  recentMatches,
  record,
  reset,
  serializeState,
  setLoadout,
  setMode,
  summarize,
  undo,
  type Outcome,
  type StreakState,
} from "../src/index.ts";

const play = (state: StreakState, outcomes: string) =>
  [...outcomes].reduce((s, c, i) => record(s, c === "W" ? "win" : "loss", i), state);

describe("summarize", () => {
  it("counts the current run of wins and the best run", () => {
    const s = summarize(play(initialState(), "WWWLWW"));
    expect(s).toEqual({ current: 2, best: 3, wins: 5, losses: 1 });
  });

  it("starts at zero", () => {
    expect(summarize(initialState())).toEqual({ current: 0, best: 0, wins: 0, losses: 0 });
  });
});

describe("record", () => {
  it("keeps the loadout that was played with each result", () => {
    const state = record(setLoadout(initialState(), "c=1&p=a.b.c.d"), "win", 5);
    expect(state.log).toEqual([{ kind: "match", outcome: "win", at: 5, loadout: "c=1&p=a.b.c.d" }]);
  });
});

describe("undo", () => {
  it("takes back the last result, so a mistaken loss restores the streak", () => {
    const lost = play(initialState(), "WWWL");
    expect(summarize(lost).current).toBe(0);
    const back = undo(lost);
    expect(back?.undone).toMatchObject({ kind: "match", outcome: "loss" });
    expect(summarize(back!.state).current).toBe(3);
  });

  it("returns null when there's nothing to undo", () => {
    expect(undo(initialState())).toBeNull();
  });
});

describe("reset", () => {
  it("ends the streak but keeps the best", () => {
    const state = reset(play(initialState(), "WWWW"), 10);
    expect(summarize(state)).toMatchObject({ current: 0, best: 4 });
    expect(summarize(record(state, "win", 11)).current).toBe(1);
  });

  it("does nothing without a streak", () => {
    const state = play(initialState(), "WL");
    expect(reset(state, 3)).toBe(state);
  });

  it("can be undone", () => {
    const state = undo(reset(play(initialState(), "WW"), 3))!.state;
    expect(summarize(state).current).toBe(2);
  });
});

describe("setMode", () => {
  it("ends a running streak when the mode changes", () => {
    const state = setMode(play(initialState(), "WW"), "randomizer", 5);
    expect(state.mode).toBe("randomizer");
    expect(state.log.at(-1)).toEqual({ kind: "reset", at: 5, reason: "mode" });
    expect(summarize(state)).toMatchObject({ current: 0, best: 2 });
  });

  it("adds nothing when there's no streak, or the mode is the same", () => {
    const fresh = initialState();
    expect(setMode(fresh, "randomizer", 1).log).toEqual([]);
    const running = play(fresh, "W");
    expect(setMode(running, "classic", 2)).toBe(running);
  });
});

describe("the log limit", () => {
  it("never changes the numbers when old entries are trimmed", () => {
    fc.assert(
      fc.property(fc.array(fc.boolean(), { minLength: 0, maxLength: LOG_LIMIT + 300 }), (wins) => {
        let full = 0;
        let best = 0;
        let state = initialState();
        wins.forEach((win, i) => {
          state = record(state, win ? "win" : "loss", i);
          full = win ? full + 1 : 0;
          best = Math.max(best, full);
        });
        expect(state.log.length).toBeLessThanOrEqual(LOG_LIMIT);
        expect(summarize(state)).toMatchObject({ current: full, best });
      }),
      { numRuns: 60 },
    );
  });
});

describe("recentMatches", () => {
  it("lists the latest results first, skipping resets", () => {
    const state = record(reset(play(initialState(), "WLLW"), 9), "loss", 10);
    const outcomes: Outcome[] = recentMatches(state, 3).map((m) => m.outcome);
    expect(outcomes).toEqual(["loss", "win", "loss"]);
  });
});

describe("parseState", () => {
  it("reads back what was saved", () => {
    const state = setMode(play(setLoadout(initialState(), "c=1"), "WWLW"), "randomizer", 9);
    expect(parseState(serializeState(state))).toEqual(state);
  });

  it("starts fresh from missing, broken or unknown data", () => {
    for (const raw of [null, "{oops", "[]", '{"version":2}', "42"]) {
      expect(parseState(raw)).toEqual(initialState());
    }
  });

  it("leaves out malformed entries and repairs bad fields", () => {
    const raw = JSON.stringify({
      version: 1,
      mode: "chaos",
      role: "killer",
      loadout: "",
      carry: { best: -3, run: 2.5 },
      log: [
        { kind: "match", outcome: "win", at: 1, loadout: "c=1" },
        { kind: "match", outcome: "draw", at: 2 },
        { kind: "reset", at: 3, reason: "whatever" },
        { kind: "match", outcome: "loss" },
        "junk",
      ],
    });
    expect(parseState(raw)).toEqual({
      version: 1,
      mode: "classic",
      role: "killer",
      loadout: null,
      carry: { best: 0, run: 0 },
      log: [
        { kind: "match", outcome: "win", at: 1, loadout: "c=1" },
        { kind: "reset", at: 3, reason: "manual" },
      ],
    });
  });
});
