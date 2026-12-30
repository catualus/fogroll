import type { Role } from "@fogroll/schema";
import {
  initialState,
  MAX_HOOKS,
  PRESETS,
  recentMatches,
  setMode,
  setRules,
  summarize,
  type Mode,
  type Rules,
  type StreakState,
} from "@fogroll/streak";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Helper } from "./helper.svelte.ts";
import { askFor } from "./labels.ts";
import { Results } from "./results.svelte.ts";

const COMMUNITY = PRESETS.find((p) => p.id === "community")!.rules;
const STRICT: Rules = {
  ...COMMUNITY,
  killer: { minKills: 3, hatch: "kill", minHooks: 10, noGates: true },
};

/** Results with as much of the helper as they use, playing `side` under `rules`. */
function playing(side: Role | null, rules: Rules | null, mode: Mode = "classic") {
  let rolled = 0;
  const helper = {
    announcement: "",
    hooksNeeded: side === "killer" ? (rules?.killer.minHooks ?? 0) : 0,
    ironman: null,
    // No scoreboard was seen: with one, it's tested in helper.test.ts.
    scoreboard: {
      matchFor: () => null,
      keepHooks: () => null,
      hooksBack: () => false,
    },
    shown: null,
    side,
    streak: { ...initialState(), rules, mode, loadout: "c=k0" } as StreakState,
    get ask() {
      return askFor(helper.streak.rules, side);
    },
    get summary() {
      return summarize(helper.streak);
    },
    get recent() {
      return recentMatches(helper.streak, 10);
    },
    roller: {
      next() {
        helper.setStreak({ ...helper.streak, loadout: `c=roll${++rolled}` });
        return `Rolled ${rolled}.`;
      },
    },
    setStreak(next: StreakState) {
      helper.streak = next;
      results.fixed = null;
    },
  };
  const results: Results = new Results(helper as unknown as Helper);
  /** Enters a result once the last one is long enough ago to be another match's. */
  const enter = (...input: Parameters<Results["enter"]>) => {
    vi.advanceTimersByTime(60_000);
    results.enter(...input);
    return helper.announcement;
  };
  return { helper, results, enter };
}

beforeEach(() => {
  vi.useFakeTimers();
  return () => vi.useRealTimers();
});

describe("entering a result", () => {
  it("says what's missing when a count can't be judged", () => {
    expect(playing("killer", null).enter({ count: 3 })).toMatch(/^Pick win rules first/);
    expect(playing(null, COMMUNITY).enter({ count: 3 })).toMatch(/^Choose Survivor or Killer/);
    const mine = playing("survivor", COMMUNITY);
    expect(mine.enter({ count: 3 })).toMatch(/^Your survivor rule only asks whether you escaped/);
    expect(mine.helper.streak.log).toEqual([]);
    // Win and Loss always work, as the player's own call where there are no rules.
    expect(playing(null, null).enter({ outcome: "win" })).toBe("Win recorded. Streak 1.");
    mine.enter({ outcome: "win" });
    expect(mine.helper.recent[0]!.details).toEqual({ side: "survivor", escaped: true });
  });

  it("says which rule enough kills fell short of", () => {
    const { results, enter } = playing("killer", STRICT);
    results.countHook(1);
    expect(enter({ count: 4 })).toBe("Loss recorded: 1 of 10 hooks. Streak 0.");
    expect(enter({ count: 2 })).toBe("Loss recorded. Streak 0.");
  });

  it("says how many lives are left, once there's a streak to lose", () => {
    const { enter } = playing("killer", { ...COMMUNITY, lives: 1 });
    expect(enter({ count: 0 })).toBe("Loss recorded. Streak 0.");
    enter({ count: 4 });
    expect(enter({ count: 0 })).toBe("Loss recorded. Streak 1. 0 of 1 lives left.");
    expect(enter({ count: 0 })).toBe("Loss recorded. Streak 0. Out of lives.");
  });

  it("rolls the next loadout in the modes that do, but not for a void match", () => {
    const { helper, results, enter } = playing("killer", COMMUNITY, "randomizer");
    expect(enter({ count: 4 })).toBe("Win recorded. Streak 1. Rolled 1.");
    expect(helper.recent[0]!.loadout).toBe("c=k0");
    vi.advanceTimersByTime(60_000);
    results.voidMatch();
    expect(helper.announcement).toBe("Void recorded. Streak 1.");
    expect(helper.streak.loadout).toBe("c=roll1");
  });

  it("shows on the overlay as new each time, and not once taken back", () => {
    const { results, enter } = playing("killer", COMMUNITY);
    enter({ count: 4 });
    const first = results.last!;
    enter({ count: 4 });
    expect(results.last).toEqual({ result: "win", id: first.id + 1 });
    results.undo();
    expect(results.last).toBeNull();
  });
});

