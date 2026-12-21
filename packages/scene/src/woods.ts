/**
 * The woods: bare trees, pines and rolling ground, grown as polygons at the scene's own pixel
 * size, so they're sharp on any screen. Seeded, so a scene always grows the same woods. Pure
 * geometry: the renderer turns it into paths.
 */

export type Point = [x: number, y: number];
export type Polygon = Point[];

export interface WoodsOptions {
  seed: number;
  /** The scene's size, in pixels. */
  width: number;
  height: number;
  /** Where the far tree line stands, as a fraction of the height from the top. */
  horizon: number;
  /** The big trees framing the scene. */
  near: "both" | "left" | "right" | "none";
  /** Places the tree line leaves open (fractions of the width), such as where a fire burns. */
  clearings: number[];
}

export interface Woods {
  /** The far tree line and its ground, which the fog greys. */
  far: Polygon[];
  /** The big trees and the ground in front, almost black. */
  near: Polygon[];
}

/** A small seeded random source (mulberry32): the same seed always gives the same numbers. */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rand = () => number;

/** Twice the polygon's signed area: negative when it winds one way, positive the other. */
export function area(poly: Polygon): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]!;
    const [x2, y2] = poly[(i + 1) % poly.length]!;
    sum += x1 * y2 - x2 * y1;
  }
  return sum;
}

/**
 * Adds a polygon, wound the same way as every other: the renderer fills them all as one path,
 * and two overlapping shapes wound opposite ways would cut a hole where they meet.
 */
function add(out: Polygon[], poly: Polygon): void {
  out.push(area(poly) > 0 ? poly.reverse() : poly);
}

function circle(out: Polygon[], x: number, y: number, r: number): void {
  const sides = r > 6 ? 14 : 9;
  const poly: Polygon = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    poly.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
  }
  add(out, poly);
}

/**
 * One length of branch, tapering from w1 to w2. It starts half a width behind its root, so the
 * joint with the limb before it stays closed where the branch bends.
 */
function segment(
  out: Polygon[],
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  w1: number,
  w2: number,
): void {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  const bx = x1 - ux * w1 * 0.5;
  const by = y1 - uy * w1 * 0.5;
  const h1 = w1 / 2;
  const h2 = w2 / 2;
  add(out, [
    [bx - uy * h1, by + ux * h1],
    [x2 - uy * h2, y2 + ux * h2],
    [x2 + uy * h2, y2 - ux * h2],
    [bx + uy * h1, by - ux * h1],
  ]);
}

/** A crooked limb: a few segments, each turned a little, tapering along its length. */
function limb(
  out: Polygon[],
  rand: Rand,
  x: number,
  y: number,
  angle: number,
  length: number,
  w1: number,
  w2: number,
  grain: number,
  crook: number,
): { x: number; y: number; angle: number } {
  // Long limbs get more, shorter bends, so they stay crooked rather than turning into poles.
  const steps = Math.max(2, Math.min(10, Math.round(length / grain)));
  const turn = crook / Math.sqrt(steps / 3);
  let a = angle;
  for (let i = 0; i < steps; i++) {
    a += (rand() - 0.5) * turn;
    const nx = x + (Math.cos(a) * length) / steps;
    const ny = y + (Math.sin(a) * length) / steps;
    const wa = w1 + ((w2 - w1) * i) / steps;
    const wb = w1 + ((w2 - w1) * (i + 1)) / steps;
    segment(out, x, y, nx, ny, wa, wb);
    if (wb > 3) circle(out, nx, ny, wb / 2);
    x = nx;
    y = ny;
  }
  return { x, y, angle: a };
}

const UP = -Math.PI / 2;

/** How a tree grows: the same rules for its whole crown. */
interface Habit {
  /** About how long each straight run of branch is, in pixels. */
  grain: number;
  /** How hard its branches turn back toward the sky, 0 to 1. */
  upward: number;
  /** How wide its forks open. */
  spread: number;
}

