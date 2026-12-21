import { SCHEMA_VERSION, type Manifest } from "@fogroll/schema";
import { describe, expect, it } from "vitest";
import { isCurrent } from "../src/current.ts";
import { normalize } from "../src/normalize.ts";
import { FIXED_NOW, makeOverrides, makeRaw } from "./fixture.ts";

const OVERRIDES = "0123456789abcdef";

function last(raw = makeRaw()) {
  const { snapshot } = normalize(raw, makeOverrides(), FIXED_NOW);
  const manifest: Manifest = {
    schemaVersion: SCHEMA_VERSION,
    gameVersion: snapshot.gameVersion,
    generatedAt: snapshot.generatedAt,
    upstreamVersions: snapshot.upstreamVersions,
    counts: {},
    overridesHash: OVERRIDES,
    sources: [],
  };
  return { snapshot, manifest };
}

describe("isCurrent", () => {
  it("holds while nothing changed, whatever order upstream lists things in", () => {
    const raw = makeRaw();
    raw.killswitch = [
      { item: "Perk_B", type: "perk" },
      { item: "Perk_A", type: "perk" },
    ];
    const previous = last(raw);
    expect(isCurrent(raw, previous, OVERRIDES)).toBe(true);
    raw.killswitch.reverse();
    expect(isCurrent(raw, previous, OVERRIDES)).toBe(true);
  });

  it("ends when something is disabled or enabled again, with every version the same", () => {
    const raw = makeRaw();
    raw.killswitch = [{ item: "Perk_A", type: "perk" }];
    const previous = last(raw);
    expect(isCurrent({ ...raw, killswitch: [] }, previous, OVERRIDES)).toBe(false);
    const more = [...raw.killswitch, { item: "Perk_B", type: "perk" }];
    expect(isCurrent({ ...raw, killswitch: more }, previous, OVERRIDES)).toBe(false);
  });

  it("ends with a new version or changed overrides", () => {
    const raw = makeRaw();
    const previous = last(raw);
    expect(isCurrent(raw, previous, "changed")).toBe(false);
    raw.versions["perks"]!.version = "99.0.0";
    expect(isCurrent(raw, previous, OVERRIDES)).toBe(false);
  });
});
