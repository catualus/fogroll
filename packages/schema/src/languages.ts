/**
 * The languages the game's names and perk texts can be shown in: English, and those upstream has.
 * The game also comes in Italian, Thai, Turkish, Simplified Chinese and Latin American Spanish,
 * for which upstream answers in English.
 *
 * Apart from the schema, so the website and the helper can use it without zod.
 */

/** `code` is upstream's, and a language tag (BCP 47) for `lang`; `name` is what it calls itself. */
export const LANGUAGES = [
  { code: "en", name: "English" },
  { code: "de", name: "Deutsch" },
  { code: "es", name: "Español (España)" },
  { code: "fr", name: "Français" },
  { code: "pl", name: "Polski" },
  { code: "pt-BR", name: "Português (Brasil)" },
  { code: "ru", name: "Русский" },
  { code: "ja", name: "日本語" },
  { code: "ko", name: "한국어" },
  { code: "zh-TW", name: "繁體中文" },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]["code"];
/** A language that needs a translation: every one but English. */
export type TranslatedCode = Exclude<LanguageCode, "en">;

export function isLanguage(code: unknown): code is LanguageCode {
  return LANGUAGES.some((language) => language.code === code);
}

/**
 * The language to use for one a browser ("de-AT") or the game ("pt-BR") names, or null when there's
 * none: for a language the game has but upstream doesn't, English is nearer to what the player sees
 * than another country's words.
 */
export function matchLanguage(tag: string): LanguageCode | null {
  const [language = "", ...rest] = tag.toLowerCase().split(/[-_]/);
  switch (language) {
    case "es":
      // Spain's: the game has other names for Latin America.
      return rest.every((part) => part === "es") ? "es" : null;
    case "pt":
      // Brazil's: the game has no other Portuguese.
      return rest.length === 0 || rest.includes("br") ? "pt-BR" : null;
    case "zh":
      // Traditional Chinese: written out, or by where it's used.
      if (rest.includes("hans")) return null;
      return rest.some((part) => ["hant", "tw", "hk", "mo"].includes(part)) ? "zh-TW" : null;
    default:
      return isLanguage(language) ? language : null;
  }
}
