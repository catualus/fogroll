/**
 * The helper itself, with the Rust side stood in for: scoreboards drawn by the scoreboard
 * package's tests are "seen" by the watcher, and what's saved lands in `rust.files`. The game
 * data is the engine tests' made-up one, or none at all, as when offline.
 */
import { createIndex, DEFAULT_PREFS, serializePrefs } from "@fogroll/engine";
import {
  brief,
  deriveKeys,
  open,
  seal,
  type ActionMessage,
  type RemoteAction,
  type StateMessage,
} from "@fogroll/remote";
import { KEEP } from "@fogroll/scoreboard";
import {
  characterOf,
  initialState,
  LOG_LIMIT,
  PRESETS,
  record,
  serializeState,
  setRules,
  type Mode,
  type Rules,
} from "@fogroll/streak";
import { parseHistory } from "@fogroll/streak/history";
import { stats } from "@fogroll/streak/stats";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { alike, board, FOUR, ICONS, part } from "../../../../packages/scoreboard/test/boards.ts";
import type { EarlyPress, HotkeyAction, SeenScoreboard, WatchStatus } from "./bridge.ts";
import type { Answers } from "./fate-samples.ts";
import { DATA, GERMAN, WITH_GERMAN } from "./test-data.ts";

type Picture = ReturnType<typeof board>;

const rust = vi.hoisted(() => ({
  files: {} as Record<string, string | null>,
  /** A file that can't be read, though it's there. */
  locked: null as string | null,
  /** One that can't be saved, and how often that was tried. */
  unsaved: null as string | null,
  refused: 0,
  picture: null as { data: ArrayLike<number> } | null,
  /** The hotkeys pressed while the helper starts. */
  early: [] as unknown[],
  /** The saved game data; null when offline with none saved. */
  data: null as unknown,
  /** None saved yet, as at the very first start: it comes from the site. */
  first: false,
  /** The language the game is played in. */
  language: null as string | null,
  /** The helper's own version. */
  version: "0.3.1",
  /** Whether this helper can sign in to Twitch, and who is. */
  twitch: { available: false, login: null as string | null },
  /** The keys as the helper starts, and what's called when another program takes or leaves some. */
  hotkeys: [] as unknown[],
  hotkeysNow: (_: unknown) => {},
  game: (_: unknown) => {},
  hotkey: (_: string) => {},
  seen: (_: unknown) => {},
  watch: (_: unknown) => {},
}));

vi.mock("./bridge.ts", () => {
  const nothing = async () => {};
  return {
    loadText: async (name: string) => {
      if (name === rust.locked) throw new Error("in use");
      return rust.files[name] ?? null;
    },
    loadBackup: async () => null,
    streakCopies: async () => [],
    setAside: nothing,
    saveText: async (name: string, text: string) => {
      if (name === rust.unsaved) {
        rust.refused++;
        throw new Error("no space left");
      }
      rust.files[name] = text;
    },
    gameStatus: async () => ({
      running: false,
      store: null,
      fullscreenMode: null,
      language: rust.language,
      inFront: false,
    }),
    helperVersion: async () => rust.version,
    pauseHotkeys: nothing,
    resumeHotkeys: async () => rust.hotkeys,
    onHotkeys: async (handler: (hotkeys: unknown) => void) => {
      rust.hotkeysNow = handler;
      return () => {};
    },
    onGame: async (handler: (status: unknown) => void) => {
      rust.game = handler;
      return () => {};
    },
    onHotkey: async (handler: (action: string) => void) => {
      rust.hotkey = handler;
      return () => {};
    },
    earlyPresses: async () => rust.early.splice(0),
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
    twitchStatus: async () => rust.twitch,
    twitchCheck: async () => rust.twitch,
    twitchListen: nothing,
  };
});
vi.mock("./data.ts", async (original) => ({
  ...(await original<typeof import("./data.ts")>()),
  loadCachedData: async () => (rust.first ? null : rust.data),
  loadGameData: async () => {
    if (!rust.data) throw new Error("offline");
    return rust.data;
  },
}));
vi.mock("../../CHANGELOG.md?raw", () => ({
  default: `
## Next

- Not out yet.

## 0.3.1

- Fourth.

## 0.3.0

- Third.
- Second.

## 0.2.10

- First.
`,
}));

const { Helper } = await import("./helper.svelte.ts");

const COMMUNITY = PRESETS.find((p) => p.id === "community")!.rules;
/** "You escape, or two of the team do." */
const EITHER: Rules = {
  ...COMMUNITY,
  survivor: { need: "either", minEscapes: 2, hatchCounts: true },
};
const MINUTE = 60_000;
/** What the player says of all four icons: these rows escaped, and the others died. */
const out = (...escaped: number[]): Answers =>
  new Map([0, 1, 2, 3].map((row) => [row, escaped.includes(row) ? "escaped" : "died"]));
/** A second match: the same icons, as three died and one escaped, and other scores. */
const NEXT = board([ICONS[1]!, ICONS[2]!, ICONS[0]!, ICONS[1]!], { scores: alike(5, "110") });

async function started() {
  const helper = new Helper();
  await helper.start();
  helper.setRules(COMMUNITY);
  helper.setRole("killer");
  helper.scoreboard.setWatch({ on: true });
  return helper;
}

/** Lets a match's worth of time go by, so the next result isn't a second press. */
const nextMatch = () => vi.advanceTimersByTimeAsync(10 * MINUTE);
const press = (action: HotkeyAction) => rust.hotkey(action);

let id = 0;
/** The watcher sees `picture`, and hands over the left of it. */
async function see(picture: Picture) {
  const { width: across, height } = picture;
  const width = Math.round(height * KEEP);
  rust.picture = part(picture, 0, width);
  const marked: SeenScoreboard["marked"] = [true, true, true, true];
  rust.seen({ id: ++id, width, height, across, marked } satisfies SeenScoreboard);
  await vi.advanceTimersByTimeAsync(5);
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 22, 20, 0) });
  rust.files = {};
  rust.locked = null;
  rust.unsaved = null;
  rust.refused = 0;
  rust.early = [];
  rust.data = null;
  rust.first = false;
  rust.language = "en";
  rust.version = "0.3.1";
  rust.twitch = { available: false, login: null };
  rust.hotkeys = [];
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
  vi.stubGlobal("document", {
    createElement: () => ({
      getContext: () => ({ drawImage() {}, putImageData() {} }),
      toDataURL: () => "",
    }),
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
    expect(helper.scoreboard.offer).toEqual({ kind: "unnamed", likely: false });
    expect(helper.scoreboard.impliedBy(out(0))).toMatchObject({
      details: { kills: 3 },
      label: "3 kills",
    });
    await helper.scoreboard.answer(out(0), false);
    expect(helper.summary).toMatchObject({ current: 1, wins: 1 });
    expect(helper.scoreboard.offer).toBeNull();
    // One sample of each icon, though two rows shared one.
    const saved = JSON.parse(rust.files["fates.json"]!) as { samples: { fate: string }[] };
    expect(saved.samples.map((s) => s.fate)).toEqual(["escaped", "died", "died"]);

    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    const key = { action: "count-3", keys: "control+alt+Digit3", typing: false } as const;
    helper.hotkeys = [{ ...key, registered: true }];
    await see(NEXT);
    expect(helper.scoreboard.offer).toMatchObject({
      kind: "enter",
      label: "3 kills",
      likely: false,
    });
    // The key the overlay names does enter it.
    expect(helper.overlay.notice?.text).toBe("Scoreboard: 3 kills? Ctrl+Alt+3 enters it");
    press("count-3");
    expect(helper.summary).toMatchObject({ current: 2, wins: 2 });
    expect(helper.scoreboard.offer).toBeNull();
  });

  it("names no hotkey on the overlay that another program holds", async () => {
    const helper = await started();
    await see(board(FOUR));
    await helper.scoreboard.answer(out(0), false);
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    const key = { action: "count-3", keys: "control+alt+Digit3", typing: false } as const;
    helper.hotkeys = [{ ...key, registered: false }];
    await see(NEXT);
    expect(helper.overlay.notice?.text).toBe("Scoreboard: 3 kills? Enter it in the helper");
  });

  it("only learns when the match was entered already", async () => {
    const helper = await started();
    helper.results.enter({ count: 3 });
    await vi.advanceTimersByTimeAsync(5000);
    await see(board(FOUR));
    expect(helper.scoreboard.offer).toEqual({ kind: "unnamed", likely: true });
    await helper.scoreboard.answer(out(0), true);
    expect(helper.summary.wins).toBe(1);
    expect(helper.scoreboard.offer).toMatchObject({
      kind: "enter",
      label: "3 kills",
      likely: true,
    });
  });

  it("learns nothing from the same icon said to mean two things, but still enters the count", async () => {
    const helper = await started();
    await see(board(FOUR));
    // Rows 1 and 2 share an icon.
    await helper.scoreboard.answer(out(1), false);
    expect(helper.summary.wins).toBe(1);
    expect(helper.scoreboard.fates.samples).toEqual([]);
    expect(helper.announcement).toContain("ask again");
  });

  it("puts right an icon learned wrong", async () => {
    const helper = await started();
    await see(board(FOUR));
    const { fates } = helper.scoreboard;
    await fates.learn(fates.board!, out(3));
    expect(helper.scoreboard.fates.board!.rows.map((r) => r.read?.fate)).toEqual([
      "died",
      "died",
      "died",
      "escaped",
    ]);
    await fates.learn(fates.board!, out(0));
    expect(helper.scoreboard.fates.board!.rows.map((r) => r.read?.fate)).toEqual([
      "escaped",
      "died",
      "died",
      "died",
    ]);
    // Named exactly later, it's that fate from then on.
    await helper.scoreboard.fates.name(1, "sacrificed");
    expect(helper.scoreboard.fates.board!.rows[2]!.read?.fate).toBe("sacrificed");
  });

  it("asks for win rules first, then who escaped", async () => {
    const helper = new Helper();
    await helper.start();
    helper.setRole("killer");
    helper.scoreboard.setWatch({ on: true });
    await see(board(FOUR));
    expect(helper.scoreboard.offer).toEqual({ kind: "rules" });
    helper.setRules(COMMUNITY);
    expect(helper.scoreboard.offer).toEqual({ kind: "unnamed", likely: false });
  });

  it("takes nothing for granted: there's no result until each icon it needs is spoken for", async () => {
    const helper = await started();
    await see(board(FOUR));
    const { scoreboard } = helper;
    expect(scoreboard.impliedBy(new Map())).toBeNull();
    // Rows 1 and 2 share an icon, so one answer is for both.
    const some: Answers = new Map([
      [0, "escaped"],
      [1, "died"],
    ]);
    expect(scoreboard.suppose(some).map((r) => r.read?.fate)).toEqual([
      "escaped",
      "died",
      "died",
      undefined,
    ]);
    expect(scoreboard.impliedBy(some)).toBeNull();
    // The last one left the match, which is no kill, now or the next time.
    await scoreboard.answer(new Map([...some, [3, "disconnected"]]), false);
    expect(helper.recent[0]!.details).toMatchObject({ kills: 2 });
    await nextMatch();
    await see(board([ICONS[1]!, ICONS[2]!, ICONS[1]!, ICONS[1]!], { scores: alike(5, "110") }));
    expect(scoreboard.offer).toMatchObject({ label: "3 kills", note: /1 disconnected/ });
  });
});

