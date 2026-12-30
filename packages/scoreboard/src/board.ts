/**
 * Where things sit on the end scoreboard, and whether a picture shows one at all.
 *
 * Measured at 2560 × 1440 with the game's menus at 100%. The game draws them to fit the screen (its
 * width or its height, whichever leaves them smaller), times the menu size in the player's own
 * settings: the title from the top left corner, the rows from the left edge and the vertical
 * middle. A picture doesn't say its menu size, so each is tried, and the scores tell which it is:
 * they're lined up on the right, so all five end where they should at one size only. Black bars
 * round the game (a 16:9 picture on a 16:10 or 21:9 screen) are trimmed first.
 *
 * Colours are judged against the red title rather than fixed levels, so a darker picture (HDR,
 * a dimmer capture) reads like a bright one: scripts/eval.ts measures both.
 */
import {
  FATE,
  fateSample,
  readFate,
  relief,
  type Fate,
  type FateRead,
  type FateSample,
} from "./fate.ts";
import type { Box, Rgba } from "./image.ts";

/** The size of the picture the layout is measured on. */
const MEASURED = { w: 2560, h: 1440 } as const;
/** The menu sizes tried, in percent: the game's go from 70 to 100, and this leaves some room. */
const SIZES = { least: 65, most: 105 } as const;
/** Each player's name line, from the vertical middle of the picture; the killer's is last. */
const NAME_LINES = [-381, -220, -59, 101, 262] as const;
/** The fate icon: centred on the name line, this far across, in a box this wide. */
const FATE_X = 341;
const FATE_SIDE = 56.5;
/**
 * The start of the red title. Only its first 118 px are judged: "SCOREBOARD" runs on to 470, but
 * the title is another word in another language, and any is at least this long.
 */
const TITLE: Box = { x: 129, y: 179, w: 118, h: 45 };
/**
 * Beside the title, where the end screens have no red at all: left of it, and the bands above
 * (the white "MATCH") and below. Red in-match scenes are red there too.
 */
const AROUND_TITLE: readonly Box[] = [
  { x: 70, y: 179, w: 48, h: 45 },
  { x: 129, y: 132, w: 118, h: 40 },
  { x: 129, y: 235, w: 118, h: 38 },
];
/** The title's middle red, as taken (SDR): 202–205 on every end screen measured. */
const TITLE_RED = 204;
/** A box in each player's row, across from the left edge and down from their name line. */
interface InRow {
  readonly x: number;
  readonly below: number;
  readonly w: number;
  readonly h: number;
}
/**
 * Each player's score: its digits end at x 1202, 61–95 below the name line. Digits, so the same in
 * every language. They're a see-through white, so grey, but the player's own, which are white.
 */
const SCORE: InRow = { x: 1106, below: 59, w: 106, h: 40 };
/** Where every score's last digit is, and the empty space right of it, where none has a digit. */
const LAST_DIGIT: InRow = { x: 1188, below: 61, w: 14, h: 34 };
const PAST_SCORE: InRow = { x: 1204, below: 61, w: 22, h: 34 };
/**
 * How far a digit's pixels are from the row behind it towards white. A grey score is 35–65% of the
 * way there on any background, so a bright sky behind the rows hides none.
 */
const SCORE_LIFT = 0.25;
/**
 * The least the five scores must come to (Score's `ends`, added up) at the size they fit best. Real
 * scoreboards came to 1.5 or more, and the page before one to 0.3. One with an item's description
 * over three of its scores came to 0.6: left out, or it would be taken for another match's.
 */
const LEAST_ENDS = 1;
/**
 * The player's own score: how white it is at least (Score's `white`), and how many times the next
 * whitest. On real scoreboards it was 95% of the way to white (73% on one dimmed to 60%), 1.6
 * times the next or more, and 1.27 times with a contrast filter on. The others were within 1.21
 * times of each other.
 */
const OWN = { white: 0.65, ahead: 1.25 } as const;
/**
 * Where each digit of a score is, left to right: five, with a gap for the thousands. A shorter
 * score leaves the first ones empty, as no score reaches six digits.
 */
const DIGITS: readonly InRow[] = [1056.5, 1084, 1122.5, 1150, 1177.5].map((x) => ({
  x,
  below: 59,
  w: 26,
  h: 40,
}));
/**
 * A digit's mark: its grid, how alike the same digit is, and how strongly it stands out against the
 * strongest of its score (less, and the place is empty). On two real matches, resized, dimmed and
 * compressed, a score's own digits were at least 0.80 alike, and two different ones at most 0.80,
 * but for 3 and 8 (0.86). Digits stood out by 0.72 or more, and empty places by 0.37 at most.
 */
