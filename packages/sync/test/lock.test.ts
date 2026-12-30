import { COLLECTIONS, SCHEMA_VERSION, type Manifest, type Snapshot } from "@fogroll/schema";
import { describe, expect, it } from "vitest";
import { buildLock, LockCounts } from "../src/lock.ts";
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

  it("is the same when only lists the snapshot doesn't use changed", () => {
    const raw = makeRaw();
    raw.versions["archives"] = { version: "11.1.0", lastupdate: 99 };
    raw.versions["cosmetics"] = { version: "11.1.0", lastupdate: 99 };
    expect(lockOf(snapshotOf(raw))).toEqual(lockOf(snapshotOf()));
  });

  it("can be read for its counts, which a damaged one doesn't give", () => {
    const lock = lockOf(snapshotOf());
    expect(LockCounts.parse(JSON.parse(JSON.stringify(lock))).counts).toEqual(lock.counts);
    expect(LockCounts.safeParse(null).success).toBe(false);
    expect(LockCounts.safeParse({ counts: { perks: "many" } }).success).toBe(false);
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
