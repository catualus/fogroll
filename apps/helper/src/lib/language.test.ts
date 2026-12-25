/** Which language the names are in, with the site and the disk stood in for. All names are made up. */
import type { Translation } from "@fogroll/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataMeta, GameData } from "./data.ts";
import { DATA } from "./test-data.ts";

const disk = vi.hoisted(() => ({ files: {} as Record<string, string>, full: false }));
vi.mock("./bridge.ts", () => ({
  loadText: async (name: string) => disk.files[name] ?? null,
  saveText: async (name: string, text: string) => {
    if (disk.full) throw new Error("There is not enough space on the disk. (os error 112)");
    disk.files[name] = text;
  },
}));

const { Language } = await import("./language.svelte.ts");

const file = (code: string) => `data/words.${code}.0a.json`;
const wordsIn = (language: string, version = "") =>
  ({
    version: 1,
    language,
    names: { characters: { k0: `${language} k0${version}` }, perks: {}, items: {}, powers: {} },
    texts: {},
  }) as unknown as Translation;
const META: DataMeta = {
  ...DATA.meta,
  languages: ["de", "fr", "ja"].map((code) => ({ code, file: file(code) })),
};

/** The site's files; null when it can't be reached. */
let site: Record<string, unknown> | null;
/** Those asked for, in order. */
let asked: string[];
/** What a file waits for before it's here, by its name. */
let slow: Record<string, Promise<void>>;

beforeEach(() => {
  Object.assign(disk, { files: {}, full: false });
  site = Object.fromEntries(["de", "fr", "ja"].map((code) => [file(code), wordsIn(code)]));
  asked = [];
  slow = {};
  vi.stubGlobal("navigator", { language: "en-GB" });
  vi.stubGlobal("fetch", async (url: string) => {
    const name = new URL(url).pathname.slice(1);
    asked.push(name);
    await slow[name];
    if (!site) throw new TypeError("Failed to fetch");
    return name in site ? Response.json(site[name]) : new Response(null, { status: 404 });
  });
});
afterEach(() => vi.unstubAllGlobals());

/** The helper as far as the language needs it, with the game played in `game`. */
function language(game: string | null, meta = META) {
  const saveSettings = vi.fn();
  const data: GameData = { ...DATA, meta };
  const status = { running: false, store: null, fullscreenMode: null, inFront: false } as const;
  return {
    language: new Language({ data, game: { ...status, language: game }, saveSettings }),
    saveSettings,
  };
}
const kept = () => JSON.parse(disk.files["words-cache.json"] ?? "null");

describe("the names' language", () => {
  it("is the one the game is played in", async () => {
    const { language: it } = language("de");
    expect(it).toMatchObject({ choice: "game", fromGame: true, own: "de", wanted: "de" });
    // English until they're here.
    expect(it).toMatchObject({ shown: "en", words: null });
    await it.load(META);
    expect(it).toMatchObject({ shown: "de", words: wordsIn("de"), failed: false });
  });

  it("is English, and known to be second best, for a game there are no names for", async () => {
    const { language: it } = language("it");
    expect(it).toMatchObject({ fromGame: true, own: null, wanted: "en" });
    await it.load(META);
    expect(it).toMatchObject({ shown: "en", failed: false });
    expect(asked).toEqual([]);
  });

  it("is that of Windows where no game is found", () => {
    vi.stubGlobal("navigator", { language: "ja-JP" });
    expect(language(null).language).toMatchObject({ fromGame: false, own: "ja", wanted: "ja" });
  });

  it("can be picked, which is saved", async () => {
    const { language: it, saveSettings } = language("de");
    await it.load(META);
    it.pick("fr");
    expect(it.choice).toBe("fr");
    expect(saveSettings).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(it.shown).toBe("fr"));
    it.pick("en");
    await vi.waitFor(() => expect(it.shown).toBe("en"));
    it.pick("game");
    await vi.waitFor(() => expect(it.shown).toBe("de"));
  });

  it("is the last one picked, whichever comes first", async () => {
    let arrive!: () => void;
    slow[file("de")] = new Promise((done) => (arrive = done));
    const { language: it } = language("en");
    it.pick("de");
    it.pick("fr");
    await vi.waitFor(() => expect(it.shown).toBe("fr"));
    arrive();
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    await new Promise((done) => setTimeout(done, 20));
    expect(it).toMatchObject({ shown: "fr", failed: false });
    expect(kept().words.language).toBe("fr");
  });

  it("offers those the site has names in, English first", () => {
    expect(language("en").language.all.map((l) => l.code)).toEqual(["en", "de", "fr", "ja"]);
    // A site from before there were any.
    const { languages: _, ...older } = META;
    expect(language("de", older).language.all.map((l) => l.code)).toEqual(["en"]);
  });
});

