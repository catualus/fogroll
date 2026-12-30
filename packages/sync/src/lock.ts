/**
 * data/lock.json is the one piece of the data that's committed. It holds no game data, only
 * what identifies it: versions, counts and a hash of the snapshot's content.
 *
 * The daily sync opens a PR when it changes. A deploy rebuilds the data and refuses to ship
 * unless the lock comes out the same, so what's deployed is what the PR showed. The lock leaves
 * out the generation time, so rebuilding the same data gives the same file.
 *
 * Of the translations it only says which there are, and whether they're up to date: one that
 * catches up gets a PR, but a letter changed upstream in one of nine languages stops no deploy.
 */
import { createHash } from "node:crypto";
import type { Manifest, Snapshot } from "@fogroll/schema";
import { z } from "zod";

/** What a sync needs of the lock that's there: how many entries each collection had. */
export const LockCounts = z.looseObject({
  counts: z.record(z.string(), z.number().int().nonnegative()),
});

export interface DataLock {
  schemaVersion: number;
  gameVersion: string;
  snapshotHash: string;
  overridesHash: string;
  counts: Manifest["counts"];
  languages: Manifest["languages"];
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
    languages: manifest.languages,
    upstreamVersions: manifest.upstreamVersions,
  };
}
