/**
 * `pnpm icons`: find, download and convert the icons for the current snapshot (run `pnpm sync`
 * first): perks, character portraits, items, add-ons, offerings and killer powers.
 *
 *   --offline   use only the pages and images cached by earlier runs (no network); doubles as a
 *               dry run that lists what would be missing
 *
 * Writes generated/icons/<hash>.webp, generated/icons/index.json (id → file, per kind) and
 * generated/icons-report.md. A portrait gets a larger file too, <hash>-large.webp. Licensed
 * characters' portraits are fetched as well; the site build decides whether to show them
 * (SHOW_LICENSED_PORTRAITS in apps/web/scripts/prepare-data.ts).
 *
 * Polite to the wiki: its article pages that list icons, to learn the file names (its robots.txt
 * disallows the API), then a few images at a time with a pause on each connection, only for files
 * that are new or changed since the last run. Converted icons are cached too, so a run where
 * nothing changed only reads files.
 *
 * With the wiki down, or a page or image failing, the copies from earlier runs are used. So are
 * those of icons that its pages don't mention any more.
 *
 * Exit codes: 0 every icon found; 1 some are missing, or there only from earlier runs: fit to
 * publish, but worth a look at the report; 2 crashed; 3 too many of a kind are missing to publish
 * (see MOST_MISSING).
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { Snapshot, type IconIndex } from "@fogroll/schema";
import { LARGE_PORTRAIT_SIZE, largePortrait, PORTRAIT_SIZE } from "@fogroll/schema/portraits";
import sharp, { type Sharp } from "sharp";
import { z } from "zod";
import { fetchBytes, fetchText, type FetchOptions } from "./fetch.ts";
import {
  buildIndex,
  extractWikiFiles,
  ICON_KINDS,
  markAmbiguous,
  partPages,
  REQUIRED_KINDS,
  resolveIcon,
  type IconKind,
  type IconRequest,
  type IconResolution,
  type ImageOverrides,
  type WikiFile,
} from "./icons.ts";
import { readJsonIfExists, toJson, writeFileAtomic } from "./io.ts";
import { createPageReader } from "./pages.ts";
import { createLimiter, mapConcurrent } from "./pool.ts";
import { softenCuts, SOFTENING } from "./portraits.ts";

const WIKI = "https://deadbydaylight.wiki.gg";
/** The articles that list each kind's icons. */
const LIST_PAGES: Record<IconKind, readonly string[]> = {
  perks: ["Perks"],
  characters: ["Survivors", "Killers"],
  items: ["Items"],
  addons: ["Add-ons"],
  offerings: ["Offerings"],
  powers: ["Powers"],
};
/**
 * At most this many of the articles that list pages were split into. The add-ons are on about 50,
 * one for each killer and each kind of item.
 */
const MOST_PARTS = 120;
const USER_AGENT =
  "Fogroll-sync/0.1 (open-source DBD randomizer; icons, fetched when game data changes)";
/** Pause on each connection between requests. */
const DELAY_BETWEEN_REQUESTS_MS = 750;
/**
 * Downloads in flight at once. wiki.gg's robots.txt sets no crawl delay for general crawlers
 * (only 1 s for one archiver), and images come from its CDN cache; 4 connections with a pause on
 * each is about 5 requests a second, well inside that.
 */
const DOWNLOAD_CONNECTIONS = 4;
/**
 * A new chapter's icons can be missing for days, and a site without them is still worth
 * publishing. More than this share of a kind, and more than a few, means something is broken
 * instead: on 23 December 2026 the wiki moved the add-ons to pages of their own, and the site
 * went live without 928 of their 963 icons.
 */
const MOST_MISSING = 0.1;
const A_FEW = 10;
/**
 * Output sizes, at 2x the largest CSS size each is shown at. Portraits are shown small in most
 * places and very large in a few, so they get two.
 */
const SIZES: Record<IconKind, readonly [number, ...number[]]> = {
  perks: [128],
  characters: [PORTRAIT_SIZE, LARGE_PORTRAIT_SIZE],
  items: [128],
  addons: [128],
  offerings: [128],
  powers: [128],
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

function originalPath(name: string): string {
  return join(CACHE_DIR, "originals", name.replace(/[^A-Za-z0-9._-]/g, "_"));
}

/** The settings below, as a name part: change it whenever they change, to redo every icon. */
const WEBP_SETTINGS = "v1-q82-a90-e6";

/** The icon as WebP, in a size of its kind's. A portrait's straight cuts are softened. */
export async function convert(
  original: Uint8Array,
  kind: IconKind,
  size = SIZES[kind][0],
): Promise<Buffer> {
  const image = kind === "characters" ? await softened(original) : sharp(original);
  return image
    .resize(size, size, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82, alphaQuality: 90, effort: 6 })
    .toBuffer();
}

