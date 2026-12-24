/**
 * Loads the game data in the browser. It's a separate, content-hashed file (not bundled into the
 * page) so it can be cached forever and the page itself stays small.
 */
import { createIndex, type EngineIndex } from "@fogroll/engine";
import type { Shrine, Snapshot } from "@fogroll/schema";
import meta from "./generated/data.json";

export { meta };

/** Where the data is. The layout has the browser ask for it early, and `loadData` picks that up. */
export const DATA_URL = `/${meta.snapshotFile}`;

/** This week's Shrine of Secrets as of the build (`pnpm shrine`); null when there was none. */
export const shrine: Shrine | null = (meta as { shrine?: Shrine | null }).shrine ?? null;

const ICON_KINDS = ["perks", "characters", "items", "addons", "offerings", "powers"] as const;

/** Per kind, id → icon file in /icons/. Missing for licensed characters and gaps. */
export type Icons = Record<(typeof ICON_KINDS)[number], Record<string, string>>;

export interface SiteData {
  index: EngineIndex;
  icons: Icons;
}

let loaded: Promise<SiteData> | undefined;

/**
 * The site's data, fetched once per visit: moving between the landing page and the roller
 * reuses it. A failed load isn't kept, so trying again fetches again.
 */
export function siteData(): Promise<SiteData> {
  loaded ??= loadData().catch((error: unknown) => {
    loaded = undefined;
    throw error;
  });
  return loaded;
}

export async function loadData(fetchImpl: typeof fetch = fetch): Promise<SiteData> {
  const response = await fetchImpl(DATA_URL);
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
