/**
 * The language of the game's names and perk texts. Fogroll's own words are English.
 *
 * At first it's the browser's, where there's a translation for it, until the person picks one:
 * that choice is remembered on this device. A language's words are a file of their own, loaded
 * when names are first shown in it.
 */
import type { Translation } from "@fogroll/schema";
import { LANGUAGES, matchLanguage, type LanguageCode } from "@fogroll/schema/languages";
import { siteFile } from "./site.ts";

export const LANGUAGE_KEY = "fogroll:language";

export class Language {
  /** What there is to pick: English, and the languages this build has the words of. */
  readonly all: readonly (typeof LANGUAGES)[number][];
  /** The one picked: shown already, or on its way. */
  picked = $state<LanguageCode>("en");
  /** The words shown; null for English, which the game data itself is in. */
  words = $state.raw<Translation | null>(null);
  /** The language names are in, for their `lang`. */
  readonly shown = $derived((this.words?.language ?? "en") as LanguageCode);
  /** The language that was just picked in vain: its words couldn't be loaded. */
  failed = $state<LanguageCode | null>(null);
  readonly #files: ReadonlyMap<string, string>;
  /** The words loaded this visit, or on their way. */
  readonly #loads = new Map<LanguageCode, Promise<Translation | null>>();
  /** The one asked for last. It stays so when its words don't load, unlike the one picked. */
  #wanted: LanguageCode = "en";
  #started = false;

  constructor(files: readonly { code: string; file: string }[]) {
    this.#files = new Map(files.map(({ code, file }) => [code, file]));
    this.all = LANGUAGES.filter(({ code }) => code === "en" || this.#files.has(code));
  }

  /** Reads which language to start with. Safe to call more than once. */
  start() {
    if (this.#started) return;
    this.#started = true;
    this.picked = this.#wanted = this.#chosen();
  }

  /**
   * Has the names in the language to start with, or in English when its words don't load. Called
   * again, it tries that language again.
   */
  async ready() {
    this.start();
    await this.#show(this.#wanted);
  }

  /** The person's choice, for this visit and later ones. */
  async pick(code: LanguageCode) {
    try {
      localStorage.setItem(LANGUAGE_KEY, code);
    } catch {
      // Private mode: the choice lasts for this visit only.
    }
    await this.#show(code, true);
  }

  /** Another tab changed the choice. */
  follow() {
    if (this.#started) void this.#show(this.#chosen());
  }

  #chosen(): LanguageCode {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(LANGUAGE_KEY);
    } catch {
      // Private mode: it's the browser's, then.
    }
    const code = saved ?? matchLanguage(navigator.language || "en");
    return this.all.find((language) => language.code === code)?.code ?? "en";
  }

  async #show(code: LanguageCode, asked = false) {
    this.#wanted = code;
    if (asked) {
      this.picked = code;
      this.failed = null;
    }
    try {
      const words = await this.#load(code);
      // Another one may have been picked meanwhile.
      if (this.#wanted !== code) return;
      this.words = words;
      this.picked = code;
      this.failed = null;
    } catch {
      if (this.#wanted !== code) return;
      this.picked = this.shown;
      if (asked) this.failed = code;
    }
  }

  #load(code: LanguageCode): Promise<Translation | null> {
    const file = this.#files.get(code);
    if (file === undefined) return Promise.resolve(null);
    let load = this.#loads.get(code);
    if (!load) {
      // Checked against the schema when the site was built, like the game data.
      load = siteFile<Translation>(`/${file}`);
      this.#loads.set(code, load);
      // One that failed isn't kept: picking the language again tries again.
      load.catch(() => this.#loads.delete(code));
    }
    return load;
  }
}
