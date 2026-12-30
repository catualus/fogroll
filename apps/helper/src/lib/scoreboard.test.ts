/**
 * Saving pictures of the scoreboard, and the watcher's switches. What a scoreboard comes to and
 * how it's entered is tested whole in helper.test.ts, and the rules for it in offer.test.ts.
 */
import { initialState } from "@fogroll/streak";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SeenScoreboard, WatchStatus } from "./bridge.ts";
import type { GameData, HelperFlags } from "./data.ts";
import type { Board } from "./fates.svelte.ts";
import type { Helper } from "./helper.svelte.ts";
import { DATA } from "./test-data.ts";

const rust = vi.hoisted(() => ({
  /** What the watcher was told, as [on, keep]. */
  watching: [] as boolean[][],
  save: vi.fn<() => Promise<unknown>>(),
  open: vi.fn<() => Promise<void>>(),
  picture: vi.fn<() => Promise<ArrayBuffer>>(),
  seen: (_: SeenScoreboard) => {},
  watch: (_: WatchStatus) => {},
}));
vi.mock("./bridge.ts", () => ({
  saveScoreboard: rust.save,
  openScoreboards: rust.open,
  watchedPicture: rust.picture,
  setWatching: async (...how: boolean[]) => void rust.watching.push(how),
  watchStatus: async () => ({ state: "waiting" }),
  onScoreboard: async (handler: typeof rust.seen) => {
    rust.seen = handler;
    return () => {};
  },
  onWatch: async (handler: typeof rust.watch) => {
    rust.watch = handler;
    return () => {};
  },
}));

const { Scoreboard } = await import("./scoreboard.svelte.ts");

/** A scoreboard with as much of the helper as it uses; `flags`: what the site says. */
function made({ loaded = true, flags }: { loaded?: boolean; flags?: HelperFlags } = {}) {
  const data: GameData = { ...DATA, meta: { ...DATA.meta, flags } };
  const helper = {
    announcement: "",
    data,
    hotkeys: [],
    loaded,
    overlay: { flash: vi.fn() },
    saveSettings: vi.fn(),
    side: null,
    streak: initialState(),
  };
  return { helper, scoreboard: new Scoreboard(helper as unknown as Helper) };
}
const PAUSED: HelperFlags = { capture: false, note: "An update broke it." };
const PICTURE = { path: "C:\\Fogroll\\scoreboards\\2026-12-24-201500.png", width: 80, height: 45 };
/** A picture that isn't the end scoreboard. */
const OTHER: Board = {
  name: "",
  scoreboard: false,
  rows: [],
  mark: [],
  me: null,
  icons: null,
};

beforeEach(() => {
  rust.watching = [];
  rust.save.mockReset().mockResolvedValue(PICTURE);
  rust.open.mockReset();
  rust.picture.mockReset();
});

