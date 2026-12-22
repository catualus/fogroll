/**
 * Scoreboards drawn here: a red title, white fate icons and scores of hollow digits, none of the
 * game's art. Drawn from the layout's own numbers (src/board.ts), for any screen and menu size.
 * Used by the tests, and by scripts/fixtures.ts for the helper's Rust check to be held to the same
 * answers.
 */
import { fateBox, type Rgba } from "../src/index.ts";
import { drawIcon, SIDE } from "./draw.ts";

/** The size they're drawn at, unless asked for another: half the measured one. */
export const W = 1280;
export const H = 720;

/** The title's red as drawn. */
export const RED = [230, 30, 40];
/** The rows' colour, and a pale one, as over a snowy trial. */
const SLATE = [46, 64, 80];
export const PALE = [120, 134, 142];

/** Each player's name line, from the vertical middle, as in board.ts. */
const NAME_LINES = [-381, -220, -59, 101, 262];

export interface Drawn {
  width?: number;
  height?: number;
  /** The game's menu size, in percent. */
  size?: number;
  title?: readonly number[] | null;
  /** How wide the title is drawn (measured px): "SCOREBOARD" is 341; other languages differ. */
  titleWidth?: number;
  /** Each player's score, top to bottom, of the digits 0 and 1; a row left out shows none. */
  scores?: readonly string[];
  /** The player's own row, whose score is white; null for none. */
  me?: number | null;
  /** The colour behind it all. */
  ground?: readonly number[];
  /** Whether an item's description is open, over the last three scores. */
  described?: boolean;
}

/** The same score in `rows` rows. */
export const alike = (rows: number, score = "000") => Array.from({ length: rows }, () => score);

/** A drawn scoreboard, with `icons[row]` at each fate spot. */
export function board(icons: readonly (Rgba | null)[], drawn: Drawn = {}): Rgba {
  const { width = W, height = H, size = 100, title = RED, titleWidth = 341 } = drawn;
  const { scores = alike(5), me = 4, ground = SLATE, described = false } = drawn;
  const layout = {
    x: 0,
    y: 0,
    middle: height / 2,
    k: (Math.min(width / 2560, height / 1440) * size) / 100,
  };
  const { middle, k } = layout;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([...ground, 255], i * 4);
  /** Fills a box given in measured px, `y` from `top` (in the picture's). */
  const fill = (
    top: number,
    [x, y, w, h]: readonly [number, number, number, number],
    rgb: readonly number[],
  ) => {
    const [right, bottom] = [Math.round((x + w) * k), Math.round(top + (y + h) * k)];
    for (let row = Math.round(top + y * k); row < bottom; row++) {
      for (let column = Math.round(x * k); column < right; column++) {
        data.set([...rgb, 255], (row * width + column) * 4);
      }
    }
  };
  if (title) fill(0, [129, 179, titleWidth, 45], title);
  const grey = ground.map((c) => c + 0.55 * (255 - c));
  scores.forEach((score, row) => {
    const colour = row === me ? [250, 250, 250] : grey;
    const y = NAME_LINES[row]! + 61;
    // Digits 14 × 34, right-aligned as the game's scores are.
    [...score].reverse().forEach((digit, place) => {
      const x = 1188 - 19 * place;
      if (digit === "1") return fill(middle, [x + 5, y, 4, 34], colour);
      fill(middle, [x, y, 14, 34], colour);
      fill(middle, [x + 3, y + 3, 8, 28], ground);
    });
  });
  if (described) {
    // A dark panel full of text: marks 4 wide, in lines 10 high.
    fill(middle, [900, -90, 440, 480], [18, 18, 22]);
    for (let y = -78; y < 370; y += 17) {
      for (let x = 916; x < 1320; x += 8) fill(middle, [x, y, 4, 10], [200, 200, 200]);
    }
  }
  icons.forEach((icon, row) => {
    if (!icon) return;
    const box = fateBox({ layout }, row);
    const inset = box.w * 0.12;
    const side = box.w - 2 * inset;
    for (let v = 0; v < side; v++) {
      for (let u = 0; u < side; u++) {
        const a =
          icon.data[
            (Math.floor((v / side) * SIDE) * SIDE + Math.floor((u / side) * SIDE)) * 4 + 3
          ]!;
        if (a > 128) {
          const o = (Math.round(box.y + inset + v) * width + Math.round(box.x + inset + u)) * 4;
          data.set([240, 240, 240, 255], o);
        }
      }
    }
  });
  return { width, height, data };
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

/** A board of W × H with a red area over and round the title, as a red scene in a match. */
export function redAround(image: Rgba): Rgba {
  const data = new Uint8ClampedArray(image.data);
  for (let y = 58; y < 142; y++) {
    for (let x = 24; x < 248; x++) data.set(RED, (y * image.width + x) * 4);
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
    { file: "no-title.png", image: board(FOUR, { title: null }) },
    { file: "dark-title.png", image: board(FOUR, { title: [80, 18, 20] }) },
    { file: "short-title.png", image: board(FOUR, { titleWidth: 124 }) },
    { file: "red-around.png", image: redAround(board(FOUR)) },
    { file: "three-scores.png", image: board(FOUR, { scores: alike(3) }) },
    { file: "four-scores.png", image: board(FOUR, { scores: alike(4) }) },
    { file: "described.png", image: board(FOUR, { scores: alike(5, "001"), described: true }) },
    { file: "dimmed.png", image: dimmed(board(FOUR), 0.55, 0.7) },
    { file: "pale.png", image: board(FOUR, { ground: PALE }) },
    { file: "small-menus.png", image: board(FOUR, { size: 70 }) },
    { file: "smaller-menus.png", image: board(FOUR, { size: 85 }) },
    { file: "tall-screen.png", image: board(FOUR, { height: 800 }) },
    { file: "pillarbox.png", image: barred(board(FOUR), 0, 160) },
    { file: "letterbox.png", image: barred(board(FOUR), 40, 0) },
  ];
}
