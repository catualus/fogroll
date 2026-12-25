/**
 * Finding perks and characters by what people type: any case, with or without the accents, hyphens,
 * apostrophes and quotes. The game writes apostrophes both ways ("Dead Man’s Switch", "Franklin's
 * Demise"), and phones type the curly one where a PC's keyboard has the straight.
 *
 * In other languages also with or without the dot in ドワイト・フェアフィールド, in either of
 * Japanese's syllable scripts, and with plain letters for ł, ß and œ.
 */
export const fold = (text: string) =>
  text
    // Taken apart, a letter's accent can go, and full-width signs become the usual ones.
    .normalize("NFKD")
    .replace(/[\p{M}\p{Pd}\p{Pi}\p{Pf}'"„‚「」『』《》〈〉·・‧•]/gu, "")
    .toLowerCase()
    .replace(/[łßœæ]/g, (letter) => WRITTEN_OUT[letter]!)
    .replace(/[ぁ-ゖ]/g, (hiragana) => String.fromCharCode(hiragana.charCodeAt(0) + KATAKANA));

/** The letters that don't come apart into a plain one and its accent. */
const WRITTEN_OUT: Record<string, string> = { ł: "l", ß: "ss", œ: "oe", æ: "ae" };
/** From a hiragana character to the same one in katakana. */
const KATAKANA = "ア".charCodeAt(0) - "あ".charCodeAt(0);

/** The words of a search, each to be found somewhere in what's searched; none for an empty one. */
export const words = (query: string) => fold(query).split(/\s+/).filter(Boolean);

/** For the search fields: a phone would make everyday words of the names ("Nea" into "Near"). */
export const asTyped = { autocorrect: "off", autocapitalize: "off", spellcheck: false } as const;
