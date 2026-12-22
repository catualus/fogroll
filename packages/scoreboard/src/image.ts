/** Pictures as plain RGBA bytes, and cutting a box out of one at any size. */

/** An RGBA picture, four bytes a pixel, row by row (what canvas and sharp both give). */
export interface Rgba {
  readonly width: number;
  readonly height: number;
  readonly data: ArrayLike<number>;
}

/** A box in a picture, in pixels; may be fractional. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * `box` of `image` shrunk (or grown) to width × height, averaging several bilinear samples a pixel
 * so a big icon shrinks without aliasing.
 */
export function resample(image: Rgba, box: Box, width: number, height: number): Rgba {
  const data = new Float32Array(width * height * 4);
  const sx = box.w / width;
  const sy = box.h / height;
  const s = samples(Math.max(sx, sy));
  const px = new Float64Array(4);
  for (let v = 0; v < height; v++) {
    for (let u = 0; u < width; u++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let j = 0; j < s; j++) {
        const fy = box.y + (v + (j + 0.5) / s) * sy;
        for (let i = 0; i < s; i++) {
          sample(image, box.x + (u + (i + 0.5) / s) * sx, fy, px);
          r += px[0]!;
          g += px[1]!;
          b += px[2]!;
          a += px[3]!;
        }
      }
      const o = (v * width + u) * 4;
      const k = 1 / (s * s);
      data[o] = r * k;
      data[o + 1] = g * k;
      data[o + 2] = b * k;
      data[o + 3] = a * k;
    }
  }
  return { width, height, data };
}

/**
 * How many samples a side to average for each output pixel, when each spans `step` input
 * pixels: enough that none is skipped, but one when shrinking barely at all.
 */
function samples(step: number): number {
  return Math.min(8, Math.max(1, Math.ceil(step - 0.25)));
}

/** One bilinear sample at (fx, fy), where pixel centres sit at .5; edges repeat. */
function sample(image: Rgba, fx: number, fy: number, out: Float64Array) {
  const { width: w, height: h, data: d } = image;
  const x = Math.min(Math.max(fx - 0.5, 0), w - 1);
  const y = Math.min(Math.max(fy - 0.5, 0), h - 1);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, w - 1);
  const y1 = Math.min(y0 + 1, h - 1);
  const tx = x - x0;
  const ty = y - y0;
  out.fill(0);
  corner(d, (y0 * w + x0) * 4, (1 - tx) * (1 - ty), out);
  corner(d, (y0 * w + x1) * 4, tx * (1 - ty), out);
  corner(d, (y1 * w + x0) * 4, (1 - tx) * ty, out);
  corner(d, (y1 * w + x1) * 4, tx * ty, out);
}

/** Adds one of a bilinear sample's four pixels, at byte `o`, weighted by `wk`. */
function corner(d: ArrayLike<number>, o: number, wk: number, out: Float64Array) {
  out[0]! += d[o]! * wk;
  out[1]! += d[o + 1]! * wk;
  out[2]! += d[o + 2]! * wk;
  out[3]! += d[o + 3]! * wk;
}