const MARK = { across: 8, down: 12, alike: 0.8, shown: 0.55 } as const;
/**
 * Where a fate icon's white starts, as taken: its brightest pixels are 248–254, the row behind it
 * under 90. Set low between them, as a dimmed picture loses more of its white than of the title's
 * red (at 60% brightness, white keeps 58% and red 72%).
 */
const WHITE = 160;
/**
 * How much of the game's picture is ever read, from its left edge, as a share of its height: up to
 * the space right of the scores, at the largest menu size. A caller reading only part of a picture
 * to save work keeps at least this.
 */
export const KEEP = 1296 / MEASURED.h;
/** The most a black bar's brightest channel may be (compression leaves a little). */
const BAR = 12;

/** Where the scoreboard is drawn in an image. */
interface Layout {
  /** The top left corner of the game's picture. */
  readonly x: number;
  readonly y: number;
  /** The vertical middle of the game's picture. */
  readonly middle: number;
  /** How many of the image's pixels a measured one is. */
  readonly k: number;
}

/** The end scoreboard, found in a picture. */
export interface FoundBoard {
  readonly layout: Layout;
  /** The game's menu size, in percent. */
  readonly size: number;
  /** Which of the four survivors have a fate, top to bottom. */
  readonly marked: readonly boolean[];
  /** The player's own row: a survivor (0–3) or the killer (4); null when no score is clearly it. */
  readonly me: number | null;
}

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

/** Whether `n` pixels from (x, y), a step of (dx, dy) apart, are all bar-black. */
function black(image: Rgba, x: number, y: number, dx: number, dy: number, n: number): boolean {
  const { width, data } = image;
  for (let i = 0; i < n; i++) {
    const o = ((y + i * dy) * width + (x + i * dx)) * 4;
    if (Math.max(data[o]!, data[o + 1]!, data[o + 2]!) > BAR) return false;
  }
  return true;
}

/**
 * The game's picture inside `image`: all of it, or what's inside black bars. Bars count only in
 * matching pairs that leave a 16:9 picture, so a dark scene's edges are never taken for bars.
 * Found on the whole picture: a caller that reads only part of it finds the area first, and
 * passes it on in the part's own coordinates (it may reach past the part's edges).
 */
export function gameArea(image: Rgba): Box {
  const { width, height } = image;
  const whole = { x: 0, y: 0, w: width, h: height };
  const STEP = 4;
  const across = Math.floor(width / STEP);
  const down = Math.floor(height / STEP);
  // Most pictures have no bars: the top row and the left column say so at once.
  if (!black(image, 0, 0, STEP, 0, across) && !black(image, 0, 0, 0, STEP, down)) return whole;
  const count = (most: number, isBar: (i: number) => boolean) => {
    let i = 0;
    while (i < most && isBar(i)) i++;
    return i;
  };
  const top = count(height * 0.3, (y) => black(image, 0, y, STEP, 0, across));
  const bottom = count(height * 0.3, (y) => black(image, 0, height - 1 - y, STEP, 0, across));
  const left = count(width * 0.3, (x) => black(image, x, 0, 0, STEP, down));
  const right = count(width * 0.3, (x) => black(image, width - 1 - x, 0, 0, STEP, down));
  const pair = (a: number, b: number, size: number) =>
    Math.abs(a - b) <= Math.max(2, size * 0.01) ? Math.max(a, b) : 0;
  const v = pair(top, bottom, height);
  const h = pair(left, right, width);
  const inner = { x: h, y: v, w: width - 2 * h, h: height - 2 * v };
  if ((v === 0 && h === 0) || inner.w <= 0 || inner.h <= 0) return whole;
  return Math.abs(inner.w / inner.h - 16 / 9) <= 0.02 ? inner : whole;
}

function layoutAt(area: Box, size: number): Layout {
  const fitted = Math.min(area.w / MEASURED.w, area.h / MEASURED.h);
  return { x: area.x, y: area.y, middle: area.y + area.h / 2, k: (fitted * size) / 100 };
}

/** `box` as drawn, measured from the top left corner, as the title is. */
function fromCorner({ x, y, k }: Layout, box: Box): Box {
  return { x: x + box.x * k, y: y + box.y * k, w: box.w * k, h: box.h * k };
}

