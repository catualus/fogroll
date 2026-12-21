/**
 * `pnpm icons`: find, download and convert the icons for the current snapshot (run `pnpm sync`
 * first): perks, character portraits, items, add-ons, offerings and killer powers.
 *
 *   --offline   use only the pages and images cached by earlier runs (no network); doubles as a
 *               dry run that lists what would be missing
 *
 * Writes generated/icons/<hash>.webp, generated/icons/index.json (id → file, per kind) and
 * generated/icons-report.md. Licensed characters' portraits are fetched too; the site build
 * decides whether to show them (SHOW_LICENSED_PORTRAITS in apps/web/scripts/prepare-data.ts).
 *
 * Polite to the wiki: a few article pages to learn the file names (its robots.txt disallows the
 * API), then a few images at a time with a pause on each connection, only for files that are new
 * or changed since the last run. Converted icons are cached too, so a run where nothing changed
 * only reads files.
 *
 * With the wiki down, or a page or image failing, the copies from earlier runs are used.
 *
 * Exit codes: 0 every perk and character resolved (other kinds may have gaps, listed in the
 * report), 1 a few perks or characters are missing (the rest is still written), 2 crashed,
 * 3 too many are missing to publish (more than MOST_MISSING of them).
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { Snapshot, type IconIndex } from "@fogroll/schema";
import sharp from "sharp";
import { z } from "zod";
import { fetchBytes, fetchText, type FetchOptions } from "./fetch.ts";
import {
  buildIndex,
  extractWikiFiles,
  ICON_KINDS,
  markAmbiguous,
  REQUIRED_KINDS,
  resolveIcon,
  type IconKind,
  type IconRequest,
  type IconResolution,
  type ImageOverrides,
  type WikiFile,
} from "./icons.ts";
import { readJsonIfExists, toJson, writeFileAtomic } from "./io.ts";
import { createLimiter, mapConcurrent } from "./pool.ts";

const WIKI = "https://deadbydaylight.wiki.gg";
const INDEX_PAGES = ["Perks", "Survivors", "Killers", "Items", "Add-ons", "Offerings", "Powers"];
const USER_AGENT =
  "Fogroll-sync/0.1 (open-source DBD randomizer; icons, fetched when game data changes)";
/** Pause on each connection between requests. */
const DELAY_BETWEEN_REQUESTS_MS = 750;
/**
 * Image downloads in flight at once. wiki.gg's robots.txt sets no crawl delay for general
 * crawlers (only 1 s for one archiver), and images come from its CDN cache; 4 connections with
 * a pause on each is about 5 requests a second, well inside that.
 */
const DOWNLOAD_CONNECTIONS = 4;
/**
 * A new chapter's few icons can be missing for days, and a site without them is still worth
 * publishing. More than this share of perks and characters means something is broken instead.
 */
const MOST_MISSING = 0.1;
/** Output sizes, at 2x the largest CSS size each is shown at. */
const SIZE: Record<IconKind, number> = {
  perks: 128,
  characters: 320,
  items: 128,
  addons: 128,
  offerings: 128,
  powers: 128,
};
const KIND_LABEL: Record<IconKind, string> = {
  perks: "Perks",
  characters: "Character portraits",
  items: "Items",
  addons: "Add-ons",
  offerings: "Offerings",
  powers: "Killer powers",
};

const ROOT = resolve(import.meta.dirname, "../../..");
const OUT_DIR = join(ROOT, "generated", "icons");
const REPORT = join(ROOT, "generated", "icons-report.md");
const CACHE_DIR = join(ROOT, ".cache", "icons");
const OVERRIDES = join(import.meta.dirname, "..", "overrides", "images.json");

const log = (message: string) => console.log(message);

const fetchOptions: FetchOptions = {
  userAgent: USER_AGENT,
  timeoutMs: 30_000,
  retries: 4,
  minRetryDelayMs: 2_000,
  log,
};

const OverrideMap = z.record(z.string(), z.string()).default({});
const ImageOverridesFile = z.looseObject({
  perks: OverrideMap,
  characters: OverrideMap,
  items: OverrideMap,
  addons: OverrideMap,
  offerings: OverrideMap,
  powers: OverrideMap,
});