describe("more than one match's scoreboard", () => {
  const [RUN, SKULL] = [ICONS[0]!, ICONS[1]!];
  /** A match's scoreboard with `kills` killed, told apart by its scores. */
  const killed = (kills: number, score: string) =>
    board(
      [0, 1, 2, 3].map((row) => (row < kills ? SKULL : RUN)),
      { scores: alike(5, score) },
    );
  /** A helper that knows the icons, with a match of 3 kills seen and not entered. */
  async function missedOne() {
    const helper = await started();
    await see(killed(1, "000"));
    await helper.scoreboard.answer(out(1, 2, 3), false);
    helper.results.undo();
    helper.scoreboard.decline();
    await nextMatch();
    helper.roller.reroll();
    await see(killed(3, "110"));
    return helper;
  }
  const kinds = (helper: Awaited<ReturnType<typeof started>>) => ({
    offer:
      helper.scoreboard.offer &&
      "label" in helper.scoreboard.offer &&
      helper.scoreboard.offer.label,
    missed: helper.scoreboard.missed.map((m) => m.result?.label),
  });
  const logged = (helper: Awaited<ReturnType<typeof started>>) =>
    helper.streak.log.flatMap((e) => (e.kind === "match" ? [e.details.kills] : []));

  it("keeps a missed one on offer, and puts it before those entered since", async () => {
    const helper = await missedOne();
    expect(kinds(helper)).toEqual({ offer: "3 kills", missed: [] });
    await nextMatch();
    await see(killed(2, "011"));
    expect(kinds(helper)).toEqual({ offer: "2 kills", missed: ["3 kills"] });
    expect(helper.announcement).toMatch(/An earlier match isn't entered yet: see the Run page\.$/);
    helper.scoreboard.enter();
    expect(kinds(helper)).toEqual({ offer: null, missed: ["3 kills"] });
    expect(helper.summary).toMatchObject({ current: 0, losses: 1 });

    await vi.advanceTimersByTimeAsync(5000);
    const { loadout } = helper.streak;
    helper.scoreboard.enterMissed(helper.scoreboard.missed[0]!);
    expect(logged(helper)).toEqual([3, 2]);
    expect(helper.summary).toMatchObject({ current: 0, best: 1, wins: 1, losses: 1 });
    expect(helper.announcement).toMatch(/^Win recorded for the match from .+\. Streak 0\.$/);
    expect(helper.streak.loadout).toBe(loadout);
    expect(kinds(helper)).toEqual({ offer: null, missed: [] });

    // Undo takes back what was entered last, not what was played last.
    helper.results.undo();
    expect(logged(helper)).toEqual([2]);
    expect(helper.announcement).toMatch(/^Took back the win\./);
    expect(kinds(helper).missed).toEqual(["3 kills"]);
    helper.scoreboard.decline(helper.scoreboard.missed[0]!.match);
    expect(kinds(helper).missed).toEqual([]);
  });

  it("takes a result entered by hand for the match it fits", async () => {
    const helper = await missedOne();
    await nextMatch();
    await see(killed(4, "011"));
    press("count-3");
    expect(kinds(helper)).toEqual({ offer: "4 kills", missed: [] });
    await vi.advanceTimersByTimeAsync(5000);
    press("count-4");
    expect(kinds(helper)).toEqual({ offer: null, missed: [] });
    expect(logged(helper)).toEqual([3, 4]);
  });

  it("lists a missed one's result once its icons are learned from a later match", async () => {
    const helper = await started();
    await see(killed(3, "110"));
    await nextMatch();
    await see(killed(2, "011"));
    expect(kinds(helper)).toMatchObject({ missed: [undefined] });
    await helper.scoreboard.answer(out(2, 3), false);
    expect(kinds(helper)).toEqual({ offer: null, missed: ["3 kills"] });
  });

  it("isn't put off by an older saved picture being read", async () => {
    const helper = await missedOne();
    const old = killed(0, "011");
    const width = Math.round(old.height * KEEP);
    const size = { width, height: old.height, across: old.width };
    const pixels = Uint8Array.from(part(old, 0, width).data);
    helper.scoreboard.fates.readPixels("scoreboard-2026-12-21-200000.png", size, pixels);
    expect(kinds(helper)).toEqual({ offer: "3 kills", missed: [] });
  });

  it("keeps each match's hooks apart", async () => {
    const helper = await missedOne();
    for (let i = 0; i < 5; i++) press("hook");
    await nextMatch();
    // The first hook of the next match, with this one's result still to enter.
    press("hook");
    expect(helper.announcement).toBe("Hooks: 1. The last match keeps its 5.");
    press("hook");
    helper.scoreboard.enter();
    expect(helper.recent[0]!.details).toMatchObject({ kills: 3, hooks: 5 });
    expect(helper.results.hooks).toBe(2);
    // Taken back, they go back to their own match.
    helper.results.undo();
    expect(helper.results.hooks).toBe(2);
    helper.scoreboard.enter();
    expect(helper.recent[0]!.details.hooks).toBe(5);
    await nextMatch();
    await see(killed(2, "011"));
    helper.scoreboard.enter();
    expect(helper.recent[0]!.details).toMatchObject({ kills: 2, hooks: 2 });
    expect(helper.results.hooks).toBe(0);
  });

  it("counts hooks forgotten until a result was taken back", async () => {
    const helper = await missedOne();
    helper.scoreboard.enter();
    expect(helper.recent[0]!.details.hooks).toBeUndefined();
    helper.results.undo();
    press("hook");
    press("hook");
    await vi.advanceTimersByTimeAsync(5000);
    helper.scoreboard.enter();
    expect(helper.recent[0]!.details).toMatchObject({ kills: 3, hooks: 2 });
    expect(helper.results.hooks).toBe(0);
  });

  it("doesn't ask twice for a death entered while the others played on", async () => {
    const helper = await missedOne();
    helper.setRole("survivor");
    await nextMatch();
    press("loss");
    await vi.advanceTimersByTimeAsync(8 * MINUTE);
    await see(board([SKULL, RUN, RUN, RUN], { me: 0, scores: alike(5, "011") }));
    expect(helper.scoreboard.offer).toMatchObject({ label: "you died", likely: true });
    expect(helper.overlay.notice?.text).toBe("Scoreboard seen: looks already entered");
    // The next match, a short one, isn't taken for that: its own result was entered in time.
    helper.scoreboard.decline();
    await nextMatch();
    await see(board([SKULL, SKULL, RUN, RUN], { me: 0, scores: alike(5, "101") }));
    press("loss");
    await vi.advanceTimersByTimeAsync(6 * MINUTE);
    await see(board([RUN, SKULL, RUN, RUN], { me: 0, scores: alike(5, "001") }));
    expect(helper.scoreboard.offer).toMatchObject({ label: "you escaped", likely: false });
  });
});

describe("a result entered after the next loadout is rolled", () => {
  const [RUN, SKULL] = [ICONS[0]!, ICONS[1]!];
  const three = board([SKULL, SKULL, SKULL, RUN], { scores: alike(5, "110") });
  const on = (helper: InstanceType<typeof Helper>) => characterOf(helper.streak.loadout)!;
  const lastWith = (helper: InstanceType<typeof Helper>) => characterOf(helper.recent[0]!.loadout)!;

  /** In `mode`, a match of 3 kills seen, and another character rolled `minutes` later. */
  async function rolledSince(mode: Mode, minutes = 1) {
    rust.data = DATA;
    const helper = await started();
    await see(board([SKULL, RUN, RUN, RUN], { scores: alike(5, "000") }));
    await helper.scoreboard.answer(out(1, 2, 3), true);
    helper.scoreboard.decline();
    await nextMatch();
    helper.setMode(mode);
    const played = on(helper);
    await see(three);
    await vi.advanceTimersByTimeAsync(minutes * MINUTE);
    while (on(helper) === played) press("reroll");
    return { helper, played, next: helper.streak.loadout };
  }

  it("goes with the character it was played with, by hotkey as by button", async () => {
    for (const minutes of [1, 20]) {
      const { helper, played, next } = await rolledSince("classic", minutes);
      press("count-3");
      expect(lastWith(helper)).toBe(played);
      expect(helper.streak.loadout).toBe(next);
    }
  });

  it("goes with the one on show when it may be for the match being played", async () => {
    const { helper, next } = await rolledSince("classic", 20);
    press("count-4");
    expect(helper.recent[0]!.loadout).toBe(next);
  });

  it("goes with it when it's void, too", async () => {
    const { helper, played } = await rolledSince("classic");
    press("void");
    expect(lastWith(helper)).toBe(played);
  });

  it("beats the killer it was played with in Ironman, and keeps the next one", async () => {
    const { helper, played, next } = await rolledSince("ironman");
    press("count-3");
    expect(helper.summary.beaten).toEqual([played]);
    expect(helper.streak.loadout).toBe(next);
  });

  it("rolls no other in Randomizer, and taking it back leaves that one", async () => {
    const { helper, played, next } = await rolledSince("randomizer");
    helper.scoreboard.enter();
    expect(lastWith(helper)).toBe(played);
    expect(helper.announcement).toBe("Win recorded. Streak 1.");
    expect(helper.streak.loadout).toBe(next);
    press("undo");
    expect(helper.streak.loadout).toBe(next);
    await nextMatch();
    // One entered with its own loadout still on show rolls the next, and brings it back.
    helper.scoreboard.decline();
    press("count-4");
    expect(helper.streak.loadout).not.toBe(next);
    press("undo");
    expect(helper.streak.loadout).toBe(next);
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
      helper.results.enter({ count: 0 });
    }
    await vi.advanceTimersByTimeAsync(5);
    expect(helper.streak.log).toHaveLength(LOG_LIMIT);
    expect(helper.summary).toMatchObject({ wins: LOG_LIMIT, losses: 3 });
    expect(parseHistory(saved("history.json")).map((e) => e.at)).toEqual([1, 2, 3]);

    const again = await started();
    expect(again.file.older).toHaveLength(3);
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
    helper.results.enter({ count: 4 });
    await vi.advanceTimersByTimeAsync(5);
    // This session still counts it.
    expect(helper.summary.wins).toBe(LOG_LIMIT + 1);
    expect(saved("history.json")).toBe("locked");
  });
});