/** `box` as drawn, measured from the left edge and the vertical middle, as the rows are. */
function fromMiddle({ x, middle, k }: Layout, box: Box): Box {
  return { x: x + box.x * k, y: middle + box.y * k, w: box.w * k, h: box.h * k };
}

/** Calls `visit` with each pixel of `box`, kept inside the image. */
function each(image: Rgba, box: Box, visit: (r: number, g: number, b: number) => void): void {
  const { width, data } = image;
  const x0 = Math.max(0, Math.round(box.x));
  const y0 = Math.max(0, Math.round(box.y));
  const x1 = Math.min(width, Math.round(box.x + box.w));
  const y1 = Math.min(image.height, Math.round(box.y + box.h));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const o = (y * width + x) * 4;
      visit(data[o]!, data[o + 1]!, data[o + 2]!);
    }
  }
}

/** The box survivor `row`'s (0–3) fate icon sits in; row 4 is the killer's emblem. */
export function fateBox({ layout }: Pick<FoundBoard, "layout">, row: number): Box {
  const half = FATE_SIDE / 2;
  const y = NAME_LINES[row]! - half;
  return fromMiddle(layout, { x: FATE_X - half, y, w: FATE_SIDE, h: FATE_SIDE });
}

/** `part` of player `row`'s (0–4) score as drawn: all of it, or where it ends. */
function scoreBox(layout: Layout, row: number, part = SCORE): Box {
  const { x, below, w, h } = part;
  return fromMiddle(layout, { x, y: NAME_LINES[row]! + below, w, h });
}

const isRed = (r: number, g: number, b: number) => r >= 60 && r > 2 * Math.max(g, b);

/**
 * How bright the picture is against the measured one, judged by the red title (at most 1: a
 * brighter picture's whites are white already); null when there's no title.
 *
 * A title is red letters with only narrow gaps: on the end screens 93% of the columns of its
 * first 118 px hold red, and none of the area round it. Its middle red is 202–205 as taken; red
 * scenes in a match are darker, or red round it too. scripts/eval.ts measures this.
 */
function lightOf(image: Rgba, layout: Layout): number | null {
  const box = fromCorner(layout, TITLE);
  const x0 = Math.max(0, Math.round(box.x));
  const x1 = Math.min(image.width, Math.round(box.x + box.w));
  const y0 = Math.max(0, Math.round(box.y));
  const y1 = Math.min(image.height, Math.round(box.y + box.h));
  if (x1 - x0 < 4 || y1 - y0 < 4) return null;
  const reds = new Uint32Array(256);
  let red = 0;
  let lettered = 0;
  for (let x = x0; x < x1; x++) {
    let inColumn = 0;
    for (let y = y0; y < y1; y++) {
      const o = (y * image.width + x) * 4;
      const r = image.data[o]!;
      if (isRed(r, image.data[o + 1]!, image.data[o + 2]!)) {
        inColumn++;
        reds[r]!++;
      }
    }
    red += inColumn;
    if (inColumn >= 3) lettered++;
  }
  if (lettered / (x1 - x0) < 0.75) return null;
  if (AROUND_TITLE.some((around) => redShare(image, fromCorner(layout, around)) > 0.05)) {
    return null;
  }
  const middle = middleOf(reds, red);
  return middle < TITLE_RED / 2 ? null : Math.min(1, middle / TITLE_RED);
}

/** The value at the middle of `counts` (of `all` in all). */
function middleOf(counts: Uint32Array, all: number): number {
  let value = 0;
  for (let seen = 0; value < 256; value++) {
    seen += counts[value]!;
    if (seen * 2 >= all) break;
  }
  return value;
}

/** The share of `box`'s pixels that `is` true of; 0 for a box outside the image. */
function shareOf(image: Rgba, box: Box, is: (r: number, g: number, b: number) => boolean): number {
  let all = 0;
  let some = 0;
  each(image, box, (r, g, b) => {
    all++;
    if (is(r, g, b)) some++;
  });
  return all ? some / all : 0;
}

const redShare = (image: Rgba, box: Box) => shareOf(image, box, isRed);

/** A player's score as it looks at one layout. */
interface Score {
  /** Whether digits stand out from the rest of the box. */
  readonly shown: boolean;
  /** How well it ends where scores do: the digit in the last one's place, less any past it. */
  readonly ends: number;
  /** How white it is: 0 like the row behind it, 1 as white as this picture gets. */
  readonly white: number;
}

