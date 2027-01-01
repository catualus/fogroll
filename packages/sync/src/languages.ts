/**
 * The game's names and perk texts in its other languages, from the same upstream lists as the
 * English ones (`perks?locale=de`).
 *
 * They're an extra, so nothing here stops a sync: a list that can't be had keeps its saved copy,
 * what's missing stays English, and the report says so.
 */
import type { Manifest, Snapshot, Translation } from "@fogroll/schema";
import { LANGUAGES, type TranslatedCode } from "@fogroll/schema/languages";
import { z } from "zod";
import type { IssueLog } from "./issues.ts";
import type { LanguageWords, Overrides } from "./overrides.ts";
import { cleanName, keepSigns, PLACEHOLDER, renderDescription, wordFor } from "./text.ts";
import type { DatasetName, RawData } from "./upstream.ts";

/** Every language but English. */
const TRANSLATED = LANGUAGES.flatMap(({ code }) => (code === "en" ? [] : [code]));

/** The upstream lists with words people see, the most important first. No map is ever shown. */
export const LISTS = [
  "perks",
  "characters",
  "items",
  "addons",
  "offerings",
  "dlc",
] as const satisfies readonly DatasetName[];
export type ListName = (typeof LISTS)[number];

/** Where each collection's names are. Upstream has the killers' powers among the items. */
const LIST_OF = {
  characters: "characters",
  perks: "perks",
  items: "items",
  powers: "items",
  addons: "addons",
  offerings: "offerings",
  dlc: "dlc",
} as const satisfies Record<keyof Translation["names"], ListName>;

const RawList = z.record(
  z.string(),
  z.looseObject({ name: z.string().nullable(), description: z.string().nullish() }),
);

const SavedList = z.object({
  /** When upstream last changed the list this is from (`lastupdate` in its versions). */
  lastUpdate: z.number(),
  /** Only the words: a perk's text too, the rest by name alone. */
  entries: z.record(
    z.string(),
    z.object({ name: z.string().nullable(), description: z.string().optional() }),
  ),
});

/** A language's lists as saved, each with the date it's from. */
export const SavedLanguage = z.partialRecord(z.enum(LISTS), SavedList);
export type SavedLanguage = z.infer<typeof SavedLanguage>;

export interface LanguageSource {
  /** Asks upstream for a list in a language. */
  download(language: TranslatedCode, list: ListName): Promise<unknown>;
  /** What was saved for a language last, or null. */
  saved(language: TranslatedCode): Promise<unknown>;
  save(language: TranslatedCode, lists: SavedLanguage): Promise<void>;
}

const dateOf = (raw: RawData, list: ListName) => raw.versions[list]?.lastupdate ?? 0;

/**
 * How much of a list may read as in English. For a language it doesn't have, upstream answers in
 * English without saying so. Most survivors keep their names, about half of all characters.
 */
const MAX_ENGLISH = 0.9;

type Entries = z.infer<typeof SavedList>["entries"];

/**
 * A downloaded list's words, or why it can't be used. A name that comes empty is still the one it
 * was in `last`, the list saved before it: upstream has lost some, and may get them back.
 */
function readList(
  answer: unknown,
  list: ListName,
  raw: RawData,
  last: Entries = {},
): Entries | string {
  const parsed = RawList.safeParse(answer);
  if (!parsed.success) return "it no longer has the expected shape";
  const english: Record<string, { name: string | null }> = raw[list];
  const ids = Object.keys(english).filter((id) => id in parsed.data);
  if (ids.length < Object.keys(english).length / 2) return "more than half of it is missing";
  const same = ids.filter((id) => parsed.data[id]?.name === english[id]?.name);
  if (same.length > ids.length * MAX_ENGLISH) return "it came in English";
  return Object.fromEntries(
    Object.entries(parsed.data).map(([id, { name: now, description }]) => {
      const name = now ?? last[id]?.name ?? null;
      return [id, list === "perks" && description ? { name, description } : { name }];
    }),
  );
}

/**
 * Every language's lists. Upstream is only asked for those that changed since they were saved, and
 * for no more once it doesn't answer: the next sync tries again. With `offline` it isn't asked at
 * all, with `refresh` for everything.
 */
