import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  correctMatch,
  goesOnFrom,
  initialState,
  ironmanLeft,
  judge,
  LOG_LIMIT,
  parseState,
  PRESETS,
  presetOf,
  readsState,
  recentMatches,
  record,
  recordEarlier,
  removeMatch,
  reset,
  serializeState,
  setLoadout,
  setMode,
  setRules,
  summarize,
  toggleGates,
  toggleHatch,
  undo,
  voidMatch,
  type MatchDetails,
  type Result,
  type Rules,
  type StreakState,
} from "../src/index.ts";

const rulesOf = (id: string): Rules => PRESETS.find((p) => p.id === id)!.rules;
const COMMUNITY = rulesOf("community");
const TEAM = rulesOf("team");

/** Records each character as the player's own call: W win, L loss. */
const play = (state: StreakState, outcomes: string) =>
  [...outcomes].reduce(
    (s, c, i) => record(s, { side: null, judged: c === "W" ? "win" : "loss" }, i)!,
    state,
  );

const killer = (kills: number, hatch = false): MatchDetails => ({ side: "killer", kills, hatch });

describe("recordEarlier", () => {
  it("puts a match in its own place, judged by the rules, and counts everything again", () => {
    const state = [
      [4, 10],
      [4, 20],
      [0, 30],
    ].reduce(
      (s, [kills, at]) => record(s, killer(kills!), at!)!,
      setRules(initialState(), COMMUNITY, 0),
    );
    const { state: next, entry } = recordEarlier(state, killer(3), 25)!;
    expect(entry).toMatchObject({ result: "win", at: 25 });
    const matches = next.log.flatMap((e) => (e.kind === "match" ? [e.details.kills] : []));
    expect(matches).toEqual([4, 4, 3, 0]);
    expect(summarize(next)).toMatchObject({ current: 0, best: 3, wins: 3, losses: 1 });
    // A loss before two wins leaves them standing.
    expect(summarize(recordEarlier(state, killer(0), 5)!.state)).toMatchObject({ best: 2 });
  });

  it("gives it a time of its own", () => {
    const state = record(initialState(), { side: null, judged: "win" }, 10)!;
    expect(recordEarlier(state, { side: null, judged: "win" }, 10)!.entry.at).toBe(11);
  });

  it("is null for a result the rules can't judge", () => {
    expect(recordEarlier(initialState(), killer(3), 10)).toBeNull();
  });

  it("keeps the log to its limit, with the totals right", () => {
    const full = play(initialState(), "W".repeat(LOG_LIMIT));
    const { state } = recordEarlier(full, { side: null, judged: "loss" }, LOG_LIMIT - 2.5)!;
    expect(state.log).toHaveLength(LOG_LIMIT);
    // The win the log let go of still counts for the best streak.
    expect(summarize(state)).toMatchObject({ current: 2, best: LOG_LIMIT - 2, losses: 1 });
  });
});

describe("goesOnFrom", () => {
  it("tells a streak played on from one that went another way", () => {
    const next = (state: StreakState, judged: "win" | "loss", at: number) =>
      record(state, { side: null, judged }, at)!;
    const three = play(initialState(), "WWW");
    const five = next(next(three, "win", 8), "loss", 9);
    expect(goesOnFrom(five, three)).toBe(true);
    expect(goesOnFrom(three, three)).toBe(true);
    expect(goesOnFrom(three, five)).toBe(false);
    expect(goesOnFrom(next(three, "win", 7), five)).toBe(false);
    expect(goesOnFrom(five, next(three, "win", 7))).toBe(false);
    expect(goesOnFrom(play(initialState(), "LWWWW"), three)).toBe(false);
    expect(goesOnFrom(five, initialState())).toBe(false);
    // Begun at the same match, but carried on from another past.
    expect(goesOnFrom({ ...five, carry: { ...five.carry, best: 9 } }, three)).toBe(false);
  });

  it("knows it with the oldest matches let go of", () => {
    const full = play(initialState(), "W".repeat(LOG_LIMIT - 1));
    const on = [LOG_LIMIT, LOG_LIMIT + 1, LOG_LIMIT + 2].reduce(
      (s, at) => record(s, { side: null, judged: "win" }, at)!,
      full,
    );
    expect(on.log[0]).not.toEqual(full.log[0]);
    expect(goesOnFrom(on, full)).toBe(true);
    expect(goesOnFrom(full, on)).toBe(false);
    // One with its first match taken out by hand is no older streak played on.
    expect(goesOnFrom(removeMatch(full, 0)!, full)).toBe(false);
  });
});