/** The branches above a fork: two or three limbs, each forking again until they're twigs. */
function crown(
  out: Polygon[],
  rand: Rand,
  habit: Habit,
  x: number,
  y: number,
  angle: number,
  reach: number,
  width: number,
  depth: number,
): void {
  if (depth <= 0 || width < 0.35 || reach < 2) return;
  const forks = depth >= 3 && rand() < 0.3 ? 3 : 2;
  for (let i = 0; i < forks; i++) {
    const side = forks === 2 ? (i === 0 ? -1 : 1) : i - 1;
    let a = angle + side * habit.spread * (0.6 + rand() * 0.8) + (rand() - 0.5) * 0.3;
    a += (UP - a) * habit.upward;
    const len = reach * (0.36 + rand() * 0.22) * (side === 0 ? 1.1 : 1);
    const w = width * (side === 0 ? 0.85 : 0.68 + rand() * 0.1);
    const end = limb(out, rand, x, y, a, len, w, w * 0.72, habit.grain, 0.42);
    crown(out, rand, habit, end.x, end.y, end.angle, reach * 0.64, w * 0.72, depth - 1);
  }
  // Now and then a dead stub that never grew on.
  if (depth >= 3 && rand() < 0.3) {
    const a = angle + (rand() < 0.5 ? -1 : 1) * (0.9 + rand() * 0.5);
    limb(out, rand, x, y, a, reach * 0.18, width * 0.45, width * 0.2, habit.grain, 0.5);
  }
}

/**
 * A bare, crooked tree: a trunk with a root flare, forking into its crown. `tall` is how much
 * of the height is bare trunk before the first fork, `upward` how hard the crown reaches up,
 * and `across` the size its side branches grow to (the height, unless the scene is narrow).
 */
function bare(
  out: Polygon[],
  rand: Rand,
  x: number,
  ground: number,
  height: number,
  depth: number,
  tall = 0.3,
  upward = 0.14,
  across = height,
): void {
  const w = Math.max(1.4, height * (0.024 + rand() * 0.012));
  const lean = (rand() - 0.5) * 0.14;
  const trunk = height * (tall + rand() * 0.16);
  const habit: Habit = { grain: Math.max(3, height * 0.035), upward, spread: 0.32 + rand() * 0.12 };
  add(out, [
    [x - w * 1.7, ground + w],
    [x - w * 0.5, ground - w * 1.5],
    [x + w * 0.5, ground - w * 1.5],
    [x + w * 1.7, ground + w],
  ]);
  // The trunk in two lengths, so a big tree can put out side branches from partway up.
  const low = limb(
    out,
    rand,
    x,
    ground + w,
    UP + lean,
    trunk * 0.45,
    w,
    w * 0.88,
    height * 0.06,
    0.1,
  );
  const top = limb(
    out,
    rand,
    low.x,
    low.y,
    low.angle,
    trunk * 0.55,
    w * 0.88,
    w * 0.78,
    height * 0.06,
    0.12,
  );
  crown(out, rand, habit, top.x, top.y, top.angle, height - trunk, w * 0.78, depth);
  if (depth < 7) return;
  for (let i = 0; i < 3; i++) {
    // A point on the trunk, a quarter, half and three quarters of the way up.
    const t = 0.25 + i * 0.25 + rand() * 0.1;
    const from =
      t <= 0.45
        ? { x: x + (low.x - x) * (t / 0.45), y: ground + (low.y - ground) * (t / 0.45) }
        : {
            x: low.x + (top.x - low.x) * ((t - 0.45) / 0.55),
            y: low.y + (top.y - low.y) * ((t - 0.45) / 0.55),
          };
    const side = i % 2 === 0 ? -1 : 1;
    const a = UP + side * (0.9 + rand() * 0.5);
    const len = Math.min(height, across) * (0.12 + rand() * 0.1);
    const end = limb(out, rand, from.x, from.y, a, len, w * 0.42, w * 0.3, height * 0.035, 0.5);
    crown(out, rand, { ...habit, upward: 0.08 }, end.x, end.y, end.angle, len * 1.1, w * 0.3, 4);
  }
}

