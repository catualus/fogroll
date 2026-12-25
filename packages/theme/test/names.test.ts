import { describe, expect, it } from "vitest";
import { wholeWidth, widestRow, widestWord } from "../names.ts";

describe("widestWord", () => {
  it("goes by the longest word, not the whole name", () => {
    expect(widestWord("Sprint Burst")).toBe(widestWord("Sprint"));
    expect(widestWord("All in Lanterns")).toBe(widestWord("Lanterns"));
    expect(widestWord("Lanternkeeper")).toBeGreaterThan(widestWord("Lanterns"));
  });

  it("knows where else a line can end", () => {
    expect(widestWord("Lantern-Keeper")).toBeLessThan(widestWord("Lanternkeeper"));
    expect(widestWord("ランタン・モレル")).toBeLessThan(widestWord("ランタンモレル"));
  });

  it("gives broad and narrow letters their room", () => {
    expect(widestWord("mmmm")).toBeGreaterThan(widestWord("nnnn"));
    expect(widestWord("nnnn")).toBeGreaterThan(widestWord("iiii"));
    expect(widestWord("NNNN")).toBeGreaterThan(widestWord("nnnn"));
    expect(widestWord("жжжж")).toBeGreaterThan(widestWord("нннн"));
  });

  it("takes Chinese letters one by one, and a word in katakana whole", () => {
    expect(widestWord("禍害之鉤")).toBe(1);
    expect(widestWord("赤いランタン")).toBe(widestWord("ランタン"));
    expect(widestWord("赤いLantern")).toBe(widestWord("Lantern"));
    // No line begins with the dot, so it needs room behind its word.
    expect(widestWord("ランタン・灯")).toBeGreaterThan(widestWord("ランタン"));
  });

  it("keeps a headline's words together, up to a space or a dot", () => {
    expect(widestWord("禍害之鉤", { whole: true })).toBeCloseTo(3.6);
    expect(widestWord("赤いランタン", { whole: true })).toBeGreaterThan(widestWord("赤いランタン"));
    expect(widestWord("ランタン・モレル", { whole: true })).toBeLessThan(
      widestWord("ランタンモレル", { whole: true }),
    );
    // No line ends between a dot and a quotation mark.
    expect(widestWord('ランタン・"モレル"・灯', { whole: true })).toBeGreaterThan(
      widestWord("ランタンモレル", { whole: true }),
    );
  });

  it("adds what stands after the last word to that word alone", () => {
    expect(widestWord("Lanternkeeper Bo", { end: 0.9 })).toBe(widestWord("Lanternkeeper"));
    expect(widestWord("Lanternkeeper", { end: 0.9 })).toBeCloseTo(
      widestWord("Lanternkeeper") + 0.9,
    );
  });

  it("never asks for less than one letter's room", () => {
    expect(widestWord("")).toBe(1);
    expect(widestWord("", { end: 0.9 })).toBe(1);
    expect(widestWord("I")).toBe(1);
  });
});

describe("wholeWidth", () => {
  it("is every word's width, and the spaces between them", () => {
    expect(wholeWidth("Lanternkeeper")).toBe(widestWord("Lanternkeeper"));
    expect(wholeWidth("Lantern Lantern")).toBeCloseTo(2 * widestWord("Lantern") + 0.3);
    expect(wholeWidth("赤いランタン")).toBe(widestWord("赤いランタン", { whole: true }));
    expect(wholeWidth("")).toBe(1);
  });
});

describe("widestRow", () => {
  const long = "Lanternkeepershelper";

  it("adds up the longest word of each column", () => {
    expect(widestRow(["Bo", long, "Lanternkeepers", "Bo"], 2)).toBeCloseTo(
      widestWord("Lanternkeepers") + widestWord(long),
    );
    // Names below each other share a column.
    expect(widestRow([long, "Bo", long, "Bo"], 2)).toBeCloseTo(widestWord(long) + 4.8);
    expect(widestRow(["Bo", long], 1)).toBeCloseTo(widestWord(long));
  });

  it("keeps some room for short names, and for a column without one", () => {
    expect(widestRow(["Bo", "Al", "Mo", "Jo"], 4)).toBe(19.2);
    expect(widestRow(["Bo"], 4)).toBe(19.2);
    expect(widestRow([], 2)).toBe(9.6);
  });
});