describe("summarize", () => {
  it("counts the current run of wins and the best run", () => {
    expect(summarize(play(initialState(), "WWWLWW"))).toMatchObject({
      current: 2,
      best: 3,
      wins: 5,
      losses: 1,
    });
  });

  it("starts at zero", () => {
    expect(summarize(initialState())).toEqual({
      current: 0,
      best: 0,
      livesLeft: 0,
      beaten: [],
      wins: 0,
      losses: 0,
      draws: 0,
      voids: 0,
    });
  });
});

describe("judge", () => {
  it("lets the player's own call stand, even without rules", () => {
    expect(judge(null, { side: null, judged: "win" })).toBe("win");
    expect(judge(COMMUNITY, { side: "killer", kills: 4, judged: "loss" })).toBe("loss");
  });

  it("can't judge counts without rules or a side", () => {
    expect(judge(null, killer(4))).toBeNull();
    expect(judge(COMMUNITY, { side: null, kills: 4 })).toBeNull();
    expect(judge(COMMUNITY, { side: "killer" })).toBeNull();
  });

  it("judges kills against the killer rule", () => {
    const results = [0, 1, 2, 3, 4].map((k) => judge(COMMUNITY, killer(k)));
    expect(results).toEqual(["loss", "loss", "loss", "win", "win"]);
  });

  it("makes one short a draw only when the rules say so", () => {
    const drawn = { ...COMMUNITY, nearMiss: "draw" as const };
    expect([1, 2, 3].map((k) => judge(drawn, killer(k)))).toEqual(["loss", "draw", "win"]);
    // A 1-kill rule has no draw: no kills is just a loss.
    const one = { ...drawn, killer: { minKills: 1, hatch: "escape" as const } };
    expect(judge(one, killer(0))).toBe("loss");
  });

  it("counts a hatch escape as a kill only when the rules say so", () => {
    const hard = rulesOf("hard");
    expect(judge(hard, killer(3, true))).toBe("loss");
    const kind = { ...hard, killer: { minKills: 4, hatch: "kill" as const } };
    expect(judge(kind, killer(3, true))).toBe("win");
    expect(judge(kind, killer(3))).toBe("loss");
  });

  it("judges the survivor's own escape, with or without the hatch", () => {
    const me = (escaped: boolean, hatch = false): MatchDetails => ({
      side: "survivor",
      escaped,
      hatch,
    });
    expect(judge(COMMUNITY, me(true))).toBe("win");
    expect(judge(COMMUNITY, me(false))).toBe("loss");
    expect(judge(COMMUNITY, me(true, true))).toBe("win");
    const noHatch = { ...COMMUNITY, survivor: { ...COMMUNITY.survivor, hatchCounts: false } };
    expect(judge(noHatch, me(true, true))).toBe("loss");
    expect(judge(COMMUNITY, { side: "survivor", escapes: 4 })).toBeNull();
  });

  it("judges team escapes, and either rule", () => {
    const team = (escapes: number): MatchDetails => ({ side: "survivor", escapes });
    expect([0, 1, 2, 4].map((n) => judge(TEAM, team(n)))).toEqual(["loss", "loss", "win", "win"]);
    const either = { ...TEAM, survivor: { ...TEAM.survivor, need: "either" as const } };
    expect(judge(either, { side: "survivor", escaped: true })).toBe("win");
    expect(judge(either, { side: "survivor", escaped: false })).toBe("loss");
    expect(judge(either, team(3))).toBe("win");
    expect(judge(either, team(1))).toBe("loss");
  });

  it("leaves a hatch escape out of the team's, when the rules say so", () => {
    const ruled = (need: "team" | "either", hatchCounts: boolean, nearMiss = TEAM.nearMiss) => ({
      ...TEAM,
      nearMiss,
      survivor: { need, minEscapes: 2, hatchCounts },
    });
    const hatched = (escapes: number, escaped?: boolean): MatchDetails => ({
      side: "survivor",
      escapes,
      escaped,
      hatch: true,
    });
    expect(judge(ruled("team", true), hatched(2))).toBe("win");
    expect([0, 1, 2, 3].map((n) => judge(ruled("team", false), hatched(n)))).toEqual([
      "loss",
      "loss",
      "loss",
      "win",
    ]);
    expect(judge(ruled("team", false, "draw"), hatched(2))).toBe("draw");
    expect(judge(ruled("either", true), hatched(1, true))).toBe("win");
    expect(judge(ruled("either", false), hatched(2, true))).toBe("loss");
    expect(judge(ruled("either", false), hatched(3, true))).toBe("win");
  });
});

