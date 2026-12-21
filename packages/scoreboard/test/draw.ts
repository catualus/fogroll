/** Icons and scoreboard slots drawn for the tests: random strokes and blobs, none of the game's art. */
import { resample, type Box, type Rgba } from "../src/index.ts";

/** A small seeded random, so every run draws the same icons. */
export function random(seed: number) {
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

/** Nothing: an empty slot's icon. */
export const NO_ICON: Rgba = {
  width: SIDE,
  height: SIDE,
  data: new Uint8ClampedArray(SIDE * SIDE * 4),
};

/**
 * The icon as the scoreboard shows it: over a tile glowing `colour` at its centre, on a dark
 * ground, with a margin of `pad` all round; then shrunk so the icon is `size` across.
 */
export function scene(icon: Rgba, colour: [number, number, number], size: number, pad = 32): Rgba {
  const full = SIDE + 2 * pad;
  const data = new Float32Array(full * full * 4);
  for (let y = 0; y < full; y++) {
    for (let x = 0; x < full; x++) {
      const o = (y * full + x) * 4;
      const inTile = Math.max(Math.abs(x - full / 2), Math.abs(y - full / 2)) < SIDE / 2;
      const glow = inTile ? 1 - Math.hypot(x - full / 2, y - full / 2) / SIDE : 0;
      let rgb = inTile ? colour.map((c) => c * (0.3 + 0.7 * glow)) : [14, 18, 21];
      const ix = x - pad;
      const iy = y - pad;
      if (ix >= 0 && iy >= 0 && ix < SIDE && iy < SIDE) {
        const i = (iy * SIDE + ix) * 4;
        const a = icon.data[i + 3]! / 255;
        rgb = rgb.map((c, k) => c * (1 - a) + icon.data[i + k]! * a);
      }
      data.set([...rgb, 255], o);
    }
  }
  const k = size / SIDE;
  const out = Math.round(full * k);
  return resample({ width: full, height: full, data }, { x: 0, y: 0, w: full, h: full }, out, out);
}

/** Where the icon sits in `scene`'s picture. */
export function iconBox(size: number, pad = 32): Box {
  const k = size / SIDE;
  return { x: pad * k, y: pad * k, w: size, h: size };
}
