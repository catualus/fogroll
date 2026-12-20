/**
 * `node packages/sync/src/pr-cli.ts <previous-lock.json> <out-dir>`: writes title.txt and
 * body.md for the daily sync's pull request, from data/lock.json and the reports in generated/.
 * The previous lock is the committed one (from main); pass a missing path if there is none.
 */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { readJsonIfExists, writeFileAtomic } from "./io.ts";
import type { DataLock } from "./lock.ts";
import { missingIconsSection, pullRequestBody, pullRequestTitle } from "./pr.ts";

const ROOT = resolve(import.meta.dirname, "../../..");

async function readTextIfExists(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

const [previousPath, outDir] = process.argv.slice(2);
if (!previousPath || !outDir) {
  console.error("Usage: pr-cli.ts <previous-lock.json> <out-dir>");
  process.exit(2);
}

const previous = (await readJsonIfExists(resolve(previousPath))) as DataLock | null;
const next = (await readJsonIfExists(join(ROOT, "data", "lock.json"))) as DataLock | null;
const report = await readTextIfExists(join(ROOT, "generated", "report.md"));
if (next === null || report === null) {
  console.error("No data/lock.json or generated/report.md; run pnpm sync first.");
  process.exit(2);
}

const icons = missingIconsSection(
  await readTextIfExists(join(ROOT, "generated", "icons-report.md")),
);
await writeFileAtomic(join(outDir, "title.txt"), pullRequestTitle(previous, next, icons.count));
await writeFileAtomic(join(outDir, "body.md"), pullRequestBody(report, icons));
