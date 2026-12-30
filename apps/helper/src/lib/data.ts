/**
 * The game data the helper rolls from: the website's own snapshot, fetched from the site and
 * kept on disk so the helper still works offline. Nothing of Behaviour's is in the installer.
 *
 * The site publishes /helper/latest.json (not cached) naming the current snapshot file, whose
 * name is its content hash; only a new name means new data.
 */
import { asOwned, createIndex, translate, type EngineIndex } from "@fogroll/engine";
import type { Shrine, Snapshot, Translation } from "@fogroll/schema";
import { loadText, saveText } from "./bridge.ts";

/** During development the helper reads a local preview of the site (pnpm --filter web preview). */
export const SITE = import.meta.env.DEV ? "http://localhost:4173" : "https://fogroll.catualus.dev";

const ICON_KINDS = ["perks", "characters", "items", "addons", "offerings", "powers"] as const;
export type Icons = Record<(typeof ICON_KINDS)[number], Record<string, string>>;

export interface DataMeta {
  snapshotFile: string;
  gameVersion: string;
  generatedAt: string;
  /** The files with the names in other languages (language.svelte.ts); missing from older sites. */
  languages?: { code: string; file: string }[];
  /** This week's Shrine of Secrets, as of the site's last build; missing from older sites. */
  shrine?: Shrine | null;
  /** Switches the maintainer flips for every helper (apps/web/helper-flags.json). */
  flags?: HelperFlags;
}

export interface HelperFlags {
  /** False while pictures of the game mustn't be taken, `note` saying why. */
  capture: boolean;
  note: string | null;
}

function isFlags(value: unknown): value is HelperFlags {
  const v = value as Partial<HelperFlags> | null;
  return typeof v?.capture === "boolean" && (v.note === null || typeof v.note === "string");
}

/** Like the snapshot's, the files' names are checked: nothing else is asked of the site. */
function isLanguages(value: unknown): value is NonNullable<DataMeta["languages"]> {
  return (
    Array.isArray(value) &&
    value.every(
      (v) =>
        typeof v?.code === "string" &&
        typeof v.file === "string" &&
        /^data\/words\.[\w-]+\.[0-9a-f]+\.json$/.test(v.file),
    )
  );
}

/** A light shape check: the site validated it when it was built. */
function isShrine(value: unknown): value is Shrine {
  const v = value as Partial<Shrine> | null;
  return (
    Array.isArray(v?.perks) &&
    v.perks.every((p) => typeof p?.id === "string" && typeof p.shards === "number") &&
    typeof v.start === "string" &&
    typeof v.end === "string"
  );
}

export interface GameData {
  meta: DataMeta;
  /** The data as it comes, in English. */
  english: Snapshot;
  /** What's rolled from and shown: the names in the player's language, the perks as they have them. */
  index: EngineIndex;
  icons: Icons;
  /** live: fetched now. cache: the site couldn't be reached, so the saved copy. */
  source: "live" | "cache";
}

interface Cache {
  meta: DataMeta;
  snapshot: string;
}

function isMeta(value: unknown): value is DataMeta {
  const v = value as Partial<DataMeta> | null;
  return (
    typeof v?.snapshotFile === "string" &&
    /^data\/snapshot\.[0-9a-f]+\.json$/.test(v.snapshotFile) &&
    typeof v.gameVersion === "string" &&
    typeof v.generatedAt === "string" &&
    (v.languages === undefined || isLanguages(v.languages)) &&
    (v.shrine === undefined || v.shrine === null || isShrine(v.shrine)) &&
    (v.flags === undefined || isFlags(v.flags))
  );
}

async function readCache(): Promise<Cache | null> {
  try {
    const cache = JSON.parse((await loadText("data-cache.json")) ?? "null") as Cache | null;
    return cache && isMeta(cache.meta) && typeof cache.snapshot === "string" ? cache : null;
  } catch {
    return null;
  }
}

function build(meta: DataMeta, text: string, source: GameData["source"]): GameData {
  // Validated when the site was built (prepare-data.ts), so not re-validated here.
  const { icons, ...snapshot } = JSON.parse(text) as Snapshot & { icons?: Partial<Icons> };
  return {
    meta,
    source,
    english: snapshot,
    index: createIndex(snapshot),
    icons: Object.fromEntries(ICON_KINDS.map((kind) => [kind, icons?.[kind] ?? {}])) as Icons,
  };
}

/**
 * The same data with the names in the language of `words` (as they come without any), and with the
 * perks of `general`, the engine's `generalOwners`, as the general ones this player has.
 */
export function named(data: GameData, words: Translation | null, general: string): GameData {
  if (!words && general === "") return data;
  const translated = words ? translate(data.english, words) : data.english;
  return { ...data, index: createIndex(asOwned(translated, general)) };
}

/**
 * Keeps a copy for starts without a connection. When it can't be saved (a full disk), the data is
 * used all the same: only the next start has to download it again.
 */
async function keep(cache: Cache) {
  await saveText("data-cache.json", JSON.stringify(cache)).catch(() => {});
}

async function fetchLive(cache: Cache | null, current: GameData | null): Promise<GameData> {
  const response = await fetch(`${SITE}/helper/latest.json`, {
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`The site answered HTTP ${response.status}.`);
  const meta: unknown = await response.json();
  if (!isMeta(meta)) throw new Error("The site's data pointer isn't in the expected format.");
  if (current?.meta.snapshotFile === meta.snapshotFile) {
    // The game data in use is current: nothing is parsed or rebuilt, only the shrine updated.
    if (JSON.stringify(current.meta) === JSON.stringify(meta) && current.source === "live") {
      return current;
    }
    if (cache && JSON.stringify(cache.meta) !== JSON.stringify(meta)) {
      await keep({ ...cache, meta });
    }
    return { ...current, meta, source: "live" };
  }
  if (cache?.meta.snapshotFile === meta.snapshotFile) {
    // Same game data; the shrine may still be new, so keep the saved copy's up to date.
    if (JSON.stringify(cache.meta) !== JSON.stringify(meta)) await keep({ ...cache, meta });
    return build(meta, cache.snapshot, "live");
  }
  const snapshot = await fetch(`${SITE}/${meta.snapshotFile}`, {
    signal: AbortSignal.timeout(60_000),
  });
  if (!snapshot.ok) throw new Error(`The site answered HTTP ${snapshot.status} for the data.`);
  const text = await snapshot.text();
  const data = build(meta, text, "live");
  await keep({ meta, snapshot: text });
  return data;
}

/** The saved copy of the game data, or null without one. */
export async function loadCachedData(): Promise<GameData | null> {
  const cache = await readCache();
  return cache ? build(cache.meta, cache.snapshot, "cache") : null;
}

/**
 * Fetches the current data, or falls back to the saved copy when offline. `current`, the data in
 * use, is handed back as it is when the site's is the same.
 */
export async function loadGameData(current: GameData | null = null): Promise<GameData> {
  const cache = await readCache();
  try {
    return await fetchLive(cache, current);
  } catch (error) {
    if (current) return current;
    if (cache) return build(cache.meta, cache.snapshot, "cache");
    throw new Error(
      `Couldn't download the game data from ${new URL(SITE).host}, and there's no saved copy yet. ` +
        `Check your connection and try again. (${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

export function iconUrl(file: string | undefined): string | null {
  return file ? `${SITE}/icons/${file}` : null;
}
