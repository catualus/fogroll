/**
 * Breaks a name into lines for a canvas, which can't by itself: as large as its place allows, and
 * where a reader would.
 */
import { wordsOf } from "@fogroll/theme/names.ts";

export interface Lines {
  text: string[];
  size: number;
}

export interface Place {
  width: number;
  height: number;
  /** The largest the name may be. */
  size: number;
  /** From one line to the next, in ems. */
  leading: number;
}

/**
 * What no line starts with: closing marks, which in French can have a space before them, and the
 * small letters of Japanese, which belong to the one before.
 */
const NEVER_FIRST =
  /^[\s:;,.!?%»”’)\]\u3001\u3002\u300d\u300f\u3005\uff01\uff09\uff0c\uff1a\uff1f・･·‧•-]|^[ぁぃぅぇぉっゃゅょァィゥェォッャュョー]/u;
/** What no line ends with. */
const NEVER_LAST = /[«\u300c\u300e\uff08]\s*$/u;
/** Spaces and marks. Only Japanese and Chinese can break without one. */
const PAUSE = /[\s\u3001\u3002\uff0c\uff1a・･·‧•-]$/u;
/**
 * In those two, what belongs to the word before it: a few letters of hiragana, 的, and in Japanese
 * one kanji alone after another or after katakana.
 */
const ENDING = /^(?:[\u3041-\u309f]{1,3}|的)$/u;
const ONE_KANJI = /^[\u3400-\u9fff]$/u;
const KANJI_OR_KATAKANA = /[\u3400-\u9fff\u30a1-\u30fa\u30fc]$/u;
/** Kanji on both sides, but not after 的 or 用, which end what they belong to. */
const AMONG_KANJI = /(?![的用])[\u3400-\u9fff]\n[\u3400-\u9fff]/u;
const AMONG_KATAKANA = /[\u30a1-\u30fa\u30fc]\n[\u30a1-\u30fa\u30fc]/u;
/** One or two letters. */
const BIT = /^.{1,2}$/u;

/** How well a line can start with a word: best with 1, never with 0. */
function startsWell(word: string, before: string, lang: string): number {
  if (NEVER_FIRST.test(word) || NEVER_LAST.test(before)) return 0;
  if (PAUSE.test(before)) return 1;
  if (ENDING.test(word)) return 0;
  if (lang === "ja" && ONE_KANJI.test(word) && KANJI_OR_KATAKANA.test(before)) return 0;
  // Two words in the same letters are often halves of one. A bit of katakana next to more nearly
  // always is: the browser doesn't know the word.
  const both = `${before}\n${word}`;
  if (AMONG_KATAKANA.test(both)) return BIT.test(before) || BIT.test(word) ? 0.75 : 0.85;
  return AMONG_KANJI.test(both) ? 0.85 : 1;
}

/** Words that stay on one line. */
interface Part {
  text: string;
  /** How well a line can start with it. */
  start: number;
}

/**
 * The parts of a name. With `whole`, Chinese and Japanese break at spaces and dots alone, which is
 * best for a person's name.
 */
function partsOf(name: string, lang: string, whole: boolean): Part[] {
  // They have no spaces between words, but a browser knows where one ends.
  const words =
    !whole && /^(ja|zh)/.test(lang) && "Segmenter" in Intl
      ? Array.from(
          new Intl.Segmenter(lang, { granularity: "word" }).segment(name),
          ({ segment }) => segment,
        )
      : wordsOf(name, whole);
  const parts: Part[] = [];
  words.forEach((text, i) => {
    const start = i > 0 ? startsWell(text, words[i - 1]!, lang) : 1;
    if (start > 0) parts.push({ text, start });
    else parts[parts.length - 1]!.text += text;
  });
  return parts;
}

interface Way {
  text: string[];
  /** How well its lines start, all taken together. */
  start: number;
}

/** Every way to break the parts into so many lines. */
function* ways(parts: readonly Part[], count: number): Generator<Way> {
  const line = (from: readonly Part[]) =>
    from
      .map((part) => part.text)
      .join("")
      .trim();
  if (count === 1) return yield { text: [line(parts)], start: 1 };
  for (let at = 1; at <= parts.length - count + 1; at++) {
    for (const rest of ways(parts.slice(at), count - 1)) {
      yield {
        text: [line(parts.slice(0, at)), ...rest.text],
        start: parts[at]!.start * rest.start,
      };
    }
  }
}

/** `measure` says how wide words are at a size of 1. */
export function breakName(
  name: string,
  { lang, whole = false }: { lang: string; whole?: boolean },
  measure: (words: string) => number,
  { width, height, size: largest, leading }: Place,
): Lines {
  const parts = partsOf(name, lang, whole);
  let best = { text: [name], size: 0, worth: 0 };
  for (let count = 1; count <= Math.min(3, parts.length); count++) {
    let way = best;
    let most = -Infinity;
    for (const { text, start } of ways(parts, count)) {
      const widest = Math.max(...text.map(measure));
      const size = Math.min(largest, width / widest, height / (1 + (count - 1) * leading));
      const worth = size * start;
      // Best after a colon, and else with lines about as long as each other.
      const good = worth * (/[:\uff1a]$/u.test(text[0]!) ? 1.15 : 1) - widest / 100;
      if (good > most) [way, most] = [{ text, size, worth }, good];
    }
    // Another line has to make the name a good deal larger.
    if (way.worth > best.worth * 1.12) best = way;
  }
  return { text: best.text, size: Math.floor(best.size) };
}
