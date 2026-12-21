/**
 * Pictures as plain RGBA bytes, and the few operations the matcher needs on them: cutting out a
 * box at any size, and taking out the smooth shading so only the drawing's edges are left.
 */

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

/** A box cut out at size × size: three colour planes (0–1) and how opaque each pixel was. */
export interface Planes {
  readonly size: number;
  /** Luminance, red against green, blue against yellow. Premultiplied when cut with alpha. */
  readonly color: [Float32Array, Float32Array, Float32Array];
  readonly alpha: Float32Array;
}

/**
 * Cuts `box` out of `image` at size × size, averaging several bilinear samples a pixel so a big
 * icon shrinks without aliasing. With `premultiply`, colour is weighted by alpha (an icon drawn
 * over black), which is what blending it over a tile needs.
 */
export function cut(image: Rgba, box: Box, size: number, premultiply = false): Planes {
  const n = size * size;
  const color: Planes["color"] = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const alpha = new Float32Array(n);
  const s = samples(Math.max(box.w, box.h) / size);
  const px = new Float64Array(4);
  for (let v = 0; v < size; v++) {
    for (let u = 0; u < size; u++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let j = 0; j < s; j++) {
        const fy = box.y + ((v + (j + 0.5) / s) * box.h) / size;
        for (let i = 0; i < s; i++) {
          const fx = box.x + ((u + (i + 0.5) / s) * box.w) / size;
          sample(image, fx, fy, premultiply, px);
          r += px[0]!;
          g += px[1]!;
          b += px[2]!;
          a += px[3]!;
        }
      }
      const k = 1 / (s * s * 255);
      r *= k;
      g *= k;
      b *= k;
      const p = v * size + u;
      color[0][p] = 0.299 * r + 0.587 * g + 0.114 * b;
      color[1][p] = r - g;
      color[2][p] = b - (r + g) / 2;
      alpha[p] = a * k;
    }
  }
  return { size, color, alpha };
}

/**
 * `box` of `image` shrunk (or grown) to width × height, averaging like `cut` does. Cutting many
 * boxes near one another from this small copy is far cheaper than from the full picture.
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
          sample(image, box.x + (u + (i + 0.5) / s) * sx, fy, false, px);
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
function sample(image: Rgba, fx: number, fy: number, premultiply: boolean, out: Float64Array) {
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
  corner(d, (y0 * w + x0) * 4, (1 - tx) * (1 - ty), premultiply, out);
  corner(d, (y0 * w + x1) * 4, tx * (1 - ty), premultiply, out);
  corner(d, (y1 * w + x0) * 4, (1 - tx) * ty, premultiply, out);
  corner(d, (y1 * w + x1) * 4, tx * ty, premultiply, out);
}

/** Adds one of a bilinear sample's four pixels, at byte `o`, weighted by `wk`. */
function corner(
  d: ArrayLike<number>,
  o: number,
  wk: number,
  premultiply: boolean,
  out: Float64Array,
) {
  const a = d[o + 3]!;
  const m = premultiply ? (a / 255) * wk : wk;
  out[0]! += d[o]! * m;
  out[1]! += d[o + 1]! * m;
  out[2]! += d[o + 2]! * m;
  out[3]! += a * wk;
}

/**
 * The plane less its local average (a box blur `radius` wide), which leaves the drawing's edges
 * and drops smooth shading, such as a tile's glow fading to its rim.
 */
export function highpass(plane: Float32Array, size: number, radius: number): Float32Array {
  const blurred = blur(blur(plane, size, radius, 1, size), size, radius, size, 1);
  const out = new Float32Array(plane.length);
  for (let i = 0; i < plane.length; i++) out[i] = plane[i]! - blurred[i]!;
  return out;
}

/**
 * A box blur along one axis, `along` apart between neighbours and `across` between lines; the
 * edges repeat. A running sum: one value in and one out per step, however wide.
 */
function blur(src: Float32Array, size: number, radius: number, along: number, across: number) {
  const out = new Float32Array(src.length);
  const width = 2 * radius + 1;
  const at = (base: number, j: number) => src[base + Math.min(size - 1, Math.max(0, j)) * along]!;
  for (let line = 0; line < size; line++) {
    const base = line * across;
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += at(base, k);
    for (let i = 0; i < size; i++) {
      out[base + i * along] = sum / width;
      sum += at(base, i + radius + 1) - at(base, i - radius);
    }
  }
  return out;
}
