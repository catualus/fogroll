/**
 * Loads the game data in the browser. It's a separate, content-hashed file (not bundled into the
 * page) so it can be cached forever and the page itself stays small.
 */
import { asOwned, createIndex, generalOwners, translate, type EngineIndex } from "@fogroll/engine";
import type { Shrine, Snapshot } from "@fogroll/schema";
import meta from "./generated/data.json";
import { Language } from "./language.svelte.ts";
import { owned } from "./owned.svelte.ts";
import { siteFile } from "./site.ts";

export { meta };

/** Where the data is. The layout has the browser ask for it early, and `loadData` picks that up. */
export const DATA_URL = `/${meta.snapshotFile}`;

/** This week's Shrine of Secrets as of the build (`pnpm shrine`); null when there was none. */
export const shrine: Shrine | null = (meta as { shrine?: Shrine | null }).shrine ?? null;

/** The language of the names and perk texts, on every page. */
export const language = new Language(
  (meta as { languages?: { code: string; file: string }[] }).languages ?? [],
);

const ICON_KINDS = ["perks", "characters", "items", "addons", "offerings", "powers"] as const;

/** Per kind, id → icon file in /icons/. Missing for licensed characters and gaps. */
export type Icons = Record<(typeof ICON_KINDS)[number], Record<string, string>>;

export class SiteData {
  /** The game data as it comes, in English. Searches look there too. */
  readonly english: Snapshot;
  readonly icons: Icons;
  /** On its own, as most changes to who's owned leave it as it is. */
  readonly #general = $derived.by(() => generalOwners(this.english, owned.read()));
  /**
   * The same in the language shown, with the perks as the visitor has them in the game: another
   * language or other characters picked change the pages at once.
   */
  readonly index: EngineIndex = $derived.by(() => {
    const { words } = language;
    return createIndex(
      asOwned(words ? translate(this.english, words) : this.english, this.#general),
    );
  });

  constructor(english: Snapshot, icons: Icons) {
    this.english = english;
    this.icons = icons;
  }
}

let loading: Promise<SiteData> | undefined;
let loaded: SiteData | undefined;

/**
 * The site's data, fetched once per visit: moving between the landing page and the roller
 * reuses it. A failed load isn't kept, so trying again fetches again.
 */
export function siteData(): Promise<SiteData> {
  loading ??= loadData().then(
    (data) => (loaded = data),
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

/** The same without a wait, for a page opened once it has come. */
export const loadedData = () => loaded;

export async function loadData(): Promise<SiteData> {
  const [{ icons, ...snapshot }] = await Promise.all([
    // Validated with the full schema when the site was built; not re-validated here to keep
    // the schema library out of the browser bundle.
    siteFile<Snapshot & { icons?: Partial<Icons> }>(DATA_URL),
    // With the words of another language, if it's to start in one, so no names change once shown.
    language.ready(),
  ]);
  return new SiteData(
    snapshot,
    Object.fromEntries(ICON_KINDS.map((kind) => [kind, icons?.[kind] ?? {}])) as Icons,
  );
}

export function iconUrl(file: string | undefined): string | null {
  return file ? `/icons/${file}` : null;
}
