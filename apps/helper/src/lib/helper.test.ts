/**
 * The helper itself, with the Rust side stood in for: scoreboards drawn by the scoreboard
 * package's tests are "seen" by the watcher, and what's saved lands in `rust.files`.
 */
import {
  initialState,
  LOG_LIMIT,
  PRESETS,
  record,
  serializeState,
  setRules,
} from "@fogroll/streak";
import { parseHistory } from "@fogroll/streak/history";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { board, FOUR, ICONS } from "../../../../packages/scoreboard/test/boards.ts";
import type { SeenScoreboard, WatchStatus } from "./bridge.ts";

type Picture = ReturnType<typeof board>;

const rust = vi.hoisted(() => ({
  files: {} as Record<string, string | null>,
  /** A file that can't be read, though it's there. */
  locked: null as string | null,
  picture: null as { data: ArrayLike<number> } | null,
  seen: (_: unknown) => {},
  watch: (_: unknown) => {},
}));

vi.mock("./bridge.ts", () => {
  const nothing = async () => {};
  const listen = async () => () => {};
  return {
    loadText: async (name: string) => {
      if (name === rust.locked) throw new Error("in use");
      return rust.files[name] ?? null;
    },
    loadBackup: async () => null,
    streakCopies: async () => [],
    setAside: nothing,
    saveText: async (name: string, text: string) => {
      rust.files[name] = text;
    },
    gameStatus: async () => ({ running: false, store: null, fullscreenMode: null, inFront: false }),
    pauseHotkeys: nothing,
    resumeHotkeys: async () => [],
    onGame: listen,
    onHotkey: listen,
    onScoreboard: async (handler: (seen: unknown) => void) => {
      rust.seen = handler;
      return () => {};
    },
    onWatch: async (handler: (status: unknown) => void) => {
      rust.watch = handler;
      return () => {};
    },
    watchStatus: async () => ({ state: "waiting" }),
    placeOverlay: nothing,
    setOverlayVisible: nothing,
    setWatching: nothing,
    watchedPicture: async () => Uint8Array.from(rust.picture!.data).buffer,
    latestScoreboard: async () => null,
  };
});
vi.mock("./data.ts", async (original) => ({
  ...(await original<typeof import("./data.ts")>()),
  loadCachedData: async () => null,
  loadGameData: async () => {
    throw new Error("offline");
  },
}));

const { Helper } = await import("./helper.svelte.ts");

const COMMUNITY = PRESETS.find((p) => p.id === "community")!.rules;
const MINUTE = 60_000;
/** A second match's icons: the same ones, as three died and one escaped. */
const NEXT = [ICONS[1]!, ICONS[2]!, ICONS[0]!, ICONS[1]!];

async function started() {
  const helper = new Helper();
  await helper.start();
  helper.setRules(COMMUNITY);
  helper.setRole("killer");
  helper.setWatch({ on: true });
  return helper;
}

let id = 0;
async function see(picture: Picture) {
  rust.picture = picture;
  const { width, height } = picture;
  rust.seen({ id: ++id, width, height, marked: [true, true, true, true] } satisfies SeenScoreboard);
  await vi.advanceTimersByTimeAsync(5);
}

