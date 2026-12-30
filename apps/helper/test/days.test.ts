import type { MatchEntry } from "@fogroll/streak";
import { describe, expect, it } from "vitest";
import { daysOf } from "../src/lib/days.ts";

const at = (day: number, hour: number, minute = 0, year = 2026) =>
  new Date(year, 11, day, hour, minute).getTime();
const match = (time: number): MatchEntry => ({
  kind: "match",
  result: "win",
  details: { side: "killer", kills: 4 },
  lives: 0,
  at: time,
  loadout: null,
});
const NOW = new Date(2026, 11, 30, 20, 0);
const times = (matches: readonly number[], most = 500) =>
  daysOf(matches.map(match), most, NOW).map((day) => day.items.map((m) => m.at));

describe("the days of the History page", () => {
  it("are newest first, as are the matches in them", () => {
    const [a, b, c] = [at(28, 21), at(29, 20), at(29, 22)];
    expect(times([c, b, a])).toEqual([[c, b], [a]]);
  });

  it("are there once each when the clock ran ahead over midnight for a match", () => {
    // Played in this order, the third with the clock two hours ahead.
    const [a, b, ahead, d] = [at(28, 22), at(28, 22, 30), at(29, 1), at(28, 23, 30)];
    expect(times([d, ahead, b, a])).toEqual([[ahead], [d, b, a]]);
    const labels = daysOf([d, ahead, b, a].map(match), 500, NOW).map((day) => day.label);
    expect(new Set(labels).size).toBe(2);
  });

  it("tell the same day of two years apart, and hold no more than asked for", () => {
    const [now, before] = [at(30, 12), at(30, 12, 0, 2025)];
    expect(daysOf([now, before].map(match), 500, NOW)).toHaveLength(2);
    expect(times([now, before], 1)).toEqual([[now]]);
  });
});