/** A pine: a jagged spire of tiers on a short trunk, some of it bare at the top. */
function pine(out: Polygon[], rand: Rand, x: number, ground: number, height: number): void {
  const tiers = 7 + Math.floor(rand() * 5);
  const half = height * (0.13 + rand() * 0.06);
  const top = ground - height;
  const foot = ground - height * 0.1;
  const right: Point[] = [];
  const left: Point[] = [];
  for (let i = 1; i <= tiers; i++) {
    const t = i / tiers;
    const y = top + (foot - top) * t;
    const reach = half * (0.15 + 0.85 * t) * (0.8 + rand() * 0.4);
    const droop = (foot - top) / tiers;
    right.push([x + reach, y + droop * 0.35], [x + reach * 0.35, y + droop * 0.15]);
    const reachL = half * (0.15 + 0.85 * t) * (0.8 + rand() * 0.4);
    left.push([x - reachL, y + droop * 0.35], [x - reachL * 0.35, y + droop * 0.15]);
  }
  const trunk = Math.max(1, half * 0.12);
  add(out, [
    [x, top],
    ...right,
    [x + trunk, foot],
    [x + trunk, ground + 2],
    [x - trunk, ground + 2],
    [x - trunk, foot],
    ...left.reverse(),
  ]);
}

/** Rolling ground: a few long waves added together, filled down past the bottom edge. */
function ground(
  out: Polygon[],
  rand: Rand,
  width: number,
  height: number,
  base: number,
  amplitude: number,
): (x: number) => number {
  const waves = [1.6, 0.75, 0.33].map((k, i) => ({
    f: (Math.PI * 2) / (height * k * (0.8 + rand() * 0.4)),
    p: rand() * Math.PI * 2,
    a: amplitude / (i + 1),
  }));
  const at = (x: number) => waves.reduce((y, w) => y + w.a * Math.sin(x * w.f + w.p), base);
  const poly: Polygon = [];
  const step = Math.max(4, width / 240);
  for (let x = -10; x <= width + 10; x += step) poly.push([x, at(x)]);
  poly.push([width + 10, at(width + 10)], [width + 10, height + 10], [-10, height + 10]);
  add(out, poly);
  return at;
}

export function growWoods(o: WoodsOptions): Woods {
  const rand = random(o.seed);
  const { width: w, height: h } = o;
  const far: Polygon[] = [];
  const near: Polygon[] = [];

  // The far tree line, standing on low ground along the horizon, open where a fire burns.
  const horizon = h * o.horizon;
  const farGround = ground(far, rand, w, h, horizon + h * 0.02, h * 0.012);
  const spacing = h * 0.055;
  for (let x = -spacing * 0.5; x < w + spacing; x += spacing * (0.55 + rand() * 0.9)) {
    const open = Math.min(1, ...o.clearings.map((c) => Math.abs(x - c * w) / (w * 0.08)));
    if (open < 1 && rand() > open * open) continue;
    const size = h * (0.1 + rand() * 0.14) * (0.55 + 0.45 * open);
    if (rand() < 0.42) pine(far, rand, x, farGround(x), size * 1.15);
    else bare(far, rand, x, farGround(x), size, 5);
  }

  // The ground in front, and the big trees framing the scene, cropped by its edges.
  const nearGround = ground(near, rand, w, h, h * 0.975, h * 0.012);
  const sides =
    o.near === "both" ? [0, 1] : o.near === "left" ? [0] : o.near === "right" ? [1] : [];
  // On a tall, narrow scene (a phone) they keep to the edge, so they don't cross what's in
  // front: crowns reach up more than across, and the smaller tree stands closer and lower.
  // A scene wider than it is tall grows exactly as it would without this.
  const narrow = Math.min(1, Math.max(0, 1 - w / (h * 1.2)));
  const across = Math.min(h, w * 0.8);
  for (const side of sides) {
    const x = side === 0 ? w * (0.015 + rand() * 0.03) : w * (0.955 + rand() * 0.03);
    // Tall trunks, crowns reaching up and out of the top of the scene rather than across it.
    const height = h * (1.0 + rand() * 0.2);
    bare(near, rand, x, nearGround(x), height, 8, 0.5, 0.3 + narrow * 0.35, height * (across / h));
    // A smaller one a step further in.
    const step = across * (0.16 + rand() * 0.08);
    const x2 = side === 0 ? x + step : x - step;
    bare(near, rand, x2, nearGround(x2), across * (0.42 + rand() * 0.12), 7, 0.4, 0.22);
  }
  return { far, near };
}
