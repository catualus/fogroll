import { describe, expect, it } from "vitest";
import {
  createRng,
  decodeSeed,
  encodeSeed,
  isSeed,
  MAX_SEED,
  newSeed,
  pickOne,
  sample,
} from "../src/rng.ts";

describe("seeds", () => {
  it("round-trips through the link encoding", () => {
    for (const seed of [0, 1, 35, 36, 123_456_789, MAX_SEED]) {
      expect(decodeSeed(encodeSeed(seed))).toBe(seed);
    }
  });

  it.each(["", "ABC", "-1", "zzzzzzzz", "1.5", "2gosa8"])("rejects %j", (text) => {
    // "2gosa8" is still valid; everything else is not.
    expect(decodeSeed(text) === null).toBe(text !== "2gosa8");
  });

  it("rejects values outside 32 bits", () => {
    expect(decodeSeed("1z141z4")).toBeNull(); // 2^32 in base 36
    expect(isSeed(-1)).toBe(false);
    expect(isSeed(0.5)).toBe(false);
    expect(() => createRng(MAX_SEED + 1)).toThrow(RangeError);
  });

  it("makes fresh seeds in range", () => {
    for (let i = 0; i < 100; i++) expect(isSeed(newSeed())).toBe(true);
  });
});

describe("sample", () => {
  const items = ["a", "b", "c", "d", "e"];

  it("is reproducible from a seed", () => {
    expect(sample(createRng(7), items, 3)).toEqual(sample(createRng(7), items, 3));
  });

  it("returns distinct items and leaves the input alone", () => {
    const copy = items.slice();
    const picked = sample(createRng(1), items, 5);
    expect(new Set(picked).size).toBe(5);
    expect(items).toEqual(copy);
  });

  it("caps the count at the list length", () => {
    expect(sample(createRng(1), items, 99)).toHaveLength(5);
    expect(sample(createRng(1), items, -1)).toEqual([]);
  });

  it("gives every position an equal chance", () => {
    const rng = createRng(42);
    const firsts = new Map<string, number>();
    const rounds = 50_000;
    for (let i = 0; i < rounds; i++) {
      const first = sample(rng, items, 2)[0] as string;
      firsts.set(first, (firsts.get(first) ?? 0) + 1);
    }
    for (const item of items) {
      expect(Math.abs((firsts.get(item) ?? 0) / rounds - 1 / items.length)).toBeLessThan(0.01);
    }
  });
});

describe("pickOne", () => {
  it("returns undefined for an empty list", () => {
    expect(pickOne(createRng(1), [])).toBeUndefined();
  });
});
