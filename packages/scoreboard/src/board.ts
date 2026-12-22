/**
 * Where things sit on the end scoreboard, and whether a picture shows one at all. Measured at
 * 2560 × 1440 and scaled by the picture's height, which assumes the game scales its menus with the
 * height. Black bars round the game (a 16:9 picture on a 16:10 or 21:9 screen) are trimmed first.
 *
 * Colours are judged against the red title rather than fixed levels, so a darker picture (HDR,
 * a dimmer capture) reads like a bright one: scripts/eval.ts measures both.
 *
 * Everything read lies left of x = 1030 (of 2560): a caller may keep only that much (KEEP).
 */
import {
  FATE,
  fateSample,
  readFate,
  whiteness,
  type Fate,
  type FateRead,
  type FateSample,
} from "./fate.ts";
import type { Box, Rgba } from "./image.ts";

/** The height the layout was measured at. */
const MEASURED = 1440;
/** Each player's name line, top to bottom; the killer's is last. */
const NAME_LINES = [396, 533, 670, 806, 943] as const;
/** The fate icon: centred on the name line, this far across, in a box this wide. */
const FATE_X = 290;
const FATE_SIDE = 48;
/**
 * The start of the red title. Only its first 100 px are judged: "SCOREBOARD" runs on to 400, but
 * the title is another word in another language, and any is at least this long.
 */
const TITLE: Box = { x: 110, y: 152, w: 100, h: 38 };
/**
 * Beside the title, where the end screens have no red at all: left of it, and the bands above
 * (the white "MATCH") and below. Red in-match scenes are red there too.
 */
const AROUND_TITLE: readonly Box[] = [
  { x: 60, y: 152, w: 40, h: 38 },
  { x: 110, y: 112, w: 100, h: 34 },
  { x: 110, y: 200, w: 100, h: 32 },
];
/** The title's middle red, as taken (SDR): 202–205 on every end screen measured. */
const TITLE_RED = 204;
/**
 * Each player's score: right-aligned at x 1021, its digits 52–80 below the name line. Digits, so
 * the same in every language. Light grey (170–190) but the player's own, which is white.
 */
const SCORE = { x: 940, w: 90, below: 50, h: 34 } as const;
/**
 * A score's mark: its grid, fine enough to keep digits apart, and how alike the same score is.
 * On two real matches, resized, dimmed and compressed, one score was at least 0.91 alike and two
 * different ones at most 0.85.
 */
const MARK = { across: 45, down: 17, alike: 0.88 } as const;
/** How far above the rest of its box a digit's pixels are, as taken (the row behind is 45–85). */
const SCORE_LIFT = 60;
/**
 * Where a fate icon's white starts, as taken: its brightest pixels are 248–254, the row behind it
 * under 90. Set low between them, as a dimmed picture loses more of its white than of the title's
 * red (at 60% brightness, white keeps 58% and red 72%).
 */
const WHITE = 160;
/**
 * How much of the game's picture is ever read, from its left edge, as a share of its height (the
 * layout scales by height): the scores end by x = 1030 of the measured 2560 × 1440, and this
 * leaves room to spare. A caller reading only part of a picture to save work keeps at least this.
 */
export const KEEP = 1060 / MEASURED;
/** The most a black bar's brightest channel may be (compression leaves a little). */
const BAR = 12;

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