/** File name → the version it was downloaded at. */
const OriginalsCache = z.record(z.string(), z.string());

async function indexPage(page: string, offline: boolean): Promise<string> {
  const path = join(CACHE_DIR, "pages", `${page}.html`);
  const cached = await readFile(path, "utf8").catch(() => null);
  if (offline) {
    if (cached !== null) return cached;
    throw new Error(`No cached ${page} page; run once without --offline first.`);
  }
  log(`Reading the wiki's ${page} page...`);
  try {
    const html = await fetchText(`${WIKI}/wiki/${page}`, fetchOptions);
    await writeFileAtomic(path, html);
    return html;
  } catch (error) {
    if (cached === null) throw error;
    log(`Couldn't read it (${String(error)}); using the copy from an earlier run.`);
    return cached;
  }
}

function originalPath(name: string): string {
  return join(CACHE_DIR, "originals", name.replace(/[^A-Za-z0-9._-]/g, "_"));
}

/** The settings below, as a name part: change it whenever they change, to redo every icon. */
const WEBP_SETTINGS = "v1-q82-a90-e6";

/**
 * The icon as WebP at `size`, from the cache when this exact image was converted at this size
 * and these settings before. Converting is the slow part of a run with every image cached.
 */
async function toWebp(
  original: Uint8Array,
  size: number,
): Promise<{ webp: Buffer; cacheName: string }> {
  const source = createHash("sha256").update(original).digest("hex").slice(0, 24);
  const cacheName = `${source}-${size}-${WEBP_SETTINGS}.webp`;
  const path = join(CACHE_DIR, "webp", cacheName);
  try {
    return { webp: await readFile(path), cacheName };
  } catch {
    const webp = await sharp(original)
      .resize(size, size, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, alphaQuality: 90, effort: 6 })
      .toBuffer();
    await writeFileAtomic(path, webp);
    return { webp, cacheName };
  }
}

