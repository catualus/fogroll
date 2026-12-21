/**
 * Where things sit on the end scoreboard, and whether a picture shows one at all. Measured at
 * 2560 × 1440 (PLAN.md §8.8) and scaled by the picture's height, which assumes the game scales
 * its menus with the height; other sizes and aspect ratios are still to be checked.
 */
import { fateSample, readFate, type Fate, type FateRead, type FateSample } from "./fate.ts";
import type { Box, Rgba } from "./image.ts";

/** The height the layout was measured at. */
const MEASURED = 1440;
/** Each player's name line, top to bottom; the killer's is last. */
const NAME_LINES = [396, 533, 670, 806, 943] as const;
/** The fate icon: centred on the name line, this far across, in a box this wide. */
const FATE_X = 290;
const FATE_SIDE = 48;
/** The red "SCOREBOARD" title. */
const TITLE: Box = { x: 110, y: 152, w: 290, h: 38 };

/** One survivor's row as read: where its fate icon is, and what it says, if known. */
export interface FateRow {
  /** 0–3, top to bottom. */
  readonly row: number;
  readonly box: Box;
  /** False when there's no icon-like mark there (a row left empty). */
  readonly marked: boolean;
  /** Undefined when no learned fate clearly matches: the one to ask about. */
  readonly read: FateRead | undefined;
}

function scaled(image: Rgba, box: Box): Box {
  const k = image.height / MEASURED;
  return { x: box.x * k, y: box.y * k, w: box.w * k, h: box.h * k };
}

/** The share of `box`'s pixels that pass `test`, looked at every pixel. */
function share(image: Rgba, box: Box, test: (r: number, g: number, b: number) => boolean): number {
  const { width, data } = image;
  const x0 = Math.max(0, Math.round(box.x));
  const y0 = Math.max(0, Math.round(box.y));
  const x1 = Math.min(width, Math.round(box.x + box.w));
  const y1 = Math.min(image.height, Math.round(box.y + box.h));
  let hits = 0;
  let all = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const o = (y * width + x) * 4;
      all++;
      if (test(data[o]!, data[o + 1]!, data[o + 2]!)) hits++;
    }
  }
  return all ? hits / all : 0;
}

/** The box survivor `row`'s (0–3) fate icon sits in; row 4 is the killer's emblem. */
export function fateBox(image: Rgba, row: number): Box {
  const y = NAME_LINES[row]!;
  return scaled(image, {
    x: FATE_X - FATE_SIDE / 2,
    y: y - FATE_SIDE / 2,
    w: FATE_SIDE,
    h: FATE_SIDE,
  });
}

/**
 * Whether a white, icon-sized mark sits in `box`: some of it bright white, most of it not. On the
 * real scoreboards a fate is 12–24% white; the game seen mid-match never had all four rows so.
 */
function marked(image: Rgba, box: Box): boolean {
  const inner = {
    x: box.x + box.w / 12,
    y: box.y + box.h / 12,
    w: (box.w * 5) / 6,
    h: (box.h * 5) / 6,
  };
  const white = share(image, inner, (r, g, b) => Math.min(r, g, b) > 190);
  return white > 0.05 && white < 0.4;
}

/**
 * Whether `image` is the end scoreboard: the red title is there and at least one survivor row
 * has a fate. The match-details page before it has the title but no fates. Checked on 129
 * screenshots: the 4 scoreboards pass, the rest don't.
 */
export function isEndScoreboard(image: Rgba): boolean {
  const red = share(image, scaled(image, TITLE), (r, g, b) => r > 170 && g < 90 && b < 90);
  if (red < 0.25) return false;
  return [0, 1, 2, 3].some((row) => marked(image, fateBox(image, row)));
}

/** Each survivor row's fate, read with the player's `samples`; empty if it isn't a scoreboard. */
export function readFates(image: Rgba, samples: readonly FateSample[]): FateRow[] {
  if (!isEndScoreboard(image)) return [];
  return [0, 1, 2, 3].map((row) => {
    const box = fateBox(image, row);
    const mark = marked(image, box);
    return { row, box, marked: mark, read: mark ? readFate(image, box, samples) : undefined };
  });
}

/** The sample naming `row`'s icon `fate` makes, to keep with the others. */
export function nameFate(image: Rgba, row: FateRow, fate: Fate): FateSample {
  return fateSample(image, row.box, fate);
}