describe("saving a picture of the scoreboard", () => {
  it("reads the picture just saved, and says when it's something else", async () => {
    const { helper, scoreboard } = made();
    const read = vi.spyOn(scoreboard.fates, "read").mockResolvedValue(OTHER);
    await scoreboard.save();
    expect(read).toHaveBeenCalledWith("2026-12-24-201500.png");
    expect(helper.announcement).toMatch(/^Saved a picture of the game \(80 × 45\)\. It isn't/);
  });

  it("doesn't call a picture it can't open something else", async () => {
    const { helper, scoreboard } = made();
    vi.spyOn(scoreboard.fates, "read").mockImplementation(async () => {
      scoreboard.fates.problem = "Couldn't read that picture. It's damaged.";
      return null;
    });
    await scoreboard.save();
    expect(helper.announcement).toBe(
      "Saved a picture of the game (80 × 45). Couldn't read that picture. It's damaged.",
    );
  });

  it("does it once, however often it's asked while that goes on", async () => {
    const { scoreboard } = made();
    vi.spyOn(scoreboard.fates, "read").mockResolvedValue(OTHER);
    await Promise.all([scoreboard.save(), scoreboard.save()]);
    expect(rust.save).toHaveBeenCalledOnce();
    await scoreboard.save();
    expect(rust.save).toHaveBeenCalledTimes(2);
  });

  it("says why it couldn't, and works again after", async () => {
    const { helper, scoreboard } = made();
    vi.spyOn(scoreboard.fates, "read").mockResolvedValue(OTHER);
    rust.save.mockRejectedValueOnce("The game isn't open.");
    await scoreboard.save();
    expect(helper.announcement).toBe("Couldn't save the scoreboard. The game isn't open.");
    await scoreboard.save();
    expect(helper.announcement).toMatch(/^Saved/);
  });

  it("takes none while the site has paused them, and says so", async () => {
    const { helper, scoreboard } = made({ flags: PAUSED });
    await scoreboard.save();
    expect(rust.save).not.toHaveBeenCalled();
    expect(helper.announcement).toMatch(/paused saving .+ An update broke it\. Enter results/);
    expect(made({ flags: { capture: true, note: null } }).scoreboard.paused).toBeNull();
    expect(made().scoreboard.paused).toBeNull();
  });

  it("says when the folder can't be opened", async () => {
    const { helper, scoreboard } = made();
    rust.open.mockRejectedValue("It's gone.");
    scoreboard.openFolder();
    await vi.waitFor(() =>
      expect(helper.announcement).toBe("Couldn't open the folder. It's gone."),
    );
  });
});

describe("watching for the scoreboard", () => {
  it("is off until it's turned on, and the picture is kept only while it's on", () => {
    const { helper, scoreboard } = made();
    scoreboard.syncWatcher();
    scoreboard.setWatch({ keep: true });
    scoreboard.syncWatcher();
    scoreboard.setWatch({ on: true });
    scoreboard.syncWatcher();
    scoreboard.setWatch({ keep: false });
    scoreboard.syncWatcher();
    expect(rust.watching).toEqual([
      [false, false],
      [false, false],
      [true, true],
      [true, false],
    ]);
    expect(helper.saveSettings).toHaveBeenCalledTimes(3);
  });

  it("waits for the saved settings, and stops while the site has paused pictures", () => {
    for (const how of [{ loaded: false }, { flags: PAUSED }]) {
      const { scoreboard } = made(how);
      scoreboard.setWatch({ on: true, keep: true });
      expect(scoreboard.watching).toBe(false);
      scoreboard.syncWatcher();
    }
    expect(rust.watching).toEqual([
      [false, false],
      [false, false],
    ]);
  });

  it("asks for no picture once it's turned off", async () => {
    const { helper, scoreboard } = made();
    await scoreboard.listen();
    const marked: SeenScoreboard["marked"] = [true, true, true, true];
    const seen: SeenScoreboard = { id: 1, width: 2, height: 2, across: 4, marked };
    rust.seen(seen);
    expect(rust.picture).not.toHaveBeenCalled();
    scoreboard.setWatch({ on: true });
    // A picture that's gone by now leaves nothing to say.
    rust.picture.mockRejectedValue("It's gone.");
    rust.seen(seen);
    await vi.waitFor(() => expect(rust.picture).toHaveBeenCalledWith(1));
    expect(helper.announcement).toBe("");
    expect(helper.overlay.flash).not.toHaveBeenCalled();
  });

  it("knows what the watcher is doing, and says when it can't", async () => {
    const { helper, scoreboard } = made();
    expect(scoreboard.status).toEqual({ state: "off" });
    await scoreboard.listen();
    await vi.waitFor(() => expect(scoreboard.status).toEqual({ state: "waiting" }));
    expect(helper.announcement).toBe("");
    rust.watch({ state: "refused", why: "No picture." });
    expect(helper.announcement).toMatch(/enter results yourself\. No picture\.$/);
  });
});