describe("settings that can't be saved", () => {
  it("are said, and all saved with the next change that can be", async () => {
    const helper = await started();
    rust.unsaved = "settings.json";
    helper.setNoRepeats(true);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(helper.announcement).toMatch(
      /^Couldn't save your latest settings \(Error: no space left\)\. They work until you close/,
    );
    expect(helper.prefs.noRepeats).toBe(true);

    rust.unsaved = null;
    helper.overlay.update({ enabled: false });
    await vi.advanceTimersByTimeAsync(0);
    const next = new Helper();
    await next.start();
    expect(next.prefs.noRepeats).toBe(true);
    expect(next.overlay.settings.enabled).toBe(false);
  });
});

const SYNC_CODE = "K7Q2-M9XD-4PH1-R8WT-2CV0";
/**
 * A PC that syncs, before its helper starts, and a relay that takes everything it's sent, but
 * never has a copy. Returns how often that was looked at, and sent something.
 */
function syncs() {
  const relay = { looks: 0, sent: 0 };
  vi.stubGlobal("fetch", async (_url: string, { method = "GET" }: RequestInit = {}) => {
    if (method !== "GET") return Response.json({ rev: ++relay.sent });
    relay.looks++;
    return new Response(null, { status: 404 });
  });
  rust.files["sync.json"] = JSON.stringify({ code: SYNC_CODE, rev: 0, base: {} });
  return relay;
}
/**
 * Lets time go by until `check` passes. Copies are sealed in real time and tries wait in the
 * test's, so neither alone gets there.
 */
async function until(check: () => void) {
  for (let i = 0; i < 3000; i++) {
    try {
      return check();
    } catch {
      await vi.advanceTimersByTimeAsync(100);
    }
  }
  check();
}
const syncedWith = (helper: InstanceType<typeof Helper>, code: string) =>
  until(() => {
    expect(helper.sync.status.state).toBe("synced");
    expect(helper.sync.code).toBe(code);
    expect(rust.files["sync.json"]).toContain(code);
  });

describe("syncing, with another program at its file as the helper starts,", () => {
  it("goes on with the same code when that can't be read at once", async () => {
    syncs();
    rust.locked = "sync.json";
    const helper = new Helper();
    await helper.start();
    await vi.advanceTimersByTimeAsync(600);
    expect(helper.sync.status.state).toBe("off");
    rust.locked = null;
    await syncedWith(helper, SYNC_CODE);
  });

  it("says so when it can't be read for longer, and goes on once it can", async () => {
    syncs();
    rust.locked = "sync.json";
    const helper = new Helper();
    await helper.start();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(helper.sync.status).toMatchObject({
      state: "failed",
      message:
        "Couldn't read the sync code saved on this PC (Error: in use). The helper keeps trying.",
    });
    expect(helper.sync.code).toBeNull();
    // A match entered meanwhile doesn't end the trying.
    helper.results.enter({ outcome: "win" });
    await vi.advanceTimersByTimeAsync(MINUTE);
    rust.locked = null;
    await syncedWith(helper, SYNC_CODE);
  });

  it("goes on with the same code when asked to start syncing before it could be read", async () => {
    syncs();
    rust.locked = "sync.json";
    const helper = new Helper();
    await helper.start();
    await vi.advanceTimersByTimeAsync(3000);
    // It could be saved over by now, but not read yet.
    const before = rust.files["sync.json"];
    let why = "";
    helper.sync.create().catch((error: unknown) => (why = String(error)));
    await until(() => expect(why).toContain("There may be a code here already"));
    expect(rust.files["sync.json"]).toBe(before);
    rust.locked = null;
    expect(await helper.sync.create()).toBe(SYNC_CODE);
    await syncedWith(helper, SYNC_CODE);
  });

  it("goes on with it when it can't be saved, and looks regularly", async () => {
    const relay = syncs();
    const before = rust.files["sync.json"];
    rust.unsaved = "sync.json";
    const helper = new Helper();
    await helper.start();
    helper.results.enter({ outcome: "win" });
    await until(() => expect(relay.sent).toBeGreaterThan(0));
    const { looks } = relay;
    await until(() => expect(relay.looks).toBeGreaterThan(looks + 2));
    await syncedWith(helper, SYNC_CODE);
    expect(rust.files["sync.json"]).toBe(before);

    rust.unsaved = null;
    await until(() => expect(rust.files["sync.json"]).not.toBe(before));
    await syncedWith(helper, SYNC_CODE);
    helper.stop();
  });
});

