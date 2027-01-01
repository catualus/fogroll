import { Translation } from "@fogroll/schema";
import { LANGUAGES } from "@fogroll/schema/languages";
import { describe, expect, it } from "vitest";
import { IssueLog } from "../src/issues.ts";
import {
  buildLanguages,
  LISTS,
  readLanguages,
  type LanguageSource,
  type ListName,
} from "../src/languages.ts";
import { normalize } from "../src/normalize.ts";
import type { RawData } from "../src/upstream.ts";
import { FIXED_NOW, KILLER_ID, makeOverrides, makeRaw } from "./fixture.ts";

type Entry = { name: string | null; description?: string };
type Lists = Record<ListName, Record<string, Entry>>;

/** `raw` in another language: every name and text with a mark of its own. */
function translated(raw: RawData, mark: string): Lists {
  const lists = {} as Lists;
  for (const list of LISTS) {
    lists[list] = Object.fromEntries(
      Object.entries(raw[list] as Record<string, Entry>).map(([id, entry]) => [
        id,
        {
          ...entry,
          name: entry.name?.startsWith("@#") ? entry.name : `${entry.name} ${mark}`,
          ...(entry.description && { description: `${mark}: ${entry.description}` }),
        },
      ]),
    );
  }
  return lists;
}

/** An upstream with every language, that says what it was asked for and keeps what's saved. */
function upstream(raw: RawData, change?: (language: string, lists: Lists) => void) {
  const asked: string[] = [];
  const files = new Map<string, unknown>();
  const source: LanguageSource = {
    download: async (language, list) => {
      asked.push(`${language}/${list}`);
      const lists = translated(raw, language);
      change?.(language, lists);
      // As if it went over the wire.
      return JSON.parse(JSON.stringify(lists[list]));
    },
    saved: async (language) => files.get(language) ?? null,
    save: async (language, lists) => {
      files.set(language, JSON.parse(JSON.stringify(lists)));
    },
  };
  return { asked, files, source };
}

const codes = (issues: IssueLog) => issues.issues.map((issue) => issue.code);

/** The fixture's, which has German words, with the same ones for every other language. */
function wordsForAll() {
  const overrides = makeOverrides();
  const { de } = overrides.words;
  return { ...overrides, words: Object.fromEntries(LANGUAGES.map(({ code }) => [code, de!])) };
}

/** What a sync makes of the languages. */
async function sync(
  raw: RawData,
  source: LanguageSource,
  options?: { offline?: boolean; refresh?: boolean },
  overrides = wordsForAll(),
) {
  const issues = new IssueLog();
  const lists = await readLanguages(source, raw, issues, options);
  const snapshot = normalize(raw, overrides, FIXED_NOW).snapshot;
  const results = buildLanguages(lists, raw, snapshot, overrides, issues);
  const of = (language: string) => results.find((r) => r.translation.language === language)!;
  return { issues, results, of };
}

/** Every one but English. */
const COUNT = LANGUAGES.length - 1;

