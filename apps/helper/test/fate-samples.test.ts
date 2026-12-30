import type { FateRow, FateSample } from "@fogroll/scoreboard";
import { describe, expect, it } from "vitest";
import {
  asSaid,
  boardTime,
  counts,
  describeFates,
  KEEP,
  parseSamples,
  serializeSamples,
  withSample,
  type Answer,
} from "../src/lib/fate-samples.ts";

const sample = (fate: FateSample["fate"], n = 0.5): FateSample => ({
  fate,
  signature: [n, -n, 0.123456789],
});
const row = (read?: FateSample["fate"], marked = true): FateRow => ({
  row: 0,
  box: { x: 0, y: 0, w: 48, h: 48 },
  marked,
  read: read && { fate: read, score: 0.95, lead: 0.3 },
});

describe("fates.json", () => {
  it("keeps the samples through saving and loading, to four decimals", () => {
    const back = parseSamples(serializeSamples([sample("escaped"), sample("killed", 0.25)]));
    expect(back.map((s) => s.fate)).toEqual(["escaped", "killed"]);
    expect(back[0]!.signature).toEqual([0.5, -0.5, 0.1235]);
  });

  it("starts empty with no file, a broken one, or one that isn't samples", () => {
    expect(parseSamples(null)).toEqual([]);
    expect(parseSamples("{not json")).toEqual([]);
    expect(parseSamples('{"samples": 3}')).toEqual([]);
  });

  it("drops samples that aren't well formed", () => {
    const text = JSON.stringify({
      samples: [
        sample("escaped"),
        { fate: "won", signature: [1] },
        { fate: "killed", signature: [1, "x"] },
        { fate: "killed", signature: [1, null] },
        null,
      ],
    });
    expect(parseSamples(text).map((s) => s.fate)).toEqual(["escaped"]);
  });
});

describe("withSample", () => {
  it(`keeps at most ${KEEP} of a fate, dropping the oldest`, () => {
    let samples: FateSample[] = [sample("killed")];
    for (let i = 1; i <= KEEP + 2; i++) samples = withSample(samples, sample("escaped", i));
    expect(counts(samples)).toMatchObject({ escaped: KEEP, sacrificed: 0, killed: 1 });
    expect(samples.at(-1)!.signature[0]).toBe(KEEP + 2);
    expect(samples.filter((s) => s.fate === "escaped")[0]!.signature[0]).toBe(3);
  });
});

describe("describeFates", () => {
  it("counts each fate read", () => {
    expect(describeFates([row("escaped"), row("sacrificed"), row("killed"), row("killed")])).toBe(
      "1 escaped, 1 sacrificed and 2 killed.",
    );
  });

  it("says how many aren't known yet", () => {
    expect(describeFates([row("escaped"), row(), row(), row(undefined, false)])).toBe(
      "1 escaped. 2 icons the helper doesn't know yet.",
    );
    expect(describeFates([row("died"), row()])).toBe("1 died. 1 icon the helper doesn't know yet.");
  });

  it("says when there are none", () => {
    expect(describeFates([row(undefined, false)])).toBe("No fates shown.");
  });
});

describe("asSaid", () => {
  it("goes by what the player said, keeping a read that fits and rows nothing was said of", () => {
    const rows = [row(), row(), row("killed"), row("escaped")].map((r, i) => ({ ...r, row: i }));
    const fates = (...said: [number, Answer][]) =>
      asSaid(rows, new Map(said)).map((r) => r.read?.fate);
    expect(fates()).toEqual([undefined, undefined, "killed", "escaped"]);
    // "Died" is no news of one that was read as killed.
    expect(fates([1, "escaped"], [2, "died"])).toEqual([undefined, "escaped", "killed", "escaped"]);
    // A read the player says is wrong gives way.
    expect(fates([2, "disconnected"], [3, "died"])).toEqual([
      undefined,
      undefined,
      "disconnected",
      "died",
    ]);
    expect(asSaid([row(undefined, false)], new Map([[0, "died"]]))[0]!.read).toBeUndefined();
  });
});

describe("boardTime", () => {
  it("is when a picture was saved, from its name", () => {
    expect(boardTime("scoreboard-2026-12-21-153819.png")).toBe(
      new Date(2026, 11, 21, 15, 38, 19).getTime(),
    );
    expect(boardTime("frame.png")).toBeNull();
  });
});