/**
 * Player `row`'s (0–4) score. On the real scoreboards digits cover 18–23% of every row's box; no
 * other screen measured had more than two such rows. Judged against the box's own middle, so it
 * holds on any background.
 */
function scoreAt(image: Rgba, layout: Layout, row: number, light: number): Score {
  const counts = new Uint32Array(256);
  let all = 0;
  each(image, scoreBox(layout, row), (r, g, b) => {
    all++;
    counts[Math.min(r, g, b)]!++;
  });
  if (all === 0) return { shown: false, ends: 0, white: 0 };
  const middle = middleOf(counts, all);
  const toWhite = Math.max(1, 255 * light - middle);
  const from = Math.ceil(middle + SCORE_LIFT * toWhite);
  let lifted = 0;
  for (let v = from; v < 256; v++) lifted += counts[v]!;
  const share = lifted / all;
  const digit = (r: number, g: number, b: number) => Math.min(r, g, b) >= from;
  const inside = shareOf(image, scoreBox(layout, row, LAST_DIGIT), digit);
  const past = shareOf(image, scoreBox(layout, row, PAST_SCORE), digit);
  // The brightest 5% of the box: the insides of its digits, clear of their softened edges.
  let brightest = 255;
  for (let seen = counts[255]!; seen < all * 0.05;) seen += counts[--brightest]!;
  return {
    shown: share > 0.06 && share < 0.45,
    ends: inside - past,
    white: (brightest - middle) / toWhite,
  };
}

/** The row whose score is white where the others are grey: the player's own; null if none is. */
function ownRow(scores: readonly Score[]): number | null {
  const [most, next] = scores
    .map((score, row) => ({ row, white: score.shown ? score.white : 0 }))
    .sort((a, b) => b.white - a.white);
  const clear = most!.white >= OWN.white && most!.white >= OWN.ahead * next!.white;
  return clear ? most!.row : null;
}

/**
 * Whether a white, icon-sized mark sits in `box`: some of it white (for how `light` the picture
 * is), most of it not. On the real scoreboards a fate is 11–24% white; the game seen mid-match
 * never had all four rows so.
 */
function marked(image: Rgba, box: Box, light: number): boolean {
  const inner = {
    x: box.x + box.w / 12,
    y: box.y + box.h / 12,
    w: (box.w * 5) / 6,
    h: (box.h * 5) / 6,
  };
  const least = WHITE * light;
  const share = shareOf(image, inner, (r, g, b) => Math.min(r, g, b) > least);
  return share > 0.05 && share < 0.4;
}

const SURVIVORS = [0, 1, 2, 3] as const;
/** Every player's row: the four survivors, then the killer. */
const PLAYERS = [...SURVIVORS, 4] as const;

/**
 * The end scoreboard in `image`, or null when it doesn't show one: the red title is there, the
 * rows show scores (all but one at least, as a player who left could be odd) that end where they
 * should, and at least one survivor has a fate. Each is independent evidence; none relies on the
 * title's words, so any game language reads. The match-details page before it has the title but
 * neither scores nor fates. scripts/eval.ts measures it on labelled screenshots. `area` is the
 * game's picture (gameArea), found here when left out.
 */
export function findBoard(image: Rgba, area: Box = gameArea(image)): FoundBoard | null {
  let best: { size: number; layout: Layout; light: number; scores: Score[]; ends: number } | null =
    null;
  for (let size: number = SIZES.least; size <= SIZES.most; size++) {
    const layout = layoutAt(area, size);
    const light = lightOf(image, layout);
    if (light === null) continue;
    const scores = PLAYERS.map((row) => scoreAt(image, layout, row, light));
    const ends = scores.reduce((sum, score) => sum + score.ends, 0);
    if (ends > (best?.ends ?? LEAST_ENDS)) best = { size, layout, light, scores, ends };
  }
  if (!best) return null;
  const { size, layout, light, scores } = best;
  if (scores.filter((score) => score.shown).length < 4) return null;
  const fates = SURVIVORS.map((row) => marked(image, fateBox({ layout }, row), light));
  return fates.includes(true) ? { layout, size, marked: fates, me: ownRow(scores) } : null;
}

