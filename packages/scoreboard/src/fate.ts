/**
 * What happened to each player, read from the white icon left of their name on the end
 * scoreboard: a runner in a doorway (escaped), a skull with a spike (sacrificed), a plain skull
 * (killed).
 *
 * The game's fate art isn't anywhere we can ship it from, so the reader learns it: each fate is
 * known by one or more samples cut from the player's own scoreboards, which they name once and
 * which stay on their PC. A fate no sample matches comes back unread, and is the one to ask about.
 *
 * The icons are white line art over a row whose colour changes (slate blue, the killer's red, the
 * fog behind). So a sample keeps only how white each pixel is (its darkest channel: high only when
 * all three are), as a fixed-size grid scaled to zero mean and unit length. Two samples compare by
 * correlation, at small shifts either way, since the box is placed from a measured layout.
 */
import { resample, type Box, type Rgba } from "./image.ts";

/**
 * The fates the scoreboard shows. Leaving the match has an icon of its own: a white flag on the one
 * board seen with it, where bots had taken two players' places. "died" is an icon the player only
 * said didn't escape, so it's one of the skulls: enough for a result.
 */
export type Fate = "escaped" | "sacrificed" | "killed" | "disconnected" | "died";

/** One fate as the player named it: the icon's whiteness, `GRID` × `GRID`, ready to compare. */
export interface FateSample {
  readonly fate: Fate;
  readonly signature: readonly number[];
}

/** A fate as read, with how sure: its score (correlation, up to 1) and its lead on another fate. */
export interface FateRead {
  readonly fate: Fate;
  readonly score: number;
  readonly lead: number;
}

export interface ReadFateOptions {
  /** The least score a fate is read at. */
  readonly score?: number;
  /** How far ahead of the best other fate it must be. */
  readonly lead?: number;
  /** How far the box may be off, as a share of its side, looked for either way. */
  readonly slack?: number;
}

/** The side of a sample's grid. The icons are about 40 px at 1440p, so this keeps their lines. */
export const GRID = 24;

/**
 * Defaults, set from the real scoreboards. The score has to sit above how alike
 * two different fates are, not just above no icon at all: until a fate is learned, nothing else
 * stops it being read as a learned one that looks like it. The two skulls match each other at up
 * to 0.72; a fate matched its own samples at 0.82 or more, even 6 px off and at 1080p.
 */
export const FATE = { score: 0.78, lead: 0.15, slack: 0.12 } as const;

/** The sample `box` of `image` would make, named `fate`: what a player's naming stores. */
export function fateSample(image: Rgba, box: Box, fate: Fate): FateSample {
  return { fate, signature: Array.from(signature(image, box)) };
}

/**
 * The fate whose samples best match the icon in `box`, or undefined when none clearly does: an
 * icon not seen yet, or no icon there. With samples of one fate only, its score alone decides.
 */
export function readFate(
  image: Rgba,
  box: Box,
  samples: readonly FateSample[],
  options: ReadFateOptions = {},
): FateRead | undefined {
  if (samples.length === 0) return undefined;
  const slack = options.slack ?? FATE.slack;
  const step = Math.max(1, (box.w * slack) / 2);
  const best = new Map<Fate, number>();
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const here = signature(image, { ...box, x: box.x + dx * step, y: box.y + dy * step });
      for (const sample of samples) {
        const score = correlate(here, sample.signature);
        if (score > (best.get(sample.fate) ?? -1)) best.set(sample.fate, score);
      }
    }
  }
  const ranked = [...best].sort((a, b) => b[1] - a[1]);
  const [first, second] = ranked;
  if (!first) return undefined;
  const lead = second ? first[1] - second[1] : first[1];
  if (first[1] < (options.score ?? FATE.score)) return undefined;
  if (second && lead < (options.lead ?? FATE.lead)) return undefined;
  return { fate: first[0], score: first[1], lead };
}

/**
 * `samples` without the ones that call the icon in `box` something other than `fate`: what a
 * player correcting a wrong name replaces. Left in, the old name and the new would tie on that
 * icon, and it would never be read again. Another fate's own icon scores well below FATE.score.
 */
export function withoutRivals(
  image: Rgba,
  box: Box,
  fate: Fate,
  samples: readonly FateSample[],
): FateSample[] {
  return samples.filter((s) => s.fate === fate || !readFate(image, box, [s]));
}

/** The icon in `box` as numbers to compare: its `relief`, made unit length. */
function signature(image: Rgba, box: Box): Float32Array {
  const out = relief(image, box, GRID, GRID);
  let norm = 0;
  for (const v of out) norm += v ** 2;
  const k = norm > 1e-9 ? 1 / Math.sqrt(norm) : 0;
  return out.map((v) => v * k);
}

/** How white each pixel of `box` is, as an `across` × `down` grid of zero mean. */
export function relief(image: Rgba, box: Box, across: number, down: number): Float32Array {
  const small = resample(image, box, across, down);
  const out = new Float32Array(across * down);
  let mean = 0;
  for (let i = 0; i < out.length; i++) {
    const o = i * 4;
    out[i] = Math.min(small.data[o]!, small.data[o + 1]!, small.data[o + 2]!) / 255;
    mean += out[i]!;
  }
  mean /= out.length;
  return out.map((v) => v - mean);
}

/** The correlation of two signatures, both already of zero mean and unit length. */
function correlate(a: Float32Array, b: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i]! * (b[i] ?? 0);
  return sum;
}
