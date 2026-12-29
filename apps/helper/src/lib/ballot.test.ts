import { describe, expect, it } from "vitest";
import { Ballot, choiceIn, winner } from "./ballot.ts";

describe("a message in chat", () => {
  it.each([
    ["2", 2],
    [" 2 ", 2],
    ["!2", 2],
    ["#2", 2],
    ["2!!", 2],
    ["2.", 2],
    ["2)", 2],
    ["2 2 2", 2],
    ["vote 2", 2],
    ["!Vote 2", 2],
    ["5", 5],
    // Another keyboard's digits, a keycap emoji, and a circled number.
    ["\uFF12", 2],
    ["2\uFE0F\u20E3", 2],
    ["\u2461", 2],
    // Sent twice from Chatterino.
    ["2 \u{E0000}", 2],
    // An answer to someone, which Twitch begins with their name.
    ["@fogroll_fan 2", 2],
  ])("%j votes for %i", (message, choice) => {
    expect(choiceIn(message, 5)).toBe(choice);
  });

  it.each([
    "",
    "2 hours ago",
    "1 2",
    "1 or 2",
    "12",
    "0",
    "6",
    "-1",
    "2.5",
    "2nd",
    "222",
    "lol",
    "vote",
    "@fogroll_fan",
    "@fogroll_fan 2 hooks",
  ])("%j is no vote", (message) => {
    expect(choiceIn(message, 5)).toBeNull();
  });
});

describe("the ballot", () => {
  it("has one vote for everyone, their last one", () => {
    const ballot = new Ballot(5);
    expect(ballot.cast("ann", "1")).toBe(true);
    expect(ballot.cast("bob", "1")).toBe(true);
    expect(ballot.cast("ann", "1")).toBe(false);
    expect(ballot.counts).toEqual([2, 0, 0, 0, 0]);
    expect(ballot.cast("ann", "5")).toBe(true);
    expect(ballot.counts).toEqual([1, 0, 0, 0, 1]);
  });

  it("isn't changed by talk, or by a number that isn't up for a vote", () => {
    const ballot = new Ballot(3);
    ballot.cast("ann", "3");
    expect(ballot.cast("ann", "4")).toBe(false);
    expect(ballot.cast("ann", "nice build")).toBe(false);
    expect(ballot.counts).toEqual([0, 0, 1]);
  });
});

describe("the winner", () => {
  it("has the most votes", () => {
    expect(winner([1, 0, 4, 3, 0])).toBe(2);
  });

  it("is drawn among those with the most when they're tied", () => {
    const counts = [3, 1, 3, 0, 3];
    expect([0, 0.4, 0.99].map((draw) => winner(counts, () => draw))).toEqual([0, 2, 4]);
  });

  it("is nobody without votes", () => {
    expect(winner([0, 0, 0])).toBeNull();
  });
});
