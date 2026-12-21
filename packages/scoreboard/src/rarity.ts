/**
 * Which rarity a slot's tile shows, from its colour. Some icons share their drawing and differ
 * only in rarity (Faint and Murky Reagent; a Toolbox and Worn-Out Tools), and the matcher, which
 * goes by the drawing, can't tell those apart. The tile can.
 *
 * Tiles glow brighter at the centre and darker at the rim, and the game's brightness setting
 * shifts them too, so the colour is judged by its hue alone, in OKLab, where hue holds steady as
 * a colour darkens.
 */
import type { Match } from "./match.ts";

export type Rarity = "common" | "uncommon" | "rare" | "veryrare" | "visceral";

/**
 * Each rarity's tile colour, as sRGB 0–255, in the game's colours since patch 8.7.0: common
 * brown, uncommon green, rare blue, very rare purple, visceral pink (before it, uncommon was
 * yellow and rare green). Common, uncommon and very rare are measured from a 1440p scoreboard
 * with the default icons (PLAN.md §8.8); rare and visceral are estimates until one shows them.
 * Icon packs draw their own tiles, so pass measured ones to `rarityOf` when they're known.
 */
export const TILE_COLOURS: Readonly<Record<Rarity, readonly [number, number, number]>> = {
  common: [82, 46, 36],
  uncommon: [43, 114, 42],
  rare: [40, 90, 170],
  veryrare: [116, 44, 138],
  visceral: [194, 31, 79],
};

/** Below this chroma a colour is too grey to have a hue worth trusting. */
const GREY = 0.025;

/** sRGB 0–255 to OKLab's a and b: its colour, without its lightness. */
function ab([r, g, b]: readonly number[]): [number, number] {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [R, G, B] = [lin(r!), lin(g!), lin(b!)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** How far apart two hues are, in radians, 0 to π. */
function apart(a: number, b: number): number {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
}

export interface RarityRead {
  readonly rarity: Rarity;
  /** How much nearer this rarity's hue is than the next one's, 0 (a toss-up) to 1. */
  readonly sure: number;
}

/**
 * The matcher's answer, settled by rarity: of the candidates scoring within `tie` of the best,
 * the best whose rarity is the one the tile shows. Those are icons that share a drawing, so their
 * scores barely differ. With no rarity read, or none of them of that rarity, the best stands.
 */
export function byRarity<M extends Match>(
  matches: readonly M[],
  rarityOfId: (id: string) => Rarity | undefined,
  options: { tie?: number; colours?: Parameters<typeof rarityOf>[1] } = {},
): M | undefined {
  const [best] = matches;
  if (!best) return undefined;
  const read = rarityOf(best.tile, options.colours);
  if (!read) return best;
  const tie = options.tie ?? 0.05;
  return (
    matches.find((m) => m.score >= best.score - tie && rarityOfId(m.id) === read.rarity) ?? best
  );
}

/**
 * The rarity whose tile hue is nearest `colour` (sRGB 0–255), or null when the colour is too
 * grey to say.
 */
export function rarityOf(
  colour: readonly [number, number, number],
  colours: Readonly<Record<Rarity, readonly [number, number, number]>> = TILE_COLOURS,
): RarityRead | null {
  const [a, b] = ab(colour);
  if (Math.hypot(a, b) < GREY) return null;
  const hue = Math.atan2(b, a);
  const ranked = (Object.entries(colours) as [Rarity, readonly number[]][])
    .map(([rarity, c]) => {
      const [ra, rb] = ab(c);
      return { rarity, d: apart(hue, Math.atan2(rb, ra)) };
    })
    .sort((x, y) => x.d - y.d);
  const [best, next] = ranked;
  if (!best) return null;
  return { rarity: best.rarity, sure: next ? 1 - best.d / Math.max(next.d, 1e-9) : 1 };
}
