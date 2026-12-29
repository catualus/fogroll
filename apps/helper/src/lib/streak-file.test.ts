import {
  initialState,
  LOG_LIMIT,
  parseState,
  PRESETS,
  record,
  serializeState,
  type StreakState,
} from "@fogroll/streak";
import { parseHistory } from "@fogroll/streak/history";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DailyCopy } from "./bridge.ts";

/** The files on "disk", and how it behaves. */
const disk = vi.hoisted(() => ({
  files: {} as Record<string, string | null>,
  backup: null as string | null,
  copies: [] as unknown[],
  /** The names saved, in order, those that failed too. */
  saves: [] as string[],
  /** How many saves fail before one works. */
  failing: 0,
}));
vi.mock("./bridge.ts", () => ({
  loadText: async (name: string) => disk.files[name] ?? null,
  loadBackup: async () => disk.backup,
  streakCopies: async () => disk.copies,
  setAside: async () => {},
  saveText: async (name: string, text: string) => {
    disk.saves.push(name);
    if (disk.failing > 0) {
      disk.failing--;
      throw new Error("disk full");
    }
    disk.files[name] = text;
  },
}));

const { StreakFile } = await import("./streak-file.svelte.ts");

function made(loaded = true) {
  const notes: string[] = [];
  const helper = {
    announcement: "",
    loaded,
    tell: (note: string | null) => void (note && notes.push(note)),
  };
  return { helper, notes, file: new StreakFile(helper) };
}

/** A streak of `count` wins, a millisecond apart. */
function wins(
  count: number,
  streak: StreakState = { ...initialState(), rules: PRESETS[0]!.rules },
) {
  const from = streak.log.at(-1)?.at ?? 0;
  for (let i = 1; i <= count; i++) {
    streak = record(streak, { side: "killer", kills: 4 }, from + i)!;
  }
  return streak;
}
const saved = () => parseState(disk.files["streak.json"]!);
/** Lets the saves asked for so far land or fail. */
const settled = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(disk, { files: {}, backup: null, copies: [], saves: [], failing: 0 });
});
afterEach(() => vi.useRealTimers());

describe("saving the streak", () => {
  it("writes changes that come together once, as they ended up", async () => {
    const { file } = made();
    expect(file.set(wins(1))).toBe(true);
    expect(file.set({ ...file.streak, loadout: "c=k1" })).toBe(true);
    // The same streak again is no change.
    expect(file.set(file.streak)).toBe(false);
    await settled();
    expect(disk.saves).toEqual(["streak.json"]);
    expect(saved()).toEqual(file.streak);
  });

  it("writes nothing before the saved one was read", async () => {
    const { helper, file } = made(false);
    file.set(wins(1));
    await settled();
    expect(disk.saves).toEqual([]);
    helper.loaded = true;
    file.set(wins(1, file.streak));
    await settled();
    expect(saved().log).toHaveLength(2);
  });

  it("tries a failed save once more, then says so", async () => {
    const { helper, file } = made();
    disk.failing = 2;
    file.set(wins(1));
    await settled();
    expect(helper.announcement).toBe("");
    await vi.advanceTimersByTimeAsync(5000);
    expect(disk.saves).toHaveLength(2);
    expect(helper.announcement).toMatch(/^Couldn't save the streak \(Error: disk full\)\./);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(disk.saves).toHaveLength(2);
    file.set(wins(1, file.streak));
    await settled();
    expect(saved().log).toHaveLength(2);
  });

  it("leaves the second try out when a newer streak was saved meanwhile", async () => {
    const { helper, file } = made();
    disk.failing = 1;
    file.set(wins(1));
    await settled();
    file.set(wins(1, file.streak));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(disk.saves).toHaveLength(2);
    expect(saved().log).toHaveLength(2);
    expect(helper.announcement).toBe("");
  });
});

describe("opening the saved streak", () => {
  const damaged = '{"version":2,"mo';

  it("reads it, or starts a new one when there's none yet", async () => {
    const { file, notes } = made();
    await file.open(null);
    expect(file.streak).toEqual(initialState());
    await file.open(serializeState(wins(3)));
    expect(file.streak.log).toHaveLength(3);
    expect(notes).toEqual([]);
    expect(file.lost).toBe(false);
  });

  it("uses the copy from before the last save for a damaged one", async () => {
    disk.backup = serializeState(wins(2));
    const { file, notes } = made();
    await file.open(damaged);
    expect(file.streak.log).toHaveLength(2);
    expect(notes).toHaveLength(1);
    // Older than what was last synced, so it's not to be sent.
    expect(file.lost).toBe(true);
  });

  it("counts as lost with a daily copy or nothing left, so sync doesn't send it over a good one", async () => {
    const today: DailyCopy = { day: "2026-12-24", text: serializeState(wins(1)) };
    disk.copies = [today];
    const { file } = made();
    await file.open(damaged);
    expect(file.streak.log).toHaveLength(1);
    expect(file.lost).toBe(true);

    disk.copies = [];
    const again = made();
    await again.file.open(damaged);
    expect(again.file.streak).toEqual(initialState());
    expect(again.file.lost).toBe(true);
    expect(again.notes[0]).toContain("so it starts again");
  });
});

describe("matches the log lets go of", () => {
  it("are kept in a file of their own, and are the older ones from then on", async () => {
    const { file } = made();
    await file.openHistory();
    file.set(wins(LOG_LIMIT));
    await settled();
    expect(disk.saves).toEqual(["streak.json"]);
    expect(file.older).toEqual([]);

    file.set(wins(2, file.streak));
    await settled();
    expect(file.streak.log).toHaveLength(LOG_LIMIT);
    expect(file.older.map((entry) => entry.at)).toEqual([1, 2]);
    expect(parseHistory(disk.files["history.json"]!)).toEqual(file.older);

    const { file: next } = made();
    await next.openHistory();
    await next.open(disk.files["streak.json"]!);
    expect(next.older).toHaveLength(2);
  });
});
