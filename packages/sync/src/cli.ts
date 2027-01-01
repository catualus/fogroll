/**
 * `pnpm sync`: download game data, check it, and write generated/snapshot.json, with the game's
 * names and perk texts in other languages beside it (generated/languages/).
 *
 *   --offline   build from the raw responses cached by the last online run (no network)
 *   --force     download everything and rewrite the snapshot, even if nothing changed
 *
 * Exit codes: 0 written or already up to date, 1 blocked by errors (previous snapshot kept),
 * 2 crashed (network down, bad arguments, ...).
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { Manifest, SCHEMA_VERSION, Snapshot } from "@fogroll/schema";
import { readUpstream } from "./current.ts";
import { fetchJson } from "./fetch.ts";
import { checkIntegrity, countEntries } from "./integrity.ts";
import { readJsonIfExists, toJson, writeFileAtomic } from "./io.ts";
import { IssueLog } from "./issues.ts";
import { buildLanguages, readLanguages, type LanguageSource } from "./languages.ts";
import { buildLock, LockCounts } from "./lock.ts";
import { normalize } from "./normalize.ts";
import { loadOverrides, OVERRIDE_FILES } from "./overrides.ts";
import { buildReport } from "./report.ts";
import { DATASETS, RawData, type DatasetName } from "./upstream.ts";

const API_BASE = "https://dbd.tricky.lol/api/";
const USER_AGENT = "Fogroll-sync/0.1 (open-source DBD randomizer; daily data sync)";
const DELAY_BETWEEN_REQUESTS_MS = 500;

const ROOT = resolve(import.meta.dirname, "../../..");
const OUT_DIR = join(ROOT, "generated");
/** Committed, unlike generated/: see buildLock. */
const LOCK_FILE = join(ROOT, "data", "lock.json");
const CACHE_DIR = join(ROOT, ".cache", "raw");
const OVERRIDES_DIR = join(import.meta.dirname, "..", "overrides");

const log = (message: string) => console.log(message);

async function hashOverrides(): Promise<string> {
  const hash = createHash("sha256");
  for (const file of OVERRIDE_FILES) {
    hash.update(file).update(await readFile(join(OVERRIDES_DIR, file)));
  }
  return hash.digest("hex").slice(0, 16);
}

async function readPrevious(): Promise<{ snapshot: Snapshot | null; manifest: Manifest | null }> {
  const rawSnapshot = await readJsonIfExists(join(OUT_DIR, "snapshot.json"));
  const rawManifest = await readJsonIfExists(join(OUT_DIR, "manifest.json"));
  const snapshot = Snapshot.safeParse(rawSnapshot);
  const manifest = Manifest.safeParse(rawManifest);
  if (rawSnapshot !== null && !snapshot.success) {
    log(`Previous snapshot isn't schema v${SCHEMA_VERSION}; building without a baseline.`);
  }
  return {
    snapshot: snapshot.success ? snapshot.data : null,
    manifest: manifest.success ? manifest.data : null,
  };
}

/**
 * How many entries each collection had, for the check that none was cut short. From the lock, as
 * that is always there and was reviewed, while the last snapshot can be gone from CI's cache.
 */
async function readCounts(last: Snapshot | null): Promise<Record<string, number> | null> {
  const lock = LockCounts.safeParse(await readSaved(LOCK_FILE));
  if (lock.success) return lock.data.counts;
  return last && countEntries(last);
}

/** Asks upstream for one list, with a pause before the next. */
async function ask(list: string): Promise<unknown> {
  const data = await fetchJson(new URL(list, API_BASE).href, {
    userAgent: USER_AGENT,
    timeoutMs: 30_000,
    retries: 4,
    minRetryDelayMs: 2_000,
    log,
  });
  await sleep(DELAY_BETWEEN_REQUESTS_MS);
  return data;
}

/** One that's damaged counts as missing, and is downloaded again. */
const readSaved = (file: string) => readJsonIfExists(file).catch(() => null);

const cacheFile = (name: DatasetName) => join(CACHE_DIR, `${name}.json`);

async function download(name: DatasetName): Promise<unknown> {
  log(`Fetching ${name}...`);
  const data = await ask(name);
  await writeFileAtomic(cacheFile(name), JSON.stringify(data));
  return data;
}

const saved = (name: DatasetName) => readSaved(cacheFile(name));

const languageFile = (language: string) => join(CACHE_DIR, "languages", `${language}.json`);

const translations: LanguageSource = {
  download(language, list) {
    log(`Fetching ${list} in ${language}...`);
    return ask(`${list}?locale=${language}`);
  },
  saved: (language) => readSaved(languageFile(language)),
  save: (language, lists) => writeFileAtomic(languageFile(language), JSON.stringify(lists)),
};

