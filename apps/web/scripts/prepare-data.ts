/**
 * Copies the snapshot built by `pnpm sync` into the website.
 *
 * - static/data/snapshot.<hash>.json: minified, named by content hash so browsers can cache it
 *   forever and still pick up a new game version immediately.
 * - src/lib/generated/data.json: the file name plus game version and date, bundled into the app.
 *
 * Both are gitignored: they hold Behaviour's game data.
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Manifest, Snapshot } from "@fogroll/schema";

const APP = resolve(import.meta.dirname, "..");
const GENERATED = resolve(APP, "../../generated");
const DATA_DIR = join(APP, "static", "data");
const META_DIR = join(APP, "src", "lib", "generated");

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(`${path} is missing. Run \`pnpm sync\` at the repository root first.`);
    }
    throw error;
  }
}

const snapshot = Snapshot.parse(await readJson(join(GENERATED, "snapshot.json")));
const manifest = Manifest.parse(await readJson(join(GENERATED, "manifest.json")));

const content = JSON.stringify(snapshot);
const hash = createHash("sha256").update(content).digest("hex").slice(0, 12);
const file = `snapshot.${hash}.json`;

await mkdir(DATA_DIR, { recursive: true });
for (const old of await readdir(DATA_DIR)) {
  if (old.startsWith("snapshot.") && old !== file) await rm(join(DATA_DIR, old));
}
await writeFile(join(DATA_DIR, file), content);

await mkdir(META_DIR, { recursive: true });
const meta = {
  snapshotFile: `data/${file}`,
  gameVersion: manifest.gameVersion,
  generatedAt: manifest.generatedAt,
  sources: manifest.sources,
};
await writeFile(join(META_DIR, "data.json"), `${JSON.stringify(meta, null, 2)}\n`);

console.log(
  `Prepared ${file} (game ${manifest.gameVersion}, ${(content.length / 1024).toFixed(0)} KB)`,
);