describe("readLanguages", () => {
  it("asks for every list in every language once, then only for those that changed", async () => {
    const raw = makeRaw();
    const { asked, source } = upstream(raw);
    await readLanguages(source, raw, new IssueLog());
    expect(asked).toHaveLength(COUNT * LISTS.length);
    expect(asked.slice(0, 2)).toEqual(["de/perks", "de/characters"]);

    asked.length = 0;
    await readLanguages(source, raw, new IssueLog());
    expect(asked).toEqual([]);

    raw.versions["addons"]!.lastupdate++;
    await readLanguages(source, raw, new IssueLog());
    expect(asked).toHaveLength(COUNT);
    expect(asked.every((request) => request.endsWith("/addons"))).toBe(true);

    asked.length = 0;
    await readLanguages(source, raw, new IssueLog(), { refresh: true });
    expect(asked).toHaveLength(COUNT * LISTS.length);
  });

  it("saves only names and perk texts", async () => {
    const raw = makeRaw();
    const { files, source } = upstream(raw);
    await readLanguages(source, raw, new IssueLog());
    const saved = files.get("de") as Record<ListName, { lastUpdate: number; entries: object }>;
    expect(Object.keys(saved)).toEqual([...LISTS]);
    expect(saved.items).toEqual({
      lastUpdate: 2,
      entries: expect.objectContaining({ Item_Toolbox: { name: "Toolbox de" } }),
    });
    expect(saved.perks.entries).toHaveProperty("Hide", {
      name: "Hide de",
      description: "de: Hide does a thing.",
    });
  });

  it("asks for no more once upstream fails, and goes on where it stopped the next time", async () => {
    const raw = makeRaw();
    const { asked, source } = upstream(raw);
    const failing: LanguageSource = {
      ...source,
      download: (language, list) =>
        language === "es" && list === "items"
          ? (asked.push("failed"), Promise.reject(new Error("503")))
          : source.download(language, list),
    };
    const first = await sync(raw, failing);
    expect(asked.at(-1)).toBe("failed");
    expect(asked).toHaveLength(LISTS.length + 3);
    // One for the failure, and one for each language that was never asked for.
    expect(codes(first.issues)).toEqual([
      "language.unreachable",
      ...Array.from({ length: COUNT - 2 }, () => "language.missing"),
    ]);
    expect(first.results.map((r) => [r.translation.language, r.state])).toEqual([
      ["de", "current"],
      ["es", "behind"],
    ]);

    asked.length = 0;
    const second = await sync(raw, source);
    expect(asked).toHaveLength(COUNT * LISTS.length - LISTS.length - 2);
    expect(second.issues.issues).toEqual([]);
    expect(second.results.every((r) => r.state === "current")).toBe(true);
  });

  it("asks for nothing offline", async () => {
    const raw = makeRaw();
    const { asked, source } = upstream(raw);
    expect((await sync(raw, source, { offline: true, refresh: true })).results).toEqual([]);
    expect(asked).toEqual([]);

    await readLanguages(source, raw, new IssueLog());
    const { issues, results } = await sync(raw, source, { offline: true, refresh: true });
    expect(asked).toHaveLength(COUNT * LISTS.length);
    expect(results).toHaveLength(COUNT);
    expect(issues.issues).toEqual([]);
  });

  it("downloads a damaged copy again", async () => {
    const raw = makeRaw();
    const { asked, files, source } = upstream(raw);
    await readLanguages(source, raw, new IssueLog());
    asked.length = 0;
    files.set("de", { perks: "?" });
    files.set("fr", null);
    await readLanguages(source, raw, new IssueLog());
    expect(new Set(asked.map((request) => request.split("/")[0]))).toEqual(new Set(["de", "fr"]));
  });

  it("doesn't take a list in English, half a list or anything else for a translation", async () => {
    const raw = makeRaw();
    const { files, source } = upstream(raw);
    await readLanguages(source, raw, new IssueLog());
    raw.versions["perks"]!.lastupdate++;
    raw.versions["characters"]!.lastupdate++;

    for (const [answer, why] of [
      [raw.perks, "it came in English"],
      [{ Sprint: { name: "Lauf", description: "" } }, "more than half of it is missing"],
      [{ Sprint: { name: 7 } }, "it no longer has the expected shape"],
      ["Try again later", "it no longer has the expected shape"],
    ] as const) {
      const before = structuredClone(files.get("de"));
      const odd: LanguageSource = {
        ...source,
        download: async (language, list) =>
          language === "de" && list === "perks" ? answer : source.download(language, list),
      };
      const { issues, of } = await sync(raw, odd);
      expect(issues.issues.map((issue) => issue.message)).toEqual([
        `The perks in "de" can't be used: ${why}; the last ones are kept`,
      ]);
      expect(files.get("de")).toMatchObject({ perks: (before as Lists).perks });
      expect(of("de").state).toBe("behind");
      expect(of("de").translation.names.perks["Hide"]).toBe("Hide de");
      expect(of("fr").state).toBe("current");
    }
  });

  it("keeps the name one had when upstream loses it, until there's another", async () => {
    const raw = makeRaw();
    let name: string | null = "Der Schlinger";
    const { source } = upstream(raw, (_, { characters }) => {
      characters[KILLER_ID]!.name = name;
    });
    const named = async () => {
      raw.versions["characters"]!.lastupdate++;
      const { of } = await sync(raw, source);
      expect(of("de").state).toBe("current");
      return of("de").translation.names.characters;
    };
    expect(await named()).toMatchObject({ "0": "Robin Runner de", [KILLER_ID]: "Der Schlinger" });
    name = null;
    expect(await named()).toMatchObject({ "0": "Robin Runner de", [KILLER_ID]: "Der Schlinger" });
    expect(await named()).toHaveProperty(KILLER_ID, "Der Schlinger");
    name = "Der Fänger";
    expect(await named()).toHaveProperty(KILLER_ID, "Der Fänger");
  });

  it("takes a list in which most names are the same, as survivors' names are", async () => {
    const raw = makeRaw();
    const { source } = upstream(raw, (_, lists) => {
      for (const id of ["0", "1"]) lists.characters[id]!.name = raw.characters[id]!.name;
    });
    const { issues, of } = await sync(raw, source);
    expect(issues.issues).toEqual([]);
    expect(of("de").translation.names.characters).toEqual({ [KILLER_ID]: "The Snarer de" });
    expect(of("de").missing).toEqual({ names: 0, texts: 1 });
  });
});

