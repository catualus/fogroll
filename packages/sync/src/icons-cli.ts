/**
 * `pnpm icons`: find, download and convert the perk icons and character portraits for the
 * current snapshot (run `pnpm sync` first).
 *
 *   --offline   use only the pages and images cached by earlier runs (no network)
 *
 * Writes generated/icons/<hash>.webp, generated/icons/index.json (perk or character id → file)
 * and generated/icons-report.md. Licensed characters get no portrait (Behaviour's fan-content
 * guidelines exclude third-party IP), so they are skipped.
 *
 * Polite to the wiki: three article pages to learn the file names (its robots.txt disallows the
 * API), then one image at a time, only for files that are new or changed since the last run.
 *
 * Exit codes: 0 every perk and character resolved, 1 some are missing (the rest is still
 * written), 2 crashed.
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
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
  resolveIcon,
  type IconKind,
  type IconRequest,
  type IconResolution,
  type ImageOverrides,
  type WikiFile,
} from "./icons.ts";
import { readJsonIfExists, toJson, writeFileAtomic } from "./io.ts";

const WIKI = "https://deadbydaylight.wiki.gg";
const INDEX_PAGES = ["Perks", "Survivors", "Killers"];
const USER_AGENT = "Fogroll-sync/0.1 (open-source DBD randomizer; weekly data sync)";
const DELAY_BETWEEN_REQUESTS_MS = 750;
/** Output sizes: perks show at up to 64 CSS px, portraits at up to 160 (both at 2x). */
const SIZE: Record<IconKind, number> = { perks: 128, characters: 320 };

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

const ImageOverridesFile = z.looseObject({
  perks: z.record(z.string(), z.string()),
  characters: z.record(z.string(), z.string()),
});

/** File name → the version it was downloaded at. */
const OriginalsCache = z.record(z.string(), z.string());

async function indexPage(page: string, offline: boolean): Promise<string> {
  const path = join(CACHE_DIR, "pages", `${page}.html`);
  if (offline) {
    try {
      return await readFile(path, "utf8");
    } catch {
      throw new Error(`No cached ${page} page; run once without --offline first.`);
    }
  }
  log(`Reading the wiki's ${page} page...`);
  const html = await fetchText(`${WIKI}/wiki/${page}`, fetchOptions);
  await writeFileAtomic(path, html);
  return html;
}

function originalPath(name: string): string {
  return join(CACHE_DIR, "originals", name.replace(/[^A-Za-z0-9._-]/g, "_"));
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

  const requests: IconRequest[] = [
    ...Object.values(snapshot.perks).map((p) => ({
      kind: "perks" as const,
      id: p.id,
      name: p.name,
      asset: p.iconAsset,
    })),
    ...Object.values(snapshot.characters)
      .filter((c) => !c.licensed)
      .map((c) => ({
        kind: "characters" as const,
        id: c.id,
        name: c.name,
        asset: c.portraitAsset,
      })),
  ];
  const resolutions = requests.map((r) => resolveIcon(r, index, overrides));

  const cache = OriginalsCache.parse(
    (await readJsonIfExists(join(CACHE_DIR, "originals.json"))) ?? {},
  );
  const result: IconIndex = {
    version: 1,
    perks: {},
    characters: {},
    source: { name: "deadbydaylight.wiki.gg", url: `${WIKI}/` },
  };
  const failed: { resolution: IconResolution; reason: string }[] = [];
  let downloads = 0;

  await mkdir(OUT_DIR, { recursive: true });
  for (const resolution of resolutions) {
    if (resolution.status !== "resolved") continue;
    const { request, file } = resolution;
    const path = originalPath(file.name);
    // An override found on no page has no version; any cached copy will do.
    const cached = file.name in cache && (cache[file.name] === file.version || !file.version);
    let original: Uint8Array;
    try {
      if (cached) {
        original = await readFile(path);
      } else if (flags.offline) {
        throw new Error("not cached (offline)");
      } else {
        if (downloads > 0) await sleep(DELAY_BETWEEN_REQUESTS_MS);
        downloads += 1;
        const query = file.version ? `?${file.version}` : "";
        original = await fetchBytes(
          `${WIKI}/images/${encodeURIComponent(file.name)}${query}`,
          fetchOptions,
        );
        await mkdir(join(CACHE_DIR, "originals"), { recursive: true });
        await writeFile(path, original);
        cache[file.name] = file.version;
      }
    } catch (error) {
      failed.push({ resolution, reason: error instanceof Error ? error.message : String(error) });
      continue;
    }

    const size = SIZE[request.kind];
    const webp = await sharp(original)
      .resize(size, size, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, alphaQuality: 90, effort: 6 })
      .toBuffer();
    const name = `${createHash("sha256").update(webp).digest("hex").slice(0, 12)}.webp`;
    await writeFile(join(OUT_DIR, name), webp);
    result[request.kind][request.id] = name;
  }
  await writeFileAtomic(join(CACHE_DIR, "originals.json"), toJson(cache));

  // Remove converted files no longer referenced, so the site never ships stale icons.
  const used = new Set([...Object.values(result.perks), ...Object.values(result.characters)]);
  for (const entry of await readdir(OUT_DIR)) {
    if (entry.endsWith(".webp") && !used.has(entry)) await rm(join(OUT_DIR, entry));
  }
  await writeFileAtomic(join(OUT_DIR, "index.json"), toJson(result));

  const missing = resolutions.filter((r) => r.status === "missing");
  const report = buildIconReport({
    total: requests.length,
    licensedSkipped: Object.values(snapshot.characters).filter((c) => c.licensed).length,
    missing,
    failed,
    downloads,
    written: used.size,
  });
  await writeFileAtomic(REPORT, report);

  const problems = missing.length + failed.length;
  log(
    problems === 0
      ? `Icons ready: ${requests.length} resolved, ${downloads} downloaded. See generated/icons-report.md.`
      : `${problems} icon(s) missing or failed; see generated/icons-report.md.`,
  );
  return problems === 0 ? 0 : 1;
}

export function buildIconReport(input: {
  total: number;
  licensedSkipped: number;
  missing: IconResolution[];
  failed: { resolution: IconResolution; reason: string }[];
  downloads: number;
  written: number;
}): string {
  const lines = [
    "# Fogroll icon report",
    "",
    `- **Resolved:** ${input.total - input.missing.length - input.failed.length} of ${input.total} perk icons and character portraits`,
    `- **Licensed characters skipped:** ${input.licensedSkipped} (shown with a generic portrait)`,
    `- **Downloaded this run:** ${input.downloads}`,
    `- **Files written:** ${input.written}`,
    "",
  ];
  if (input.missing.length > 0) {
    lines.push(
      "## Missing",
      "",
      "No wiki file matched these. Find the file on deadbydaylight.wiki.gg and add its name to",
      "`packages/sync/overrides/images.json` under the kind and id shown.",
      "",
      "| Kind | Id | Name | Game asset |",
      "| --- | --- | --- | --- |",
      ...input.missing.map(
        ({ request: r }) =>
          `| ${r.kind} | \`${r.id}\` | ${r.name} | ${r.asset ? `\`${r.asset}\`` : "none"} |`,
      ),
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