describe("record", () => {
  it("keeps the details, the result, and the loadout and mode played", () => {
    const state = setRules(setLoadout(initialState(), "c=1&p=a.b.c.d"), COMMUNITY, 0);
    const after = record(state, killer(3), 5)!;
    expect(after.log).toEqual([
      {
        kind: "match",
        result: "win",
        details: killer(3),
        lives: 0,
        at: 5,
        loadout: "c=1&p=a.b.c.d",
        mode: "classic",
      },
    ]);
  });

  it("refuses details the rules can't judge", () => {
    expect(record(initialState(), killer(4), 1)).toBeNull();
  });

  it("leaves the streak alone on a draw or a void", () => {
    const drawn = setRules(initialState(), { ...COMMUNITY, nearMiss: "draw" }, 0);
    let state = record(record(drawn, killer(4), 1)!, killer(2), 2)!;
    state = voidMatch(state, "killer", 3);
    expect(summarize(state)).toMatchObject({ current: 1, draws: 1, voids: 1, losses: 0 });
    expect(summarize(record(state, killer(4), 4)!).current).toBe(2);
  });
});

describe("lives", () => {
  it("let a streak survive that many losses, then end it", () => {
    const state = setRules(initialState(), { ...COMMUNITY, lives: 2 }, 0);
    const twoLosses = play(state, "WWLWL");
    expect(summarize(twoLosses)).toMatchObject({ current: 3, livesLeft: 0 });
    expect(summarize(play(twoLosses, "L"))).toMatchObject({ current: 0, best: 3, livesLeft: 2 });
  });

  it("aren't used by a loss before the streak starts", () => {
    const one = setRules(initialState(), { ...COMMUNITY, lives: 1 }, 0);
    expect(summarize(play(one, "L"))).toMatchObject({ current: 0, livesLeft: 1 });
    expect(summarize(play(one, "LWWWL"))).toMatchObject({ current: 3, livesLeft: 0 });
    expect(summarize(play(one, "WWWL"))).toMatchObject({ current: 3, livesLeft: 0 });
  });

  it("keep their old count when the rules change later", () => {
    const state = play(setRules(initialState(), { ...COMMUNITY, lives: 1 }, 0), "WLW");
    // Lives are stored with each result, so the new rules don't rewrite the old streak.
    const changed = setRules(state, COMMUNITY, 9);
    expect(summarize(changed)).toMatchObject({ current: 0, best: 2 });
  });
});

