/**
 * Room for the game's names. In German or Russian one word can be twice as long as any English one,
 * so where a name stands in a narrow box, its longest word sets the size: see `fit-*` and `.names`
 * in theme.css.
 */

// Letters go by their code here, not by \p{sc=Han} and the like: a browser takes so long to build
// those that the first roll would wait for it.

/**
 * Words, with what a line can end after. The dots stand between a foreign name's parts in Asia; a
 * quotation mark after one keeps both parts on one line.
 */
const WORDS = /(?:[^ \u3000・･·‧•-]|[・･·‧•](?=["“”]))+[ \u3000・･·‧•-]?/gu;
/**
 * In Chinese and Japanese a line can end after almost any letter, but katakana (30a0 to 30ff)
 * spells out words.
 */
const PIECES =
  /[\u30a0-\u30ff]+|[\u3001-\u309f\u3400-\u9fff\uff01-\uff64]|[^\u3001-\u30ff\u3400-\u9fff\uff01-\uff64]+/gu;
const CHINESE_OR_JAPANESE = /[\u3040-\u30ff\u3400-\u9fff]/u;
const ASIAN = /[\u3000-\u9fff\uac00-\ud7a3\uff00-\uffef]/u;

/**
 * How wide a letter is in the display font's bold, in ems, and rather more than less. Russian and
 * Asian letters come from the system's own fonts, and theme.css sets the Asian ones smaller.
 */
function width(letter: string): number {
  if (ASIAN.test(letter)) return 0.9;
  if (/[ijlłftr1'’\s.,:;!|()/-]/i.test(letter)) return 0.3;
  const russian = /[\u0400-\u04ff]/u.test(letter);
  const plain = /[mwжмфшщыю]/i.test(letter) ? 0.66 : russian ? 0.5 : 0.45;
  return letter === letter.toLowerCase() ? plain : plain + 0.05;
}
const across = (word: string) => [...word].reduce((sum, letter) => sum + width(letter), 0);

/**
 * A name's words, each with the space behind it: a line can end after any of them. Chinese and
 * Japanese come in single letters, or with `whole` together up to the next space or dot too.
 */
export const wordsOf = (name: string, whole = false): string[] =>
  (name.match(WORDS) ?? []).flatMap((word) =>
    !whole && CHINESE_OR_JAPANESE.test(word) ? (word.match(PIECES) ?? []) : [word],
  );

/**
 * How wide a name's longest word is, in ems. `whole` is for a headline, as for `wordsOf`; `end` is
 * what always stands right after the last word.
 */
export function widestWord(name: string, { whole = false, end = 0 } = {}): number {
  const widths = wordsOf(name, whole).map((word) => across(word.trim()));
  if (widths.length > 0) widths[widths.length - 1]! += end;
  return Math.round(Math.max(1, ...widths) * 100) / 100;
}

/** How wide a whole name is, in ems, where it has only one line. */
export const wholeWidth = (name: string) => Math.round(Math.max(1, across(name)) * 100) / 100;

/**
 * How wide the longest words of names in columns are together, in ems: `--all` of `.names` in
 * theme.css. As there, no column counts for less than 4.8.
 */
export function widestRow(names: readonly string[], columns: number): number {
  const widest = Array<number>(columns).fill(4.8);
  names.forEach((name, i) => {
    widest[i % columns] = Math.max(widest[i % columns]!, widestWord(name));
  });
  return Math.round(widest.reduce((sum, width) => sum + width) * 100) / 100;
}