/** The same picture with other scores, as another match has: its marks moved a little. */
function anotherMatch(picture: Picture): Picture {
  const data = new Uint8ClampedArray(picture.data);
  const { width, height } = picture;
  for (let y = 0; y < height; y++) {
    // The scores' columns, their two halves swapped.
    const [from, to] = [480, 512];
    for (let x = from; x < to; x++) {
      for (let c = 0; c < 4; c++) {
        const a = (y * width + x) * 4 + c;
        data[a] = picture.data[(((y + 7) % height) * width + (from + to - 1 - x)) * 4 + c]!;
      }
    }
  }
  return { width, height, data };
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 22, 20, 0) });
  rust.files = {};
  rust.locked = null;
  vi.stubGlobal(
    "ImageData",
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  );
  vi.stubGlobal("createImageBitmap", async () => ({ close() {} }));
  vi.stubGlobal("document", {
    createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => "" }),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a scoreboard with icons the helper doesn't know", () => {
  it("is entered from who escaped, and the next match is read by itself", async () => {
    const helper = await started();
    await see(board(FOUR));
    expect(helper.offer).toEqual({ kind: "unnamed", likely: false });
    expect(helper.impliedBy([0])).toMatchObject({ count: 3, label: "3 kills" });
    await helper.answerFates([0], false);
    expect(helper.summary).toMatchObject({ current: 1, wins: 1 });
    expect(helper.offer).toBeNull();
    // One sample of each icon, though two rows shared one.
    const saved = JSON.parse(rust.files["fates.json"]!) as { samples: { fate: string }[] };
    expect(saved.samples.map((s) => s.fate)).toEqual(["escaped", "died", "died"]);

    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    await see(anotherMatch(board(NEXT)));
    expect(helper.offer).toMatchObject({ kind: "enter", label: "3 kills", likely: false });
  });

  it("only learns when the match was entered already", async () => {
    const helper = await started();
    helper.enter({ count: 3 });
    await vi.advanceTimersByTimeAsync(5000);
    await see(board(FOUR));
    expect(helper.offer).toEqual({ kind: "unnamed", likely: true });
    await helper.answerFates([0], true);
    expect(helper.summary.wins).toBe(1);
    expect(helper.offer).toMatchObject({ kind: "enter", label: "3 kills", likely: true });
  });

  it("learns nothing from the same icon ticked both ways, but still enters the count", async () => {
    const helper = await started();
    await see(board(FOUR));
    // Rows 1 and 2 share an icon.
    await helper.answerFates([1], false);
    expect(helper.summary.wins).toBe(1);
    expect(helper.fates.samples).toEqual([]);
    expect(helper.announcement).toContain("ask again");
  });

  it("puts right an icon learned wrong", async () => {
    const helper = await started();
    await see(board(FOUR));
    await helper.fates.learnEscapes([3]);
    expect(helper.fates.board!.rows.map((r) => r.read?.fate)).toEqual([
      "died",
      "died",
      "died",
      "escaped",
    ]);
    await helper.fates.learnEscapes([0]);
    expect(helper.fates.board!.rows.map((r) => r.read?.fate)).toEqual([
      "escaped",
      "died",
      "died",
      "died",
    ]);
    // Named exactly later, it's that fate from then on.
    await helper.fates.name(1, "sacrificed");
    expect(helper.fates.board!.rows[2]!.read?.fate).toBe("sacrificed");
  });

  it("asks for win rules first, then who escaped", async () => {
    const helper = new Helper();
    await helper.start();
    helper.setRole("killer");
    helper.setWatch({ on: true });
    await see(board(FOUR));
    expect(helper.offer).toEqual({ kind: "rules" });
    helper.setRules(COMMUNITY);
    expect(helper.offer).toEqual({ kind: "unnamed", likely: false });
  });
});

describe("matches past the streak log's limit", () => {
  const saved = (name: string) => rust.files[name] ?? null;
  /** A saved streak of `count` wins, a minute apart. */
  function wins(count: number) {
    let state = setRules(initialState(), COMMUNITY, 0);
    for (let i = 1; i <= count; i++) state = record(state, { side: "killer", kills: 4 }, i)!;
    return state;
  }

  it("are saved on their own, and still counted after a restart", async () => {
    rust.files["streak.json"] = serializeState(wins(LOG_LIMIT));
    const helper = await started();
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(MINUTE);
      helper.enter({ count: 0 });
    }
    await vi.advanceTimersByTimeAsync(5);
    expect(helper.streak.log).toHaveLength(LOG_LIMIT);
    expect(helper.summary).toMatchObject({ wins: LOG_LIMIT, losses: 3 });
    expect(parseHistory(saved("history.json")).map((e) => e.at)).toEqual([1, 2, 3]);

    const again = await started();
    expect(again.older).toHaveLength(3);
    expect(again.summary).toMatchObject({ wins: LOG_LIMIT, losses: 3 });
  });

  it("are never saved over when they couldn't be read", async () => {
    rust.files["streak.json"] = serializeState(wins(LOG_LIMIT));
    rust.files["history.json"] = "locked";
    rust.locked = "history.json";
    const helper = new Helper();
    const starting = helper.start();
    await vi.advanceTimersByTimeAsync(5000);
    await starting;
    helper.setRole("killer");
    expect(helper.announcement).toContain("older matches couldn't be read");
    await vi.advanceTimersByTimeAsync(MINUTE);
    helper.enter({ count: 4 });
    await vi.advanceTimersByTimeAsync(5);
    // This session still counts it.
    expect(helper.summary.wins).toBe(LOG_LIMIT + 1);
    expect(saved("history.json")).toBe("locked");
  });
});

describe("going back to a daily copy", () => {
  it("puts that streak back, and can be undone", async () => {
    const helper = await started();
    const copy = helper.streak;
    helper.enter({ count: 4 });
    helper.restoreStreak(copy, "2026-12-22");
    expect(helper.summary.current).toBe(0);
    expect(helper.announcement).toMatch(/^The streak from the start of .+ is back\. Streak 0\.$/);
    helper.undoFix();
    expect(helper.summary.current).toBe(1);
    expect(helper.fixedFrom).toBeNull();
  });
});

describe("the watcher's status", () => {
  it("is asked for at the start and followed, and a refusal is said", async () => {
    const helper = await started();
    await vi.advanceTimersByTimeAsync(5);
    expect(helper.watchStatus).toEqual({ state: "waiting" });
    rust.watch({ state: "watching" } satisfies WatchStatus);
    expect(helper.watchStatus.state).toBe("watching");
    rust.watch({ state: "refused", why: "No picture." } satisfies WatchStatus);
    expect(helper.announcement).toContain("enter results yourself. No picture.");
  });
});