describe("a new sync code", () => {
  it("that can't be saved isn't used, and is made again when asked", async () => {
    const relay = syncs();
    delete rust.files["sync.json"];
    const helper = await started();
    rust.unsaved = "sync.json";
    let why = "";
    helper.sync.create().catch((error: unknown) => (why = String(error)));
    await until(() => expect(why).toContain("no space left"));
    helper.results.enter({ count: 3 });
    for (let i = 0; i < 50; i++) await vi.advanceTimersByTimeAsync(1000);
    expect(helper.sync.code).toBeNull();
    expect(helper.sync.status.state).toBe("off");
    expect(relay).toEqual({ looks: 0, sent: 0 });

    rust.unsaved = null;
    await syncedWith(helper, await helper.sync.create());
    expect(relay.sent).toBe(1);
  });

  it("is saved a moment later when it can't be at once", async () => {
    syncs();
    delete rust.files["sync.json"];
    const helper = await started();
    rust.unsaved = "sync.json";
    const made = helper.sync.create();
    await until(() => expect(rust.refused).toBe(2));
    rust.unsaved = null;
    await until(() => expect(helper.sync.code).not.toBeNull());
    await syncedWith(helper, await made);
  });
});

describe("that this PC stopped syncing", () => {
  async function syncing() {
    syncs();
    const helper = new Helper();
    await helper.start();
    await syncedWith(helper, SYNC_CODE);
    return helper;
  }

  it("is saved a moment later when it can't be at once, so a restart doesn't sync again", async () => {
    const helper = await syncing();
    rust.unsaved = "sync.json";
    const left = helper.sync.leave();
    await vi.advanceTimersByTimeAsync(100);
    rust.unsaved = null;
    await vi.advanceTimersByTimeAsync(MINUTE);
    await left;
    expect(rust.files["sync.json"]).toBe("");
  });

  it("isn't saved over a code taken up meanwhile", async () => {
    const helper = await syncing();
    rust.unsaved = "sync.json";
    const left = helper.sync.leave();
    await vi.advanceTimersByTimeAsync(100);
    rust.unsaved = null;
    const code = await helper.sync.create();
    await vi.advanceTimersByTimeAsync(5000);
    await left;
    expect(rust.files["sync.json"]).toContain(code);
  });

  it("is said not to be saved when it can't be at all, with the copy deleted too", async () => {
    const helper = await syncing();
    rust.unsaved = "sync.json";
    const unsaved = expect(helper.sync.forget()).rejects.toThrow("no space left");
    await vi.advanceTimersByTimeAsync(MINUTE);
    await unsaved;
    expect(helper.sync.code).toBeNull();
  });
});

describe("a streak lost to a damaged file", () => {
  it("comes back from the synced copy, also when the start that lost it was offline", async () => {
    let copy: { rev: number; data: string } | null = null;
    let online = true;
    vi.stubGlobal("fetch", async (_url: string, { method = "GET", body }: RequestInit = {}) => {
      if (!online) throw new TypeError("fetch failed");
      if (method === "GET") return copy ? Response.json(copy) : new Response(null, { status: 404 });
      copy = { rev: (copy?.rev ?? 0) + 1, data: String(body) };
      return Response.json({ rev: copy.rev });
    });
    const good = await started();
    good.results.enter({ outcome: "win" });
    await syncedWith(good, await good.sync.create());
    good.stop();

    rust.files["streak.json"] = '{"version":2,"mo';
    online = false;
    const damaged = new Helper();
    await damaged.start();
    await until(() => expect(damaged.sync.status).toMatchObject({ kind: "offline" }));
    expect(damaged.summary.wins).toBe(0);
    damaged.stop();

    // It was renamed aside.
    delete rust.files["streak.json"];
    online = true;
    const next = new Helper();
    await next.start();
    await until(() => expect(next.sync.status.state).toBe("synced"));
    expect(next.summary.wins).toBe(1);
    next.stop();
  });
});

describe("a start that can't read the streak", () => {
  it("stops, saves nothing over it, and still says which version this is", async () => {
    const saved = serializeState(setRules(initialState(), COMMUNITY, 0));
    rust.files["streak.json"] = saved;
    rust.locked = "streak.json";
    const helper = new Helper();
    const stopped = expect(helper.start()).rejects.toThrow("in use");
    await vi.advanceTimersByTimeAsync(5000);
    await stopped;
    helper.setRole("killer");
    await vi.advanceTimersByTimeAsync(5000);
    expect(helper.loaded).toBe(false);
    expect(rust.files).toEqual({ "streak.json": saved });
    expect(helper.version).toBe("0.3.1");
  });
});