async function softened(portrait: Uint8Array): Promise<Sharp> {
  const { data, info } = await sharp(portrait)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  softenCuts({ data, width, height });
  return sharp(data, { raw: { width, height, channels } });
}

/**
 * The icon converted, from the cache when this exact image was converted this way before.
 * Converting is the slow part of a run with every image cached.
 */
async function toWebp(
  original: Uint8Array,
  kind: IconKind,
  size: number,
): Promise<{ webp: Buffer; cacheName: string }> {
  const source = createHash("sha256").update(original).digest("hex").slice(0, 24);
  const recipe = kind === "characters" ? `${WEBP_SETTINGS}-${SOFTENING}` : WEBP_SETTINGS;
  const cacheName = `${source}-${size}-${recipe}.webp`;
  const path = join(CACHE_DIR, "webp", cacheName);
  try {
    return { webp: await readFile(path), cacheName };
  } catch {
    const webp = await convert(original, kind, size);
    await writeFileAtomic(path, webp);
    return { webp, cacheName };
  }
}

/**
 * An icon's file name, which comes from what's in it, so browsers can keep it forever. A portrait's
 * larger file is named after the smaller one, so the name comes from both: with either of them
 * changed, both are new.
 */
export function iconName(...files: readonly Uint8Array[]): string {
  const hash = createHash("sha256");
  for (const file of files) hash.update(file);
  return `${hash.digest("hex").slice(0, 12)}.webp`;
}

