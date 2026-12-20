/**
 * Loads the game data in the browser. It's a separate, content-hashed file (not bundled into the
 * page) so it can be cached forever and the page itself stays small.
 */
import { createIndex, type EngineIndex } from "@fogroll/engine";
import type { Snapshot } from "@fogroll/schema";
import meta from "./generated/data.json";

export { meta };

const ICON_KINDS = ["perks", "characters", "items", "addons", "offerings", "powers"] as const;

/** Per kind, id → icon file in /icons/. Missing for licensed characters and gaps. */
export type Icons = Record<(typeof ICON_KINDS)[number], Record<string, string>>;

export interface SiteData {
  index: EngineIndex;
  icons: Icons;
}

export async function loadData(fetchImpl: typeof fetch = fetch): Promise<SiteData> {
  const response = await fetchImpl(`/${meta.snapshotFile}`);
  if (!response.ok) throw new Error(`Couldn't load game data (HTTP ${response.status}).`);
  // Validated with the full schema when the site was built; not re-validated here to keep
  // the schema library out of the browser bundle.
  const { icons, ...snapshot } = (await response.json()) as Snapshot & { icons?: Partial<Icons> };
  return {
    index: createIndex(snapshot),
    icons: Object.fromEntries(ICON_KINDS.map((kind) => [kind, icons?.[kind] ?? {}])) as Icons,
  };
}

export function iconUrl(file: string | undefined): string | null {
  return file ? `/icons/${file}` : null;
}
