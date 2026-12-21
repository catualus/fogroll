/**
 * Where things sit on the end scoreboard, and whether a picture shows one at all. Measured at
 * 2560 × 1440 and scaled by the picture's height, which assumes the game scales its menus with the
 * height. Black bars round the game (a 16:9 picture on a 16:10 or 21:9 screen) are trimmed first.
 *
 * Colours are judged against the red title rather than fixed levels, so a darker picture (HDR,
 * a dimmer capture) reads like a bright one: scripts/eval.ts measures both.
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
/** The title's middle red, as taken (SDR): 202–205 on every end screen measured. */
const TITLE_RED = 204;
/**
 * Where a fate icon's white starts, as taken: its brightest pixels are 248–254, the row behind it
 * under 90. Set low between them, as a dimmed picture loses more of its white than of the title's
 * red (at 60% brightness, white keeps 58% and red 72%).
 */
const WHITE = 160;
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

/**
 * How bright the picture is against the measured one, judged by the red title (at most 1: a
 * brighter picture's whites are white already); null when there's no title. Most of the title
 * box is strongly red on the end screens, its middle red 202–205 as taken; red scenes in a match
 * are darker, or only partly red.
 */
function lightOf(image: Rgba, layout: Layout): number | null {
  const reds = new Uint32Array(256);
  let all = 0;
  let red = 0;
  each(image, place(layout, TITLE), (r, g, b) => {
    all++;
    if (r >= 60 && r > 2 * Math.max(g, b)) {
      red++;
      reds[r]!++;
    }
  });
  if (all === 0 || red / all < 0.5) return null;
  let middle = 0;
  for (let seen = 0; middle < 256; middle++) {
    seen += reds[middle]!;
    if (seen * 2 >= red) break;
  }
  return middle < TITLE_RED / 2 ? null : Math.min(1, middle / TITLE_RED);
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
 * Whether `image` is the end scoreboard: the red title is there and at least one survivor row
 * has a fate. The match-details page before it has the title but no fates. scripts/eval.ts
 * measures it on labelled screenshots. `area` is the game's picture (gameArea), found here when
 * left out.
 */
export function isEndScoreboard(image: Rgba, area?: Box): boolean {
  const layout = layoutOf(image, area);
  const light = lightOf(image, layout);
  if (light === null) return false;
  return [0, 1, 2, 3].some((row) => marked(image, fateBoxAt(layout, row), light));
}

/**
 * Each survivor row's fate, read with the player's `samples`; empty if it isn't a scoreboard.
 * `area` is the game's picture (gameArea), found here when left out.
 */
export function readFates(image: Rgba, samples: readonly FateSample[], area?: Box): FateRow[] {
  const layout = layoutOf(image, area);
  const light = lightOf(image, layout);
  if (light === null) return [];
  const rows = [0, 1, 2, 3].map((row) => {
    const box = fateBoxAt(layout, row);
    return { row, box, marked: marked(image, box, light) };
  });
  if (!rows.some((r) => r.marked)) return [];
  return rows.map((r) => ({ ...r, read: r.marked ? readFate(image, r.box, samples) : undefined }));
}

/** The sample naming `row`'s icon `fate` makes, to keep with the others. */
export function nameFate(image: Rgba, row: FateRow, fate: Fate): FateSample {
  return fateSample(image, row.box, fate);
}