/** Each survivor row's fate on `board`, found in `image`, read with the player's `samples`. */
export function readFates(
  image: Rgba,
  board: FoundBoard,
  samples: readonly FateSample[],
): FateRow[] {
  const rows = board.marked.map((marked, row): FateRow => ({
    row,
    box: fateBox(board, row),
    marked,
    read: undefined,
  }));
  return rereadFates(image, rows, samples);
}

/** `rows` of `image` read again, with other samples than they were read with. */
export function rereadFates<Row extends FateRow>(
  image: Rgba,
  rows: readonly Row[],
  samples: readonly FateSample[],
): Row[] {
  return rows.map((r) => ({ ...r, read: r.marked ? readFate(image, r.box, samples) : undefined }));
}

/**
 * Only the part of `image` round the icons of `rows`, with the rows' boxes moved to where they are
 * in it: all it takes to name an icon and to read them again (nameFate, withoutRivals,
 * rereadFates), so the rest of a large picture needn't be kept for that.
 */
export function fateStrip(
  image: Rgba,
  rows: readonly FateRow[],
): { readonly image: Rgba; readonly rows: FateRow[] } {
  // An icon is looked for a little to each side of its box, and a pixel blends with the next.
  const round = rows.map(({ box }) => ({ box, by: Math.max(2, box.w * FATE.slack) + 1 }));
  const x = Math.max(0, Math.floor(Math.min(...round.map(({ box, by }) => box.x - by))));
  const y = Math.max(0, Math.floor(Math.min(...round.map(({ box, by }) => box.y - by))));
  const right = Math.ceil(Math.max(...round.map(({ box, by }) => box.x + box.w + by)));
  const bottom = Math.ceil(Math.max(...round.map(({ box, by }) => box.y + box.h + by)));
  const width = Math.min(image.width, right) - x;
  const height = Math.min(image.height, bottom) - y;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    const from = ((y + row) * image.width + x) * 4;
    const to = row * width * 4;
    for (let i = 0; i < width * 4; i++) data[to + i] = image.data[from + i]!;
  }
  return {
    image: { width, height, data },
    rows: rows.map((r) => ({ ...r, box: { ...r.box, x: r.box.x - x, y: r.box.y - y } })),
  };
}

/**
 * The five scores of `board`, found in `image`, as numbers to compare: two pictures of one match's
 * scoreboard have the same mark (sameBoard), whenever each was taken and whichever fates show, and
 * two matches don't, as their scores differ.
 */
export function boardMark(image: Rgba, { layout }: FoundBoard): number[] {
  return PLAYERS.flatMap((row) => {
    const digits = DIGITS.map((at) =>
      Array.from(relief(image, scoreBox(layout, row, at), MARK.across, MARK.down)),
    );
    // Against the score's strongest digit, so a dimmed picture's mark is the same.
    const most = Math.max(...digits.map(lengthOf), 1e-9);
    return digits.flatMap((digit) => digit.map((v) => v / most));
  });
}

/**
 * Whether two marks are of one match's scoreboard, judged by `rows`: while others still play,
 * only the scores of survivors who are out have stopped changing. Scores are compared digit by
 * digit, as two matches' can differ in just one: with one score to go by, all must be the same,
 * and each further one leaves room for a digit misread over a bright background.
 */
export function sameBoard(
  a: readonly number[],
  b: readonly number[],
  rows: readonly number[] = PLAYERS,
): boolean {
  if (a.length !== b.length || rows.length === 0) return false;
  const size = MARK.across * MARK.down;
  let differing = 0;
  for (const row of rows) {
    for (let digit = 0; digit < DIGITS.length; digit++) {
      const from = (row * DIGITS.length + digit) * size;
      if (!sameDigit(a.slice(from, from + size), b.slice(from, from + size))) differing++;
    }
  }
  return differing < rows.length;
}

/** Whether two places of a score hold the same digit, or are both empty. */
function sameDigit(a: readonly number[], b: readonly number[]): boolean {
  const lengths = lengthOf(a) * lengthOf(b);
  const shown = lengthOf(a) >= MARK.shown;
  if (shown !== lengthOf(b) >= MARK.shown) return false;
  return !shown || a.reduce((sum, v, i) => sum + v * b[i]!, 0) >= MARK.alike * lengths;
}

const lengthOf = (values: readonly number[]) =>
  Math.sqrt(values.reduce((sum, v) => sum + v * v, 0));

/** The sample naming `row`'s icon `fate` makes, to keep with the others. */
export function nameFate(image: Rgba, row: FateRow, fate: Fate): FateSample {
  return fateSample(image, row.box, fate);
}
