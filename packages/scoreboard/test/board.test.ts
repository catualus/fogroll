/**
 * The end scoreboard's layout and the check that a picture is one, on a scoreboard drawn here at
 * 1280 × 720 (half the measured size): a red title and white fate icons, none of the game's art.
 */
import { describe, expect, it } from "vitest";
import {
  fateBox,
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

/** A drawn scoreboard: slate rows, the title if `title`, and `icons[row]` at each fate spot. */
function board(icons: (Rgba | null)[], title = true): Rgba {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([46, 64, 80, 255], i * 4);
  const paint = (x0: number, y0: number, w: number, h: number, rgb: number[]) => {
    for (let y = Math.round(y0); y < y0 + h; y++)
      for (let x = Math.round(x0); x < x0 + w; x++) data.set([...rgb, 255], (y * W + x) * 4);
  };
  if (title) paint(110 * K, 152 * K, 290 * K, 38 * K, [230, 30, 40]);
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

describe("isEndScoreboard", () => {
  it("knows the end scoreboard: its title and fates", () => {
    expect(isEndScoreboard(board([ICONS[0]!, ICONS[1]!, ICONS[1]!, ICONS[2]!]))).toBe(true);
  });

  it("isn't fooled by the page before it, with the title but no fates", () => {
    expect(isEndScoreboard(board([null, null, null, null]))).toBe(false);
  });

  it("needs the title", () => {
    expect(isEndScoreboard(board([ICONS[0]!, ICONS[1]!, ICONS[1]!, ICONS[2]!], false))).toBe(false);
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
    expect(readFates(board([ICONS[0]!], false), [])).toEqual([]);
  });
});
