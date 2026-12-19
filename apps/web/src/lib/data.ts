/**
 * Loads the snapshot in the browser. It's a separate, content-hashed file (not bundled into the
 * page) so it can be cached forever and the page itself stays small.
 */
import { createIndex, type EngineIndex } from "@fogroll/engine";
import type { Snapshot } from "@fogroll/schema";
import meta from "./generated/data.json";

export { meta };

export async function loadIndex(fetchImpl: typeof fetch = fetch): Promise<EngineIndex> {
  const response = await fetchImpl(`/${meta.snapshotFile}`);
  if (!response.ok) throw new Error(`Couldn't load game data (HTTP ${response.status}).`);
  // Validated with the full schema when the site was built; not re-validated here to keep
  // the schema library out of the browser bundle.
  const snapshot = (await response.json()) as Snapshot;
  return createIndex(snapshot);
}
