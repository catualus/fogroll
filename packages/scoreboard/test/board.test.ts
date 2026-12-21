/**
 * The end scoreboard's layout and the check that a picture is one, on a scoreboard drawn here at
 * 1280 × 720 (half the measured size): a red title and white fate icons, none of the game's art.
 */
import { describe, expect, it } from "vitest";
import {
  fateBox,
  gameArea,
  isEndScoreboard,
  nameFate,
  readFates,
  type Fate,
  type Rgba,
} from "../src/index.ts";
import { drawIcon, SIDE } from "./draw.ts";

const W = 1280;
const H = 720;
const K = H / 1440;

/** The title's red as drawn. */
const RED = [230, 30, 40];

/** A drawn scoreboard: slate rows, the title in `title`'s colour, `icons[row]` at each fate spot. */
function board(icons: (Rgba | null)[], title: number[] | null = RED): Rgba {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([46, 64, 80, 255], i * 4);
  const paint = (x0: number, y0: number, w: number, h: number, rgb: number[]) => {
    for (let y = Math.round(y0); y < y0 + h; y++)
      for (let x = Math.round(x0); x < x0 + w; x++) data.set([...rgb, 255], (y * W + x) * 4);
  };
  if (title) paint(110 * K, 152 * K, 290 * K, 38 * K, title);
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
const ICONS = [drawIcon(204), drawIcon(207), drawIcon(213)];
const FOUR = [ICONS[0]!, ICONS[1]!, ICONS[1]!, ICONS[2]!];

/** `image` inside black bars: `v` rows above and below, `h` columns either side. */
function barred(image: Rgba, v: number, h: number): Rgba {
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
function dimmed(image: Rgba, white: number, rest: number): Rgba {
  const data = new Uint8ClampedArray(image.data);
  for (let o = 0; o < data.length; o += 4) {
    const f = Math.min(data[o]!, data[o + 1]!, data[o + 2]!) > 200 ? white : rest;
    for (let c = 0; c < 3; c++) data[o + c] = data[o + c]! * f;
  }
  return { width: image.width, height: image.height, data };
}

/** `image` with columns [0, n) and the last n painted black, as a dark scene's edges. */
function darkEdges(image: Rgba, n: number, sides: "left" | "both"): Rgba {
  const data = new Uint8ClampedArray(image.data);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < n; x++) {
      data.set([0, 0, 0], (y * image.width + x) * 4);
      if (sides === "both") data.set([0, 0, 0], (y * image.width + image.width - 1 - x) * 4);
    }
  }
  return { width: image.width, height: image.height, data };
}

/** The columns [x, x + w) of `image`, as the helper keeps only the left of a picture. */
function part(image: Rgba, x: number, w: number): Rgba {
  const data = new Uint8ClampedArray(w * image.height * 4);
  for (let y = 0; y < image.height; y++) {
    for (let i = 0; i < w * 4; i++) {
      data[y * w * 4 + i] = image.data[(y * image.width + x) * 4 + i]!;
    }
  }
  return { width: w, height: image.height, data };
}

describe("gameArea", () => {
  it("is the whole picture without bars", () => {
    expect(gameArea(board(FOUR))).toEqual({ x: 0, y: 0, w: W, h: H });
  });

  it("is the 16:9 picture inside black bars", () => {
    expect(gameArea(barred(board(FOUR), 40, 0))).toEqual({ x: 0, y: 40, w: W, h: H });
    expect(gameArea(barred(board(FOUR), 0, 160))).toEqual({ x: 160, y: 0, w: W, h: H });
  });

  it("takes no dark edge for a bar: one side only, or not leaving 16:9", () => {
    expect(gameArea(darkEdges(board(FOUR), 160, "left"))).toEqual({ x: 0, y: 0, w: W, h: H });
    expect(gameArea(darkEdges(board(FOUR), 100, "both"))).toEqual({ x: 0, y: 0, w: W, h: H });
  });
});

describe("isEndScoreboard", () => {
  it("knows the end scoreboard: its title and fates", () => {
    expect(isEndScoreboard(board([ICONS[0]!, ICONS[1]!, ICONS[1]!, ICONS[2]!]))).toBe(true);
  });

  it("isn't fooled by the page before it, with the title but no fates", () => {
    expect(isEndScoreboard(board([null, null, null, null]))).toBe(false);
  });

  it("needs the title, and a dark red one isn't it", () => {
    expect(isEndScoreboard(board(FOUR, null))).toBe(false);
    expect(isEndScoreboard(board(FOUR, [80, 18, 20]))).toBe(false);
  });

  it("finds it inside black bars, as on a 16:10 or 21:9 screen", () => {
    expect(isEndScoreboard(barred(board(FOUR), 40, 0))).toBe(true);
    expect(isEndScoreboard(barred(board(FOUR), 0, 160))).toBe(true);
  });

  it("finds it on a dimmer picture, judging white by the title", () => {
    expect(isEndScoreboard(dimmed(board(FOUR), 0.55, 0.7))).toBe(true);
    expect(isEndScoreboard(dimmed(board([null, null, null, null]), 0.55, 0.7))).toBe(false);
  });
});

describe("readFates", () => {
  it("asks about every fate at first, then reads them once named", () => {
    const first = board([ICONS[0]!, ICONS[1]!, ICONS[1]!, ICONS[2]!]);
    const rows = readFates(first, []);
    expect(rows.map((r) => r.marked)).toEqual([true, true, true, true]);
    expect(rows.every((r) => r.read === undefined)).toBe(true);

    const names: Fate[] = ["escaped", "sacrificed", "sacrificed", "killed"];
    const samples = [0, 1, 3].map((i) => nameFate(first, rows[i]!, names[i]!));
    const next = board([ICONS[2]!, ICONS[0]!, null, ICONS[1]!]);
    expect(readFates(next, samples).map((r) => r.read?.fate)).toEqual([
      "killed",
      "escaped",
      undefined,
      "sacrificed",
    ]);
    expect(readFates(next, samples)[2]!.marked).toBe(false);
  });

  it("reads nothing from a picture that isn't the scoreboard", () => {
    expect(readFates(board([ICONS[0]!], null), [])).toEqual([]);
  });

  it("reads a part of the picture, given where the game is in it", () => {
    const plain = board(FOUR);
    const names: Fate[] = ["escaped", "sacrificed", "sacrificed", "killed"];
    const samples = readFates(plain, []).map((row) => nameFate(plain, row, names[row.row]!));
    // A 21:9 screen: the game starts 160 in; the helper keeps 240 columns from there.
    const wide = barred(plain, 0, 160);
    const area = gameArea(wide);
    const left = part(wide, area.x, 240);
    const inPart = { ...area, x: 0 };
    expect(isEndScoreboard(left, inPart)).toBe(true);
    expect(readFates(left, samples, inPart).map((r) => r.read?.fate)).toEqual(names);
    // Without the area, the part alone doesn't show where the game is.
    expect(gameArea(part(wide, 0, 400))).toEqual({ x: 0, y: 0, w: 400, h: H });
  });

  it("reads fates inside black bars with samples named without them", () => {
    const plain = board(FOUR);
    const names: Fate[] = ["escaped", "sacrificed", "sacrificed", "killed"];
    const samples = readFates(plain, []).map((row) => nameFate(plain, row, names[row.row]!));
    for (const image of [barred(plain, 40, 0), barred(plain, 0, 160)]) {
      expect(readFates(image, samples).map((r) => r.read?.fate)).toEqual(names);
    }
  });
});
