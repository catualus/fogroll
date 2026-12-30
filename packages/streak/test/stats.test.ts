import { describe, expect, it } from "vitest";
import {
  initialState,
  LOG_LIMIT,
  parseState,
  PRESETS,
  record,
  reset,
  serializeState,
  setLoadout,
  setMode,
  setRules,
  summarize,
  voidMatch,
  type MatchDetails,
  type StreakState,
} from "../src/index.ts";
import { stats, winRate } from "../src/stats.ts";

const COMMUNITY = PRESETS.find((p) => p.id === "community")!.rules;
const ruled = () => setRules(initialState(), COMMUNITY, 0);
const as = (s: StreakState, id: string) => setLoadout(s, `c=${id}&p=a.b.c.d`);
let clock = 1;
const play = (s: StreakState, d: MatchDetails) => record(s, d, clock++)!;
const kills = (n: number): MatchDetails => ({ side: "killer", kills: n });
const escape = (escaped: boolean): MatchDetails => ({ side: "survivor", escaped });

describe("stats", () => {
  it("is empty with no matches", () => {
    const s = stats(initialState());
    expect(s.all.matches).toBe(0);
    expect(s.characters).toEqual([]);
    expect(s.from).toBeNull();
    expect(winRate(s.all)).toBeNull();
    expect(s.killer.kills).toBeNull();
  });

  it("counts results, sides and characters", () => {
    let state = as(ruled(), "trapper");
    state = play(state, kills(4));
    state = play(state, kills(3));
    state = play(state, kills(1));
    state = voidMatch(state, "killer", clock++);
    state = as(state, "meg");
    state = play(state, escape(true));
    state = play(state, escape(false));

    const s = stats(state);
    expect(s.all).toEqual({ matches: 6, wins: 3, losses: 2, draws: 0, voids: 1 });
    expect(winRate(s.all)).toBeCloseTo(3 / 5);
    // The void doesn't count towards the average.
    expect(s.killer).toMatchObject({ matches: 4, wins: 2, losses: 1, kills: 8 / 3 });
    expect(s.survivor).toMatchObject({ matches: 2, wins: 1, escaped: 0.5 });
    expect(s.characters.map((c) => [c.id, c.matches, c.side])).toEqual([
      ["trapper", 4, "killer"],
      ["meg", 2, "survivor"],
    ]);
    expect(s.characters[0]!.kills).toBeCloseTo(8 / 3);
    expect(s.characters[1]!.escaped).toBe(0.5);
    expect(s.from).toBe(1);
  });

  it("finds the side of a call made without one from the character", () => {
    let state = as(initialState(), "nurse");
    state = play(state, { side: null, judged: "win" });
    expect(stats(state).killer.matches).toBe(0);
    const s = stats(state, { roleOf: (id) => (id === "nurse" ? "killer" : null) });
    expect(s.killer.wins).toBe(1);
    expect(s.characters[0]!.side).toBe("killer");
  });

  it("puts the most played first, then the latest", () => {
    let state = ruled();
    for (const id of ["a", "b", "b", "c"]) state = play(as(state, id), kills(4));
    expect(stats(state).characters.map((c) => c.id)).toEqual(["b", "c", "a"]);
  });

  it("splits by mode, leaving out matches from before modes were recorded", () => {
    let state = play(as(ruled(), "trapper"), kills(4));
    // A match saved by an older version: no mode.
    const old = { ...state.log[0]!, mode: undefined };
    state = { ...state, log: [old] };
    state = setMode(state, "randomizer", clock++);
    state = play(state, kills(4));
    state = play(state, kills(0));

    expect(stats(state).all.matches).toBe(3);
    const random = stats(state, { mode: "randomizer" });
    expect(random.all).toMatchObject({ matches: 2, wins: 1, losses: 1 });
    expect(random.unrecorded).toBe(1);
    expect(stats(state, { mode: "classic" }).all.matches).toBe(0);
  });

  it("works out the best streak in the matches counted", () => {
    let state = ruled();
    for (const n of [4, 4, 4, 0, 4]) state = play(state, kills(n));
    state = setMode(state, "ironman", clock++);
    for (const n of [4, 4]) state = play(state, kills(n));
    expect(stats(state).best).toBe(3);
    expect(stats(state, { mode: "ironman" }).best).toBe(2);
    expect(stats(state).best).toBe(summarize(state).best);
  });

  it("says when old matches were trimmed, and keeps the best streak from them", () => {
    let state = ruled();
    for (let i = 0; i < 10; i++) state = play(state, kills(4));
    for (let i = 0; i < LOG_LIMIT; i++) state = play(state, kills(i % 2 ? 4 : 0));
    const s = stats(state);
    expect(s.trimmed).toBe(true);
    expect(s.all.matches).toBe(LOG_LIMIT);
    expect(s.best).toBe(10);
    expect(stats(play(ruled(), kills(4))).trimmed).toBe(false);
  });

  it("counts a streak from before the log starts whole, without the older matches", () => {
    // As on a second PC, which never had them: a streak of 40 of which the log holds the end.
    let state = setMode(ruled(), "randomizer", clock++);
    for (let i = 0; i < 40; i++) state = play(state, kills(4));
    for (let i = 0; i < LOG_LIMIT - 10; i++) state = play(state, kills(i % 2 ? 4 : 0));
    expect(state.carry.run).toBe(30);
    expect(summarize(state).best).toBe(40);
    expect(stats(state).best).toBe(40);
    expect(stats(state, { mode: "randomizer" }).best).toBe(40);
    expect(stats(state, { mode: "classic" }).best).toBe(0);
  });

  it("ends a run at a reset", () => {
    let state = ruled();
    state = play(play(state, kills(4)), kills(4));
    state = reset(state, clock++);
    state = play(state, kills(4));
    expect(stats(state).best).toBe(2);
  });
});

describe("the mode on saved matches", () => {
  it("is recorded and read back", () => {
    let state = setMode(ruled(), "randomizer", 0);
    state = play(state, kills(4));
    state = voidMatch(state, "killer", clock++);
    const read = parseState(serializeState(state));
    expect(read.log.map((e) => (e.kind === "match" ? e.mode : null))).toEqual([
      "randomizer",
      "randomizer",
    ]);
  });

  it("is left out when missing or unknown", () => {
    const raw = JSON.stringify({
      version: 2,
      log: [
        { kind: "match", result: "win", details: { side: null, judged: "win" }, at: 1 },
        { kind: "match", result: "win", details: { side: null, judged: "win" }, at: 2, mode: "x" },
      ],
    });
    expect(parseState(raw).log.every((e) => e.kind === "match" && e.mode === undefined)).toBe(true);
  });
});