describe("counting hooks", () => {
  it("stops at none and at every hook there is", () => {
    const { helper, results } = playing("killer", STRICT);
    results.countHook(-1);
    expect(helper.announcement).toBe("No hooks counted yet.");
    for (let i = 0; i < MAX_HOOKS; i++) results.countHook(1);
    expect(helper.announcement).toBe("Hooks: 12 of 10.");
    results.countHook(1);
    expect(results.hooks).toBe(MAX_HOOKS);
    expect(helper.announcement).toBe("All 12 hooks counted.");
  });

  it("goes with the result, starts again after it, and comes back when it's undone", () => {
    const { helper, results, enter } = playing("killer", COMMUNITY);
    enter({ count: 3 });
    expect(helper.recent[0]!.details).toEqual({ side: "killer", kills: 3 });
    for (let i = 0; i < 7; i++) results.countHook(1);
    expect(helper.announcement).toBe("Hooks: 7.");
    enter({ count: 3 });
    expect(helper.recent[0]!.details).toEqual({ side: "killer", kills: 3, hooks: 7 });
    expect(results.hooks).toBe(0);
    results.undo();
    expect(results.hooks).toBe(7);
  });
});

describe("marking the hatch and the gates", () => {
  it("judges the last match again", () => {
    const { helper, results, enter } = playing("killer", { ...STRICT, killer: STRICT.killer });
    for (let i = 0; i < 10; i++) results.countHook(1);
    enter({ count: 2 });
    const { id } = results.last!;
    results.toggleHatch();
    expect(helper.announcement).toBe("Hatch marked: that match is now a win. Streak 1.");
    expect(results.last).toEqual({ result: "win", id: id + 1 });
    results.toggleGates();
    expect(helper.announcement).toBe("Gates marked as opened: that match is now a loss. Streak 0.");
    results.toggleGates();
    expect(helper.announcement).toBe("Gates unmarked: that match is now a win. Streak 1.");
    results.toggleHatch();
    expect(helper.announcement).toBe("Hatch unmarked: that match is now a loss. Streak 0.");
  });

  it("takes the one who used the hatch out of a team's count", () => {
    const survivor = { need: "team", minEscapes: 2, hatchCounts: false } as const;
    const { helper, results, enter } = playing("survivor", { ...COMMUNITY, survivor });
    enter({ count: 2 });
    results.toggleHatch();
    expect(helper.announcement).toBe("Hatch marked: that match is now a loss. Streak 0.");
  });

  it("says when there's no such match", () => {
    const { helper, results, enter } = playing("survivor", COMMUNITY);
    results.toggleHatch();
    expect(helper.announcement).toMatch(/^The hatch can only be marked/);
    enter({ outcome: "win" });
    results.toggleGates();
    expect(helper.announcement).toMatch(/^The gates can only be marked/);
    expect(helper.streak.log).toHaveLength(1);
  });
});