describe("a language's names", () => {
  it("are downloaded once, and kept for a start without a connection", async () => {
    await language("de").language.load(META);
    const second = language("de").language;
    await second.load(META);
    expect(second.shown).toBe("de");
    expect(asked).toEqual([file("de")]);

    site = null;
    const third = language("de").language;
    await third.open();
    expect(third).toMatchObject({ shown: "de", words: wordsIn("de") });
    // Not those of a language that isn't wanted any more.
    const other = language("fr").language;
    await other.open();
    expect(other.shown).toBe("en");
  });

  it("are downloaded again when they changed, and stay the older ones when that fails", async () => {
    await language("de").language.load(META);
    const meta = { ...META, languages: [{ code: "de", file: "data/words.de.0b.json" }] };
    const it = language("de", meta).language;
    await it.load(meta);
    expect(it).toMatchObject({ failed: true, words: wordsIn("de") });

    site!["data/words.de.0b.json"] = wordsIn("de", " new");
    it.again();
    await vi.waitFor(() => expect(it.words).toEqual(wordsIn("de", " new")));
    expect(it.failed).toBe(false);
    expect(kept()).toEqual({ file: "data/words.de.0b.json", words: wordsIn("de", " new") });
  });

  it("stay in the last language when others can't be loaded, which is said", async () => {
    const { language: it } = language("de");
    await it.load(META);
    site = null;
    it.pick("ja");
    await vi.waitFor(() => expect(it.failed).toBe(true));
    expect(it).toMatchObject({ choice: "ja", wanted: "ja", shown: "de" });
    // Back to one that's here: nothing left to say.
    it.pick("de");
    await vi.waitFor(() => expect(it.failed).toBe(false));
  });

  it("are used though the copy can't be saved, or is damaged", async () => {
    disk.full = true;
    const first = language("de").language;
    await first.load(META);
    expect(first).toMatchObject({ shown: "de", failed: false });
    disk.files["words-cache.json"] = '{"file":"data/words.de.0a.json","words":{"vers';
    const second = language("de").language;
    await second.open();
    expect(second.shown).toBe("en");
    await second.load(META);
    expect(second.shown).toBe("de");
  });

  it("are refused when they're in another language, or no names at all", async () => {
    for (const wrong of [wordsIn("fr"), { ...wordsIn("de"), version: 2 }, "<html>", null]) {
      site![file("de")] = wrong;
      const { language: it } = language("de");
      await it.load(META);
      expect(it).toMatchObject({ shown: "en", failed: true });
    }
    expect(kept()).toBeNull();
  });

  it("are looked for again only when another language is wanted", async () => {
    const { language: it } = language("de");
    await it.load(META);
    // The game says something new every few seconds, mostly not about its language.
    it.follow();
    it.follow();
    await Promise.resolve();
    expect(asked).toHaveLength(1);
    it.choice = "fr";
    it.follow();
    await vi.waitFor(() => expect(it.shown).toBe("fr"));
  });
});
