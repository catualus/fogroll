import { describe, expect, it } from "vitest";
import { parseShrine } from "../src/shrine.ts";

const known = new Set(["Coulrophobia", "K42P02", "S30P02", "S33P02"]);
const raw = {
  id: 623,
  perks: [
    { id: "Coulrophobia", bloodpoints: 100000, shards: 2000 },
    { id: "K42P02", bloodpoints: 100000, shards: 2000 },
    { id: "S30P02", bloodpoints: 100000, shards: 2000 },
    { id: "S33P02", bloodpoints: 100000, shards: 2000 },
  ],
  start: 1797346800,
  end: 1797951599,
};

describe("parseShrine", () => {
  it("keeps the perks and prices, with ISO times", () => {
    const { shrine, warnings } = parseShrine(raw, known);
    expect(warnings).toEqual([]);
    expect(shrine).toEqual({
      perks: raw.perks.map(({ id, shards }) => ({ id, shards })),
      start: "2026-12-15T15:00:00.000Z",
      end: "2026-12-22T14:59:59.000Z",
    });
  });

  it("leaves out perks the game data doesn't know, and warns", () => {
    const { shrine, warnings } = parseShrine(raw, new Set(["K42P02"]));
    expect(shrine?.perks.map((p) => p.id)).toEqual(["K42P02"]);
    expect(warnings).toHaveLength(3);
    expect(parseShrine(raw, new Set()).shrine).toBeNull();
  });

  it("refuses answers in another shape or with impossible times", () => {
    expect(parseShrine(null, known).shrine).toBeNull();
    expect(parseShrine({ ...raw, start: "soon" }, known).shrine).toBeNull();
    expect(parseShrine({ ...raw, end: raw.start }, known).shrine).toBeNull();
  });
});
