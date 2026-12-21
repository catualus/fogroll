import type { FateRow, FateSample } from "@fogroll/scoreboard";
import { describe, expect, it } from "vitest";
import {
  asTicked,
  boardTime,
  counts,
  describeFates,
  impliedCount,
  KEEP,
  parseSamples,
  serializeSamples,
  withSample,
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

describe("the result a scoreboard implies", () => {
  const board = (...fates: (FateSample["fate"] | undefined)[]) =>
    fates.map((f, i) => ({ ...row(f), row: i }));

  it("goes by who the player ticked as escaped, keeping what's already read", () => {
    const rows = board(undefined, undefined, "disconnected", undefined);
    const fates = (escaped: number[]) => asTicked(rows, escaped).map((r) => r.read?.fate);
    expect(fates([1])).toEqual(["died", "escaped", "disconnected", "died"]);
    expect(impliedCount(asTicked(rows, [1]), "kills", 1)).toEqual({
      count: 2,
      label: "2 kills",
      note: "1 disconnected, not counted.",
    });
    // A read the player says is wrong gives way.
    expect(fates([2])).toEqual(["died", "died", "escaped", "died"]);
    expect(asTicked([row(undefined, false)], [])[0]!.read).toBeUndefined();
  });

  it("counts sacrifices and kills for a killer, leaving disconnects out", () => {
    const shown = impliedCount(
      board("sacrificed", "killed", "escaped", "disconnected"),
      "kills",
      1,
    );
    expect(shown).toEqual({ count: 2, label: "2 kills", note: "1 disconnected, not counted." });
    const one = board("sacrificed", "escaped", "escaped", "escaped");
    expect(impliedCount(one, "kills", 1)?.label).toBe("1 kill");
  });

  it("counts escapes for a team rule", () => {
    const two = board("escaped", "escaped", "sacrificed", "killed");
    expect(impliedCount(two, "escapes", 3)?.count).toBe(2);
  });

  it("offers nothing until all four fates show and are named", () => {
    const three = ["sacrificed", "killed", "killed"] as const;
    expect(impliedCount(board(...three, undefined), "kills", 1)).toBeNull();
    // The last survivor is still playing: three kills so far isn't the match's count.
    expect(impliedCount([...board(...three), row(undefined, false)], "kills", 1)).toBeNull();
    expect(impliedCount(board(...three), "kills", 1)).toBeNull();
    expect(impliedCount([], "kills", 1)).toBeNull();
  });

  it("with 'you or the team', offers only a count that settles it without knowing which is you", () => {
    const none = board("sacrificed", "killed", "killed", "sacrificed");
    const one = board("escaped", "killed", "killed", "sacrificed");
    const two = board("escaped", "escaped", "killed", "sacrificed");
    expect(impliedCount(none, "either", 2)?.count).toBe(0);
    expect(impliedCount(two, "either", 2)?.count).toBe(2);
    expect(impliedCount(one, "either", 2)).toBeNull();
    expect(impliedCount(one, "escape", 1)).toBeNull();
    expect(impliedCount(one, "call", 1)).toBeNull();
  });

  it("reads when a picture was saved from its name", () => {
    expect(boardTime("scoreboard-2026-12-21-153819.png")).toBe(
      new Date(2026, 11, 21, 15, 38, 19).getTime(),
    );
    expect(boardTime("frame.png")).toBeNull();
  });
});