describe("buildLanguages", () => {
  it("has the names of everything in the snapshot, with the powers apart", async () => {
    const raw = makeRaw();
    const { of } = await sync(raw, upstream(raw).source);
    const { translation, state } = of("de");
    expect(Translation.parse(translation)).toEqual(translation);
    expect(state).toBe("current");
    expect(translation.names).toMatchObject({
      characters: { "0": "Robin Runner de" },
      items: { Item_Toolbox: "Toolbox de" },
      powers: { Item_Slasher_Snare: "Snare Trap de" },
      addons: { Addon_Toolbox_1: "Spare Wrench de" },
      offerings: { Off_Both: "Shared Pudding de" },
      dlc: { OriginalPack: "An Original Chapter de" },
    });
    // Neither is in the snapshot, and the last has no name in any language.
    expect(translation.names.items).not.toHaveProperty("Item_Turret");
    expect(translation.names.addons).not.toHaveProperty("Addon_Unnamed");
    expect(translation.names.dlc).not.toHaveProperty("NewPack");
  });

  it("fills the texts in with the English numbers, written and worded as that language does", async () => {
    const raw = makeRaw();
    raw.perks["Sprint"]!.tunables = { hasteboost: [2.5, 3, 3.5], duration: [3] };
    const { of } = await sync(raw, upstream(raw).source);
    expect(of("de").translation.texts["Sprint"]).toBe(
      "de: Gain <em>Tempo</em> of 2,5/3/3,5% for 3 seconds. Press <em>Knopf eins</em>.",
    );
  });

  it("puts a space between a word and the number after it, where one is written", async () => {
    const raw = makeRaw();
    raw.perks["Hide"]!.tunables = { time: [5] };
    const { of } = await sync(
      raw,
      upstream(raw, (language, { perks }) => {
        perks["Hide"]!.description =
          language === "ja"
            ? "疲労{Tunable.S00.Time}秒"
            : "Leidet{Tunable.S00.Time} s unter{Keyword.Haste}, 2x{Tunable.S00.Time}.";
      }).source,
    );
    expect(of("de").translation.texts["Hide"]).toBe("Leidet 5 s unter <em>Tempo</em>, 2x 5.");
    expect(of("ja").translation.texts["Hide"]).toBe("疲労5秒");
  });

  it("uses the English word for one that has none, and says which are missing where", async () => {
    const raw = makeRaw();
    raw.perks["Hide"]!.description = "Causes {Keyword.haste} and {Keyword.NewEffect}.";
    const onlyGerman = makeOverrides();
    const { issues, of } = await sync(raw, upstream(raw).source, {}, onlyGerman);
    expect(of("de").translation.texts["Hide"]).toBe(
      "de: Causes <em>Tempo</em> and <em>New Effect</em>.",
    );
    expect(of("fr").translation.texts["Hide"]).toContain("<em>Haste</em>");
    const messages = issues.warnings.map((issue) => issue.message);
    expect(messages.find((message) => message.includes("NewEffect"))).toMatch(
      /^\{Keyword\.NewEffect\} has no word in de, es, .*zh-TW; shown in English/,
    );
    expect(messages.find((message) => message.includes("{Keyword.Haste}"))).toMatch(/ in es, /);
  });

  it("keeps an English text where the translation is missing, the same or has a gap", async () => {
    const raw = makeRaw();
    const { of } = await sync(
      raw,
      upstream(raw, (_, { perks }) => {
        delete perks["Hide"];
        perks["Mend"]!.description = raw.perks["Mend"]!.description;
        perks["Luck"]!.description = "Für {Tunable.S00.Unknown} Sekunden.";
      }).source,
    );
    const { translation, missing } = of("de");
    for (const id of ["Hide", "Mend", "Luck", "Gloom"]) {
      expect(translation.texts).not.toHaveProperty(id);
    }
    expect(translation.texts).toHaveProperty("Snap");
    expect(missing).toEqual({ names: 1, texts: 4 });
  });

  it("cleans the names and texts as it does the English ones", async () => {
    const raw = makeRaw();
    const { of } = await sync(
      raw,
      upstream(raw, (_, { perks, items }) => {
        perks["Hide"] = {
          name: "Cachette\u00a0secrète\u00a0: la suite ",
          description: '<b onclick="x">5\u202f%</b> <img src="x"> de\u00a0chance : oui',
        };
        perks["Luck"]!.name = "\\„Chance\\” – Une";
        items["Item_Toolbox"]!.name = "@#Item_Toolbox_NAME";
      }).source,
    );
    const { translation, missing } = of("fr");
    expect(translation.names.perks["Hide"]).toBe("Cachette secrète\u00a0: la suite");
    expect(translation.names.perks["Luck"]).toBe("„Chance” – Une");
    expect(translation.texts["Hide"]).toBe("<b>5\u00a0%</b>  de chance\u00a0: oui");
    expect(translation.names.items).not.toHaveProperty("Item_Toolbox");
    expect(missing.names).toBe(1);
  });
});