export async function readLanguages(
  { download, saved, save }: LanguageSource,
  raw: RawData,
  issues: IssueLog,
  { offline = false, refresh = false } = {},
): Promise<Map<TranslatedCode, SavedLanguage>> {
  const languages = new Map<TranslatedCode, SavedLanguage>();
  let answering = !offline;
  for (const language of TRANSLATED) {
    const last = SavedLanguage.safeParse(await saved(language));
    const lists = last.success ? last.data : {};
    let changed = false;
    for (const list of LISTS) {
      const lastUpdate = dateOf(raw, list);
      if (!answering || (!refresh && lists[list]?.lastUpdate === lastUpdate)) continue;
      let answer: unknown;
      try {
        answer = await download(language, list);
      } catch (error) {
        answering = false;
        const why = error instanceof Error ? error.message : String(error);
        issues.warn(
          "language.unreachable",
          `No answer for the ${list} in "${language}" (${why}); this sync asks for no more translations and uses the saved ones`,
        );
        continue;
      }
      const entries = readList(answer, list, raw, lists[list]?.entries);
      if (typeof entries === "string") {
        issues.warn(
          "language.unusable",
          `The ${list} in "${language}" can't be used: ${entries}; ${lists[list] ? "the last ones are kept" : "their names stay English"}`,
        );
        continue;
      }
      lists[list] = { lastUpdate, entries };
      changed = true;
    }
    // One language at a time, so a sync cut short doesn't ask for it all again.
    if (changed) await save(language, lists);
    languages.set(language, lists);
  }
  return languages;
}

export interface LanguageResult {
  translation: Translation;
  state: Manifest["languages"][string];
  /** How many names and perk texts upstream has no usable words for: they stay English. */
  missing: { names: number; texts: number };
}

const NO_WORDS: LanguageWords = { decimal: ".", inputs: {}, keywords: {} };

/** A word that runs into the number or status effect after it, as in a dozen German and Polish texts. */
const NO_SPACE = /(?<=[\p{Script=Latin}\p{Script=Cyrillic}])(?=\{[A-Za-z]+\.)/gu;

/** The translations for the snapshot's entities; none for a language without a list of perks. */
export function buildLanguages(
  languages: ReadonlyMap<TranslatedCode, SavedLanguage>,
  raw: RawData,
  snapshot: Snapshot,
  overrides: Overrides,
  issues: IssueLog,
): LanguageResult[] {
  /** What the texts name that has no word in words.json, and in which languages. */
  const unknown = new Map<string, Set<string>>();
  const results: LanguageResult[] = [];

  for (const [language, lists] of languages) {
    if (lists.perks === undefined) {
      issues.warn(
        "language.missing",
        `There's no translation in "${language}": its perks were never fetched`,
      );
      continue;
    }
    const missing = { names: 0, texts: 0 };

    const names: Translation["names"] = {
      characters: {},
      perks: {},
      items: {},
      powers: {},
      addons: {},
      offerings: {},
      dlc: {},
    };
    for (const collection of Object.keys(LIST_OF) as (keyof typeof LIST_OF)[]) {
      const entries = lists[LIST_OF[collection]]?.entries ?? {};
      for (const { id, name: english } of Object.values(snapshot[collection])) {
        const name = cleanName(entries[id]?.name);
        if (name === null) {
          if (english !== null) missing.names++;
        } else if (name !== english) names[collection][id] = keepSigns(name);
      }
    }

    const words = overrides.words[language] ?? NO_WORDS;
    const texts: Translation["texts"] = {};
    for (const id of Object.keys(snapshot.perks)) {
      const english = raw.perks[id];
      const template = lists.perks.entries[id]?.description;
      if (!english || !template || template === english.description) {
        missing.texts++;
        continue;
      }
      for (const [, kind, name] of template.matchAll(PLACEHOLDER)) {
        const known = kind === "Keyword" ? words.keywords : kind === "Input" ? words.inputs : null;
        if (known === null || wordFor(known, name!) !== undefined) continue;
        const word = `${kind}.${name}`;
        unknown.set(word, (unknown.get(word) ?? new Set()).add(language));
      }
      const { html, unresolved } = renderDescription(
        template.replace(NO_SPACE, " "),
        english.tunables,
        {
          placeholders: overrides.text.placeholders,
          // A word that's missing here is as in English.
          inputs: { ...overrides.text.inputs, ...words.inputs },
          keywords: { ...overrides.text.keywords, ...words.keywords },
        },
        words.decimal,
      );
      // With a "?" in it, English says as much; the warning for that is the English text's.
      if (unresolved.length > 0) missing.texts++;
      else texts[id] = keepSigns(html);
    }

    results.push({
      translation: { version: 1, language, names, texts },
      state: LISTS.every((list) => lists[list]?.lastUpdate === dateOf(raw, list))
        ? "current"
        : "behind",
      missing,
    });
  }

  for (const [word, where] of unknown) {
    issues.warn(
      "language.unknown-word",
      `{${word}} has no word in ${[...where].join(", ")}; shown in English until added to overrides/words.json`,
    );
  }
  return results;
}
