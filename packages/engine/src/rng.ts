/**
 * Seeded randomness. Every roll takes a seed, so the same seed and settings always give the same
 * loadout: that makes rolls shareable as links and tests exact.
 */
import { uniformInt } from "pure-rand/distribution/uniformInt";
import { xoroshiro128plus } from "pure-rand/generator/xoroshiro128plus";
import type { RandomGenerator } from "pure-rand/types/RandomGenerator";

export type Rng = RandomGenerator;

/** Seeds are unsigned 32-bit integers. */
export const MAX_SEED = 0xffff_ffff;

export function isSeed(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_SEED;
}

/** A fresh seed from the platform's cryptographic random source (browser and Node alike). */
export function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
}

export function createRng(seed: number): Rng {
  if (!isSeed(seed)) throw new RangeError(`Seed must be an integer from 0 to ${MAX_SEED}`);
  return xoroshiro128plus(seed | 0);
}

/** Seeds in links are short base-36 strings. */
export function encodeSeed(seed: number): string {
  return seed.toString(36);
}

export function decodeSeed(text: string): number | null {
  if (!/^[0-9a-z]{1,7}$/.test(text)) return null;
  const seed = Number.parseInt(text, 36);
  return isSeed(seed) ? seed : null;
}

/** One uniformly chosen element, or undefined for an empty list. */
export function pickOne<T>(rng: Rng, items: readonly T[]): T | undefined {
  if (items.length === 0) return undefined;
  return items[uniformInt(rng, 0, items.length - 1)];
}

/**
 * `count` distinct elements, uniformly, in random order (a partial Fisher–Yates shuffle).
 * Returns fewer if the list is shorter. The input is not modified.
 */
export function sample<T>(rng: Rng, items: readonly T[], count: number): T[] {
  const pool = items.slice();
  const take = Math.min(Math.max(count, 0), pool.length);
  for (let i = 0; i < take; i++) {
    const j = uniformInt(rng, i, pool.length - 1);
    [pool[i], pool[j]] = [pool[j] as T, pool[i] as T];
  }
  return pool.slice(0, take);
}
