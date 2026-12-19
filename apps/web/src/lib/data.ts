/**
 * Loads the game data in the browser. It's a separate, content-hashed file (not bundled into the
 * page) so it can be cached forever and the page itself stays small.
 */
import { createIndex, type EngineIndex } from "@fogroll/engine";
import type { Snapshot } from "@fogroll/schema";
import meta from "./generated/data.json";

export { meta };

/** Perk or character id → icon file in /icons/. Missing for licensed characters and gaps. */
export interface Icons {
  perks: Record<string, string>;
  characters: Record<string, string>;
}

export interface SiteData {
  index: EngineIndex;
  icons: Icons;
}

export async function loadData(fetchImpl: typeof fetch = fetch): Promise<SiteData> {
  const response = await fetchImpl(`/${meta.snapshotFile}`);
  if (!response.ok) throw new Error(`Couldn't load game data (HTTP ${response.status}).`);
  // Validated with the full schema when the site was built; not re-validated here to keep
  // the schema library out of the browser bundle.
  const { icons, ...snapshot } = (await response.json()) as Snapshot & { icons?: Icons };
  return {
    index: createIndex(snapshot),
    icons: icons ?? { perks: {}, characters: {} },
  };
}

export function iconUrl(file: string | undefined): string | null {
  return file ? `/icons/${file}` : null;
}
