import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameData } from "./data.ts";
import { DATA } from "./test-data.ts";

const steamPage = vi.hoisted(() => vi.fn<(profile: string) => Promise<string>>());
vi.mock("./bridge.ts", () => ({ steamAchievements: steamPage }));

const { Steam } = await import("./steam.svelte.ts");

/** Steam's page for a public profile with these Adepts, earned or not. */
const page = (adepts: Record<string, boolean>, privacy = "public") =>
  `<playerstats><privacyState>${privacy}</privacyState><achievements>${Object.entries(adepts)
    .map(
      ([id, earned]) =>
        `<achievement closed="${earned ? 1 : 0}"><name>Adept Character ${id}</name></achievement>`,
    )
    .join("")}</achievements></playerstats>`;

function made(data: GameData | null = DATA) {
  const saveSettings = vi.fn();
  return { saveSettings, steam: new Steam({ data, saveSettings }) };
}

const HOUR = 60 * 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers();
  steamPage.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("reading a Steam profile", () => {
  it("keeps whose Adepts are earned, for the Adept challenge to leave out", async () => {
    steamPage.mockResolvedValue(page({ k0: true, k1: false, s2: true }));
    const { steam, saveSettings } = made();
    expect(steam.skipped).toEqual([]);
    const reading = steam.read(" someone ");
    expect(steam.busy).toBe(true);
    expect(await reading).toBeNull();
    expect(steam.busy).toBe(false);
    expect(steam.saved).toMatchObject({ profile: "someone", checkedAt: Date.now() });
    const [without, earned] = steam.skipped;
    expect(earned).toEqual(new Set(["k0", "s2"]));
    // Everyone Steam's page has no Adept for, and nobody it has one for.
    expect(without).toContain("k2");
    expect(["k0", "k1", "s2"].filter((id) => without!.has(id))).toEqual([]);
    expect(without!.size).toBe(Object.keys(DATA.index.snapshot.characters).length - 3);
    expect(saveSettings).toHaveBeenCalledOnce();

    steam.setSkipAdepts(false);
    expect(steam.skipped).toEqual([]);
    // That choice stands when the profile is read again.
    await steam.read("someone");
    expect(steam.saved!.skipAdepts).toBe(false);
  });

  it("says why it didn't work, and keeps the last read", async () => {
    const { steam, saveSettings } = made();
    steamPage.mockResolvedValue(page({ k0: true }));
    await steam.read("someone");
    const before = steam.saved;

    steamPage.mockResolvedValue(page({}, "private"));
    expect(await steam.read("someone")).toMatch(/^That profile is private/);
    // The Rust side's own words, or a failure of some other kind.
    steamPage.mockRejectedValue("Steam took too long to answer.");
    expect(await steam.read("someone")).toBe("Steam took too long to answer.");
    steamPage.mockRejectedValue(new Error("?"));
    expect(await steam.read("someone")).toBe("Couldn't reach Steam. Try again later.");

    expect(steam.saved).toBe(before);
    expect(steam.busy).toBe(false);
    expect(saveSettings).toHaveBeenCalledOnce();
  });

  it("waits for the game data, which says who the characters are", async () => {
    const { steam } = made(null);
    expect(await steam.read("someone")).toMatch(/^The game data isn't loaded yet/);
    expect(steamPage).not.toHaveBeenCalled();
  });

  it("happens again sooner once the game has closed, and never twice at once", async () => {
    steamPage.mockResolvedValue(page({ k0: true }));
    const { steam } = made();
    await steam.read("someone");
    vi.advanceTimersByTime(HOUR / 6);
    steam.refresh(true);
    expect(steamPage).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1);
    steam.refresh();
    expect(steamPage).toHaveBeenCalledOnce();
    steam.refresh(true);
    steam.refresh(true);
    expect(steamPage).toHaveBeenCalledTimes(2);
  });

  it("is tried again after one that failed", async () => {
    steamPage.mockResolvedValue(page({ k0: true }));
    const { steam } = made();
    await steam.read("someone");
    vi.advanceTimersByTime(7 * HOUR);
    steamPage.mockRejectedValue("No connection.");
    steam.refresh();
    await vi.advanceTimersByTimeAsync(1);
    steamPage.mockResolvedValue(page({ k0: true, k1: true }));
    steam.refresh();
    await vi.advanceTimersByTimeAsync(1);
    expect(steam.saved!.achievements.adepts).toEqual(["k0", "k1"]);
  });

  it("happens again otherwise only once the last read is six hours old", async () => {
    steamPage.mockResolvedValue(page({ k0: true }));
    const { steam } = made();
    steam.refresh();
    expect(steamPage).not.toHaveBeenCalled();
    await steam.read("someone");
    vi.advanceTimersByTime(6 * HOUR);
    steam.refresh();
    expect(steamPage).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1);
    steam.refresh();
    expect(steamPage).toHaveBeenCalledTimes(2);
  });

  it("is forgotten when asked, and then there's nothing to change or read again", async () => {
    steamPage.mockResolvedValue(page({ k0: true }));
    const { steam, saveSettings } = made();
    await steam.read("someone");
    steam.forget();
    expect(steam.saved).toBeNull();
    expect(saveSettings).toHaveBeenCalledTimes(2);
    steam.setSkipAdepts(true);
    vi.advanceTimersByTime(24 * HOUR);
    steam.refresh();
    expect(steam.saved).toBeNull();
    expect(steamPage).toHaveBeenCalledOnce();
  });
});
