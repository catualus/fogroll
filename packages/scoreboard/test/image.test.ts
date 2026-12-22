import { describe, expect, it } from "vitest";
import { resample } from "../src/index.ts";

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

  it("averages every pixel it shrinks over", () => {
    // Fine stripes, black and white: half grey wherever they're looked at.
    const data = new Uint8ClampedArray(64 * 64 * 4);
    for (let i = 0; i < 64 * 64; i++) data.fill(i % 2 ? 255 : 0, i * 4, i * 4 + 4);
    const out = resample({ width: 64, height: 64, data }, { x: 0, y: 0, w: 64, h: 64 }, 8, 8);
    for (const value of Array.from(out.data)) expect(value).toBeCloseTo(127.5, 3);
  });

  it("repeats the edge for a box that reaches past the picture", () => {
    const data = new Uint8ClampedArray(4 * 4 * 4).fill(90);
    const out = resample({ width: 4, height: 4, data }, { x: -3, y: 2, w: 10, h: 6 }, 5, 3);
    expect(Array.from(out.data)).toEqual(Array.from({ length: 5 * 3 * 4 }, () => 90));
  });
});
