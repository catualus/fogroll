/** Icons drawn for the tests: random strokes and blobs, none of the game's art. */
import type { Rgba } from "../src/index.ts";

/** A small seeded random, so every run draws the same icons. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SIDE = 128;

/** An icon like the game's: light shapes on a transparent ground, 128 × 128. */
export function drawIcon(seed: number): Rgba {
  const rand = random(seed);
  const data = new Uint8ClampedArray(SIDE * SIDE * 4);
  const shapes = Array.from({ length: 5 }, () => ({
    x: 24 + rand() * 80,
    y: 24 + rand() * 80,
    r: 8 + rand() * 22,
    ring: rand() < 0.5,
    shade: 150 + rand() * 105,
    tint: rand() * 60,
  }));
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      for (const s of shapes) {
        const d = Math.hypot(x - s.x, y - s.y);
        const on = s.ring ? Math.abs(d - s.r) < 4 : d < s.r;
        if (!on) continue;
        const o = (y * SIDE + x) * 4;
        data[o] = s.shade;
        data[o + 1] = s.shade - s.tint;
        data[o + 2] = s.shade - s.tint / 2;
        data[o + 3] = 255;
      }
    }
  }
  return { width: SIDE, height: SIDE, data };
}

/** Nothing: where a survivor's fate doesn't show yet. */
export const NO_ICON: Rgba = {
  width: SIDE,
  height: SIDE,
  data: new Uint8ClampedArray(SIDE * SIDE * 4),
};
