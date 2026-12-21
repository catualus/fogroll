import { describe, expect, it } from "vitest";
import { filled, identify, template, type Match } from "../src/index.ts";
import { drawIcon, iconBox, NO_ICON, scene } from "./draw.ts";

const match = (id: string, score: number): Match => ({ id, score, tile: [0, 0, 0] });

describe("filled", () => {
  it("takes a strong match well ahead of the next", () => {
    expect(filled([match("a", 0.72), match("b", 0.45)])).toBe(true);
  });

  it("refuses a weak best, however far ahead", () => {
    expect(filled([match("a", 0.46), match("b", 0.1)])).toBe(false);
  });

  it("refuses a strong best with a close second", () => {
    // The cutscene on the HUD: no perk there, and one candidate still scored 0.71.
    expect(filled([match("a", 0.71), match("b", 0.6)])).toBe(false);
  });

  it("measures the lead past icons drawn the same", () => {
    const drawing: Record<string, string> = { faint: "reagent", murky: "reagent", other: "x" };
    const found = [match("faint", 0.8), match("murky", 0.8), match("other", 0.5)];
    expect(filled(found)).toBe(false);
    expect(filled(found, { drawingOf: (id) => drawing[id] })).toBe(true);
  });

  it("goes by the score alone with nothing to compare", () => {
    expect(filled([match("a", 0.7)])).toBe(true);
    expect(filled([match("a", 0.5)])).toBe(false);
    expect(filled([])).toBe(false);
  });

  it("takes other thresholds", () => {
    const found = [match("a", 0.5), match("b", 0.4)];
    expect(filled(found, { score: 0.45, lead: 0.05 })).toBe(true);
  });
});

describe("filled, on drawn slots", () => {
  const icons = Array.from({ length: 30 }, (_, i) => drawIcon(i + 1));
  const bank = icons.map((icon, i) => template(`icon ${i}`, icon));
  const tiles: [number, number, number][] = [
    [138, 90, 46],
    [47, 138, 60],
    [46, 64, 80],
  ];

  it("says an icon is there", () => {
    icons.slice(0, 10).forEach((icon, i) => {
      const found = identify(scene(icon, tiles[i % tiles.length]!, 40), iconBox(40), bank);
      expect(filled(found)).toBe(true);
    });
  });

  it("says an empty slot is empty, whatever its tile", () => {
    for (const tile of tiles) {
      const found = identify(scene(NO_ICON, tile, 40), iconBox(40), bank);
      expect(filled(found)).toBe(false);
    }
  });
});
