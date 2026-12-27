/**
 * Softens the portraits' straight cuts. The game shows a portrait in a frame and cuts it off there,
 * some in the middle of an arm, a blade or a head of hair; only the bottom is painted out. Without
 * the frame, as on the site and in the helper, those edges looked like a mistake.
 */

/**
 * What this file does, as a part of the converted portraits' names in the icon job's cache: change
 * it with everything that changes how they look, to redo them.
 */
export const SOFTENING = "soft1";

/** A picture's pixels, four bytes each: red, green, blue and alpha. */
export interface Pixels {
  data: Uint8Array;
  width: number;
  height: number;
}

/**
 * Where the frame is, the same on every portrait: how far in from the picture's own side. And how
 * far in from there a cut fades when it's a long one. All in parts of the picture.
 */
const LEFT = { frame: 0.125, fade: 0.15 };
const RIGHT = { frame: 0.131, fade: 0.15 };
const TOP = { frame: 0.0425, fade: 0.17 };
/** How far in a short cut fades: a blade's tip goes quickly, a head of hair slowly. */
const SHORT_FADE = 0.06;
/** The frame's own edge is rough, so what it cuts is looked for this far inside it. */
const INSIDE = [0.012, 0.016, 0.02];
/** Alpha from which something counts as solid. */
const SOLID = 128;

/** From 0 to 1 without a corner at either end, which the eye would see as a line. */
function ease(t: number): number {
  const s = Math.min(1, Math.max(0, t));
  return s * s * (3 - 2 * s);
}

/** The average around each place in the list, the nearest counting most. */
function around(list: readonly number[], reach: number): number[] {
  const steps = Math.floor(reach);
  const weights = Array.from({ length: 2 * steps + 1 }, (_, i) =>
    Math.cos(((i - steps) / reach) * (Math.PI / 2)),
  );
  const all = weights.reduce((sum, weight) => sum + weight, 0);
  return list.map(
    (_, at) => weights.reduce((sum, w, i) => sum + w * (list[at + i - steps] ?? 0), 0) / all,
  );
}

/**
 * Fades what the frame cuts off, down to nothing at the cut, and changes nothing else: an outline
 * that ends by itself stays crisp. Works on the pixels it's given. A picture that isn't in this
 * frame, as a new character's might be one day, is left alone.
 */
export function softenCuts({ data, width, height }: Pixels): void {
  // Each side with a way to walk in from it: `at` is where the alpha is of the pixel that far along
  // the side and that far in from it.
  const alphaAt = (x: number, y: number) => (y * width + x) * 4 + 3;
  const sides = [
    { ...LEFT, length: height, depth: width, at: (y: number, x: number) => alphaAt(x, y) },
    {
      ...RIGHT,
      length: height,
      depth: width,
      at: (y: number, x: number) => alphaAt(width - 1 - x, y),
    },
    { ...TOP, length: width, depth: height, at: alphaAt },
  ];

  // All looked at before anything is changed, as the sides meet in the corners.
  const cuts = [];
  for (const { frame, fade, length, depth, at } of sides) {
    const edge = Math.floor(frame * depth);
    const cut: number[] = [];
    for (let along = 0; along < length; along++) {
      for (let inward = 0; inward < edge; inward++) {
        if ((data[at(along, inward)] ?? 0) > SOLID) return;
      }
      const seen = INSIDE.map((part) => data[at(along, Math.round((frame + part) * depth))] ?? 0);
      // Even what's half transparent there ends in a line that can be seen.
      cut.push(ease(Math.max(...seen) / (SOLID / 2)));
    }
    const strengths = around(cut, 0.024 * length).map((part) => ease(2 * part));
    const reaches = around(cut, 0.18 * length).map(
      (part) => (SHORT_FADE + (fade - SHORT_FADE) * ease(1.25 * part)) * depth,
    );
    cuts.push({ edge, length, at, strengths, reaches });
  }

  for (const { edge, length, at, strengths, reaches } of cuts) {
    for (let along = 0; along < length; along++) {
      const strength = strengths[along] ?? 0;
      const reach = reaches[along] ?? 0;
      // Outside the frame there are only a few faint specks.
      for (let inward = 0; inward < edge; inward++) data[at(along, inward)] = 0;
      if (strength === 0) continue;
      for (let inward = edge; inward < edge + reach; inward++) {
        const alpha = at(along, inward);
        const kept = 1 - strength * (1 - ease((inward - edge) / reach));
        data[alpha] = Math.round((data[alpha] ?? 0) * kept);
      }
    }
  }
}
