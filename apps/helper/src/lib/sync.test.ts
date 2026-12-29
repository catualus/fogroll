/**
 * Syncing by the helper itself, with the Rust side stood in for and a relay in memory that keeps to
 * the real one's rules (apps/relay): what neither side may lose when both change, a file is damaged
 * or the connection goes.
 */
import { createHash } from "node:crypto";
import { DEFAULT_PREFS, parsePrefs, serializePrefs, type RollPrefs } from "@fogroll/engine";
import { deriveSyncKeys, SyncSlot } from "@fogroll/remote";
import {
  initialState,
  parseState,
  record,
  serializeState,
  type StreakState,
} from "@fogroll/streak";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rust = vi.hoisted(() => ({
  files: {} as Record<string, string | null>,
  /** What each file held before its last save. */
  backups: {} as Record<string, string | null>,
  /** One that can't be saved. */
  unsaved: null as string | null,
  game: (_: unknown) => {},
}));
vi.mock("./bridge.ts", () => {
  const nothing = async () => {};
  const listen = async () => () => {};
  const game = { running: false, store: null, fullscreenMode: null, language: null };
  return {
    loadText: async (name: string) => rust.files[name] ?? null,
    loadBackup: async (name: string) => rust.backups[name] ?? null,
    streakCopies: async () => [],
    setAside: async (name: string) => void (rust.files[name] = null),
    saveText: async (name: string, text: string) => {
      if (name === rust.unsaved) throw new Error("no space left");
      if (rust.files[name]) rust.backups[name] = rust.files[name];
      rust.files[name] = text;
    },
    gameStatus: async () => ({ ...game, inFront: false }),
    helperVersion: async () => "0.3.1",
    pauseHotkeys: nothing,
    resumeHotkeys: async () => [],
    onHotkeys: listen,
    onGame: async (handler: (status: unknown) => void) => {
      rust.game = handler;
      return () => {};
    },
    onHotkey: listen,
    earlyPresses: async () => [],
    onScoreboard: listen,
    onWatch: listen,
    watchStatus: async () => ({ state: "waiting" }),
    placeOverlay: nothing,
    setOverlayVisible: nothing,
    setWatching: nothing,
    latestScoreboard: async () => null,
    twitchStatus: async () => ({ available: false, login: null }),
    twitchCheck: async () => ({ available: false, login: null }),
    twitchListen: nothing,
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
type Helper = InstanceType<typeof Helper>;

const CODE = "K7Q2-M9XD-4PH1-R8WT-2CV0";
const MINUTE = 60_000;

const relay = {
  copy: null as { rev: number; data: string } | null,
  offline: false,
  /** When the connection goes with the next save: before it arrives, or before its answer does. */
  lose: null as "before" | "after" | null,
};
function answer(url: string, { method = "GET", body }: RequestInit = {}): Response {
  const lost = () => new TypeError("Failed to fetch");
  if (relay.offline) throw lost();
  const { searchParams } = new URL(url);
  if (method === "GET") {
    if (!relay.copy) return Response.json({ rev: 0 }, { status: 404 });
    const print = createHash("sha256").update(relay.copy.data).digest("hex").slice(0, 32);
    if (searchParams.get("have") === print) return new Response(null, { status: 204 });
    return Response.json(relay.copy);
  }
  const { lose } = relay;
  relay.lose = null;
  if (lose === "before") throw lost();
  const rev = relay.copy?.rev ?? 0;
  if (Number(searchParams.get("rev")) !== rev) return Response.json({ rev }, { status: 409 });
  relay.copy = { rev: rev + 1, data: String(body) };
  if (lose === "after") throw lost();
  return Response.json({ rev: rev + 1 });
}

/** Another device in step with the copy, which saves `change` there, if anything. */
async function elsewhere(change: { streak?: StreakState; settings?: RollPrefs } = {}) {
  const slot = new SyncSlot("https://here.test/relay", await deriveSyncKeys(CODE));
  const met = await slot.get();
  const sections = { ...met?.doc.sections };
  const { streak, settings } = change;
  if (streak) sections.streak = { at: Date.now(), data: textOf(streak) };
  if (settings) sections.settings = { at: Date.now(), data: serializePrefs(settings) };
  if (streak || settings) await slot.put(met?.rev ?? 0, { version: 1, sections });
  return {
    streak: parseState(sections.streak?.data ?? null),
    prefs: parsePrefs(sections.settings?.data ?? null),
  };
}
const textOf = (state: StreakState) => serializeState(parseState(serializeState(state)));
const results = (state: StreakState) =>
  state.log.map((e) => (e.kind === "match" ? e.result[0]!.toUpperCase() : "-")).join("");

/** `state` after these results, ten minutes apart, the first at `from`. */
const play = (state: StreakState, outcomes: ("win" | "loss")[], from: number) =>
  outcomes.reduce(
    (s, judged, i) => record(s, { side: "killer", judged }, from + i * 10 * MINUTE)!,
    state,
  );

let running: Helper[];
/**
 * Lets time go by. Copies are sealed in real time while the timers are the test's, so these stand
 * still until a sync under way is through, however busy the PC is.
 */
async function pass(ms: number) {
  for (let gone = 0; gone < ms; gone += 500) {
    await vi.advanceTimersByTimeAsync(500);
    do await new Promise((done) => setImmediate(done));
    while (running.some((helper) => helper.sync.status.state === "syncing"));
  }
}
async function start(): Promise<Helper> {
  const helper = new Helper();
  running.push(helper);
  await helper.start();
  await pass(1000);
  expect(helper.sync.status.state).toBe("synced");
  return helper;
}
function quit() {
  for (const helper of running.splice(0)) helper.stop();
}
const saveSettings = (prefs: RollPrefs) =>
  (rust.files["settings.json"] = JSON.stringify({ version: 1, prefs: serializePrefs(prefs) }));

const MINE: RollPrefs = { ...DEFAULT_PREFS, owned: ["a", "b", "c"], banned: ["p1", "p2"] };
/** A PC with three wins and MINE, in step with the copy. */
async function synced(): Promise<Helper> {
  const yesterday = Date.now() - 24 * 60 * MINUTE;
  rust.files["streak.json"] = serializeState(
    play(initialState(), ["win", "win", "win"], yesterday),
  );
  saveSettings(MINE);
  rust.files["sync.json"] = JSON.stringify({ code: CODE, rev: 0, base: {} });
  return start();
}
/** Enters a win now, a match's length after what came before it. */
function win(helper: Helper) {
  vi.setSystemTime(Date.now() + 15 * MINUTE);
  helper.results.enter({ outcome: "win" });
}
const ban = (helper: Helper, id: string) =>
  helper.setPrefs({ ...helper.prefs, banned: [...helper.prefs.banned, id] });

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date(2026, 11, 22, 20, 0),
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"],
  });
  Object.assign(relay, { copy: null, offline: false, lose: null });
  Object.assign(rust, { files: {}, backups: {}, unsaved: null });
  running = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => answer(url, init));
});
afterEach(() => {
  quit();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("roll settings changed on both sides", () => {
  it("keep the bans made here and what the website changed", async () => {
    const helper = await synced();
    await elsewhere({ settings: { ...MINE, owned: ["a", "b", "c", "d"], banned: ["p2", "p3"] } });
    ban(helper, "here");
    await pass(5000);
    const both = { owned: ["a", "b", "c", "d"], banned: ["here", "p2", "p3"] };
    expect(helper.prefs).toMatchObject(both);
    expect((await elsewhere()).prefs).toMatchObject(both);
  });

  it("go out soon after a change here, also while the game runs", async () => {
    const helper = await synced();
    const game = { store: "steam", fullscreenMode: null, language: null };
    rust.game({ ...game, running: true, inFront: true });
    helper.setPrefs({ ...helper.prefs, banned: ["p1"] });
    helper.setNoRepeats(true);
    await pass(5000);
    expect((await elsewhere()).prefs).toMatchObject({ banned: ["p1"], noRepeats: true });
  });
});

describe("a file damaged since the last sync", () => {
  it("takes the synced streak over an older copy of this PC's", async () => {
    win(await synced());
    await pass(5000);
    quit();
    rust.files["streak.json"] = rust.files["streak.json"]!.slice(0, 40);
    expect(parseState(rust.backups["streak.json"]!).log).toHaveLength(3);
    const helper = await start();
    expect(helper.sync.conflicts).toEqual([]);
    expect(results(helper.streak)).toBe("WWWW");
    expect(results((await elsewhere()).streak)).toBe("WWWW");
  });

  it("asks when that older copy and the synced streak have gone separate ways", async () => {
    await synced();
    quit();
    const other = play(initialState(), ["loss", "win"], Date.now() - 60 * MINUTE);
    await elsewhere({ streak: other });
    rust.backups["streak.json"] = rust.files["streak.json"]!;
    rust.files["streak.json"] = "{";
    const helper = await start();
    expect(helper.sync.conflicts).toHaveLength(1);
    expect(results(helper.streak)).toBe("WWW");
    expect(results((await elsewhere()).streak)).toBe("LW");
  });

  it.each([
    ["no copy", null],
    ["an older copy", { ...DEFAULT_PREFS, banned: ["old"] }],
  ])("takes the synced roll settings, with %s to go back to", async (_, older) => {
    await synced();
    quit();
    const before = older && JSON.stringify({ version: 1, prefs: serializePrefs(older) });
    rust.backups["settings.json"] = before;
    rust.files["settings.json"] = "{";
    const helper = await start();
    expect(helper.prefs).toEqual(MINE);
    expect((await elsewhere()).prefs).toEqual(MINE);
  });
});

it("a streak taken here but never saved isn't sent back older after a restart", async () => {
  let helper = await synced();
  const longer = play(helper.streak, ["win", "win"], Date.now() - 60 * MINUTE);
  await elsewhere({ streak: longer });
  rust.unsaved = "streak.json";
  await pass(2 * MINUTE);
  expect(results(helper.streak)).toBe("WWWWW");
  quit();
  rust.unsaved = null;
  helper = await start();
  expect(results(helper.streak)).toBe("WWWWW");
  expect(results((await elsewhere()).streak)).toBe("WWWWW");
});

describe("a connection that goes during a sync", () => {
  it("doesn't ask which streak to keep when only the answer was lost", async () => {
    const helper = await synced();
    relay.lose = "after";
    ban(helper, "first");
    win(helper);
    await pass(3000);
    expect(relay.lose).toBeNull();
    ban(helper, "second");
    win(helper);
    await pass(2 * MINUTE);
    expect(helper.sync.conflicts).toEqual([]);
    const copy = await elsewhere();
    expect(results(copy.streak)).toBe("WWWWW");
    expect(copy.prefs.banned).toEqual(["first", "p1", "p2", "second"]);
  });

  it("nor when a streak was taken but this PC's own change couldn't be sent", async () => {
    const helper = await synced();
    await elsewhere({ streak: play(helper.streak, ["loss"], Date.now() - 60 * MINUTE) });
    relay.lose = "before";
    ban(helper, "here");
    await pass(3000);
    expect(results(helper.streak)).toBe("WWWL");
    win(helper);
    await pass(2 * MINUTE);
    expect(helper.sync.conflicts).toEqual([]);
    expect(results((await elsewhere()).streak)).toBe("WWWLW");
  });

  it("keeps the matches entered after choosing the synced streak without one", async () => {
    const helper = await synced();
    await elsewhere({ streak: play(helper.streak, ["loss"], Date.now() - 60 * MINUTE) });
    win(helper);
    await pass(5000);
    expect(helper.sync.conflicts).toHaveLength(1);
    relay.offline = true;
    helper.sync.choose("streak", "remote");
    await pass(3000);
    expect(helper.sync.chosen).toBe("remote");
    win(helper);
    await pass(3000);
    win(helper);
    await pass(3000);
    relay.offline = false;
    await pass(2 * MINUTE);
    expect(results(helper.streak)).toBe("WWWWWW");
    expect(helper.sync.conflicts).toHaveLength(1);
    expect(helper.sync.chosen).toBeNull();

    helper.sync.choose("streak", "remote");
    await pass(3000);
    expect(results(helper.streak)).toBe("WWWL");
    expect(helper.sync.conflicts).toEqual([]);
  });
});