async function readCached(name: DatasetName): Promise<unknown> {
  const data = await readJsonIfExists(cacheFile(name));
  if (data === null) throw new Error(`No cached ${name}.json; run once without --offline first.`);
  return data;
}

async function readOffline(): Promise<unknown> {
  const raw: Partial<Record<DatasetName, unknown>> = {};
  for (const name of DATASETS) raw[name] = await readCached(name);
  return raw;
}

async function main(): Promise<number> {
  const { values: flags } = parseArgs({
    options: {
      offline: { type: "boolean", default: false },
      force: { type: "boolean", default: false },
    },
  });

  const overrides = await loadOverrides(OVERRIDES_DIR);
  const overridesHash = await hashOverrides();
  const previous = await readPrevious();

  const raw = flags.offline
    ? await readOffline()
    : await readUpstream({ download, saved }, flags.force ? null : previous.snapshot);

  const issues = new IssueLog();
  const parsed = RawData.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues.slice(0, 50)) {
      issues.error("upstream.shape", `${issue.path.join(".")}: ${issue.message}`);
    }
    const report = [
      "# Fogroll data sync report",
      "",
      "- **Result:** blocked: the upstream data no longer has the expected shape; the previous snapshot was kept",
      "",
      "## Errors",
      "",
      ...issues.errors.map((i) => `- \`${i.code}\` ${i.message}`),
      "",
    ].join("\n");
    await writeFileAtomic(join(OUT_DIR, "report.md"), report);
    log(report);
    return 1;
  }

  const { snapshot } = normalize(parsed.data, overrides, new Date(), issues);
  checkIntegrity(snapshot, await readCounts(previous.snapshot), issues);

  const ok = issues.errors.length === 0;
  const lists = ok
    ? await readLanguages(translations, parsed.data, issues, {
        offline: flags.offline,
        refresh: flags.force,
      })
    : new Map();
  const languages = buildLanguages(lists, parsed.data, snapshot, overrides, issues);
  if (ok) {
    for (const { translation } of languages) {
      const file = join(OUT_DIR, "languages", `${translation.language}.json`);
      await writeFileAtomic(file, toJson(translation));
    }
    const manifest: Manifest = {
      schemaVersion: SCHEMA_VERSION,
      gameVersion: snapshot.gameVersion,
      generatedAt: snapshot.generatedAt,
      upstreamVersions: snapshot.upstreamVersions,
      counts: countEntries(snapshot),
      overridesHash,
      languages: Object.fromEntries(languages.map((l) => [l.translation.language, l.state])),
      sources: [{ name: "dbd.tricky.lol", url: API_BASE }],
    };
    // Written even when nothing changed, so a checkout whose lock is behind (a sync PR closed
    // unmerged, say) shows the difference.
    const lock = toJson(buildLock(snapshot, manifest));
    await writeFileAtomic(LOCK_FILE, lock);
    // The data is built each time, as the overrides or this package's code may have changed while
    // upstream didn't. If it comes out the same, the files stay, with the date they're from.
    const last =
      previous.snapshot && previous.manifest
        ? toJson(buildLock(previous.snapshot, previous.manifest))
        : null;
    if (!flags.force && lock === last) {
      // Nothing to report but what went wrong with a translation today, if anything did.
      for (const { code, message } of issues.warnings) {
        if (code.startsWith("language.")) log(`${code}: ${message}`);
      }
      log(`Up to date (game ${snapshot.gameVersion}); nothing to do. Use --force to rebuild.`);
      return 0;
    }
    // Manifest last: a reader that sees the new manifest can rely on the snapshot being there.
    await writeFileAtomic(join(OUT_DIR, "snapshot.json"), toJson(snapshot));
    await writeFileAtomic(join(OUT_DIR, "manifest.json"), toJson(manifest));
  }

  const report = buildReport({
    snapshot,
    previous: previous.snapshot,
    languages,
    issues: issues.issues,
    written: ok,
  });
  await writeFileAtomic(join(OUT_DIR, "report.md"), report);

  // Named here too: on GitHub the report is only on the run's summary page, not in its log. Each on
  // one line, as GitHub takes a line that starts with "::" for a command.
  for (const { code, message } of issues.errors.slice(0, 50)) {
    log(`${code}: ${message.replace(/\s+/g, " ")}`);
  }
  log(
    ok
      ? `Wrote snapshot for game ${snapshot.gameVersion} with ${issues.warnings.length} warning(s). See generated/report.md.`
      : `Blocked by ${issues.errors.length} error(s); previous snapshot kept. See generated/report.md.`,
  );
  return ok ? 0 : 1;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 2;
  },
);