describe("what an update brought", () => {
  /** A helper of `version` starts, over what the one before it saved. */
  async function start(version: string) {
    rust.version = version;
    const helper = new Helper();
    await helper.start();
    return helper;
  }
  /** Settings of someone who put the first-run guide away. */
  const known = (more = {}) => JSON.stringify({ version: 1, welcomed: true, ...more });

  it("is shown until it's put away, and then for good", async () => {
    rust.files["settings.json"] = known({ newsSeen: "0.3.0" });
    expect((await start("0.3.1")).news.changes).toEqual(["Fourth."]);
    // Not put away, so it's there again; and saving something else doesn't lose it.
    const helper = await start("0.3.1");
    helper.setNoRepeats(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(helper.news.changes).toEqual(["Fourth."]);
    helper.news.putAway();
    expect(helper.news.changes).toEqual([]);
    await vi.advanceTimersByTimeAsync(0);
    expect((await start("0.3.1")).news.changes).toEqual([]);
  });

  it("covers the versions skipped, and everything for a helper from before there was a list", async () => {
    rust.files["settings.json"] = known({ newsSeen: "0.2.10" });
    expect((await start("0.3.1")).news.changes).toEqual(["Fourth.", "Third.", "Second."]);
    rust.files["settings.json"] = known();
    expect((await start("0.3.0")).news.changes).toEqual(["Third.", "Second.", "First."]);
    // Results are enough to tell they aren't new, whatever became of the settings.
    const helper = await started();
    helper.results.enter({ count: 4 });
    await vi.advanceTimersByTimeAsync(0);
    delete rust.files["settings.json"];
    expect((await start("0.3.0")).news.changes).toEqual(["Third.", "Second.", "First."]);
  });

  it("isn't for someone new, who hears of the next one", async () => {
    expect((await start("0.3.0")).news.changes).toEqual([]);
    await vi.advanceTimersByTimeAsync(0);
    const helper = await start("0.3.1");
    expect(helper.welcomed).toBe(false);
    expect(helper.news.changes).toEqual(["Fourth."]);
  });

  it("isn't said again after going back to an older version", async () => {
    rust.files["settings.json"] = known({ newsSeen: "0.3.1" });
    expect((await start("0.3.0")).news.changes).toEqual([]);
    await vi.advanceTimersByTimeAsync(0);
    expect((await start("0.3.1")).news.changes).toEqual([]);
  });
});

describe("names in the language of the game", () => {
  /** The site, which answers with the German names once `ready`. */
  function site(ready: Promise<void> = Promise.resolve()) {
    vi.stubGlobal("fetch", async () => {
      await ready;
      return Response.json(GERMAN);
    });
  }
  const GERMAN_NAME = /^Fräulein Dr\. k\d$/;

  it("are what's rolled, said and sent to the overlay", async () => {
    rust.data = WITH_GERMAN;
    rust.language = "de";
    site();
    const helper = await started();
    press("reroll");
    const { character, perks } = helper.shown!;
    expect(character.name).toMatch(GERMAN_NAME);
    expect(perks[0]!.name).toMatch(/^K\. o\., Stufe /);
    expect(helper.announcement).toContain(character.name);
    expect(helper.view).toMatchObject({ lang: "de", character: { name: character.name } });
  });

  it("follow the game to another language, unless one is picked", async () => {
    rust.data = WITH_GERMAN;
    site();
    const helper = await started();
    press("reroll");
    expect(helper.view).toMatchObject({ lang: "en", character: { name: /^Character k\d$/ } });
    const { character } = helper.shown!;

    const game = { running: true, store: "steam", fullscreenMode: 1, inFront: true };
    rust.game({ ...game, language: "de" });
    await vi.waitFor(() => expect(helper.view.lang).toBe("de"));
    // The same loadout under another name, not a new one.
    expect(helper.shown!.character).toMatchObject({ id: character.id, name: GERMAN_NAME });

    helper.language.pick("en");
    rust.game({ ...game, language: "de" });
    await vi.advanceTimersByTimeAsync(0);
    expect(helper.view.lang).toBe("en");
    // Still picked at the next start.
    rust.language = "de";
    const next = new Helper();
    await next.start();
    expect(next.language.choice).toBe("en");
    expect(next.view).toMatchObject({ lang: "en", character: { name: character.name } });
  });

  it("don't hold up the very first loadout for long", async () => {
    rust.data = WITH_GERMAN;
    rust.first = true;
    rust.language = "de";
    let arrive!: () => void;
    site(new Promise((done) => (arrive = done)));
    const helper = new Helper();
    const starting = helper.start();
    await vi.advanceTimersByTimeAsync(2500);
    expect(helper.shown).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    await starting;
    const inEnglish = helper.shown!.character;
    expect(inEnglish.name).toMatch(/^Character /);
    arrive();
    await vi.waitFor(() => expect(helper.view.lang).toBe("de"));
    expect(helper.shown!.character).toMatchObject({ id: inEnglish.id, name: /^Fräulein Dr\. / });
  });

  it("give way to a perk's other name for a player without its character", async () => {
    const english = structuredClone(DATA.english);
    for (const perk of Object.values(english.perks)) {
      if (perk.ownerId !== null) perk.generalName = `General ${perk.id}`;
    }
    rust.data = { ...WITH_GERMAN, english, index: createIndex(english) };
    rust.language = "de";
    site();
    const helper = await started();
    press("reroll");
    const build = () => [helper.shown!.character.id, ...helper.shown!.perks.map((p) => p.id)];
    const rolled = build();
    const perks = () => Object.values(helper.data!.index.snapshot.perks);
    expect(perks().some((p) => p.name.startsWith("General "))).toBe(false);

    helper.setPrefs({ ...helper.prefs, owned: ["k0"], perkPool: "owned" });
    const general = perks().filter((p) => p.name.startsWith("General "));
    expect(general.length).toBeGreaterThan(0);
    expect(general.every((p) => p.ownerId === null && p.generalName === p.name)).toBe(true);
    expect(perks().filter((p) => p.ownerId !== null)).toHaveLength(3);
    // The same build, only called what this player's game calls it.
    expect(build()).toEqual(rolled);

    const before = helper.data;
    helper.setPrefs({ ...helper.prefs, banned: ["k1"] });
    expect(helper.data).toBe(before);
  });
});

describe("going back to a daily copy", () => {
  it("puts that streak back, and can be undone", async () => {
    const helper = await started();
    const copy = helper.streak;
    helper.results.enter({ count: 4 });
    helper.results.restore(copy, "2026-12-22");
    expect(helper.summary.current).toBe(0);
    expect(helper.announcement).toMatch(/^The streak from the start of .+ is back\. Streak 0\.$/);
    helper.results.undoFix();
    expect(helper.summary.current).toBe(1);
    expect(helper.results.fixed).toBeNull();
  });
});

describe("marking the last result", () => {
  it("goes by the side it was played on, whoever is rolled next", async () => {
    rust.data = DATA;
    const helper = await started();
    const mine = { need: "me", minEscapes: 1, hatchCounts: false } as const;
    const killer = { minKills: 3, hatch: "escape", noGates: true } as const;
    helper.setRules({ ...COMMUNITY, killer, survivor: mine });
    const offered = () => ({ hatch: helper.pad.hatch, gates: helper.pad.gates });
    // Before there's any, by the side on show.
    expect(offered()).toEqual({ hatch: false, gates: true });
    press("count-4");
    await nextMatch();
    helper.setRole("survivor");
    expect(helper.side).toBe("survivor");
    expect(offered()).toEqual({ hatch: false, gates: true });
    helper.results.toggleGates();
    expect(helper.recent[0]!.result).toBe("loss");
    press("win");
    await nextMatch();
    helper.setRole("killer");
    expect(offered()).toEqual({ hatch: true, gates: false });
    helper.results.toggleHatch();
    expect(helper.recent[0]!.result).toBe("loss");
  });
});

describe("a second result right after the first", () => {
  it("is counted once, and that's said", async () => {
    const helper = await started();
    press("win");
    expect(helper.announcement).toBe("Win recorded. Streak 1.");
    await vi.advanceTimersByTimeAsync(700);
    press("win");
    press("win");
    expect(helper.summary).toMatchObject({ current: 1, wins: 1 });
    expect(helper.announcement).toBe("Win recorded. Streak 1. Pressed twice, counted once.");
    // The overlay says it too.
    expect(helper.overlay.notice?.text).toBe(helper.announcement);
    await vi.advanceTimersByTimeAsync(800);
    press("win");
    expect(helper.summary).toMatchObject({ current: 2, wins: 2 });
  });

  it("isn't counted when it's another one, and says how to change the first", async () => {
    const helper = await started();
    press("win");
    press("loss");
    expect(helper.summary).toMatchObject({ wins: 1, losses: 0 });
    expect(helper.announcement).toMatch(/^Not counted.+undo it first\.$/);
    helper.results.voidMatch();
    expect(helper.summary.voids).toBe(0);
    expect(helper.announcement).toMatch(/^Not counted/);
    // Undone, the right one goes straight in.
    press("undo");
    press("loss");
    expect(helper.summary).toMatchObject({ wins: 0, losses: 1 });
  });
});

describe("hotkeys pressed while the helper starts", () => {
  const early = (...presses: [HotkeyAction, number][]) => {
    rust.early = presses.map(([action, ago]): EarlyPress => ({ action, ago }));
  };

  it("are counted once it has started, each at the time it was pressed", async () => {
    rust.files["streak.json"] = serializeState(setRules(initialState(), COMMUNITY, 0));
    early(["win", 4000], ["win", 3700], ["loss", 1000]);
    const helper = new Helper();
    await helper.start();
    const now = Date.now();
    expect(helper.streak.log.map((e) => [e.kind === "match" && e.result, e.at])).toEqual([
      ["win", now - 4000],
      ["loss", now - 1000],
    ]);
    // One pressed right after the start is still too soon after the last of those.
    press("loss");
    expect(helper.summary.losses).toBe(1);
    await vi.advanceTimersByTimeAsync(600);
    press("loss");
    expect(helper.summary.losses).toBe(2);
  });

  it("wait for the loadout, whose side says what a count means", async () => {
    rust.data = DATA;
    const ruled = setRules(initialState(), COMMUNITY, 0);
    rust.files["streak.json"] = serializeState({ ...ruled, loadout: "c=k1&p=kg0.kg1.kg2.kg3" });
    early(["count-3", 900]);
    const helper = new Helper();
    await helper.start();
    expect(helper.recent[0]).toMatchObject({
      result: "win",
      details: { side: "killer", kills: 3 },
    });
    expect(helper.overlay.notice?.text).toBe("Win recorded. Streak 1.");
  });

  it("say to choose a side when there's no telling which was played", async () => {
    rust.files["streak.json"] = serializeState(setRules(initialState(), COMMUNITY, 0));
    early(["count-3", 900]);
    const helper = new Helper();
    await helper.start();
    expect(helper.streak.log).toEqual([]);
    expect(helper.overlay.notice?.text).toMatch(/^Choose Survivor or Killer first/);
  });
});

describe("the Steam profile", () => {
  it("is looked at when the game opens and closes, and every few hours", async () => {
    const helper = await started();
    const looked = vi.spyOn(helper.steam, "refresh").mockReturnValue();
    const game = { running: true, store: "steam", fullscreenMode: 1, language: null };
    rust.game({ ...game, inFront: true });
    expect(looked.mock.calls).toEqual([[false]]);
    // Not when it only goes behind another window.
    rust.game({ ...game, inFront: false });
    expect(looked).toHaveBeenCalledOnce();
    rust.game({ ...game, running: false, inFront: false });
    expect(looked).toHaveBeenLastCalledWith(true);
    await vi.advanceTimersByTimeAsync(3 * 60 * MINUTE);
    expect(looked).toHaveBeenCalledTimes(3);
  });
});

describe("keys another program has", () => {
  const key = { action: "win", keys: "control+alt+KeyW", typing: false } as const;
  const [theirs, ours] = [[{ ...key, registered: false }], [{ ...key, registered: true }]];

  it("are the helper's once that's done with them, even while the helper starts", async () => {
    rust.hotkeys = theirs;
    rust.locked = "streak.json";
    const helper = new Helper();
    const starting = helper.start();
    await vi.advanceTimersByTimeAsync(100);
    expect(helper.hotkeys).toEqual(theirs);
    rust.hotkeysNow(ours);
    rust.locked = null;
    await vi.advanceTimersByTimeAsync(1000);
    await starting;
    // What the start had asked for is older.
    expect(helper.hotkeys).toEqual(ours);
    rust.hotkeysNow(theirs);
    expect(helper.hotkeys).toEqual(theirs);
  });
});

describe("what's said when a loadout is asked for", () => {
  it("is why there isn't one, without the game data", async () => {
    const helper = await started();
    press("reroll");
    expect(helper.announcement).toBe(
      "The game data isn't loaded yet, so there's nothing to roll from.",
    );
    expect(helper.overlay.notice?.text).toBe(helper.announcement);
  });

  it("is why there isn't one, when nothing can be rolled", async () => {
    rust.data = DATA;
    const helper = await started();
    helper.setPrefs({ ...helper.prefs, banned: ["k0", "k1", "k2"] });
    press("reroll");
    expect(helper.announcement).toMatch(/^No killer can be rolled\./);
  });

  it("is nothing when nobody asked and it can't be done, as when looking for new data", async () => {
    rust.data = DATA;
    const { killer, survivor } = DATA.index.characters;
    const banned = [...killer, ...survivor].map((c) => c.id);
    const prefs = serializePrefs({ ...DEFAULT_PREFS, banned });
    rust.files["settings.json"] = JSON.stringify({ version: 1, prefs });
    const helper = new Helper();
    await helper.start();
    expect(helper.shown).toBeNull();
    expect(helper.roller.problem).toMatch(/can be rolled\./);
    expect(helper.announcement).toBe("");
    await helper.reloadData();
    expect(helper.announcement).toBe("");
    // The other side has nobody either, and says so.
    helper.setRole("killer");
    helper.setRole("any");
    expect(helper.roller.problem).toMatch(/can be rolled\./);
    // Unbanned, here or on the website, someone is rolled at once.
    helper.roller.unban("k1");
    expect(helper.shown!.character.id).toBe("k1");
    expect(helper.roller.problem).toBeNull();
  });

  it("is what one part came to, when only that is rolled again", async () => {
    rust.data = DATA;
    const helper = await started();
    press("reroll");
    const perk = () => helper.shown!.perks[0]!.name;
    const before = perk();
    helper.roller.rerollSlot(0);
    expect(perk()).not.toBe(before);
    expect(helper.announcement).toBe(`Rolled ${perk()} instead of ${before}.`);

    const offering = () => helper.shown!.extras.find((e) => e.slot === "offering")!;
    const { id, name } = offering();
    helper.roller.dropFrom("offering", id!, name, "ban");
    expect(helper.announcement).toBe(`Rolled ${offering().name} instead of ${name}.`);
  });

  it("is that nothing else fits, when a part comes back the same", async () => {
    rust.data = DATA;
    const helper = await started();
    helper.setPrefs({ ...helper.prefs, banned: ["k1", "k2"] });
    press("reroll");
    helper.roller.rerollSlot("character");
    expect(helper.announcement).toBe(
      "Nothing else can be rolled there, so it's still Character k0.",
    );
  });

  it("is the result first, then the next loadout, when a result rolls one", async () => {
    rust.data = DATA;
    const helper = await started();
    helper.setMode("randomizer");
    press("count-1");
    expect(helper.announcement).toMatch(/^Loss recorded\. Streak 0\. New loadout: Character k\d/);
    // A phone leaves out the perks, which it shows anyway.
    expect(helper.announcement).toContain(helper.shown!.perks[0]!.name);
    expect(brief(helper.announcement)).toBe(
      `Loss recorded. Streak 0. New loadout: ${helper.shown!.character.name}.`,
    );
  });
});

describe("a survivor rule of you or the team", () => {
  it("counts you as dead in the escape rate when you enter how many escaped", async () => {
    const helper = await started();
    helper.setRules(EITHER);
    helper.setRole("survivor");
    for (const action of ["win", "count-2", "count-0", "count-4"] as const) {
      press(action);
      await nextMatch();
    }
    const results = helper.recent.map((m) => [m.result, m.details.escaped]).reverse();
    expect(results).toEqual([
      ["win", true],
      ["win", false],
      ["loss", false],
      ["win", true],
    ]);
    expect(stats(helper.streak).survivor.escaped).toBe(0.5);
  });

  it("doesn't say whether you escaped when a scoreboard doesn't", async () => {
    const helper = await started();
    helper.setRules(EITHER);
    helper.setRole("survivor");
    await see(board(FOUR, { me: null }));
    // Two escaped: enough of the team for a win, whichever survivor was you.
    await helper.scoreboard.answer(out(1, 2), false);
    expect(helper.recent[0]).toMatchObject({ result: "win", details: { escapes: 2 } });
    expect(helper.recent[0]!.details.escaped).toBeUndefined();
    // Nobody got out, or everybody did: that includes you.
    for (const [count, icon, scores] of [
      [0, ICONS[0]!, "110"],
      [4, ICONS[1]!, "011"],
    ] as const) {
      await nextMatch();
      await see(board([icon, icon, icon, icon], { me: null, scores: alike(5, scores) }));
      helper.scoreboard.enter();
      expect(helper.recent[0]!.details).toMatchObject({ escapes: count, escaped: count === 4 });
    }
  });
});

describe("a survivor's scoreboard", () => {
  it("has your own escape or death on offer, even while the others play on", async () => {
    const helper = await started();
    helper.setRole("survivor");
    await see(board(FOUR, { me: 1 }));
    expect(helper.scoreboard.offer).toEqual({ kind: "unnamed", likely: false });
    expect(helper.scoreboard.impliedBy(out(0))).toMatchObject({ entry: "your death" });
    expect(helper.scoreboard.impliedBy(out(1, 2))).toMatchObject({ entry: "your escape" });
    await helper.scoreboard.answer(out(1, 2), false);
    const details = { side: "survivor", escaped: true };
    expect(helper.recent[0]).toMatchObject({ result: "win", details });

    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    const key = { action: "loss", keys: "control+alt+KeyL", typing: false } as const;
    helper.hotkeys = [{ ...key, registered: true }];
    await see(board([null, null, ICONS[0]!, null], { me: 2, scores: alike(5, "110") }));
    expect(helper.scoreboard.offer).toMatchObject({ kind: "enter", label: "you died" });
    expect(helper.overlay.notice?.text).toBe("Scoreboard: you died? Ctrl+Alt+L enters it");
    helper.scoreboard.enter();
    expect(helper.scoreboard.offer).toBeNull();
    // The key for the same, a moment later, is a second press of it.
    press("loss");
    expect(helper.announcement).toMatch(/Pressed twice, counted once\.$/);
    expect(helper.summary).toMatchObject({ wins: 1, losses: 1 });
    expect(helper.recent[0]!.details).toEqual({ side: "survivor", escaped: false });
  });

  it("isn't taken for the killer's on show, and is offered once Survivor is chosen", async () => {
    rust.data = DATA;
    const helper = await started();
    expect(helper.shown!.character.role).toBe("killer");
    await see(board(FOUR, { me: 0 }));
    expect(helper.scoreboard.offer).toEqual({ kind: "side", played: "survivor", fixed: false });
    expect(helper.announcement).toContain("That was a survivor match. If it counts, choose");
    helper.setRole("survivor");
    expect(helper.scoreboard.offer).toEqual({ kind: "unnamed", likely: false });
    await helper.scoreboard.answer(out(0), false);
    // For no loadout: the one on show then was a killer's, and this one came after.
    expect(helper.recent[0]).toMatchObject({ result: "win", loadout: null });
    expect(helper.shown!.character.role).toBe("survivor");
  });
});

describe("a paired phone", () => {
  /** The relay, as the helper sees it: what it was sent, and the stream it listens to. */
  async function paired() {
    const sent: string[] = [];
    let stream!: { onopen(): void; onmessage(event: { data: string }): void };
    const heard = new Map<string, (event: { data: string }) => void>();
    vi.stubGlobal(
      "EventSource",
      class {
        onopen() {}
        onmessage() {}
        constructor() {
          stream = this;
        }
        addEventListener(type: string, handler: (event: { data: string }) => void) {
          heard.set(type, handler);
        }
        close() {}
      },
    );
    /** The network: while it's down nothing arrives; `held` keeps what's sent on its way. */
    const net = { down: false, tried: 0, held: null as Promise<void> | null };
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url.endsWith(".json")) return Response.json(GERMAN);
      net.tried++;
      if (net.down) throw new TypeError("Failed to fetch");
      sent.push(String(init.body));
      await net.held;
      return new Response(null, { status: 202 });
    });
    const helper = await started();
    await helper.phone.turnOn();
    const { key } = await deriveKeys(helper.phoneSettings.secret!);
    stream.onopen();
    setInterval(() => heard.get("ping")!({ data: "1" }), 25_000);
    const phones = (count: number) =>
      heard.get("peers")!({ data: JSON.stringify({ helper: true, phones: count }) });
    phones(1);
    /** What the phone is sent next. Sealing it is real work: a busy PC can need more than 1 s. */
    const next = async (count = sent.length) => {
      await vi.waitFor(() => expect(sent.length).toBeGreaterThan(count), { timeout: 30_000 });
      return (await open(key, "to-phones", sent.at(-1)!)) as StateMessage;
    };
    await next(0);
    const ask = async (id: string, action: RemoteAction, at = Date.now()) => {
      const before = sent.length;
      const message = { type: "action", id, action, at } satisfies ActionMessage;
      stream.onmessage({ data: await seal(key, "to-helper", message) });
      return next(before);
    };
    return { helper, ask, net, next, phones, sent };
  }

  it("is sent what got lost on its way, until it's there", async () => {
    const { helper, net, next, phones, sent } = await paired();
    phones(0);
    press("win");
    // It comes back just as the network is gone, and nothing changes any more.
    net.down = true;
    net.tried = 0;
    phones(1);
    await vi.waitFor(() => expect(net.tried).toBe(3), { timeout: 30_000 });
    net.down = false;
    expect((await next()).view.current).toBe(1);
    const count = sent.length;
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(sent).toHaveLength(count);
    helper.phone.close();
  });

  it("is told how things stand when its request is too old to be done", async () => {
    const { helper, ask } = await paired();
    // By the clock of a state from hours ago.
    const { view, clock, reply } = await ask("a", "win", Date.now() - 180 * MINUTE);
    expect(view.current).toBe(0);
    expect(reply).toBeNull();
    // With that it knows the time, and asks again.
    expect((await ask("a", "win", clock)).reply!.text).toBe("Win recorded. Streak 1.");
    helper.phone.close();
  });

  it("is sent one state at a time, so an older one never comes last", async () => {
    const { helper, net, next, sent } = await paired();
    let arrive!: () => void;
    net.held = new Promise((done) => (arrive = done));
    const count = sent.length;
    // The window sends each change (Main.svelte).
    const win = async () => {
      helper.results.enter({ outcome: "win" });
      helper.phone.update();
      await vi.advanceTimersByTimeAsync(2000);
    };
    void win();
    expect((await next(count)).view.current).toBe(1);
    await vi.advanceTimersByTimeAsync(2000);
    await win();
    await win();
    expect(sent).toHaveLength(count + 1);
    net.held = null;
    arrive();
    expect((await next(count + 1)).view.current).toBe(3);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toHaveLength(count + 2);
    helper.phone.close();
  });

  it("is answered again when it asks again, and its request is done once", async () => {
    const { helper, ask } = await paired();
    const first = await ask("a", "win");
    expect(first.reply).toEqual({ id: "a", text: "Win recorded. Streak 1." });
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    // Its answer got lost, so it asks once more: the same answer, and no second win.
    const again = await ask("a", "win");
    expect(again.reply).toEqual(first.reply);
    expect(helper.summary.wins).toBe(1);
    expect((await ask("b", "win")).reply!.text).toBe("Win recorded. Streak 2.");
    // Without anything to roll from, that's said, not "Done.".
    expect((await ask("c", "reroll")).reply!.text).toMatch(/^The game data isn't loaded yet/);
    helper.phone.close();
  });

  it("is told of a new loadout without its perks, whatever language the names are in", async () => {
    rust.data = WITH_GERMAN;
    rust.language = "de";
    const { helper, ask } = await paired();
    const { view, reply } = await ask("a", "reroll");
    const { name } = helper.shown!.character;
    expect(view).toMatchObject({ lang: "de", character: { name } });
    // The full stops and commas in these names don't end it early.
    expect(name).toBe(GERMAN.names.characters[helper.shown!.character.id]);
    expect(reply!.text).toBe(`New loadout: ${name}.`);
    helper.phone.close();
  });

  it("reads how a chat vote goes in the state, not in an answer that would soon be old", async () => {
    // Twitch doesn't answer.
    vi.stubGlobal(
      "WebSocket",
      class {
        close() {}
      },
    );
    rust.data = DATA;
    rust.twitch = { available: true, login: "someone" };
    const { helper, ask } = await paired();
    const { pad, reply } = await ask("a", "vote");
    expect(reply).toEqual({ id: "a", text: "" });
    expect(pad.vote).toEqual({ on: true, said: "Connecting to your Twitch chat…" });
    helper.vote.callOff();
    helper.twitch.login = null;
    expect((await ask("b", "vote")).pad.vote!.said).toMatch(/^Sign in to Twitch/);
    // A helper that can't sign in has nothing of votes in its state.
    helper.vote.drop();
    helper.twitch.available = false;
    const none = await ask("c", "vote");
    expect(none.pad).not.toHaveProperty("vote");
    expect(none.reply!.text).toBe("Done.");
    helper.phone.close();
  });

  it("is sent what it shows, not the overlay's notice or look", async () => {
    const { helper, ask } = await paired();
    press("win");
    expect(helper.view.notice).not.toBeNull();
    const { view } = await ask("a", "hook");
    expect(Object.keys(view).sort()).toEqual([
      "best",
      "challenge",
      "character",
      "current",
      "hooks",
      "ironman",
      "lang",
      "last",
      "lives",
      "mode",
      "perks",
      "recent",
      "rule",
    ]);
    helper.phone.close();
  });
});

