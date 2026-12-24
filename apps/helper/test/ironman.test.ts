import { initialState, PRESETS, record, type StreakState } from "@fogroll/streak";
import { describe, expect, it } from "vitest";
import { ironmanKillers, ironmanProgress } from "../src/lib/ironman.ts";

const ALL = ["k0", "k1", "k2"];
const killers = (owned: string[] | null, banned: string[] = []) =>
  ironmanKillers(ALL, { owned, banned });

describe("the killers Ironman goes through", () => {
  it("are the ones you own, without those you banned", () => {
    expect(killers(null)).toEqual({ ids: ALL, words: "every killer" });
    expect(killers(null, ["k1"])).toEqual({
      ids: ["k0", "k2"],
      words: "every killer you haven't banned",
    });
    expect(killers(["k0", "k1", "s3"])).toEqual({
      ids: ["k0", "k1"],
      words: "every killer you own",
    });
    expect(killers(["k0", "k1"], ["k1"])).toEqual({
      ids: ["k0"],
      words: "every killer you own and haven't banned",
    });
  });

  it("are all of them when you own them all, or none, as with only survivors ticked", () => {
    expect(killers([...ALL, "s0"])).toEqual(killers(null));
    expect(killers(["s0"])).toEqual(killers(null));
    expect(killers([])).toEqual(killers(null));
  });
});

describe("how far Ironman is", () => {
  /** A streak of wins with these killers. */
  function wins(...ids: string[]) {
    let streak: StreakState = { ...initialState(), mode: "ironman", rules: PRESETS[0]!.rules };
    ids.forEach((id, i) => {
      streak = record({ ...streak, loadout: `c=${id}` }, { side: "killer", kills: 4 }, i + 1)!;
    });
    return streak;
  }

  it("counts each killer once, and is complete with the last of them", () => {
    expect(ironmanProgress(wins(), ALL)).toEqual({ beaten: 0, total: 3, complete: false });
    const twice = ironmanProgress(wins("k0", "k2", "k0"), ALL);
    expect(twice).toEqual({ beaten: 2, total: 3, complete: false });
    expect(ironmanProgress(wins(...ALL), ALL)).toEqual({ beaten: 3, total: 3, complete: true });
  });

  it("goes by the killers there are now: ones banned since don't count, nor does having none", () => {
    expect(ironmanProgress(wins("k0", "k1"), ["k0"])).toEqual({
      beaten: 1,
      total: 1,
      complete: true,
    });
    expect(ironmanProgress(wins(), []).complete).toBe(false);
  });
});
