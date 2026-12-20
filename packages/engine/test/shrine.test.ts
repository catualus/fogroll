import type { Shrine, Snapshot } from "@fogroll/schema";
import { describe, expect, it } from "vitest";
import { openShrine, shrineEntries, shrineTimeLeft } from "../src/shrine.ts";

const shrine: Shrine = {
  perks: [
    { id: "teach", shards: 2000 },
    { id: "general", shards: 1500 },
    { id: "gone", shards: 2000 },
  ],
  start: "2026-12-15T15:00:00.000Z",
  end: "2026-12-22T14:59:59.000Z",
};

// Only the fields these read.
const snapshot = {
  characters: { clown: { id: "clown", name: "The Clown" } },
  perks: {
    teach: { id: "teach", name: "Coulrophobia", ownerId: "clown" },
    general: { id: "general", name: "Lightweight", ownerId: null },
  },
} as unknown as Snapshot;

const at = (iso: string) => Date.parse(iso);

describe("the shrine", () => {
  it("lists its perks with their owners, skipping unknown ones", () => {
    const entries = shrineEntries(snapshot, shrine);
    expect(entries.map((e) => [e.perk.name, e.owner?.name ?? null, e.shards])).toEqual([
      ["Coulrophobia", "The Clown", 2000],
      ["Lightweight", null, 1500],
    ]);
  });

  it("is open only between its start and end", () => {
    expect(openShrine(shrine, at("2026-12-18T00:00:00Z"))).toBe(shrine);
    expect(openShrine(shrine, at("2026-12-15T14:59:00Z"))).toBeNull();
    expect(openShrine(shrine, at("2026-12-22T15:00:00Z"))).toBeNull();
    expect(openShrine(null, at("2026-12-18T00:00:00Z"))).toBeNull();
  });

  it("says how long is left in words", () => {
    expect(shrineTimeLeft(shrine, at("2026-12-15T15:00:00Z"))).toBe("6 days, 23 hours");
    expect(shrineTimeLeft(shrine, at("2026-12-20T14:59:59Z"))).toBe("2 days");
    expect(shrineTimeLeft(shrine, at("2026-12-21T13:59:59Z"))).toBe("1 day, 1 hour");
    expect(shrineTimeLeft(shrine, at("2026-12-22T09:30:00Z"))).toBe("5 hours");
    expect(shrineTimeLeft(shrine, at("2026-12-22T14:30:00Z"))).toBe("under an hour");
  });
});
