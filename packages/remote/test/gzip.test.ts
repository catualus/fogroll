import { constants, gunzipSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { gunzip, gzip } from "../src/gzip.ts";

/** The same "random" bytes in every run. */
function noise(length: number, of = 256): Uint8Array {
  let seed = length + of;
  return Uint8Array.from({ length }, () => {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
    return (seed >>> 16) % of;
  });
}

const text = (words: string) => new TextEncoder().encode(words);

/** A full streak log, as the helper puts it in the copy: JSON inside JSON. */
const log = Array.from({ length: 500 }, (_, i) => ({
  kind: "match",
  result: ["win", "loss", "draw"][noise(500, 3)[i]!],
  details: {
    side: "killer",
    kills: noise(500, 5)[i],
    hooks: noise(500, 13)[i],
    gates: i % 3 === 0,
  },
  lives: 1,
  at: 1_766_900_000_000 + i * 1_234_567,
  loadout: btoa(String.fromCharCode(...noise(24 + (i % 7)))),
  mode: "classic",
}));
const copy = text(
  JSON.stringify({ version: 1, sections: { streak: { at: 1, data: JSON.stringify({ log }) } } }),
);

const SAMPLES: Record<string, Uint8Array> = {
  nothing: new Uint8Array(),
  "one byte": text("a"),
  "two bytes": text("ab"),
  "three bytes": text("abc"),
  "every byte": Uint8Array.from({ length: 256 }, (_, i) => i),
  "a run as long as one match can be": text("a".repeat(259)),
  "a run a little longer": text("a".repeat(260)),
  "a long run": new Uint8Array(100_000),
  // Farther back than a match can reach.
  "the same again after 32 KB": Uint8Array.from([...noise(32_768), ...noise(32_768)]),
  "the same again after more": Uint8Array.from([...noise(32_769), ...noise(32_769)]),
  noise: noise(70_000),
  "noise of four letters": noise(70_000, 4),
  "letters of all kinds": text("Die Türme, 『鬼』, Живучесть 🔥 ".repeat(300)),
  "a full streak log": copy,
};

describe("gzip without the browser's", () => {
  it.each(Object.entries(SAMPLES))("packs %s for others to read, and reads it back", (_, bytes) => {
    const packed = gzip(bytes);
    expect(Buffer.from(bytes).equals(gunzipSync(packed))).toBe(true);
    expect(Buffer.from(bytes).equals(gunzip(packed))).toBe(true);
  });

  it.each(Object.entries(SAMPLES))("reads %s as others pack it", (_, bytes) => {
    const ways = [
      ...[0, 1, 6, 9].map((level) => ({ level })),
      ...[constants.Z_FIXED, constants.Z_HUFFMAN_ONLY, constants.Z_RLE].map((strategy) => ({
        strategy,
      })),
    ];
    for (const way of ways) {
      expect(Buffer.from(bytes).equals(gunzip(gzipSync(bytes, way)))).toBe(true);
    }
  });

  it("reads bytes that stand in the middle of others", () => {
    const packed = gzipSync(copy);
    const among = new Uint8Array(packed.length + 9);
    among.set(packed, 4);
    expect(Buffer.from(copy).equals(gunzip(among.subarray(4, -5)))).toBe(true);
  });

  // The relay takes 64 KiB, of which a quarter goes for writing the bytes as letters.
  it("gets a full streak log into the room the relay gives", () => {
    expect(copy.length).toBeGreaterThan(100_000);
    expect(gzip(copy).length).toBeLessThan(40_000);
    expect(gzip(copy).length).toBeLessThan(gzipSync(copy).length * 1.3);
  });

  it("refuses what was cut short", () => {
    const whole = gzipSync(text("Barbecue & Chilli, Hex: Ruin, ".repeat(20)));
    for (let length = 0; length < whole.length; length++) {
      expect(() => gunzip(whole.subarray(0, length))).toThrow();
    }
  });

  it("never reads what was changed as something else", () => {
    const bytes = text("Barbecue & Chilli, Hex: Ruin, ".repeat(20));
    const whole = gzipSync(bytes);
    let refused = 0;
    for (let i = 0; i < whole.length; i++) {
      for (const bit of [1, 2, 4, 8, 16, 32, 64, 128]) {
        const changed = Uint8Array.from(whole);
        changed[i]! ^= bit;
        let read: Uint8Array | undefined;
        try {
          read = gunzip(changed);
        } catch {
          refused++;
        }
        if (read) expect(Buffer.from(bytes).equals(read), `byte ${i}, bit ${bit}`).toBe(true);
      }
    }
    // Only the header's date and system say nothing, and what's left of the last byte.
    expect(refused).toBeGreaterThanOrEqual((whole.length - 6) * 8 - 7);
  });
});
