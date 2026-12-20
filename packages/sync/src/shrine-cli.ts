/**
 * `pnpm shrine`: download this week's Shrine of Secrets into generated/shrine.json, for the site
 * and the helper (apps/web/scripts/prepare-data.ts). Run after `pnpm sync`, whose snapshot names
 * the perks.
 *
 * The shrine is a nice extra, so this never fails a build: on any problem it warns, removes a
 * shrine.json that has already closed, and exits 0. A shrine that hasn't closed yet is kept.
 */
import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Shrine, Snapshot } from "@fogroll/schema";
import { fetchJson } from "./fetch.ts";
import { readJsonIfExists, toJson, writeFileAtomic } from "./io.ts";
import { parseShrine } from "./shrine.ts";

const URL = "https://dbd.tricky.lol/api/shrine";
const USER_AGENT = "Fogroll-sync/0.1 (open-source DBD randomizer; weekly shrine)";

const ROOT = resolve(import.meta.dirname, "../../..");
const OUT = join(ROOT, "generated", "shrine.json");

/** In GitHub Actions, shows on the run's summary page; elsewhere, a plain line. */
function warn(message: string): void {
  console.warn(process.env.GITHUB_ACTIONS ? `::warning::${message}` : `Warning: ${message}`);
}

async function dropIfClosed(): Promise<void> {
  const old = Shrine.safeParse(await readJsonIfExists(OUT));
  if (!old.success || Date.parse(old.data.end) <= Date.now()) {
    await rm(OUT, { force: true });
    console.log("No current shrine; the site will leave it out.");
  } else {
    console.log(`Keeping the saved shrine, open until ${old.data.end}.`);
  }
}

try {
  const snapshot = Snapshot.parse(await readJsonIfExists(join(ROOT, "generated", "snapshot.json")));
  const raw = await fetchJson(URL, {
    userAgent: USER_AGENT,
    timeoutMs: 30_000,
    retries: 3,
    minRetryDelayMs: 2_000,
    log: (message) => console.log(message),
  });
  const { shrine, warnings } = parseShrine(raw, new Set(Object.keys(snapshot.perks)));
  for (const warning of warnings) warn(warning);
  if (shrine && Date.parse(shrine.end) > Date.now()) {
    await writeFileAtomic(OUT, toJson(shrine));
    console.log(`Shrine: ${shrine.perks.map((p) => p.id).join(", ")}; open until ${shrine.end}.`);
  } else {
    if (shrine) warn("Upstream still has last week's shrine; try again later.");
    await dropIfClosed();
  }
} catch (error) {
  warn(`Couldn't get the shrine: ${error instanceof Error ? error.message : String(error)}`);
  await dropIfClosed();
}