describe("Ironman", () => {
  async function ironman() {
    rust.data = DATA;
    const helper = await started();
    helper.setMode("ironman");
    return helper;
  }
  const playing = (helper: InstanceType<typeof Helper>) => helper.shown!.character.id;

  it("says it's complete, and how to start again", async () => {
    const helper = await ironman();
    const met = new Set<string>();
    for (let i = 0; i < 3; i++) {
      met.add(playing(helper));
      press("count-4");
      await nextMatch();
    }
    expect([...met].sort()).toEqual(["k0", "k1", "k2"]);
    expect(helper.ironman).toEqual({ beaten: 3, total: 3, complete: true });
    expect(helper.announcement).toBe(
      "Win recorded. Streak 3. Ironman complete: you won with every killer.",
    );
    press("reroll");
    expect(helper.announcement).toBe(
      "Ironman is complete: you won with every killer. End the streak to start again.",
    );
    helper.results.endStreak();
    expect(helper.announcement).toMatch(/^Streak ended\. New loadout: Character k\d/);
    expect(helper.ironman!.beaten).toBe(0);
  });

  it("leaves out the killers you banned, and ones skipped for now while there are others", async () => {
    rust.data = DATA;
    const helper = await started();
    helper.setPrefs({ ...helper.prefs, banned: ["k1"] });
    helper.setMode("ironman");
    expect(helper.ironman!.total).toBe(2);
    expect(helper.ironmanOf).toBe("every killer you haven't banned");
    for (let i = 0; i < 20; i++) {
      press("reroll");
      expect(["k0", "k2"]).toContain(playing(helper));
    }
    helper.setPrefs({ ...helper.prefs, banned: [], owned: ["k0", "k1"] });
    expect(helper.ironmanOf).toBe("every killer you own");
    helper.setPrefs({ ...helper.prefs, banned: ["k1"] });
    expect(helper.ironmanOf).toBe("every killer you own and haven't banned");
    helper.setPrefs({ ...helper.prefs, banned: [], owned: null });
    helper.roller.avoided = new Set(["k2"]);
    for (let i = 0; i < 20; i++) {
      press("reroll");
      expect(["k0", "k1"]).toContain(playing(helper));
    }
  });

  it("moves on when the last match is put right to a win, and back when that's undone", async () => {
    const helper = await ironman();
    helper.setRules({ ...COMMUNITY, lives: 1 });
    press("count-4");
    await nextMatch();
    const second = playing(helper);
    press("count-0");
    // A life lost: the same killer again.
    expect(playing(helper)).toBe(second);
    helper.results.fix(helper.recent[0]!.at, "win");
    expect(playing(helper)).not.toBe(second);
    expect(helper.announcement).toMatch(
      /^That match now counts as a win\. Streak 2\. New loadout: Character k\d/,
    );
    helper.results.undoFix();
    expect(playing(helper)).toBe(second);
    expect(helper.recent[0]!.result).toBe("loss");
  });

  it("moves on when an older match put right was won with the killer on show", async () => {
    const helper = await ironman();
    helper.setRules({ ...COMMUNITY, lives: 3 });
    press("count-4");
    await nextMatch();
    // A loss with one killer, then a win with the next, then the first one comes round again.
    const first = playing(helper);
    press("count-0");
    const lost = helper.recent[0]!.at;
    await nextMatch();
    while (playing(helper) === first) press("reroll");
    press("count-4");
    await nextMatch();
    expect(playing(helper)).toBe(first);
    helper.results.fix(lost, "win");
    expect(helper.ironman!.complete).toBe(true);
    expect(helper.announcement).toContain("Ironman complete");
  });

  it("gives back the side and loadout chosen before it when it's undone", async () => {
    rust.data = DATA;
    const helper = await started();
    helper.setRole("survivor");
    const { loadout } = helper.streak;
    press("win");
    await nextMatch();
    helper.setMode("ironman");
    press("reroll");
    // Once more with nothing played since: one undo takes back all of it.
    helper.setMode("randomizer");
    helper.setMode("ironman");
    expect(helper.shown!.character.role).toBe("killer");
    press("undo");
    expect(helper.announcement).toBe("Took back the change of mode. Streak 1.");
    expect(helper.streak).toMatchObject({ mode: "classic", role: "survivor", loadout });
  });

  it("rolls another when undoing the end of a streak brings back one that beat this killer", async () => {
    const helper = await ironman();
    press("count-4");
    await nextMatch();
    const beaten = characterOf(helper.recent[0]!.loadout)!;
    helper.results.endStreak();
    while (playing(helper) !== beaten) press("reroll");
    press("undo");
    expect(helper.summary.current).toBe(1);
    expect(playing(helper)).not.toBe(beaten);
    expect(helper.announcement).toMatch(/^Took back ending the streak\. Streak 1\. New loadout/);
  });
});

