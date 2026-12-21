/**
 * Scoreboards drawn here at 1280 × 720 (half the measured size): a red title, white fate icons
 * and grey score marks, none of the game's art. Used by the tests, and by scripts/fixtures.ts for
 * the helper's Rust check to be held to the same answers.
 */
import { fateBox, type Rgba } from "../src/index.ts";
import { drawIcon, SIDE } from "./draw.ts";

export const W = 1280;
export const H = 720;
export const K = H / 1440;

/** The title's red as drawn. */
export const RED = [230, 30, 40];

/** Each player's name line on the measured layout, as in board.ts. */
const NAME_LINES = [396, 533, 670, 806, 943];

export interface Drawn {
  /** How wide the title is drawn (measured px): "SCOREBOARD" is 290; other languages differ. */
  titleWidth?: number;
  /** How many rows, from the top, show a score. */
  scores?: number;
}

/**
 * A drawn scoreboard: slate rows, the title in `title`'s colour, `icons[row]` at each fate spot,
 * and grey digit-like marks where each row's score is.
 */
export function board(
  icons: (Rgba | null)[],
  title: number[] | null = RED,
  { titleWidth = 290, scores = 5 }: Drawn = {},
): Rgba {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([46, 64, 80, 255], i * 4);
  const paint = (x0: number, y0: number, w: number, h: number, rgb: number[]) => {
    for (let y = Math.round(y0); y < y0 + h; y++)
      for (let x = Math.round(x0); x < x0 + w; x++) data.set([...rgb, 255], (y * W + x) * 4);
  };
  if (title) paint(110 * K, 152 * K, titleWidth * K, 38 * K, title);
  // Three hollow "0"s, 16 × 28 with a stroke of 4, right-aligned as the game's scores are.
  for (const line of NAME_LINES.slice(0, scores)) {
    for (const x of [962, 984, 1006]) {
      paint(x * K, (line + 52) * K, 16 * K, 28 * K, [180, 180, 180]);
      paint((x + 4) * K, (line + 56) * K, 8 * K, 20 * K, [46, 64, 80]);
    }
  }
  icons.forEach((icon, row) => {
    if (!icon) return;
    const box = fateBox({ width: W, height: H, data }, row);
    const inset = box.w * 0.12;
    const side = box.w - 2 * inset;
    for (let v = 0; v < side; v++) {
      for (let u = 0; u < side; u++) {
        const a =
          icon.data[
            (Math.floor((v / side) * SIDE) * SIDE + Math.floor((u / side) * SIDE)) * 4 + 3
          ]!;
        if (a > 128) {
          const o = (Math.round(box.y + inset + v) * W + Math.round(box.x + inset + u)) * 4;
          data.set([240, 240, 240, 255], o);
        }
      }
    }
  });
  return { width: W, height: H, data };
}

/** Drawn icons that cover a quarter of their square, so a fate is a minority of its box as the
 * game's line art is. */
export const ICONS = [drawIcon(204), drawIcon(207), drawIcon(213)];
export const FOUR = [ICONS[0]!, ICONS[1]!, ICONS[1]!, ICONS[2]!];

/** `image` inside black bars: `v` rows above and below, `h` columns either side. */
export function barred(image: Rgba, v: number, h: number): Rgba {
  const width = image.width + 2 * h;
  const height = image.height + 2 * v;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data[i * 4 + 3] = 255;
  for (let y = 0; y < image.height; y++) {
    for (let i = 0; i < image.width * 4; i++) {
      data[((y + v) * width + h) * 4 + i] = image.data[y * image.width * 4 + i]!;
    }
  }
  return { width, height, data };
}

/** `image` dimmed: whites by `white`, everything else by `rest`, as uneven as tone mapping. */
export function dimmed(image: Rgba, white: number, rest: number): Rgba {
  const data = new Uint8ClampedArray(image.data);
  for (let o = 0; o < data.length; o += 4) {
    const f = Math.min(data[o]!, data[o + 1]!, data[o + 2]!) > 200 ? white : rest;
    for (let c = 0; c < 3; c++) data[o + c] = data[o + c]! * f;
  }
  return { width: image.width, height: image.height, data };
}

/** `image` with columns [0, n) and the last n painted black, as a dark scene's edges. */
export function darkEdges(image: Rgba, n: number, sides: "left" | "both"): Rgba {
  const data = new Uint8ClampedArray(image.data);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < n; x++) {
      data.set([0, 0, 0], (y * image.width + x) * 4);
      if (sides === "both") data.set([0, 0, 0], (y * image.width + image.width - 1 - x) * 4);
    }
  }
  return { width: image.width, height: image.height, data };
}

/** `image` with a red area over and round the title, as a red scene in a match. */
export function redAround(image: Rgba): Rgba {
  const data = new Uint8ClampedArray(image.data);
  for (let y = Math.round(100 * K); y < 240 * K; y++) {
    for (let x = Math.round(40 * K); x < 420 * K; x++) data.set(RED, (y * image.width + x) * 4);
  }
  return { ...image, data };
}

/** The columns [x, x + w) of `image`, as the helper keeps only the left of a picture. */
export function part(image: Rgba, x: number, w: number): Rgba {
  const data = new Uint8ClampedArray(w * image.height * 4);
  for (let y = 0; y < image.height; y++) {
    for (let i = 0; i < w * 4; i++) {
      data[y * w * 4 + i] = image.data[(y * image.width + x) * 4 + i]!;
    }
  }
  return { width: w, height: image.height, data };
}

/**
 * The drawn boards the helper's Rust check is held to (scripts/fixtures.ts): the scoreboard in
 * its forms, and pictures that only look like one.
 */
export function fixtureBoards(): { file: string; image: Rgba }[] {
  return [
    { file: "four-fates.png", image: board(FOUR) },
    { file: "three-fates.png", image: board([ICONS[2]!, ICONS[0]!, null, ICONS[1]!]) },
    { file: "no-fates.png", image: board([null, null, null, null]) },
    { file: "no-title.png", image: board(FOUR, null) },
    { file: "dark-title.png", image: board(FOUR, [80, 18, 20]) },
    { file: "short-title.png", image: board(FOUR, RED, { titleWidth: 105 }) },
    { file: "red-around.png", image: redAround(board(FOUR)) },
    { file: "three-scores.png", image: board(FOUR, RED, { scores: 3 }) },
    { file: "four-scores.png", image: board(FOUR, RED, { scores: 4 }) },
    { file: "dimmed.png", image: dimmed(board(FOUR), 0.55, 0.7) },
    { file: "pillarbox.png", image: barred(board(FOUR), 0, 160) },
    { file: "letterbox.png", image: barred(board(FOUR), 40, 0) },
  ];
}
