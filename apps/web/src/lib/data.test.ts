import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSnapshot } from "../../../../packages/engine/test/fixture.ts";
import type { Icons } from "./data.svelte.ts";

// Made when the site is built. This one names files of the test's own.
vi.mock("./generated/data.json", () => ({
  default: {
    snapshotFile: "data/game.json",
    languages: [{ code: "de", file: "data/words.de.json" }],
  },
}));

describe("the game data", () => {
  const FILES: Record<string, unknown> = {
    "/data/game.json": { gameVersion: "1.0", icons: { perks: { Hex: "hex.webp" } } },
    "/data/words.de.json": { version: 1, language: "de", names: {}, texts: {} },
  };
  let connected: boolean;
  let asked: string[];

  /** A visit that has just begun, in a browser that's in German. */
  const visit = async () => {
    vi.resetModules();
    asked = [];
    return import("./data.svelte.ts");
  };

  beforeEach(() => {
    connected = true;
    vi.stubGlobal("navigator", { language: "de-DE" });
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      if (!connected) throw new TypeError("Failed to fetch");
      return Response.json(FILES[url]);
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("comes with the words of the visitor's language, and is asked for once a visit", async () => {
    const { siteData, loadedData, language } = await visit();
    const coming = siteData();
    expect(loadedData()).toBeUndefined();
    const site = await coming;
    expect(site.english).toEqual({ gameVersion: "1.0" });
    expect([site.icons.perks, site.icons.items]).toEqual([{ Hex: "hex.webp" }, {}]);
    expect(language.shown).toBe("de");
    expect([await siteData(), loadedData()]).toEqual([site, site]);
    expect(asked.sort()).toEqual(Object.keys(FILES));
  });

  it("comes with them, too, when nothing could be had at first", async () => {
    const { siteData, loadedData, language } = await visit();
    connected = false;
    await expect(Promise.all([siteData(), siteData()])).rejects.toThrow("Failed to fetch");
    expect(loadedData()).toBeUndefined();
    await vi.waitFor(() => expect(language.picked).toBe("en"));
    connected = true;
    expect((await siteData()).english).toEqual({ gameVersion: "1.0" });
    expect([language.picked, language.shown]).toEqual(["de", "de"]);
  });

  it("has the perks of a character no longer sold as general ones for who's without them", async () => {
    const { SiteData } = await visit();
    const { owned } = await import("./owned.svelte.ts");
    const english = makeSnapshot();
    english.perks["sps0_0"]!.generalName = "Its Other Name";
    const site = new SiteData(english, {} as Icons);
    const perk = () => site.index.snapshot.perks["sps0_0"];
    expect(perk()).toEqual(english.perks["sps0_0"]);
    owned.read = () => new Set(["s1"]);
    expect(perk()).toMatchObject({ name: "Its Other Name", ownerId: null });
    owned.read = () => new Set(["s0"]);
    expect(perk()).toEqual(english.perks["sps0_0"]);
  });
});
