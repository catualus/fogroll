/**
 * Which icon is in a slot. Each slot of the scoreboard is cut out small and compared with every
 * icon it could be, as the icon would look drawn over whatever tile is behind it in that slot.
 *
 * The comparison is a correlation of edges, not of colours. Smooth shading is taken out of both
 * sides first, and the tile's colour is estimated, for each candidate, from the part of the slot
 * that candidate leaves bare. So the tile's rarity colour, its glow and the game's brightness
 * don't decide the answer; the drawing does.
 */
import { cut, highpass, resample, type Box, type Rgba } from "./image.ts";

/** How small a slot and an icon are cut for the final comparison. */
export const SIZE = 24;
/** And for the first, rough pass over every candidate. */
const ROUGH = 12;
/** How wide the shading taken out is, as a share of the cut. */
const RADIUS = 1 / 6;
/** How much each plane counts: the drawing's light and dark most, its colours less. */
const WEIGHTS = [1, 0.5, 0.5] as const;
/** Alpha under which an icon's pixel counts as bare, showing the tile behind. */
const BARE = 0.15;

/**
 * The tile an icon sits on: perks on a diamond, everything else on a square. Only the inside of
 * the tile is compared, short of its rim: the rim is the same in every slot, and its bright
 * edges would otherwise outweigh the drawing.
 */
export type Shape = "diamond" | "square";

const windows = new Map<string, Float32Array>();
function window(shape: Shape, size: number): Float32Array {
  const key = `${shape} ${size}`;
  let w = windows.get(key);
  if (!w) {
    w = new Float32Array(size * size);
    const c = (size - 1) / 2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const inside =
          shape === "diamond"
            ? Math.abs(x - c) + Math.abs(y - c) <= size * 0.4
            : Math.max(Math.abs(x - c), Math.abs(y - c)) <= size * 0.42;
        w[y * size + x] = inside ? 1 : 0;
      }
    }
    windows.set(key, w);
  }
  return w;
}

/** A picture's planes cut at one size: edges with the shading taken out, inside the tile. */
function edgesOf(planes: Float32Array[], size: number, shape: Shape): Float32Array[] {
  const w = window(shape, size);
  const radius = Math.max(1, Math.round(size * RADIUS));
  return planes.map((p) => {
    const e = highpass(p, size, radius);
    for (let i = 0; i < e.length; i++) e[i]! *= w[i]!;
    return e;
  });
}

/**
 * One icon at one size, ready to compare. Its planes are laid end to end in one array, three
 * colour planes then the coverage, so a comparison is a few long loops.
 */
interface Level {
  readonly size: number;
  /** Each colour plane's edges, premultiplied (the icon as drawn over black), then the coverage's
   *  edges: where the tile behind shows through, and how much. */
  readonly edges: Float32Array;
  /** Where the icon is bare, weighted to sum to one: what the tile's colour is averaged over. */
  readonly bare: Float32Array;
  readonly ee: [number, number, number];
  readonly ec: [number, number, number];
  readonly cc: number;
}

/** One icon, ready to compare. */
export interface Template {
  readonly id: string;
  readonly shape: Shape;
  readonly rough: Level;
  readonly fine: Level;
}

function level(icon: Rgba, size: number, shape: Shape): Level {
  const planes = cut(icon, { x: 0, y: 0, w: icon.width, h: icon.height }, size, true);
  const n = size * size;
  const parts = edgesOf([...planes.color, planes.alpha], size, shape);
  const edges = new Float32Array(4 * n);
  parts.forEach((p, i) => edges.set(p, i * n));

  const w = window(shape, size);
  const bare = new Float32Array(n);
  for (let i = 0; i < n; i++) if (planes.alpha[i]! < BARE && w[i]! > 0) bare[i] = 1;
  if (!bare.some((v) => v > 0)) bare.set(w);
  const total = bare.reduce((a, b) => a + b, 0);
  for (let i = 0; i < n; i++) bare[i]! /= total;

  const dot = (a: number, b: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += edges[a * n + i]! * edges[b * n + i]!;
    return s;
  };
  return {
    size,
    edges,
    bare,
    ee: [dot(0, 0), dot(1, 1), dot(2, 2)],
    ec: [dot(0, 3), dot(1, 3), dot(2, 3)],
    cc: dot(3, 3),
  };
}

/** Prepares an icon (any size, with transparency) for comparing, on the tile it sits on. */
export function template(id: string, icon: Rgba, shape: Shape = "square"): Template {
  return { id, shape, rough: level(icon, ROUGH, shape), fine: level(icon, SIZE, shape) };
}

/** A slot cut out of the picture at one size, ready to compare. */
interface Slot {
  readonly size: number;
  /** The three colour planes as they are, end to end, for the tile's colour. */
  readonly color: Float32Array;
  /** And their edges, end to end. */
  readonly edges: Float32Array;
  readonly xx: [number, number, number];
}

function slot(image: Rgba, box: Box, size: number, shape: Shape): Slot {
  const n = size * size;
  const planes = cut(image, box, size);
  const color = new Float32Array(3 * n);
  planes.color.forEach((p, i) => color.set(p, i * n));
  const edges = new Float32Array(3 * n);
  const xx: Slot["xx"] = [0, 0, 0];
  edgesOf(planes.color, size, shape).forEach((e, c) => {
    edges.set(e, c * n);
    let sum = 0;
    for (let i = 0; i < n; i++) sum += e[i]! * e[i]!;
    xx[c] = sum;
  });
  return { size, color, edges, xx };
}

/**
 * How alike a slot and an icon are, from -1 to 1. The icon is pictured over a flat tile of the
 * colour the slot shows where the icon is bare: icon + (1 − coverage) × tile. Taking edges is
 * linear, so that picture's edges are the icon's edges less tile × the coverage's edges.
 */
