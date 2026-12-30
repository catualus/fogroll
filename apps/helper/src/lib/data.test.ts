/** The game data from the site and the copy kept of it, with the site and the disk stood in for. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSnapshot } from "../../../../packages/engine/test/fixture.ts";
import type { DataMeta } from "./data.ts";
import { GERMAN } from "./test-data.ts";

const disk = vi.hoisted(() => ({ copy: null as string | null, full: false }));
vi.mock("./bridge.ts", () => ({
  loadText: async () => disk.copy,
  saveText: async (_: string, text: string) => {
    if (disk.full) throw new Error("There is not enough space on the disk. (os error 112)");
    disk.copy = text;
  },
}));

const { loadCachedData, loadGameData, named } = await import("./data.ts");

const POINTER = "helper/latest.json";
const META: DataMeta = {
  snapshotFile: "data/snapshot.0a.json",
  gameVersion: "1.0.0",
  generatedAt: "2026-12-24T00:00:00.000Z",
};
const shrine = { start: "2026-12-22", end: "2026-12-29", perks: [{ id: "sg1", shards: 2000 }] };

/** The site's files; null when it can't be reached. */
let site: Record<string, unknown> | null;
/** Those asked for, in order. */
let asked: string[];

beforeEach(() => {
  Object.assign(disk, { copy: null, full: false });
  site = { [POINTER]: META, [META.snapshotFile]: makeSnapshot() };
  asked = [];
  vi.stubGlobal("fetch", async (url: string) => {
    const file = new URL(url).pathname.slice(1);
    asked.push(file);
    if (!site) throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(site[file]));
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("the game data", () => {
  it("is downloaded once, and kept for a start without a connection", async () => {
    const data = await loadGameData();
    expect(data).toMatchObject({ source: "live", meta: META });
    expect(data.index.characters.killer.length).toBeGreaterThan(0);
    // Asked again later, only the small pointer to it is fetched.
    expect(await loadGameData(data)).toBe(data);
    expect(asked).toEqual([POINTER, META.snapshotFile, POINTER]);

    site = null;
    expect(await loadCachedData()).toMatchObject({ source: "cache", meta: META });
    expect(await loadGameData()).toMatchObject({ source: "cache", meta: META });
  });

  it("takes a new week's shrine without downloading the rest again", async () => {
    const first = await loadGameData();
    site![POINTER] = { ...META, shrine };
    const next = await loadGameData(first);
    expect(next.meta.shrine).toEqual(shrine);
    expect(next.index).toBe(first.index);
    expect(asked.filter((file) => file !== POINTER)).toHaveLength(1);
    expect((await loadCachedData())?.meta.shrine).toEqual(shrine);
  });

  it("is used though its copy can't be saved", async () => {
    disk.full = true;
    const first = await loadGameData();
    expect(first).toMatchObject({ source: "live", meta: META });

    // Nor does a shrine get lost over the copy: with the data in use, or with only a copy of it.
    disk.full = false;
    await loadGameData();
    disk.full = true;
    site![POINTER] = { ...META, shrine };
    expect((await loadGameData(first)).meta.shrine).toEqual(shrine);
    expect(await loadGameData()).toMatchObject({ source: "live", meta: { shrine } });
  });

  it("says which files have the names in other languages, and only takes the site's own", async () => {
    const languages = [{ code: "pt-BR", file: "data/words.pt-BR.0a1b2c.json" }];
    site![POINTER] = { ...META, languages };
    expect((await loadGameData()).meta.languages).toEqual(languages);
    for (const file of ["data/words.de.json", "../words.de.0a.json", "https://example.com/a", 7]) {
      site![POINTER] = { ...META, languages: [{ code: "de", file }] };
      disk.copy = null;
      await expect(loadGameData()).rejects.toThrow(/isn't in the expected format/);
    }
  });

  it("has names in another language, and what they're called in English", async () => {
    const data = await loadGameData();
    const inGerman = named(data, GERMAN, "");
    expect(inGerman.index.snapshot.characters["k0"]!.name).toBe("Fräulein Dr. k0");
    expect(inGerman.english.characters["k0"]!.name).toBe("Character k0");
    // What there's no translation for stays as it is, and what's rolled from is the same.
    expect(inGerman.index.snapshot.items["medkit"]!.name).toBe("Item medkit");
    const ids = (d: typeof data) => d.index.characters.killer.map((c) => c.id);
    expect(ids(inGerman)).toEqual(ids(data));
    expect(named(data, null, "")).toBe(data);
  });

  it("says where it couldn't be downloaded from when there's no copy either", async () => {
    site = null;
    expect(await loadCachedData()).toBeNull();
    await expect(loadGameData()).rejects.toThrow(
      /^Couldn't download the game data from \S+, and there's no saved copy yet\. .*Failed to fetch/,
    );
  });
});