describe("a chat vote", () => {
  /** Twitch, as the window hears it. */
  let twitch: { onmessage(event: { data: string }): void } | null;
  const hear = (type: string, payload: object) =>
    twitch!.onmessage({ data: JSON.stringify({ metadata: { message_type: type }, payload }) });
  const write = (voter: string, text: string) =>
    hear("notification", {
      event: {
        chatter_user_id: voter,
        broadcaster_user_id: "1",
        source_broadcaster_user_id: null,
        message: { text },
      },
    });

  /** A helper with a loadout and someone signed in, where the hotkey has just been pressed. */
  async function asked() {
    twitch = null;
    vi.stubGlobal(
      "WebSocket",
      class {
        onmessage() {}
        constructor() {
          twitch = this;
        }
        close() {
          twitch = null;
        }
      },
    );
    rust.data = DATA;
    const helper = await started();
    press("vote");
    return helper;
  }

  it("is started and ended by the hotkey, and its counts show on the card only", async () => {
    rust.twitch = { available: true, login: "someone" };
    rust.files["settings.json"] = JSON.stringify({ version: 1, vote: { seconds: 60 } });
    const helper = await asked();
    expect(helper.pad.vote).toEqual({ on: true, said: "Connecting to your Twitch chat…" });
    expect(helper.overlay.notice!.text).toBe("Connecting to your Twitch chat…");
    hear("session_welcome", { session: { id: "one", keepalive_timeout_seconds: 10 } });
    await vi.advanceTimersByTimeAsync(5);
    write("a", "2");
    write("b", "2");
    write("c", "1");
    await vi.advanceTimersByTimeAsync(500);
    expect(helper.card.vote).toMatchObject({ state: "open", counts: [1, 2, 0, 0, 0] });
    expect(helper.card.vote!.ends - Date.now()).toBeGreaterThan(59_000);
    expect(helper.view).not.toHaveProperty("vote");

    const before = helper.shown!;
    press("vote");
    const after = helper.shown!;
    expect(after.character.id).toBe(before.character.id);
    expect(after.perks[0]!.id).toBe(before.perks[0]!.id);
    expect(after.perks[1]!.id).not.toBe(before.perks[1]!.id);
    expect(helper.card.vote).toMatchObject({ state: "over", won: 1, out: before.perks[1]!.name });
    expect(helper.pad.vote).toEqual({ on: false, said: helper.announcement });
    expect(twitch).toBeNull();
  });

  it("goes on while the offering changes, and ends with one of the perks", async () => {
    rust.twitch = { available: true, login: "someone" };
    const helper = await asked();
    hear("session_welcome", { session: { id: "one", keepalive_timeout_seconds: 10 } });
    await vi.advanceTimersByTimeAsync(5);
    write("a", "2");
    await vi.advanceTimersByTimeAsync(500);
    const { loadout } = helper.streak;
    helper.roller.rerollSlot("offering");
    expect(helper.streak.loadout).not.toBe(loadout);
    expect(helper.card.vote).toMatchObject({ state: "open", counts: [0, 1, 0, 0, 0] });
    helper.roller.rerollSlot(0);
    expect(helper.card.vote).toBeNull();
    expect(twitch).toBeNull();
  });

  it("ends when a result brings the next loadout, whose perks nobody voted on", async () => {
    rust.twitch = { available: true, login: "someone" };
    const helper = await asked();
    helper.setMode("randomizer");
    hear("session_welcome", { session: { id: "one", keepalive_timeout_seconds: 10 } });
    await vi.advanceTimersByTimeAsync(5);
    expect(helper.card.vote).not.toBeNull();
    press("count-4");
    expect(helper.card.vote).toBeNull();
    expect(twitch).toBeNull();
    expect(helper.announcement).toMatch(/^Win recorded\. Streak 1\. New loadout/);
  });

  it("signs out at once when the streamer takes the access back on Twitch", async () => {
    rust.twitch = { available: true, login: "someone" };
    const helper = await asked();
    hear("session_welcome", { session: { id: "one", keepalive_timeout_seconds: 10 } });
    await vi.advanceTimersByTimeAsync(5);
    const { loadout } = helper.streak;
    // What Twitch answers from now on.
    rust.twitch = { available: true, login: null };
    hear("revocation", { subscription: { status: "authorization_revoked" } });
    expect(helper.card.vote).toBeNull();
    expect(helper.overlay.notice!.text).toMatch(/^Twitch stopped sending/);
    await vi.advanceTimersByTimeAsync(5);
    // Phones are told why, and then nothing of votes any more.
    expect(helper.pad.vote).toMatchObject({ on: false });
    expect(helper.pad.vote!.said).toMatch(/^Twitch stopped sending/);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(helper.pad).not.toHaveProperty("vote");
    expect(helper.announcement).toMatch(/^Twitch no longer lets Fogroll read/);
    expect(helper.streak.loadout).toBe(loadout);
  });

  it("isn't there at all in a helper that can't sign in", async () => {
    const helper = await asked();
    expect(twitch).toBeNull();
    expect(helper.overlay.notice).toBeNull();
    expect(helper.pad).not.toHaveProperty("vote");
  });
});

describe("the watcher's status", () => {
  it("is asked for at the start and followed, and a refusal is said", async () => {
    const helper = await started();
    await vi.advanceTimersByTimeAsync(5);
    expect(helper.scoreboard.status).toEqual({ state: "waiting" });
    rust.watch({ state: "watching" } satisfies WatchStatus);
    expect(helper.scoreboard.status.state).toBe("watching");
    rust.watch({ state: "refused", why: "No picture." } satisfies WatchStatus);
    expect(helper.announcement).toContain("enter results yourself. No picture.");
  });
});
