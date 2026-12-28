/**
 * A character's portrait has two files. The game data names the smaller one, which is enough almost
 * everywhere; the larger one is for where a portrait is shown so big that a screen can show more
 * than the smaller one has.
 *
 * Apart from the schema, so the website and the helper can use it without zod.
 */

/** Their width and height, in pixels. The game's own portraits are no larger than the second. */
export const PORTRAIT_SIZE = 320;
export const LARGE_PORTRAIT_SIZE = 512;

/** The larger file's name or address, from the smaller one's. */
export function largePortrait(portrait: string): string {
  return portrait.replace(/\.webp$/, "-large.webp");
}
