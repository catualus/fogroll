import { describe, expect, it } from "vitest";
import {
  ago,
  amendEntry,
  HISTORY_LIMIT,
  mergeHistories,
  parseHistory,
  readsHistory,
  remember,
  serializeHistory,
  type HistoryEntry,
} from "../src/lib/history.ts";

describe("readsHistory", () => {
  it("knows its own version and no other, so sync leaves a newer one alone", () => {
    expect(readsHistory(serializeHistory([]))).toBe(true);
    for (const raw of ["", "{", "null", '{"version":2}']) expect(readsHistory(raw)).toBe(false);
  });
});

describe("mergeHistories", () => {
  it("keeps every loadout from both, once, at its latest time, newest first", () => {
    const here = [
      { code: "c=b", at: 30 },
      { code: "c=a", at: 10 },
    ];
    const there = [
      { code: "c=c", at: 20 },
      { code: "c=a", at: 25 },
    ];
    expect(mergeHistories(here, there)).toEqual([
      { code: "c=b", at: 30 },
      { code: "c=a", at: 25 },
      { code: "c=c", at: 20 },
    ]);
    expect(mergeHistories(there, here)).toEqual(mergeHistories(here, there));
  });

  it("leaves out what one of them has cleared or tuned since, unless it was rolled again", () => {
    const past = [
      { code: "c=b", at: 20 },
      { code: "c=a", at: 10 },
    ];
    const rolled = [{ code: "c=c", at: 30 }, ...past];
    expect(mergeHistories([], rolled, past)).toEqual([{ code: "c=c", at: 30 }]);
    const tuned = [{ code: "c=b2", at: 25 }, past[1]!];
    const both = mergeHistories(tuned, rolled, past);
    expect(both.map((e) => e.code)).toEqual(["c=c", "c=b2", "c=a"]);
    expect(mergeHistories(rolled, tuned, past)).toEqual(both);
    const again = [{ code: "c=a", at: 40 }];
    expect(mergeHistories([], again, past)).toEqual(again);
  });

  it("keeps at most the limit, dropping the oldest", () => {
    const many = (from: number) =>
      Array.from({ length: HISTORY_LIMIT }, (_, i) => ({ code: `c=${from + i}`, at: from + i }));
    const merged = mergeHistories(many(0), many(100));
    expect(merged).toHaveLength(HISTORY_LIMIT);
    expect(merged.at(-1)).toEqual({ code: "c=100", at: 100 });
  });
});

describe("amendEntry", () => {
  it("puts a tuned build in the place of the one it came from", () => {
    const list = remember(remember([], "c=1", 10), "c=2", 20);
    const tuned = amendEntry(amendEntry(list, "c=2", "c=2b", 21), "c=2b", "c=2c", 22);
    expect(tuned.map((e) => e.code)).toEqual(["c=2c", "c=1"]);
  });

  it("leaves a build another tab rolled since", () => {
    const list = remember(remember([], "c=1", 10), "c=other", 20);
    expect(amendEntry(list, "c=1", "c=1b", 30).map((e) => e.code)).toEqual(["c=1b", "c=other"]);
  });

  it("adds it when there's nothing yet", () => {
    expect(amendEntry([], "c=0", "c=1", 10)).toEqual([{ code: "c=1", at: 10 }]);
  });
});

describe("remember", () => {
  it("puts the newest loadout first", () => {
    const list = remember(remember([], "c=1", 10), "c=2", 20);
    expect(list.map((e) => e.code)).toEqual(["c=2", "c=1"]);
  });

  it("moves a loadout seen again to the front instead of adding a copy", () => {
    const list = remember(remember(remember([], "c=1", 10), "c=2", 20), "c=1", 30);
    expect(list).toEqual([
      { code: "c=1", at: 30 },
      { code: "c=2", at: 20 },
    ]);
  });

  it("keeps at most the limit, dropping the oldest", () => {
    let list: HistoryEntry[] = [];
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) list = remember(list, `c=${i}`, i);
    expect(list).toHaveLength(HISTORY_LIMIT);
    expect(list[0]?.code).toBe(`c=${HISTORY_LIMIT + 4}`);
    expect(list.at(-1)?.code).toBe("c=5");
  });
});

describe("parseHistory", () => {
  it("reads back what was saved", () => {
    const list = remember(remember([], "c=1", 10), "c=2", 20);
    expect(parseHistory(serializeHistory(list))).toEqual(list);
  });

  it("returns nothing for missing, broken or unknown data", () => {
    expect(parseHistory(null)).toEqual([]);
    expect(parseHistory("{not json")).toEqual([]);
    expect(parseHistory('{"version":2,"entries":[]}')).toEqual([]);
    expect(parseHistory('"c=1"')).toEqual([]);
  });

  it("leaves out malformed entries and stray fields", () => {
    const raw = JSON.stringify({
      version: 1,
      entries: [
        { code: "c=1", at: 5, extra: "x" },
        { code: "", at: 6 },
        { code: "c=2" },
        { code: 3, at: 7 },
        null,
        { code: "c=4", at: 8 },
      ],
    });
    expect(parseHistory(raw)).toEqual([
      { code: "c=1", at: 5 },
      { code: "c=4", at: 8 },
    ]);
  });
});

describe("ago", () => {
  const now = 1_000_000_000;
  it("says how long ago in a few words", () => {
    expect(ago(now - 20_000, now)).toBe("just now");
    expect(ago(now - 5 * 60_000, now)).toBe("5 min ago");
    expect(ago(now - 3 * 3_600_000, now)).toBe("3 h ago");
    expect(ago(now - 30 * 3_600_000, now)).toBe("yesterday");
    expect(ago(now - 4 * 86_400_000, now)).toBe("4 days ago");
  });
});
