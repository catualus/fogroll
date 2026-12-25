/**
 * The language of the game's names. The game's settings say which one it's played in (without them
 * it's likely the one Windows is in), and the names follow that unless the player picks another.
 * Fogroll's own words are English.
 *
 * They come from the website like the game data: a file for each language, the last one used kept
 * on disk for starts without a connection.
 */
import type { Translation } from "@fogroll/schema";
import { LANGUAGES, matchLanguage, type LanguageCode } from "@fogroll/schema/languages";
import { loadText, saveText } from "./bridge.ts";
import { SITE, type DataMeta } from "./data.ts";
import type { Helper } from "./helper.svelte.ts";
import type { LanguageChoice } from "./settings.ts";

/** A language's names, and the file they're from: other names come under another file name. */
interface Words {
  file: string;
  words: Translation;
}

type Uses = Pick<Helper, "data" | "game" | "saveSettings">;

export class Language {
  readonly #helper: Uses;
  choice = $state<LanguageChoice>("game");
  /** The game's settings were found, and say what it's played in. */
  readonly fromGame = $derived.by(() => this.#helper.game.language !== null);
  /** The game's, or else that of Windows; null for one there are no names in. */
  readonly own = $derived.by(() => matchLanguage(this.#helper.game.language ?? navigator.language));
  /** The one the names should be in. */
  readonly wanted = $derived(this.choice === "game" ? (this.own ?? "en") : this.choice);
  #held = $state.raw<Words | null>(null);
  /** What the names are in now; null for English, which the game data itself is in. */
  readonly words = $derived(this.#held?.words ?? null);
  /** The language the names are in now, for their `lang`. */
  readonly shown = $derived((this.words?.language ?? "en") as LanguageCode);
  /** The names in the language wanted couldn't be loaded; the last ones stay until they can. */
  failed = $state(false);
  /** The languages the site has the names in. */
  readonly all = $derived.by(() => {
    const files = this.#helper.data?.meta.languages ?? [];
    return LANGUAGES.filter((l) => l.code === "en" || files.some((file) => file.code === l.code));
  });
  /** The language last looked for. */
  #asked: LanguageCode = "en";

  constructor(helper: Uses) {
    this.#helper = helper;
  }

  /** The player's choice. */
  pick(choice: LanguageChoice) {
    this.choice = choice;
    this.#helper.saveSettings();
    this.again();
  }

  /** Looks for the names now, also after it failed. */
  again() {
    const meta = this.#helper.data?.meta;
    if (meta) void this.load(meta);
  }

  /** The game has something new to say, which may be its language. */
  follow() {
    if (this.wanted !== this.#asked) this.again();
  }

  /** Uses the names kept on disk, if they're in the language wanted. */
  async open() {
    const kept = await readKept();
    if (kept?.words.language === this.wanted) this.#held = kept;
  }

  /** Has the names in the language wanted, from the site if they're not here yet. Never fails. */
  async load(meta: DataMeta): Promise<void> {
    const wanted = this.wanted;
    this.#asked = wanted;
    const file = meta.languages?.find(({ code }) => code === wanted)?.file;
    if (wanted === "en" || file === undefined) {
      this.#held = null;
      this.failed = false;
      return;
    }
    if (this.#held?.file === file) {
      this.failed = false;
      return;
    }
    const kept = await readKept();
    const words = kept?.file === file ? kept : await fetchWords(file, wanted).catch(() => null);
    // Another one may be wanted by now.
    if (this.wanted !== wanted) return;
    this.failed = words === null;
    // Older names in the same language still fit: only what's new in the game stays English.
    this.#held = words ?? (kept?.words.language === wanted ? kept : this.#held);
    if (words && words !== kept) {
      // Without a copy, only a start without a connection has the names in English.
      await saveText("words-cache.json", JSON.stringify(words)).catch(() => {});
    }
  }
}

/** A light check: the site validated it when it was built. */
function isTranslation(value: unknown): value is Translation {
  const v = value as Partial<Translation> | null;
  const holds = (part: unknown) => typeof part === "object" && part !== null;
  return v?.version === 1 && typeof v.language === "string" && holds(v.names) && holds(v.texts);
}

async function readKept(): Promise<Words | null> {
  try {
    const kept = JSON.parse((await loadText("words-cache.json")) ?? "null") as Words | null;
    return typeof kept?.file === "string" && isTranslation(kept.words) ? kept : null;
  } catch {
    return null;
  }
}

async function fetchWords(file: string, language: LanguageCode): Promise<Words> {
  const response = await fetch(`${SITE}/${file}`, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`The site answered HTTP ${response.status}.`);
  const words: unknown = await response.json();
  if (!isTranslation(words) || words.language !== language) {
    throw new Error("The names aren't in the expected format.");
  }
  return { file, words };
}