async function main(): Promise<number> {
  const { values: flags } = parseArgs({
    options: { offline: { type: "boolean", default: false } },
  });

  const snapshotJson = await readJsonIfExists(join(ROOT, "generated", "snapshot.json"));
  if (snapshotJson === null)
    throw new Error("generated/snapshot.json is missing; run `pnpm sync` first.");
  const snapshot = Snapshot.parse(snapshotJson);
  const overrides: ImageOverrides = ImageOverridesFile.parse(
    JSON.parse(await readFile(OVERRIDES, "utf8")),
  );

  const files: WikiFile[] = [];
  for (const [i, page] of INDEX_PAGES.entries()) {
    if (i > 0 && !flags.offline) await sleep(DELAY_BETWEEN_REQUESTS_MS);
    files.push(...extractWikiFiles(await indexPage(page, flags.offline)));
  }
  const index = buildIndex(files);

  const requests = markAmbiguous(iconRequests(snapshot));
  const resolutions = requests.map((r) => resolveIcon(r, index, overrides));

  const cache = OriginalsCache.parse(
    (await readJsonIfExists(join(CACHE_DIR, "originals.json"))) ?? {},
  );
  const result: IconIndex = {
    version: 2,
    perks: {},
    characters: {},
    items: {},
    addons: {},
    offerings: {},
    powers: {},
    source: { name: "deadbydaylight.wiki.gg", url: `${WIKI}/` },
  };
  const failed: { resolution: IconResolution; reason: string }[] = [];
  let downloads = 0;

  // An override found on no page has no version; any cached copy will do.
  const isCached = (file: WikiFile) =>
    file.name in cache && (cache[file.name] === file.version || !file.version);
  const toConvert = resolutions.filter(
    (r): r is Extract<IconResolution, { status: "resolved" }> => r.status === "resolved",
  );
  const toDownload = flags.offline
    ? 0
    : new Set(toConvert.filter((r) => !isCached(r.file)).map((r) => r.file.name)).size;
  if (toDownload > 0) {
    const perImageMs = DELAY_BETWEEN_REQUESTS_MS + 250;
    const minutes = Math.ceil((toDownload * perImageMs) / DOWNLOAD_CONNECTIONS / 60_000);
    log(
      `Downloading ${toDownload} new or changed images, ${DOWNLOAD_CONNECTIONS} at a time ` +
        `(about ${minutes} min)...`,
    );
  }

  // A few requests at a time, each connection pausing between images. Several entities can share
  // one image, so each file is fetched once and the others wait for it.
  const limit = createLimiter(DOWNLOAD_CONNECTIONS, DELAY_BETWEEN_REQUESTS_MS);
  const fetching = new Map<string, Promise<Uint8Array>>();
  const original = (file: WikiFile): Promise<Uint8Array> => {
    if (isCached(file)) return readFile(originalPath(file.name));
    if (flags.offline) return Promise.reject(new Error("not cached (offline)"));
    let pending = fetching.get(file.name);
    if (!pending) {
      pending = limit(async () => {
        const query = file.version ? `?${file.version}` : "";
        let bytes: Uint8Array;
        try {
          bytes = await fetchBytes(
            `${WIKI}/images/${encodeURIComponent(file.name)}${query}`,
            fetchOptions,
          );
        } catch (error) {
          // The version before this one, if there is one; the next run tries again.
          if (!(file.name in cache)) throw error;
          log(`  ${file.name}: ${String(error)}; using its older version`);
          return readFile(originalPath(file.name));
        }
        await writeFile(originalPath(file.name), bytes);
        cache[file.name] = file.version;
        downloads += 1;
        if (downloads % 100 === 0) log(`  ${downloads} of ${toDownload} downloaded`);
        return bytes;
      });
      fetching.set(file.name, pending);
    }
    return pending;
  };

  await mkdir(OUT_DIR, { recursive: true });
  await mkdir(join(CACHE_DIR, "originals"), { recursive: true });
  await mkdir(join(CACHE_DIR, "webp"), { recursive: true });
  const webpCacheUsed = new Set<string>();
  // One image per core beats libvips splitting each small icon across threads.
  sharp.concurrency(1);
  const outcomes = await mapConcurrent(toConvert, availableParallelism(), async (resolution) => {
    const { request } = resolution;
    try {
      const bytes = await original(resolution.file);
      const { webp, cacheName } = await toWebp(bytes, SIZE[request.kind]);
      webpCacheUsed.add(cacheName);
      const name = `${createHash("sha256").update(webp).digest("hex").slice(0, 12)}.webp`;
      await writeFile(join(OUT_DIR, name), webp);
      return { resolution, name };
    } catch (error) {
      return { resolution, reason: error instanceof Error ? error.message : String(error) };
    }
  });
  // In request order, so index.json is byte-identical from run to run.
  for (const { resolution, name, reason } of outcomes) {
    if (name !== undefined) result[resolution.request.kind][resolution.request.id] = name;
    else failed.push({ resolution, reason: reason ?? "unknown error" });
  }
  // Sorted, so its hash (the CI cache key) only changes when the set of images does.
  const sortedCache = Object.fromEntries(
    Object.entries(cache).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  await writeFileAtomic(join(CACHE_DIR, "originals.json"), toJson(sortedCache));
  // Drop converted copies nothing used this run (any of them can be rebuilt from its original),
  // so the cache doesn't grow with every change.
  for (const entry of await readdir(join(CACHE_DIR, "webp"))) {
    if (!webpCacheUsed.has(entry)) await rm(join(CACHE_DIR, "webp", entry));
  }

  // Remove converted files no longer referenced, so the site never ships stale icons.
  const used = new Set(ICON_KINDS.flatMap((kind) => Object.values(result[kind])));
  for (const entry of await readdir(OUT_DIR)) {
    if (entry.endsWith(".webp") && !used.has(entry)) await rm(join(OUT_DIR, entry));
  }
  await writeFileAtomic(join(OUT_DIR, "index.json"), toJson(result));

  const missing = resolutions.filter((r) => r.status === "missing");
  const report = buildIconReport({
    requests,
    missing,
    failed,
    downloads,
    written: used.size,
  });
  await writeFileAtomic(REPORT, report);

  const gaps = [...missing.map((m) => m.request), ...failed.map((f) => f.resolution.request)];
  const required = gaps.filter((r) => REQUIRED_KINDS.has(r.kind)).length;
  const resolved = requests.length - gaps.length;
  log(
    `Icons: ${resolved} of ${requests.length} resolved, ${downloads} downloaded` +
      (gaps.length === 0 ? "." : `; ${gaps.length} missing or failed (${required} required).`) +
      " See generated/icons-report.md.",
  );
  if (required === 0) return 0;
  return required > requests.filter((r) => REQUIRED_KINDS.has(r.kind)).length * MOST_MISSING
    ? 3
    : 1;
}

/**
 * Everything that should have an icon, licensed characters included. Whether the site shows
 * their portraits is decided when it's built (SHOW_LICENSED_PORTRAITS in
 * apps/web/scripts/prepare-data.ts).
 */
export function iconRequests(snapshot: Snapshot): IconRequest[] {
  const entry = (kind: IconKind, id: string, name: string, asset: string | null) => ({
    kind,
    id,
    name,
    asset,
  });
  return [
    ...Object.values(snapshot.perks).map((p) => entry("perks", p.id, p.name, p.iconAsset)),
    ...Object.values(snapshot.characters).map((c) =>
      entry("characters", c.id, c.name, c.portraitAsset),
    ),
    ...Object.values(snapshot.items).map((i) => entry("items", i.id, i.name, i.iconAsset)),
    ...Object.values(snapshot.addons).map((a) => ({
      ...entry("addons", a.id, a.name, a.iconAsset),
      qualifier: a.kind === "power" ? snapshot.powers[a.parentIds[0] ?? ""]?.name : null,
    })),
    ...Object.values(snapshot.offerings).map((o) => entry("offerings", o.id, o.name, o.iconAsset)),
    ...Object.values(snapshot.powers).map((p) => entry("powers", p.id, p.name, p.iconAsset)),
  ];
}

export function buildIconReport(input: {
  requests: readonly IconRequest[];
  missing: IconResolution[];
  failed: { resolution: IconResolution; reason: string }[];
  downloads: number;
  written: number;
}): string {
  const gaps = new Set([
    ...input.missing.map((m) => m.request),
    ...input.failed.map((f) => f.resolution.request),
  ]);
  const rows = ICON_KINDS.map((kind) => {
    const total = input.requests.filter((r) => r.kind === kind).length;
    const open = [...gaps].filter((r) => r.kind === kind).length;
    const note = open > 0 && REQUIRED_KINDS.has(kind) ? " (required: fix before release)" : "";
    return `| ${KIND_LABEL[kind]} | ${total - open} of ${total}${note} |`;
  });
  const lines = [
    "# Fogroll icon report",
    "",
    "| Kind | Resolved |",
    "| --- | --- |",
    ...rows,
    "",
    `- **Downloaded this run:** ${input.downloads}`,
    `- **Files written:** ${input.written}`,
    "",
  ];
  if (input.missing.length > 0) {
    const missing = input.missing.toSorted(
      (a, b) =>
        Number(REQUIRED_KINDS.has(b.request.kind)) - Number(REQUIRED_KINDS.has(a.request.kind)),
    );
    lines.push(
      "## Missing",
      "",
      "No wiki file matched these (perks and characters first); the site shows them without an",
      "icon. Find the file on deadbydaylight.wiki.gg and add its",
      "name to `packages/sync/overrides/images.json` under the kind and id shown.",
      "",
      "| Kind | Id | Name | Game asset |",
      "| --- | --- | --- | --- |",
      ...missing.map(({ request: r }) => {
        const name = r.qualifier ? `${r.name} (${r.qualifier})` : r.name;
        return `| ${r.kind} | \`${r.id}\` | ${name} | ${r.asset ? `\`${r.asset}\`` : "none"} |`;
      }),
      "",
    );
  }
  if (input.failed.length > 0) {
    lines.push(
      "## Failed to download",
      "",
      ...input.failed.map(({ resolution: { request: r }, reason }) => {
        return `- ${r.kind} \`${r.id}\` (${r.name}): ${reason}`;
      }),
      "",
    );
  }
  return lines.join("\n");
}

if (import.meta.main) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 2;
    },
  );
}
