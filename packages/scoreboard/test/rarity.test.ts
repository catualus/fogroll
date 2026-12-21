import { describe, expect, it } from "vitest";
import { byRarity, rarityOf, TILE_COLOURS, type Match, type Rarity } from "../src/index.ts";

const rarities = Object.keys(TILE_COLOURS) as Rarity[];

describe("rarityOf", () => {
  it("knows each rarity's own colour", () => {
    for (const rarity of rarities) {
      expect(rarityOf(TILE_COLOURS[rarity])?.rarity).toBe(rarity);
    }
  });

  it("goes by hue, so a darker or lighter tile reads the same", () => {
    // Common's brown is dark to begin with; much darker than half, it's grey and reads nothing.
    for (const rarity of rarities) {
      for (const light of [0.5, 0.75, 1.5]) {
        const c = TILE_COLOURS[rarity].map((v) => Math.min(255, Math.round(v * light)));
        expect(rarityOf(c as [number, number, number])?.rarity).toBe(rarity);
      }
    }
  });

  it("won't guess from grey", () => {
    expect(rarityOf([90, 90, 90])).toBeNull();
    expect(rarityOf([12, 14, 13])).toBeNull();
  });

  it("is sure of a rarity's own colour and less so between two", () => {
    expect(rarityOf(TILE_COLOURS.rare)!.sure).toBeGreaterThan(0.9);
    // Blue and purple sit next to each other, so halfway is a toss-up.
    const between = TILE_COLOURS.rare.map((v, i) => (v + TILE_COLOURS.veryrare[i]!) / 2);
    expect(rarityOf(between as [number, number, number])!.sure).toBeLessThan(0.5);
  });

  it("reads the game's tiles since patch 8.7.0, measured with the default icons", () => {
    expect(rarityOf([82, 46, 36])?.rarity).toBe("common");
    expect(rarityOf([43, 114, 42])?.rarity).toBe("uncommon");
    expect(rarityOf([116, 44, 138])?.rarity).toBe("veryrare");
  });

  it("takes measured colours in place of the defaults", () => {
    const measured = { ...TILE_COLOURS, rare: [30, 160, 140] as const };
    expect(rarityOf([30, 160, 140], measured)?.rarity).toBe("rare");
  });
});

describe("byRarity", () => {
  const rarity: Record<string, Rarity> = {
    faint: "uncommon",
    murky: "rare",
    other: "veryrare",
  };
  const match = (id: string, score: number, tile: Rarity): Match => ({
    id,
    score,
    tile: [...TILE_COLOURS[tile]],
  });

  it("picks the tie whose rarity the tile shows", () => {
    const found = [match("faint", 0.91, "rare"), match("murky", 0.9, "rare")];
    expect(byRarity(found, (id) => rarity[id])?.id).toBe("murky");
  });

  it("keeps a clear winner whatever the tile", () => {
    const found = [match("other", 0.9, "rare"), match("murky", 0.6, "rare")];
    expect(byRarity(found, (id) => rarity[id])?.id).toBe("other");
  });

  it("keeps the best when nothing tied is of that rarity", () => {
    const found = [match("faint", 0.9, "visceral"), match("murky", 0.89, "visceral")];
    expect(byRarity(found, (id) => rarity[id])?.id).toBe("faint");
  });

  it("has nothing to pick from nothing", () => {
    expect(byRarity([], () => undefined)).toBeUndefined();
  });
});