describe("toggleHatch", () => {
  it("marks the hatch on the last match and judges it again", () => {
    const kind = { ...rulesOf("hard"), killer: { minKills: 4, hatch: "kill" as const } };
    const state = record(setRules(initialState(), kind, 0), killer(3), 1)!;
    expect(summarize(state).current).toBe(0);
    const hatched = toggleHatch(state)!;
    expect(hatched.log.at(-1)).toMatchObject({ result: "win", details: { hatch: true } });
    expect(summarize(hatched).current).toBe(1);
    expect(toggleHatch(hatched)!.log.at(-1)).toMatchObject({ result: "loss" });
  });

  it("does nothing for the player's own call, a void, or an empty log", () => {
    expect(toggleHatch(play(initialState(), "W"))).toBeNull();
    expect(toggleHatch(voidMatch(initialState(), "killer", 1))).toBeNull();
    expect(toggleHatch(initialState())).toBeNull();
  });
});

describe("gate and hook rules", () => {
  const strict: Rules = {
    ...COMMUNITY,
    nearMiss: "draw",
    killer: { ...COMMUNITY.killer, minHooks: 10, noGates: true },
  };
  const k = (d: Partial<MatchDetails>): MatchDetails => ({ side: "killer", kills: 3, ...d });

  it("make a match with the kills but not the hooks or with the gates opened a loss", () => {
    expect(judge(strict, k({ hooks: 10 }))).toBe("win");
    expect(judge(strict, k({ hooks: 12, gates: false }))).toBe("win");
    expect(judge(strict, k({ hooks: 9 }))).toBe("loss");
    expect(judge(strict, k({}))).toBe("loss");
    expect(judge(strict, k({ hooks: 12, gates: true }))).toBe("loss");
  });

  it("leave a near miss on kills as it was", () => {
    expect(judge(strict, k({ kills: 2, hooks: 12 }))).toBe("draw");
    expect(judge(strict, k({ kills: 1, hooks: 12 }))).toBe("loss");
  });

  it("don't touch survivor matches or rules without them", () => {
    expect(judge(strict, { side: "survivor", escaped: true })).toBe("win");
    expect(judge(COMMUNITY, k({ hooks: 0, gates: true }))).toBe("win");
  });

  it("let the gates be marked on the last match afterwards", () => {
    let state = record(setRules(initialState(), strict, 0), k({ hooks: 10 }), 1)!;
    expect(state.log.at(-1)).toMatchObject({ result: "win" });
    state = toggleGates(state)!;
    expect(state.log.at(-1)).toMatchObject({ result: "loss", details: { gates: true } });
    expect(toggleGates(state)!.log.at(-1)).toMatchObject({ result: "win" });
  });

  it("can't mark the gates on a survivor match, your own call or a void", () => {
    const survivor = record(
      setRules(initialState(), strict, 0),
      { side: "survivor", escaped: true },
      1,
    )!;
    expect(toggleGates(survivor)).toBeNull();
    expect(toggleGates(record(initialState(), { side: "killer", judged: "win" }, 1)!)).toBeNull();
    expect(toggleGates(voidMatch(initialState(), "killer", 1))).toBeNull();
  });

  it("are saved, and rules without them read back unchanged", () => {
    const state = record(setRules(initialState(), strict, 0), k({ hooks: 11, gates: true }), 1)!;
    expect(parseState(serializeState(state))).toEqual(state);
    const plain = parseState(serializeState(setRules(initialState(), COMMUNITY, 0)));
    expect(plain.rules).toEqual(COMMUNITY);
    expect(Object.keys(plain.rules!.killer)).toEqual(["minKills", "hatch"]);
  });
});

describe("undo", () => {
  it("takes back the last result, so a mistaken loss restores the streak", () => {
    const lost = play(initialState(), "WWWL");
    expect(summarize(lost).current).toBe(0);
    const back = undo(lost);
    expect(back?.undone).toMatchObject({ kind: "match", result: "loss" });
    expect(summarize(back!.state).current).toBe(3);
  });

  it("returns null when there's nothing to undo", () => {
    expect(undo(initialState())).toBeNull();
  });
});