function likeness(s: Slot, t: Level): number {
  const n = t.size * t.size;
  const { color, edges: x } = s;
  const { edges: e, bare } = t;
  let num = 0;
  let ee = 0;
  let xx = 0;
  for (let c = 0; c < 3; c++) {
    const o = c * n;
    const cover = 3 * n;
    let tile = 0;
    let xe = 0;
    let xc = 0;
    for (let i = 0; i < n; i++) {
      tile += bare[i]! * color[o + i]!;
      const xi = x[o + i]!;
      xe += xi * e[o + i]!;
      xc += xi * e[cover + i]!;
    }
    const w = WEIGHTS[c]!;
    num += w * (xe - tile * xc);
    ee += w * (t.ee[c]! - 2 * tile * t.ec[c]! + tile * tile * t.cc);
    xx += w * s.xx[c]!;
  }
  return xx > 1e-9 && ee > 1e-9 ? num / Math.sqrt(xx * ee) : 0;
}

/** A candidate for a slot, and how alike they are (higher is better, at most 1). */
export interface Match {
  readonly id: string;
  readonly score: number;
  /**
   * The tile's colour behind this candidate (sRGB 0–255): the slot's average where this icon
   * would leave the tile bare, where it fit best. What its rarity is read from.
   */
  readonly tile: [number, number, number];
}

/** The slot's colour where `t` is bare, back from the cut's planes to sRGB 0–255. */
function tileColour(s: Slot, t: Level): [number, number, number] {
  const n = t.size * t.size;
  const [l, a, b] = [0, 1, 2].map((c) => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += t.bare[i]! * s.color[c * n + i]!;
    return sum;
  }) as [number, number, number];
  // The planes are luminance, red less green, and blue less yellow: undone, that's this.
  const g = l - 0.356 * a - 0.114 * b;
  const clamp = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  return [clamp(g + a), clamp(g), clamp(b + g + a / 2)];
}

export interface IdentifyOptions {
  /** How many candidates to return, best first. */
  readonly top?: number;
  /** How many of the rough pass's best to look at again, finely. */
  readonly shortlist?: number;
  /**
   * How far off `box` may be, as a share of its size, either way. Every candidate is tried
   * with the box moved across that range; the shortlist is then tried in finer steps.
   */
  readonly slack?: number;
}

/**
 * The icons most like the one in `box`, best first. A layout read off a screenshot is never
 * exact, and a box a sixth of a slot off makes every icon look alike, so the box isn't trusted.
 * A rough pass, at half size, tries each candidate at a grid of positions around it and keeps
 * each one's best fit; the best few are then compared at full size, in halving steps of
 * position and size.
 */
export function identify(
  image: Rgba,
  box: Box,
  bank: readonly Template[],
  options: IdentifyOptions = {},
): Match[] {
  const { top = 3, shortlist = 6, slack = 0.1 } = options;
  const shape = bank[0]?.shape ?? "square";
  if (bank.some((t) => t.shape !== shape)) {
    throw new Error("A bank's icons must share one tile shape.");
  }

  // Everything is cut from a small copy of the slot's surroundings, at working size.
  const margin = slack * 1.5 + 0.05;
  const region = {
    x: box.x - margin * box.w,
    y: box.y - margin * box.h,
    w: box.w * (1 + 2 * margin),
    h: box.h * (1 + 2 * margin),
  };
  const side = Math.ceil(SIZE * (1 + 2 * margin));
  const local = resample(image, region, side, side);
  const kx = local.width / region.w;
  const ky = local.height / region.h;
  const at = (size: number, b: Box) =>
    slot(
      local,
      { x: (b.x - region.x) * kx, y: (b.y - region.y) * ky, w: b.w * kx, h: b.h * ky },
      size,
      shape,
    );

  const ranked = bank.map((t) => ({ t, score: -Infinity, box }));
  const step = slack / 2;
  for (const b of boxes(box, slack > 0 ? [-slack, -step, 0, step, slack] : [0], [1])) {
    const s = at(ROUGH, b);
    for (const entry of ranked) {
      const score = likeness(s, entry.t.rough);
      if (score > entry.score) {
        entry.score = score;
        entry.box = b;
      }
    }
  }
  ranked.sort((a, b) => b.score - a.score);
  const near = ranked.slice(0, Math.max(top, shortlist));

  for (const entry of near) entry.score = likeness(at(SIZE, entry.box), entry.t.fine);
  for (let fine = step / 2; slack > 0 && fine >= slack / 8; fine /= 2) {
    for (const entry of near) {
      for (const b of boxes(entry.box, [-fine, 0, fine], [1 - fine / 2, 1, 1 + fine / 2], false)) {
        const score = likeness(at(SIZE, b), entry.t.fine);
        if (score > entry.score) {
          entry.score = score;
          entry.box = b;
        }
      }
    }
  }
  return near
    .sort((a, b) => b.score - a.score)
    .slice(0, top)
    .map(({ t, score, box: b }) => ({
      id: t.id,
      score,
      tile: tileColour(at(SIZE, b), t.fine),
    }));
}

/**
 * The box moved by each of `shifts` (shares of its size) both ways, at each of `scales`; without
 * `centre`, leaving out the box itself.
 */
function boxes(box: Box, shifts: readonly number[], scales: readonly number[], centre = true) {
  const out: Box[] = [];
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  for (const scale of scales) {
    const w = box.w * scale;
    const h = box.h * scale;
    for (const dy of shifts) {
      for (const dx of shifts) {
        if (!centre && scale === 1 && dx === 0 && dy === 0) continue;
        out.push({ x: cx - w / 2 + dx * box.w, y: cy - h / 2 + dy * box.h, w, h });
      }
    }
  }
  return out;
}
