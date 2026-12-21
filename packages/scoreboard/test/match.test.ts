/**
 * The matcher, on icons drawn here: random strokes and blobs, none of the game's art. The real
 * icons are checked by scripts/synth.ts, on a machine that has them.
 */
import { describe, expect, it } from "vitest";
import { highpass, identify, rarityOf, resample, template, TILE_COLOURS } from "../src/index.ts";
import { drawIcon, iconBox, scene } from "./draw.ts";

const icons = Array.from({ length: 30 }, (_, i) => drawIcon(i + 1));
const bank = icons.map((icon, i) => template(`icon ${i}`, icon));
const tiles: [number, number, number][] = [
  [138, 90, 46],
  [47, 138, 60],
  [125, 63, 184],
  [194, 31, 79],
];

describe("identify", () => {
  it("names each icon at the size of a 1080p scoreboard slot", () => {
    icons.forEach((icon, i) => {
      const [best] = identify(scene(icon, tiles[i % tiles.length]!, 40), iconBox(40), bank);
      expect(best?.id).toBe(`icon ${i}`);
    });
  });

  it("names an icon whatever colour its tile is", () => {
    for (const tile of tiles) {
      const [best] = identify(scene(icons[7]!, tile, 48), iconBox(48), bank);
      expect(best?.id).toBe("icon 7");
    }
  });

  it("reports the tile's colour, which reads as its rarity", () => {
    for (const [rarity, colour] of Object.entries(TILE_COLOURS)) {
      const tile = [...colour] as [number, number, number];
      const [best] = identify(scene(icons[9]!, tile, 40), iconBox(40), bank);
      expect(rarityOf(best!.tile)?.rarity).toBe(rarity);
    }
  });

  it("finds the icon when the box is a little off", () => {
    icons.slice(0, 12).forEach((icon, i) => {
      const box = iconBox(44);
      const off = { ...box, x: box.x + 0.07 * box.w, y: box.y - 0.06 * box.h, w: box.w * 1.04 };
      const [best] = identify(scene(icon, tiles[1]!, 44), { ...off, h: off.w }, bank);
      expect(best?.id).toBe(`icon ${i}`);
    });
  });

  it("puts the right icon well ahead of the next", () => {
    const [best, next] = identify(scene(icons[3]!, tiles[2]!, 40), iconBox(40), bank);
    expect(best?.id).toBe("icon 3");
    expect(best!.score).toBeGreaterThan(0.6);
    expect(best!.score).toBeLessThanOrEqual(1);
    expect(best!.score - next!.score).toBeGreaterThan(0.15);
  });

  it("gives the same answer every time", () => {
    const picture = scene(icons[5]!, tiles[0]!, 36);
    expect(identify(picture, iconBox(36), bank)).toEqual(identify(picture, iconBox(36), bank));
  });

  it("returns as many candidates as asked, best first", () => {
    const found = identify(scene(icons[2]!, tiles[3]!, 40), iconBox(40), bank, { top: 5 });
    expect(found).toHaveLength(5);
    for (let i = 1; i < found.length; i++) {
      expect(found[i]!.score).toBeLessThanOrEqual(found[i - 1]!.score);
    }
  });

  it("refuses a bank that mixes tile shapes", () => {
    const mixed = [template("a", icons[0]!, "square"), template("b", icons[1]!, "diamond")];
    expect(() => identify(scene(icons[0]!, tiles[0]!, 40), iconBox(40), mixed)).toThrow();
  });
});

describe("highpass", () => {
  it("leaves nothing of a flat plane", () => {
    const flat = new Float32Array(16 * 16).fill(0.4);
    expect(Math.max(...highpass(flat, 16, 3).map(Math.abs))).toBeLessThan(1e-6);
  });

  it("takes the local average away", () => {
    const size = 12;
    const radius = 2;
    const plane = Float32Array.from({ length: size * size }, (_, i) => Math.sin(i * 1.7) + i / 50);
    const at = (x: number, y: number) =>
      plane[Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))]!;
    const out = highpass(plane, size, radius);
    // The same blur done the slow way, one pixel at a time.
    for (const [x, y] of [
      [0, 0],
      [5, 6],
      [11, 3],
    ] as const) {
      let sum = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) sum += at(x + dx, y + dy);
      }
      expect(out[y * size + x]).toBeCloseTo(at(x, y) - sum / (2 * radius + 1) ** 2, 5);
    }
  });
});

describe("resample", () => {
  it("keeps a flat colour flat", () => {
    const data = new Uint8ClampedArray(40 * 30 * 4);
    for (let i = 0; i < data.length; i += 4) data.set([200, 100, 50, 255], i);
    const out = resample({ width: 40, height: 30, data }, { x: 3, y: 2, w: 30, h: 20 }, 9, 6);
    expect(out.width).toBe(9);
    expect(out.height).toBe(6);
    for (let i = 0; i < out.data.length; i += 4) {
      expect([out.data[i], out.data[i + 1], out.data[i + 2], out.data[i + 3]]).toEqual([
        200, 100, 50, 255,
      ]);
    }
  });
});