describe("correcting a past match", () => {
  it("recounts the streak when an old loss was really a win", () => {
    // Played at 0..4: the loss at 2 broke the streak.
    const played = play(initialState(), "WWLWW");
    expect(summarize(played)).toMatchObject({ current: 2, best: 2, losses: 1 });
    const fixed = correctMatch(played, 2, "win")!;
    expect(summarize(fixed)).toMatchObject({ current: 5, best: 5, wins: 5, losses: 0 });
  });

  it("keeps a counted match's numbers but makes it the player's call", () => {
    const state = record({ ...initialState(), rules: COMMUNITY }, killer(1), 7)!;
    expect(state.log[0]).toMatchObject({ result: "loss" });
    const fixed = correctMatch(state, 7, "win")!;
    expect(fixed.log[0]).toMatchObject({ result: "win", details: { kills: 1, judged: "win" } });
    // Marking the hatch no longer judges it again.
    expect(toggleHatch(fixed)).toBeNull();
    const voided = correctMatch(fixed, 7, "void")!;
    expect(voided.log[0]).toMatchObject({ result: "void", details: { kills: 1 } });
    expect(voided.log[0]!.kind === "match" && voided.log[0]!.details.judged).toBeUndefined();
  });

  it("removes a match entered twice, and refuses what isn't there", () => {
    const twice = play(initialState(), "WLL");
    const once = removeMatch(twice, 2)!;
    expect(once.log).toHaveLength(2);
    expect(summarize(once)).toMatchObject({ current: 0, losses: 1 });
    expect(removeMatch(twice, 99)).toBeNull();
    expect(correctMatch(twice, 99, "win")).toBeNull();
    expect(correctMatch(twice, 0, "win")).toBeNull();
  });
});

