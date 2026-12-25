import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameStatus } from "./bridge.ts";
import type { OverlaySettings } from "./settings.ts";

/** Where the window was put, and when it was shown or hidden. */
const rust = vi.hoisted(() => ({
  placed: [] as unknown[][],
  visible: [] as boolean[],
  /** Its share of the screen's width; null when it can't be placed. */
  share: null as number | null,
}));
vi.mock("./bridge.ts", () => ({
  placeOverlay: async (...where: unknown[]) => {
    rust.placed.push(where);
    if (rust.share === null) throw new Error("no such window");
    return rust.share;
  },
  setOverlayVisible: async (visible: boolean) => void rust.visible.push(visible),
}));

const { OverlayWindow } = await import("./overlay-window.svelte.ts");

const AWAY: GameStatus = {
  running: false,
  store: null,
  fullscreenMode: null,
  language: null,
  inFront: false,
};

function made(game: Partial<GameStatus> = {}, settings: Partial<OverlaySettings> = {}) {
  const saveSettings = vi.fn();
  const overlay = new OverlayWindow({ game: { ...AWAY, ...game }, saveSettings });
  overlay.settings = { ...overlay.settings, ...settings };
  return { overlay, saveSettings };
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(rust, { placed: [], visible: [], share: 0.2 });
});
afterEach(() => vi.useRealTimers());

describe("when the card shows", () => {
  it("is while the game is in front, unless it may always show or is turned off", () => {
    const front = { running: true, inFront: true };
    expect(made(front).overlay.showing).toBe(true);
    // The game's still open behind Discord or a browser.
    expect(made({ running: true }).overlay.showing).toBe(false);
    expect(made().overlay.showing).toBe(false);
    expect(made({}, { autoHide: false }).overlay.showing).toBe(true);
    expect(made(front, { enabled: false }).overlay.showing).toBe(false);
    expect(made(front, { enabled: false, autoHide: false }).overlay.showing).toBe(false);
  });

  it("is ten seconds when asked to, even turned off, and ten more when asked again", () => {
    const { overlay } = made({}, { enabled: false });
    overlay.peek();
    expect(overlay.showing).toBe(true);
    vi.advanceTimersByTime(9000);
    overlay.peek();
    vi.advanceTimersByTime(9000);
    expect(overlay.showing).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(overlay.showing).toBe(false);
  });

  it("is told to the window", () => {
    const { overlay } = made();
    overlay.sync();
    overlay.peek();
    overlay.sync();
    expect(rust.visible).toEqual([false, true]);
  });
});

describe("the few words after a hotkey", () => {
  it("go after three seconds, or as long as asked", () => {
    const { overlay } = made();
    overlay.flash("Win recorded.");
    expect(overlay.notice?.text).toBe("Win recorded.");
    vi.advanceTimersByTime(3000);
    expect(overlay.notice).toBeNull();
    overlay.flash("Scoreboard seen.", 10_000);
    vi.advanceTimersByTime(9000);
    expect(overlay.notice).not.toBeNull();
  });

  it("have their full time when they come right after others, and show as new", () => {
    const { overlay } = made();
    overlay.flash("Hooks: 1.");
    const first = overlay.notice!.id;
    vi.advanceTimersByTime(2500);
    overlay.flash("Hooks: 1.");
    expect(overlay.notice!.id).not.toBe(first);
    vi.advanceTimersByTime(2500);
    expect(overlay.notice).not.toBeNull();
    // Nothing to say leaves what's there.
    overlay.flash("");
    expect(overlay.notice?.text).toBe("Hooks: 1.");
  });
});

describe("changing how it's set", () => {
  it("is saved, and moves the window only for another corner or size", async () => {
    const { overlay, saveSettings } = made();
    overlay.update({ opacity: 0.5 });
    overlay.update({ enabled: false });
    expect(rust.placed).toEqual([]);
    overlay.update({ corner: "bottom-left" });
    overlay.update({ scale: 1.25 });
    expect(rust.placed).toEqual([
      ["bottom-left", 1],
      ["bottom-left", 1.25],
    ]);
    expect(saveSettings).toHaveBeenCalledTimes(4);
    expect(overlay.settings).toMatchObject({ enabled: false, corner: "bottom-left", opacity: 0.5 });
  });

  it("notes how much of the screen the window takes, when that's known", async () => {
    const { overlay } = made();
    await overlay.place(overlay.settings);
    expect(overlay.share).toBe(0.2);
    rust.share = null;
    await overlay.place(overlay.settings);
    expect(overlay.share).toBeNull();
  });
});