/** Where the game's picture sits in an image, and its scale against the measured layout. */
interface Layout {
  readonly x: number;
  readonly y: number;
  readonly k: number;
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

function layoutOf(image: Rgba, area: Box = gameArea(image)): Layout {
  return { x: area.x, y: area.y, k: area.h / MEASURED };
}

function place(layout: Layout, box: Box): Box {
  const { x, y, k } = layout;
  return { x: x + box.x * k, y: y + box.y * k, w: box.w * k, h: box.h * k };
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

function fateBoxAt(layout: Layout, row: number): Box {
  const y = NAME_LINES[row]!;
  const side = FATE_SIDE;
  return place(layout, { x: FATE_X - side / 2, y: y - side / 2, w: side, h: side });
}

/**
 * The box survivor `row`'s (0–3) fate icon sits in; row 4 is the killer's emblem. `area` is the
 * game's picture (gameArea), found here when left out.
 */
export function fateBox(image: Rgba, row: number, area?: Box): Box {
  return fateBoxAt(layoutOf(image, area), row);
}

const isRed = (r: number, g: number, b: number) => r >= 60 && r > 2 * Math.max(g, b);

/**
 * How bright the picture is against the measured one, judged by the red title (at most 1: a
 * brighter picture's whites are white already); null when there's no title.
 *
 * A title is red letters with only narrow gaps: on the end screens 93% of the columns of its
 * first 100 px hold red, and none of the area round it. Its middle red is 202–205 as taken; red
 * scenes in a match are darker, or red round it too. scripts/eval.ts measures this.
 */
function lightOf(image: Rgba, layout: Layout): number | null {
  const box = place(layout, TITLE);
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
  if (AROUND_TITLE.some((around) => redShare(image, place(layout, around)) > 0.05)) return null;
  let middle = 0;
  for (let seen = 0; middle < 256; middle++) {
    seen += reds[middle]!;
    if (seen * 2 >= red) break;
  }
  return middle < TITLE_RED / 2 ? null : Math.min(1, middle / TITLE_RED);
}

/** The share of `box` that is strongly red. */
function redShare(image: Rgba, box: Box): number {
  let all = 0;
  let red = 0;
  each(image, box, (r, g, b) => {
    all++;
    if (isRed(r, g, b)) red++;
  });
  return all ? red / all : 0;
}

/**
 * Whether player `row` (0–4) shows a score: digits standing out from the rest of their box. On
 * the real scoreboards every row does, 18–23% of the box; no other screen measured had more than
 * two such rows. Judged against the box's own middle, so it holds on any background.
 */
function scored(image: Rgba, layout: Layout, row: number, light: number): boolean {
  const box = place(layout, {
    x: SCORE.x,
    y: NAME_LINES[row]! + SCORE.below,
    w: SCORE.w,
    h: SCORE.h,
  });
  const counts = new Uint32Array(256);
  let all = 0;
  each(image, box, (r, g, b) => {
    all++;
    counts[Math.min(r, g, b)]!++;
  });
  if (all === 0) return false;
  let middle = 0;
  for (let seen = 0; middle < 256; middle++) {
    seen += counts[middle]!;
    if (seen * 2 >= all) break;
  }
  let lifted = 0;
  for (let v = Math.ceil(middle + SCORE_LIFT * light); v < 256; v++) lifted += counts[v]!;
  const share = lifted / all;
  return share > 0.06 && share < 0.45;
}

/**
 * Whether the picture is laid out as the scoreboard: a score on at least 4 of the 5 rows (one may
 * be odd, as a player who left could be).
 */
function laidOut(image: Rgba, layout: Layout, light: number): boolean {
  let rows = 0;
  for (let row = 0; row < NAME_LINES.length; row++) {
    if (scored(image, layout, row, light)) rows++;
  }
  return rows >= 4;
}

/**
 * Whether a white, icon-sized mark sits in `box`: some of it white (for how `light` the picture
 * is), most of it not. On the real scoreboards a fate is 12–24% white; the game seen mid-match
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
  let all = 0;
  let white = 0;
  each(image, inner, (r, g, b) => {
    all++;
    if (Math.min(r, g, b) > least) white++;
  });
  const share = all ? white / all : 0;
  return share > 0.05 && share < 0.4;
}

/**
 * Whether `image` is the end scoreboard: the red title is there, the rows show scores, and at
 * least one survivor row has a fate. Each is independent evidence; none relies on the title's
 * words, so any game language reads. The match-details page before it has the title but neither
 * scores nor fates. scripts/eval.ts measures it on labelled screenshots. `area` is the game's
 * picture (gameArea), found here when left out.
 */
export function isEndScoreboard(image: Rgba, area?: Box): boolean {
  const layout = layoutOf(image, area);
  const light = lightOf(image, layout);
  if (light === null || !laidOut(image, layout, light)) return false;
  return [0, 1, 2, 3].some((row) => marked(image, fateBoxAt(layout, row), light));
}

/**
 * Each survivor row's fate, read with the player's `samples`; empty if it isn't a scoreboard.
 * `area` is the game's picture (gameArea), found here when left out.
 */
export function readFates(image: Rgba, samples: readonly FateSample[], area?: Box): FateRow[] {
  const layout = layoutOf(image, area);
  const light = lightOf(image, layout);
  if (light === null || !laidOut(image, layout, light)) return [];
  const rows = [0, 1, 2, 3].map((row): FateRow => {
    const box = fateBoxAt(layout, row);
    return { row, box, marked: marked(image, box, light), read: undefined };
  });
  return rows.some((r) => r.marked) ? rereadFates(image, rows, samples) : [];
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
 * The five scores as numbers to compare: two pictures of one match's scoreboard have the same
 * mark (sameBoard), whenever each was taken and whichever fates show, and two matches don't, as
 * their scores differ. `area` is the game's picture (gameArea), found here when left out.
 */
export function boardMark(image: Rgba, area?: Box): number[] {
  const layout = layoutOf(image, area);
  return NAME_LINES.flatMap((line) => {
    const box = place(layout, { x: SCORE.x, y: line + SCORE.below, w: SCORE.w, h: SCORE.h });
    return Array.from(whiteness(image, box, MARK.across, MARK.down));
  });
}

/** Every player's row: the four survivors, then the killer. */
const PLAYERS = [0, 1, 2, 3, 4] as const;

/**
 * Whether two marks are of one match's scoreboard, judged by `rows`: while others still play,
 * only the scores of survivors who are out have stopped changing.
 */
export function sameBoard(
  a: readonly number[],
  b: readonly number[],
  rows: readonly number[] = PLAYERS,
): boolean {
  return a.length === b.length && rows.length > 0 && likeness(a, b, rows) >= MARK.alike;
}

/** How alike the scores of `rows` are in two marks, on average: 1 for the same. */
export function likeness(
  a: readonly number[],
  b: readonly number[],
  rows: readonly number[] = PLAYERS,
): number {
  const size = MARK.across * MARK.down;
  let sum = 0;
  for (const row of rows) {
    for (let i = row * size; i < (row + 1) * size; i++) sum += (a[i] ?? 0) * (b[i] ?? 0);
  }
  return sum / rows.length;
}

/** The sample naming `row`'s icon `fate` makes, to keep with the others. */
export function nameFate(image: Rgba, row: FateRow, fate: Fate): FateSample {
  return fateSample(image, row.box, fate);
}
