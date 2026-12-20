/**
 * data/lock.json is the one piece of the data that's committed. It holds no game data, only
 * what identifies it: versions, counts and a hash of the snapshot's content.
 *
 * The daily sync opens a PR when it changes. A deploy rebuilds the data and refuses to ship
 * unless the lock comes out the same, so what's deployed is what the PR showed. The lock leaves
 * out the generation time, so rebuilding the same data gives the same file.
 */
import { createHash } from "node:crypto";
import type { Manifest, Snapshot } from "@fogroll/schema";

export interface DataLock {
  schemaVersion: number;
  gameVersion: string;
  snapshotHash: string;
  overridesHash: string;
  counts: Manifest["counts"];
  upstreamVersions: Manifest["upstreamVersions"];
}

export function buildLock(snapshot: Snapshot, manifest: Manifest): DataLock {
  const { generatedAt: _, ...content } = snapshot;
  return {
    schemaVersion: manifest.schemaVersion,
    gameVersion: manifest.gameVersion,
    snapshotHash: createHash("sha256").update(JSON.stringify(content)).digest("hex"),
    overridesHash: manifest.overridesHash,
    counts: manifest.counts,
    upstreamVersions: manifest.upstreamVersions,
  };
}
