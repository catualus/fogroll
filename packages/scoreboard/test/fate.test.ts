/**
 * The fate reader, on icons drawn here (white shapes, none of the game's art) over a flat row
 * colour, as the scoreboard draws them. scripts/fates.ts checks the real ones.
 */
import { describe, expect, it } from "vitest";
import {
  fateSample,
  GRID,
  readFate,
  resample,
  type Box,
  type Fate,
  type Rgba,
} from "../src/index.ts";
import { drawIcon, NO_ICON, SIDE } from "./draw.ts";

const SLATE: [number, number, number] = [46, 64, 80];
const KILLER_RED: [number, number, number] = [120, 22, 30];
const FOG: [number, number, number] = [92, 110, 122];

/** `icon` drawn in white over a row of `colour`, with `pad` round it, shrunk to `size` across. */
function row(icon: Rgba, colour: [number, number, number], size: number, pad = 48): Rgba {
  const full = SIDE + 2 * pad;
  const data = new Float32Array(full * full * 4);
  for (let y = 0; y < full; y++) {
    for (let x = 0; x < full; x++) {
      const ix = x - pad;
      const iy = y - pad;
      const inside = ix >= 0 && iy >= 0 && ix < SIDE && iy < SIDE;
      const a = inside ? icon.data[(iy * SIDE + ix) * 4 + 3]! / 255 : 0;
      data.set([...colour.map((c) => c * (1 - a) + 240 * a), 255], (y * full + x) * 4);
    }
  }
  const out = Math.round((full * size) / SIDE);
  return resample({ width: full, height: full, data }, { x: 0, y: 0, w: full, h: full }, out, out);
}

/** Where the icon sits in `row`'s picture, moved by (dx, dy). */
function at(size: number, dx = 0, dy = 0, pad = 48): Box {
  const k = size / SIDE;
  return { x: pad * k + dx, y: pad * k + dy, w: size, h: size };
}

const FATES: Fate[] = ["escaped", "sacrificed", "killed", "disconnected"];
const icons = FATES.map((_, i) => drawIcon(i + 101));
const samples = FATES.map((fate, i) => fateSample(row(icons[i]!, SLATE, 48), at(48), fate));

describe("readFate", () => {
  it("reads each fate on another row colour and at another size", () => {
    for (const colour of [SLATE, KILLER_RED, FOG]) {
      for (const size of [36, 48]) {
        FATES.forEach((fate, i) => {
          const read = readFate(row(icons[i]!, colour, size), at(size), samples);
          expect(read?.fate).toBe(fate);
          expect(read!.score).toBeGreaterThan(0.8);
        });
      }
    }
  });

  it("finds the icon when the box is a few pixels off", () => {
    for (const [dx, dy] of [
      [4, 0],
      [0, -4],
      [-3, 3],
      [5, -5],
    ] as const) {
      expect(readFate(row(icons[1]!, SLATE, 48), at(48, dx, dy), samples)?.fate).toBe("sacrificed");
    }
  });

  it("leaves an icon it hasn't learned unread, to be asked about", () => {
    for (const seed of [7, 8, 9]) {
      expect(readFate(row(drawIcon(seed), SLATE, 48), at(48), samples)).toBeUndefined();
    }
  });

  it("leaves a row with no icon unread", () => {
    expect(readFate(row(NO_ICON, SLATE, 48), at(48), samples)).toBeUndefined();
    expect(readFate(row(NO_ICON, KILLER_RED, 48), at(48), samples)).toBeUndefined();
  });

  it("reads nothing before any fate is learned", () => {
    expect(readFate(row(icons[0]!, SLATE, 48), at(48), [])).toBeUndefined();
  });

  it("goes by the score alone while only one fate is learned", () => {
    const one = samples.slice(0, 1);
    expect(readFate(row(icons[0]!, FOG, 40), at(40), one)?.fate).toBe("escaped");
    expect(readFate(row(icons[2]!, FOG, 40), at(40), one)).toBeUndefined();
  });

  it("keeps a sample as plain numbers, so it can be saved as JSON", () => {
    const [sample] = samples;
    expect(sample!.signature).toHaveLength(GRID * GRID);
    const back = JSON.parse(JSON.stringify(samples)) as typeof samples;
    expect(readFate(row(icons[3]!, SLATE, 48), at(48), back)?.fate).toBe("disconnected");
  });

  it("can be made stricter", () => {
    const read = readFate(row(icons[2]!, FOG, 36), at(36, 3, 3), samples, { score: 0.9999 });
    expect(read).toBeUndefined();
  });
});
