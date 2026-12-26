import type { Translation } from "@fogroll/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Language, LANGUAGE_KEY } from "./language.svelte.ts";

const FILES = ["de", "fr", "pt-BR"].map((code) => ({ code, file: `data/words.${code}.json` }));
const words = (language: string) => ({ version: 1, language, names: {}, texts: {} }) as Translation;

let saved: Map<string, string>;
/** The files asked for, and how each is answered: held back until `answer` is called. */
let asked: string[];
let waiting: { url: string; answer: (ok?: boolean) => Promise<void> }[];

/** A page just opened in a browser that's in this language. */
function visit(browser = "en-GB", files = FILES) {
  vi.stubGlobal("navigator", { language: browser });
  return new Language(files);
}
/** Lets the oldest request that's still open succeed or fail. */
const answer = (ok = true) => waiting.shift()!.answer(ok);

beforeEach(() => {
  saved = new Map();
  asked = [];
  waiting = [];
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
  });
  vi.stubGlobal("fetch", (url: string) => {
    asked.push(url);
    return new Promise((resolve) => {
      waiting.push({
        url,
        answer: async (ok = true) => {
          const code = /words\.(.+)\.json/.exec(url)![1]!;
          resolve({ ok, status: ok ? 200 : 503, json: async () => words(code) });
          // Until the page has taken it in.
          await new Promise((done) => setTimeout(done));
        },
      });
    });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("the language of names", () => {
  it("is English, without a request, for a browser in English or in one there's nothing for", async () => {
    for (const browser of ["en-US", "it-IT", "es-MX", "sv", ""]) {
      const language = visit(browser);
      await language.ready();
      expect([language.picked, language.shown, language.words], browser).toEqual([
        "en",
        "en",
        null,
      ]);
    }
    expect(asked).toEqual([]);
  });

  it("is the browser's at first, once its words are in", async () => {
    const language = visit("pt-BR");
    const ready = language.ready();
    expect([language.picked, language.shown]).toEqual(["pt-BR", "en"]);
    await answer();
    await ready;
    expect(language.shown).toBe("pt-BR");
    expect(asked).toEqual(["/data/words.pt-BR.json"]);
    // The browser's language isn't a choice: a new one follows it.
    expect(saved.size).toBe(0);
  });

  it("says which it will be before it loads anything", () => {
    const language = visit("de-AT");
    language.start();
    expect(language.picked).toBe("de");
    expect(asked).toEqual([]);
  });

  it("is the one picked before, English too", async () => {
    saved.set(LANGUAGE_KEY, "en");
    const english = visit("de");
    await english.ready();
    expect(english.shown).toBe("en");

    saved.set(LANGUAGE_KEY, "fr");
    const french = visit("de");
    const ready = french.ready();
    await answer();
    await ready;
    expect(french.shown).toBe("fr");
  });

  it("is English when the one picked before is gone, or its words don't load", async () => {
    saved.set(LANGUAGE_KEY, "xx");
    const gone = visit("de");
    await gone.ready();
    expect(gone.picked).toBe("en");

    saved.set(LANGUAGE_KEY, "de");
    const offline = visit();
    const ready = offline.ready();
    await answer(false);
    await ready;
    expect([offline.picked, offline.shown]).toEqual(["en", "en"]);
    // Nobody just asked for it, so nothing is said; and it's still their choice next time.
    expect(offline.failed).toBeNull();
    expect(saved.get(LANGUAGE_KEY)).toBe("de");
  });

  it("is the browser's after all once its words load, as when the game data is asked for again", async () => {
    const language = visit("de");
    void language.ready();
    await answer(false);
    void language.ready();
    // The field in the header doesn't go back and forth with every try.
    expect([language.picked, language.shown]).toEqual(["en", "en"]);
    await answer();
    expect([language.picked, language.shown]).toEqual(["de", "de"]);
  });

  it("is a pick made in vain, too, and says until then that it was", async () => {
    const language = visit("de");
    void language.ready();
    await answer();
    void language.pick("fr");
    await answer(false);
    void language.ready();
    await answer(false);
    expect([language.picked, language.shown, language.failed]).toEqual(["de", "de", "fr"]);
    void language.ready();
    await answer();
    expect([language.picked, language.shown, language.failed]).toEqual(["fr", "fr", null]);
  });

  it("changes with a pick, which is kept", async () => {
    const language = visit();
    await language.ready();
    const picked = language.pick("de");
    expect([language.picked, language.shown]).toEqual(["de", "en"]);
    await answer();
    await picked;
    expect(language.shown).toBe("de");
    expect(saved.get(LANGUAGE_KEY)).toBe("de");

    // Back and forth without loading it again.
    await language.pick("en");
    expect([language.shown, language.words]).toEqual(["en", null]);
    await language.pick("de");
    expect(language.shown).toBe("de");
    expect(asked).toHaveLength(1);
  });

  it("goes back to the one shown when a pick can't be loaded, says so, and can try again", async () => {
    const language = visit("de");
    void language.ready();
    await answer();
    const picked = language.pick("fr");
    await answer(false);
    await picked;
    expect([language.picked, language.shown, language.failed]).toEqual(["de", "de", "fr"]);

    const again = language.pick("fr");
    expect(language.failed).toBeNull();
    await answer();
    await again;
    expect([language.picked, language.shown, language.failed]).toEqual(["fr", "fr", null]);
  });

  it("shows the last of several quick picks, whichever comes in last", async () => {
    const language = visit();
    await language.ready();
    void language.pick("de");
    void language.pick("fr");
    const [german, french] = waiting.splice(0);
    await french!.answer();
    expect(language.shown).toBe("fr");
    await german!.answer();
    expect([language.picked, language.shown]).toEqual(["fr", "fr"]);

    // Nor does one that fails late take it away.
    void language.pick("pt-BR");
    void language.pick("de");
    await answer(false);
    expect([language.picked, language.shown, language.failed]).toEqual(["de", "de", null]);
  });

  it("follows another tab, once this one shows names", async () => {
    const language = visit();
    saved.set(LANGUAGE_KEY, "fr");
    language.follow();
    expect(asked).toEqual([]);

    saved.delete(LANGUAGE_KEY);
    await language.ready();
    saved.set(LANGUAGE_KEY, "fr");
    language.follow();
    await answer();
    expect(language.shown).toBe("fr");
    // Everything cleared there: the browser's again.
    saved.clear();
    language.follow();
    await new Promise((done) => setTimeout(done));
    expect(language.shown).toBe("en");
  });

  it("works for the visit in a browser that keeps nothing", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    });
    const language = visit("fr");
    void language.ready();
    await answer();
    expect(language.shown).toBe("fr");
    const picked = language.pick("de");
    await answer();
    await picked;
    expect(language.shown).toBe("de");
  });

  it("offers only what the build has the words of", () => {
    expect(visit().all.map(({ code }) => code)).toEqual(["en", "de", "fr", "pt-BR"]);
    expect(visit("de", []).all.map(({ code }) => code)).toEqual(["en"]);
  });
});