describe("putting a past match right", () => {
  it("counts everything again, and can be taken back until something else changes", () => {
    const { helper, results, enter } = playing("killer", COMMUNITY);
    enter({ count: 4 });
    enter({ count: 0 });
    enter({ count: 4 });
    const lost = helper.recent[1]!.at;
    results.fix(lost, "win");
    expect(helper.announcement).toBe("That match now counts as a win. Streak 3.");
    results.undoFix();
    expect(helper.announcement).toBe("Taken back. Streak 1.");
    expect(results.fixed).toBeNull();

    results.fix(lost, null);
    expect(helper.announcement).toBe("Match removed. Streak 2.");
    expect(helper.streak.log).toHaveLength(2);
    enter({ count: 4 });
    expect(results.fixed).toBeNull();
    results.undoFix();
    expect(helper.summary.current).toBe(3);
  });

  it("keeps its own words with the undo, and which copy that takes back", () => {
    const { helper, results, enter } = playing("killer", COMMUNITY);
    const copy = helper.streak;
    enter({ count: 4 });
    results.restore(copy, "2026-12-22");
    const { said, day } = results.fixed!;
    expect(said).toBe(helper.announcement);
    expect(day).toBe("2026-12-22");
    // Something else said since has nothing to do with it.
    helper.announcement = "Copied the phone link.";
    expect(results.fixed!.said).toBe(said);
    results.undoFix();
    // Undo is for the fix now, not for the copy gone back to before.
    results.restore(helper.streak, "2026-12-22");
    results.fix(helper.recent[0]!.at, "loss");
    expect(results.fixed).toMatchObject({
      said: "That match now counts as a loss. Streak 0.",
    });
    expect(results.fixed!.day).toBeUndefined();
  });

  it("rolls the next loadout when the last void match counts after all", () => {
    const { helper, results, enter } = playing("killer", COMMUNITY, "randomizer");
    enter({ count: 4 });
    vi.advanceTimersByTime(60_000);
    results.voidMatch();
    const [voided, won] = helper.recent;
    results.fix(voided!.at, "win");
    expect(helper.announcement).toBe("That match now counts as a win. Streak 2. Rolled 2.");
    expect(helper.streak.loadout).toBe("c=roll2");
    results.undoFix();
    expect(helper.streak.loadout).toBe("c=roll1");
    // An older one has nothing to do with the loadout on show.
    results.fix(won!.at, "void");
    results.fix(won!.at, "win");
    expect(helper.streak.loadout).toBe("c=roll1");
  });

  it("does nothing for a match that isn't there, or counts so already", () => {
    const { helper, results, enter } = playing("killer", COMMUNITY);
    enter({ count: 4 });
    const { streak } = helper;
    results.fix(1, "loss");
    results.fix(helper.recent[0]!.at, "win");
    expect(helper.streak).toBe(streak);
    expect(results.fixed).toBeNull();
  });
});

describe("undo", () => {
  it("says what it took back", () => {
    const { helper, results, enter } = playing("killer", COMMUNITY);
    const undone = () => {
      results.undo();
      return helper.announcement;
    };
    expect(undone()).toBe("Nothing to undo.");
    enter({ count: 4 });
    results.endStreak();
    expect(helper.announcement).toBe("Streak ended.");
    expect(undone()).toBe("Took back ending the streak. Streak 1.");
    helper.setStreak(setMode(helper.streak, "randomizer", Date.now()));
    expect(undone()).toBe("Took back the change of mode. Streak 1.");
    expect(helper.streak.mode).toBe("classic");
    helper.setStreak(setRules(helper.streak, STRICT, Date.now()));
    expect(undone()).toBe("Took back the change of win rules. Streak 1.");
    expect(undone()).toBe("Took back the win. Streak 0.");
  });

  it("says when an older version's change can't be", () => {
    const { helper, results } = playing("killer", COMMUNITY);
    helper.streak = { ...helper.streak, log: [{ kind: "reset", at: 1, reason: "mode" }] };
    results.undo();
    expect(helper.announcement).toMatch(/came from an older version and can't be undone\.$/);
    expect(helper.streak.log).toHaveLength(1);
  });

  it("brings back the loadout a match was played with, where each match has its own", () => {
    const randomizer = playing("killer", COMMUNITY, "randomizer");
    randomizer.enter({ count: 4 });
    expect(randomizer.helper.streak.loadout).toBe("c=roll1");
    randomizer.results.undo();
    expect(randomizer.helper.streak.loadout).toBe("c=k0");

    const classic = playing("killer", COMMUNITY);
    classic.enter({ count: 4 });
    classic.helper.setStreak({ ...classic.helper.streak, loadout: "c=k1" });
    classic.results.undo();
    expect(classic.helper.streak.loadout).toBe("c=k1");
  });
});