async function main(): Promise<number> {
  const { values: flags } = parseArgs({
    options: { offline: { type: "boolean", default: false } },
  });
  // Should this run crash, the last one's report mustn't pass for its own.
  await rm(REPORT, { force: true });

  const snapshotJson = await readJsonIfExists(join(ROOT, "generated", "snapshot.json"));
  if (snapshotJson === null)
    throw new Error("generated/snapshot.json is missing; run `pnpm sync` first.");
  const snapshot = Snapshot.parse(snapshotJson);
  const overrides: ImageOverrides = ImageOverridesFile.parse(
    JSON.parse(await readFile(OVERRIDES, "utf8")),
  );

  const cache = OriginalsCache.parse(
    (await readJsonIfExists(join(CACHE_DIR, "originals.json"))) ?? {},
  );
  const requests = markAmbiguous(iconRequests(snapshot));
  const resolveAll = (files: readonly WikiFile[]) => {
    const index = buildIndex(files);
    return requests.map((r) => resolveIcon(r, index, overrides));
  };
  // A few requests at a time, each connection pausing between them.
  const limit = createLimiter(DOWNLOAD_CONNECTIONS, DELAY_BETWEEN_REQUESTS_MS);

  const read = createPageReader({
    folder: join(CACHE_DIR, "pages"),
    online: !flags.offline,
    fetchPage: (page) => fetchText(`${WIKI}/wiki/${page}`, fetchOptions),
    log,
  });
  const lists = new Map<string, string>();
  for (const page of ICON_KINDS.flatMap((kind) => LIST_PAGES[kind])) {
    if (!flags.offline) {
      if (lists.size > 0) await sleep(DELAY_BETWEEN_REQUESTS_MS);
      log(`Reading the wiki's ${page} page...`);
    }
    const html = await read(page);
    if (html === null) {
      throw new Error(
        `There's no copy of the wiki's ${page} page` +
          (flags.offline ? "; run once without --offline first." : " to use instead."),
      );
    }
    lists.set(page, html);
  }
  const files = [...lists.values()].flatMap(extractWikiFiles);
  let resolutions = resolveAll(files);

  // A list that was split up links to the pages with the rest.
  const lacking = new Set(
    resolutions.filter((r) => r.status === "missing").map((r) => r.request.kind),
  );
  const parts = new Set(
    [...lacking]
      .flatMap((kind) => LIST_PAGES[kind])
      .flatMap((page) => partPages(lists.get(page) ?? "", page)),
  );
  if (parts.size > 0) {
    const pages = [...parts].slice(0, MOST_PARTS);
    const kinds = [...lacking].map((kind) => KIND_LABEL[kind]).join(", ");
    const which = parts.size > pages.length ? `${pages.length} of the ${parts.size}` : parts.size;
    log(`Not all there yet (${kinds}); reading ${which} pages those link to...`);
    const found = await Promise.all(
      pages.map((page) => (flags.offline ? read(page) : limit(() => read(page)))),
    );
    files.push(...found.flatMap((html) => (html === null ? [] : extractWikiFiles(html))));
    resolutions = resolveAll(files);
  }

  // And the wiki may have moved some to where this doesn't look yet: earlier runs have copies.
  const earlier = resolveAll(Object.entries(cache).map(([name, version]) => ({ name, version })));
  const kept: IconRequest[] = [];
  resolutions = resolutions.map((r, i) => {
    const before = earlier[i];
    if (r.status !== "missing" || before?.status !== "resolved") return r;
    kept.push(r.request);
    return before;
  });

  const result: IconIndex = {
    version: 3,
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

  // Several entities can share one image, so each file is fetched once and the others wait for it.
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
    const { kind } = resolution.request;
    try {
      const bytes = await original(resolution.file);
      const files = await Promise.all(SIZES[kind].map((size) => toWebp(bytes, kind, size)));
      for (const { cacheName } of files) webpCacheUsed.add(cacheName);
      const name = iconName(...files.map(({ webp }) => webp));
      const names = [name, largePortrait(name)];
      for (const [i, { webp }] of files.entries()) await writeFile(join(OUT_DIR, names[i]!), webp);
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
  for (const portrait of Object.values(result.characters)) used.add(largePortrait(portrait));
  for (const entry of await readdir(OUT_DIR)) {
    if (entry.endsWith(".webp") && !used.has(entry)) await rm(join(OUT_DIR, entry));
  }
  await writeFileAtomic(join(OUT_DIR, "index.json"), toJson(result));

  const missing = resolutions.filter((r) => r.status === "missing");
  const report = buildIconReport({
    requests,
    missing,
    failed,
    kept,
    downloads,
    written: used.size,
  });
  await writeFileAtomic(REPORT, report);

  const gaps = [...missing.map((m) => m.request), ...failed.map((f) => f.resolution.request)];
  log(
    `Icons: ${requests.length - gaps.length} of ${requests.length} resolved, ` +
      `${downloads} downloaded` +
      (gaps.length > 0 ? `; missing or failed: ${countByKind(gaps)}` : "") +
      (kept.length > 0 ? `; only from earlier runs: ${countByKind(kept)}` : "") +
      ". See generated/icons-report.md.",
  );
  return exitCode(requests, gaps, kept);
}

/** "Perks 2, Add-ons 928" */
function countByKind(requests: readonly IconRequest[]): string {
  return ICON_KINDS.map((kind) => [kind, requests.filter((r) => r.kind === kind).length] as const)
    .filter(([, count]) => count > 0)
    .map(([kind, count]) => `${KIND_LABEL[kind]} ${count}`)
    .join(", ");
}

/** What a run that got this far comes to; see the top of this file. */
export function exitCode(
  requests: readonly IconRequest[],
  gaps: readonly IconRequest[],
  kept: readonly IconRequest[],
): 0 | 1 | 3 {
  const count = (list: readonly IconRequest[], kind: IconKind) =>
    list.filter((r) => r.kind === kind).length;
  const tooMany = ICON_KINDS.some(
    (kind) => count(gaps, kind) > Math.max(count(requests, kind) * MOST_MISSING, A_FEW),
  );
  if (tooMany) return 3;
  return gaps.length + kept.length > 0 ? 1 : 0;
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
  /** Those the wiki's pages don't mention any more. */
  kept: readonly IconRequest[];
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
  if (input.kept.length > 0) {
    lines.push(
      "## Only from earlier runs",
      "",
      "The wiki's pages don't mention these any more, so new ones like them would be missing. If",
      "it's many, look for where the wiki lists them now, and add that page to `LIST_PAGES` in",
      "`packages/sync/src/icons-cli.ts`.",
      "",
      `${countByKind(input.kept)}`,
      "",
    );
  }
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
