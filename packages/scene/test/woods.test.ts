import { describe, expect, it } from "vitest";
import { area, brightness, growWoods, random, type WoodsOptions } from "../src/index.ts";

const base: WoodsOptions = {
  seed: 11,
  width: 1600,
  height: 900,
  horizon: 0.4,
  near: "both",
  clearings: [],
};

describe("growWoods", () => {
  it("grows the same woods from the same seed", () => {
    expect(growWoods(base)).toEqual(growWoods(base));
    expect(growWoods({ ...base, seed: 12 })).not.toEqual(growWoods(base));
  });

  it("winds every shape the same way, so overlapping ones never cut holes", () => {
    const { far, near } = growWoods(base);
    for (const poly of [...far, ...near]) expect(area(poly)).toBeLessThanOrEqual(0);
  });

  it("grows only finite points", () => {
    const { far, near } = growWoods(base);
    for (const poly of [...far, ...near]) {
      for (const [x, y] of poly) {
        expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
      }
    }
  });

  it("leaves the near trees out when asked", () => {
    const both = growWoods(base).near.length;
    const none = growWoods({ ...base, near: "none" }).near.length;
    expect(none).toBe(1); // just the ground
    expect(both).toBeGreaterThan(100);
  });

  it("opens the tree line where a fire burns", () => {
    // How much of the far woods stands within a band around the middle.
    const middle = (o: WoodsOptions) =>
      growWoods(o)
        .far.slice(1) // the ground spans the width
        .flat()
        .filter(([x, y]) => Math.abs(x - 800) < 60 && y < 900 * 0.4).length;
    expect(middle({ ...base, clearings: [0.5] })).toBeLessThan(middle(base) / 3);
  });

  it("scales with the scene, so it's drawn at the screen's own resolution", () => {
    const small = growWoods(base);
    const big = growWoods({ ...base, width: 3200, height: 1800 });
    const top = (polys: typeof small.near) => Math.min(...polys.flat().map(([, y]) => y));
    expect(top(big.far) / top(small.far)).toBeCloseTo(2, 0);
  });
});

describe("random", () => {
  it("repeats for a seed and stays between 0 and 1", () => {
    const a = random(3);
    const b = random(3);
    for (let i = 0; i < 100; i++) {
      const n = a();
      expect(n).toBe(b());
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
    }
  });
});

describe("brightness", () => {
  const fire = { x: 0.5, y: 0.5, reach: 0.3, color: [1, 0.6, 0.2] as [number, number, number] };

  it("flickers a flame a little either side of its strength", () => {
    const seen = Array.from({ length: 400 }, (_, i) =>
      brightness({ ...fire, kind: "flame" }, i * 0.05, 0),
    );
    expect(Math.min(...seen)).toBeGreaterThan(0.65);
    expect(Math.max(...seen)).toBeLessThanOrEqual(1);
    expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(0.05);
  });

  it("beats a pulse and holds a steady light", () => {
    const pulse = Array.from({ length: 200 }, (_, i) =>
      brightness({ ...fire, kind: "pulse" }, i * 0.01, 0),
    );
    expect(Math.max(...pulse)).toBeGreaterThan(0.9);
    expect(Math.min(...pulse)).toBeLessThan(0.7);
    expect(brightness({ ...fire, strength: 0.4 }, 12, 0)).toBe(0.4);
  });
});
