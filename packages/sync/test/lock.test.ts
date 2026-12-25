import { COLLECTIONS, SCHEMA_VERSION, type Manifest, type Snapshot } from "@fogroll/schema";
import { describe, expect, it } from "vitest";
import { buildLock } from "../src/lock.ts";
import { normalize } from "../src/normalize.ts";
import { FIXED_NOW, makeOverrides, makeRaw } from "./fixture.ts";

const snapshotOf = (raw = makeRaw(), now = FIXED_NOW) =>
  normalize(raw, makeOverrides(), now).snapshot;

const manifestOf = (snapshot: Snapshot): Manifest => ({
  schemaVersion: SCHEMA_VERSION,
  gameVersion: snapshot.gameVersion,
  generatedAt: snapshot.generatedAt,
  upstreamVersions: snapshot.upstreamVersions,
  counts: Object.fromEntries(COLLECTIONS.map((name) => [name, Object.keys(snapshot[name]).length])),
  overridesHash: "0123456789abcdef",
  languages: { de: "current" },
  sources: [],
});

const lockOf = (snapshot: Snapshot) => buildLock(snapshot, manifestOf(snapshot));

describe("buildLock", () => {
  it("is the same when the same data is rebuilt later", () => {
    const first = snapshotOf();
    const later = snapshotOf(makeRaw(), new Date(FIXED_NOW.getTime() + 86_400_000));
    expect(later.generatedAt).not.toBe(first.generatedAt);
    expect(lockOf(later)).toEqual(lockOf(first));
  });

  it("changes when the data does", () => {
    const raw = makeRaw();
    raw.items["Item_Toolbox"]!.rarity = "rare";
    expect(lockOf(snapshotOf(raw)).snapshotHash).not.toBe(lockOf(snapshotOf()).snapshotHash);
  });

  it("holds identifiers and counts, not game data", () => {
    const lock = lockOf(snapshotOf());
    expect(Object.keys(lock).sort()).toEqual([
      "counts",
      "gameVersion",
      "languages",
      "overridesHash",
      "schemaVersion",
      "snapshotHash",
      "upstreamVersions",
    ]);
    expect(lock.snapshotHash).toMatch(/^[0-9a-f]{64}$/);
  });
});