describe("reset", () => {
  it("ends the streak but keeps the best", () => {
    const state = reset(play(initialState(), "WWWW"), 10);
    expect(summarize(state)).toMatchObject({ current: 0, best: 4 });
    expect(summarize(play(state, "W")).current).toBe(1);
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

describe("setMode and setRules", () => {
  it("end a running streak", () => {
    const state = setMode(play(initialState(), "WW"), "randomizer", 5);
    expect(state.mode).toBe("randomizer");
    expect(state.log.at(-1)).toEqual({
      kind: "reset",
      at: 5,
      reason: "mode",
      from: { mode: "classic", rules: null },
    });
    expect(summarize(state)).toMatchObject({ current: 0, best: 2 });
    const ruled = setRules(play(state, "W"), TEAM, 6);
    expect(ruled.rules).toEqual(TEAM);
    expect(ruled.log.at(-1)).toMatchObject({ kind: "reset", at: 6, reason: "rules" });
  });

  it("go back with the streak when undone, so it's never judged by the new rules", () => {
    const five = play(setRules(initialState(), COMMUNITY, 0), "WWWWW");
    const strict = setRules(setMode(five, "ironman", 6), TEAM, 7);
    const back = undo(strict)!.state;
    expect(back).toEqual(five);
    expect(summarize(back).current).toBe(5);
  });

  it("can't be undone when an older helper logged them, not saying from what", () => {
    const five = play(initialState(), "WWWWW");
    const old = {
      ...five,
      mode: "ironman" as const,
      log: [...five.log, { kind: "reset" as const, at: 6, reason: "mode" as const }],
    };
    expect(undo(old)).toBeNull();
  });

  it("keep matches on either side apart when one is fixed later, streak running or not", () => {
    // Classic W W W W L, then Ironman and one win. The old loss was really a win.
    const changed = setMode(play(initialState(), "WWWWL"), "ironman", 5);
    const played = record(changed, { side: null, judged: "win" }, 6)!;
    expect(summarize(played)).toMatchObject({ current: 1, best: 4 });
    expect(summarize(correctMatch(played, 4, "win")!)).toMatchObject({ current: 1, best: 5 });
    expect(summarize(removeMatch(played, 4)!)).toMatchObject({ current: 1, best: 4 });
  });

  it("leave a streak ended by hand ended when only the change is undone", () => {
    const ended = reset(play(initialState(), "WW"), 3);
    const back = undo(setMode(ended, "randomizer", 4))!.state;
    expect(back).toEqual(ended);
  });

  it("add nothing when there's no streak, or nothing changes", () => {
    const fresh = initialState();
    expect(setMode(fresh, "randomizer", 1).log).toEqual([]);
    expect(setRules(fresh, TEAM, 1).log).toEqual([]);
    const running = play(setRules(fresh, TEAM, 1), "W");
    expect(setMode(running, "classic", 2)).toBe(running);
    expect(setRules(running, { ...TEAM }, 2)).toBe(running);
  });
});

describe("presets", () => {
  it("recognises the presets and nothing else", () => {
    expect(presetOf(COMMUNITY)?.id).toBe("community");
    expect(presetOf({ ...COMMUNITY, lives: 1 })).toBeNull();
    expect(presetOf(null)).toBeNull();
  });

  it("are the same rules after a restart, so picking one again keeps the streak", () => {
    for (const { id, rules } of PRESETS) {
      const saved = serializeState(play(setRules(initialState(), rules, 0), "WW"));
      const again = parseState(saved);
      expect(presetOf(again.rules)?.id).toBe(id);
      expect(setRules(again, rules, 9)).toBe(again);
    }
  });
});

describe("ironman", () => {
  const win = (s: StreakState, id: string) => play(setLoadout(s, `c=${id}&p=a.b.c.d`), "W");

  it("lists the killers not yet won with in this streak", () => {
    let state = setMode(initialState(), "ironman", 0);
    state = win(win(win(state, "K1"), "K2"), "K1");
    expect(summarize(state).beaten).toEqual(["K1", "K2"]);
    expect(ironmanLeft(state, ["K1", "K2", "K3"])).toEqual(["K3"]);
  });

  it("starts again after a loss", () => {
    const state = play(win(win(initialState(), "K1"), "K2"), "L");
    expect(ironmanLeft(state, ["K1", "K2", "K3"])).toEqual(["K1", "K2", "K3"]);
  });
});

describe("the log limit", () => {
  it("never changes the numbers when old entries are trimmed", () => {
    const results: readonly Result[] = ["win", "win", "loss", "draw", "void"];
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...results), { maxLength: LOG_LIMIT + 300 }),
        fc.integer({ min: 0, max: 3 }),
        (played, lives) => {
          let run = 0;
          let lost = 0;
          let best = 0;
          let state = setRules(initialState(), { ...COMMUNITY, lives }, 0);
          played.forEach((result, i) => {
            state = result === "void" ? voidMatch(state, null, i) : entryFor(state, result, i);
            if (result === "win") best = Math.max(best, ++run);
            if (result === "loss" && run > 0 && ++lost > lives) run = lost = 0;
          });
          expect(state.log.length).toBeLessThanOrEqual(LOG_LIMIT);
          expect(summarize(state)).toMatchObject({ current: run, best });
        },
      ),
      { numRuns: 60 },
    );
  });
});

/** A win, loss or draw by way of the rules, with a near-miss rule that allows draws. */
function entryFor(state: StreakState, result: Result, at: number): StreakState {
  const kills = result === "win" ? 4 : result === "draw" ? 2 : 0;
  const rules = state.rules!;
  const judged = record({ ...state, rules: { ...rules, nearMiss: "draw" } }, killer(kills), at)!;
  return { ...judged, rules };
}

