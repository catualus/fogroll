import { describe, expect, it } from "vitest";
import { shortCount, standings, type CardVote } from "../src/view.ts";

const vote = (counts: number[], more: Partial<CardVote> = {}): CardVote => ({
  state: "open",
  counts,
  ends: 0,
  won: null,
  out: null,
  ...more,
});
const leading = (of: CardVote) => standings(of).map(({ leads }) => leads);

describe("standings", () => {
  it("compares each option with the one that has the most votes", () => {
    expect(standings(vote([10, 40, 0]))).toEqual([
      { votes: 10, share: 0.25, leads: false },
      { votes: 40, share: 1, leads: true },
      { votes: 0, share: 0, leads: false },
    ]);
  });

  it("has all lead that are level, but none without a vote", () => {
    expect(leading(vote([3, 3, 1]))).toEqual([true, true, false]);
    expect(leading(vote([0, 0, 0]))).toEqual([false, false, false]);
    expect(standings(vote([0, 0])).map(({ share }) => share)).toEqual([0, 0]);
  });

  it("has only the one lead that won, once it's over", () => {
    // Drawn among the two that were level.
    expect(leading(vote([3, 3, 1], { state: "over", won: 1 }))).toEqual([false, true, false]);
    expect(leading(vote([0, 0], { state: "over" }))).toEqual([false, false]);
  });
});

it("keeps a number of votes to four characters", () => {
  expect([0, 41, 9_999, 10_000, 124_800].map(shortCount)).toEqual([
    "0",
    "41",
    "9999",
    "10K",
    "124K",
  ]);
});