describe("recentMatches", () => {
  it("lists the latest results first, skipping resets", () => {
    const state = play(reset(play(initialState(), "WLLW"), 9), "L");
    expect(recentMatches(state, 3).map((m) => m.result)).toEqual(["loss", "win", "loss"]);
  });
});

describe("parseState", () => {
  it("reads back what was saved", () => {
    let state = setRules(setLoadout(initialState(), "c=1"), TEAM, 0);
    state = voidMatch(setMode(play(state, "WWLW"), "ironman", 9), "survivor", 10);
    state = record(state, { side: "survivor", escapes: 3, hatch: true }, 11)!;
    expect(parseState(serializeState(state))).toEqual(state);
  });

  it("writes the same text again once read back, as sync compares text", () => {
    let state = setRules(setLoadout(initialState(), "c=1"), TEAM, 0);
    state = voidMatch(setMode(play(state, "WWLW"), "ironman", 9), "survivor", 10);
    state = record(state, { side: "survivor", escapes: 3, hatch: true }, 11)!;
    const once = serializeState(parseState(serializeState(state)));
    expect(serializeState(parseState(once))).toBe(once);
  });

  it("says which saves it can read, so sync never takes a newer one as empty", () => {
    expect(readsState(serializeState(initialState()))).toBe(true);
    expect(readsState('{"version":1}')).toBe(true);
    for (const raw of ["", "{oops", "[]", '{"version":3}']) expect(readsState(raw)).toBe(false);
  });

  it("starts fresh from missing, broken or unknown data", () => {
    for (const raw of [null, "{oops", "[]", '{"version":3}', "42"]) {
      expect(parseState(raw)).toEqual(initialState());
    }
  });

  it("brings a version 1 save forward as the player's own calls", () => {
    const raw = JSON.stringify({
      version: 1,
      mode: "randomizer",
      role: "killer",
      loadout: "c=1",
      carry: { best: 5, run: 2 },
      log: [
        { kind: "match", outcome: "win", at: 1, loadout: "c=1" },
        { kind: "reset", at: 2, reason: "mode" },
      ],
    });
    expect(parseState(raw)).toEqual({
      version: 2,
      mode: "randomizer",
      role: "killer",
      rules: null,
      loadout: "c=1",
      carry: { best: 5, run: 2, lost: 0, beaten: [] },
      log: [
        {
          kind: "match",
          result: "win",
          details: { side: null, judged: "win" },
          lives: 0,
          at: 1,
          loadout: "c=1",
        },
        { kind: "reset", at: 2, reason: "mode" },
      ],
    });
  });

  it("leaves out malformed entries and repairs bad fields", () => {
    const raw = JSON.stringify({
      version: 2,
      mode: "chaos",
      role: "killer",
      rules: { killer: { minKills: 9, hatch: "kill" }, survivor: { need: "?" }, lives: 7 },
      loadout: "",
      carry: { best: -3, run: 2.5, beaten: ["K1", 4] },
      log: [
        { kind: "match", result: "win", details: { side: "killer", kills: 12 }, at: 1 },
        { kind: "match", result: "maybe", at: 2 },
        { kind: "reset", at: 3, reason: "whatever" },
        { kind: "match", result: "loss" },
        "junk",
      ],
    });
    expect(parseState(raw)).toEqual({
      version: 2,
      mode: "classic",
      role: "killer",
      rules: {
        killer: { minKills: 3, hatch: "kill" },
        survivor: { need: "me", minEscapes: 2, hatchCounts: true },
        nearMiss: "loss",
        lives: 0,
      },
      loadout: null,
      carry: { best: 0, run: 0, lost: 0, beaten: ["K1"] },
      log: [
        {
          kind: "match",
          result: "win",
          details: { side: "killer", kills: 0 },
          lives: 0,
          at: 1,
          loadout: null,
        },
        { kind: "reset", at: 3, reason: "manual" },
      ],
    });
  });
});
