/**
 * Copies the snapshot built by `pnpm sync` into the website.
 *
 * - static/data/snapshot.<hash>.json: minified, named by content hash so browsers can cache it
 *   forever and still pick up a new game version immediately.
 *   It also carries `icons`: per kind (perks, characters, items, ...), id → file in static/icons/.
 * - static/data/words.<language>.<hash>.json: the names and perk texts of one other language, for
 *   whoever reads those.
 * - static/icons/<hash>.webp: the icons converted by `pnpm icons`, if it has been run, with the
 *   portraits' larger files (<hash>-large.webp), and small copies of a few for the roller's spin.
 * - src/lib/generated/spin.json: where those copies are, per side.
 * - src/lib/generated/data.json: the file names plus game version and date, bundled into the app.
 * - static/helper/latest.json: the same, for the desktop helper to find the current snapshot,
 *   plus helper-flags.json: switches the maintainer can flip for every helper without a release.
 * Both carry this week's Shrine of Secrets too, when `pnpm shrine` has fetched it.
 * - src/lib/generated/builds.json: a few loadouts for the card on the helper's page.
 *
 * All are gitignored: they hold Behaviour's game data and art.
 *
 * With --allow-missing (used by `pnpm check`), a checkout without synced data gets placeholders in
 * src/lib/generated instead of an error, so the app can still be type-checked, e.g. in CI.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createIndex, DEFAULT_PREFS, roll, rollSettingsFrom } from "@fogroll/engine";
import { IconIndex, Manifest, Shrine, Snapshot, Translation, type Role } from "@fogroll/schema";
import { LANGUAGES } from "@fogroll/schema/languages";
import { largePortrait } from "@fogroll/schema/portraits";
import sharp from "sharp";

const APP = resolve(import.meta.dirname, "..");
const GENERATED = resolve(APP, "../../generated");
const DATA_DIR = join(APP, "static", "data");
const META_DIR = join(APP, "src", "lib", "generated");
const ICON_DIR = join(APP, "static", "icons");
const HELPER_DIR = join(APP, "static", "helper");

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

/**
 * helper-flags.json, checked: a mistake in it fails the build rather than reaching every helper.
 * `capture: false` stops helpers taking pictures of the game (should Behaviour or an anti-cheat
 * object), with `note` shown to the player as the reason; docs/maintaining.md says more.
 */
async function helperFlags(): Promise<{ capture: boolean; note: string | null }> {
  const flags = (await readJson(join(APP, "helper-flags.json"))) as Record<string, unknown> | null;
  const keys = Object.keys(flags ?? {})
    .sort()
    .join();
  if (
    keys !== "capture,note" ||
    typeof flags?.capture !== "boolean" ||
    !(flags.note === null || (typeof flags.note === "string" && flags.note.length <= 300))
  ) {
    throw new Error(
      'apps/web/helper-flags.json must be { "capture": true or false, "note": null or a short text }.',
    );
  }
  return { capture: flags.capture, note: flags.note };
}

const allowMissing = process.argv.includes("--allow-missing");

if (allowMissing && !existsSync(join(GENERATED, "snapshot.json"))) {
  const placeholders = {
    "data.json": {
      snapshotFile: "data/missing.json",
      gameVersion: "unknown",
      generatedAt: new Date(0).toISOString(),
      languages: [],
      sources: [],
      shrine: null,
    },
    "builds.json": [],
    "spin.json": {
      survivor: { faces: [], perkIcons: [] },
      killer: { faces: [], perkIcons: [] },
    },
  };
  await mkdir(META_DIR, { recursive: true });
  for (const [name, placeholder] of Object.entries(placeholders)) {
    const path = join(META_DIR, name);
    if (!existsSync(path)) await writeFile(path, `${JSON.stringify(placeholder, null, 2)}\n`);
  }
  console.log("No synced game data; using placeholders (enough to type-check, not to run).");
  process.exit(0);
}

const snapshot = Snapshot.parse(await readJson(join(GENERATED, "snapshot.json")));
const manifest = Manifest.parse(await readJson(join(GENERATED, "manifest.json")));

// Icons are optional: without `pnpm icons` the site shows plain markers instead.
const iconIndexPath = join(GENERATED, "icons", "index.json");
let iconIndex: IconIndex | null = null;
if (existsSync(iconIndexPath)) {
  const parsed = IconIndex.safeParse(await readJson(iconIndexPath));
  if (!parsed.success) {
    throw new Error(`${iconIndexPath} is in an older format. Run \`pnpm icons\` again.`);
  }
  iconIndex = parsed.data;
}
const ICON_KINDS = ["perks", "characters", "items", "addons", "offerings", "powers"] as const;
/**
 * Licensed characters (Michael Myers, Ghost Face, Leon, ...) belong to other companies, not
 * Behaviour, so their portraits fall outside Behaviour's fan-content rules. Shown, with a credit
 * in the footer; set to false to give them a silhouette again if a rights holder asks.
 */
const SHOW_LICENSED_PORTRAITS = true;
const licensed = new Set(
  Object.values(snapshot.characters)
    .filter((character) => character.licensed)
    .map((character) => character.id),
);
const icons = Object.fromEntries(
  ICON_KINDS.map((kind) => {
    const files = { ...iconIndex?.[kind] };
    if (kind === "characters" && !SHOW_LICENSED_PORTRAITS) {
      for (const id of licensed) delete files[id];
    }
    return [kind, files];
  }),
);

/**
 * What the roller's spin whirls through: a few of a side's portraits and perk icons, as small
 * copies. Each shows for a tenth of a second at most, and at full size they were most of what a
 * visit downloaded. The choice changes by the week, not with every build, so whoever comes back
 * has them already.
 */
const week = Math.floor(Date.now() / (7 * 24 * 60 * 60 * 1000));
const spinCopies = new Map<string, Buffer>();
async function spinPictures(kind: "characters" | "perks", role: Role, count: number, size: number) {
  const order = (file: string) => createHash("sha256").update(`${week} ${file}`).digest("hex");
  const files = Object.values(snapshot[kind])
    .filter((entry) => entry.role === role)
    .flatMap((entry) => icons[kind]?.[entry.id] ?? []);
  const chosen = [...new Set(files)].sort((a, b) => (order(a) < order(b) ? -1 : 1)).slice(0, count);
  return Promise.all(
    chosen.map(async (file) => {
      const copy = await sharp(join(GENERATED, "icons", file))
        .resize(size, size, { fit: "inside" })
        .webp({ quality: 55, alphaQuality: 60, effort: 6 })
        .toBuffer();
      const name = `${createHash("sha256").update(copy).digest("hex").slice(0, 12)}.webp`;
      spinCopies.set(name, copy);
      return `/icons/${name}`;
    }),
  );
}
const spinOf = async (role: Role) => ({
  faces: await spinPictures("characters", role, 10, 128),
  perkIcons: await spinPictures("perks", role, 16, 64),
});
const spin = { survivor: await spinOf("survivor"), killer: await spinOf("killer") };

await mkdir(ICON_DIR, { recursive: true });
const iconFiles = new Set(Object.values(icons).flatMap((files) => Object.values(files)));
for (const portrait of Object.values(icons.characters ?? {})) {
  iconFiles.add(largePortrait(portrait));
}
for (const old of await readdir(ICON_DIR)) {
  if (!iconFiles.has(old) && !spinCopies.has(old)) await rm(join(ICON_DIR, old));
}
for (const [name, copy] of spinCopies) await writeFile(join(ICON_DIR, name), copy);
for (const name of iconFiles) {
  // Content-hashed names: an existing file is already the right one.
  if (!existsSync(join(ICON_DIR, name))) {
    await copyFile(join(GENERATED, "icons", name), join(ICON_DIR, name));
  }
}
if (!iconIndex) console.warn("No generated/icons/index.json; run `pnpm icons` for icons.");

// When the data last changed at its source, not when this copy was built: every deploy builds it
// again, and with that time in it the file got a new name, for every visitor to download again.
const generatedAt = new Date(
  Math.max(...Object.values(snapshot.upstreamVersions).map((v) => v.lastUpdate)) * 1000,
).toISOString();

/** The files for static/data/, by name. */
const dataFiles = new Map<string, string>();
/** Adds one, named by its content. */
function dataFile(name: string, data: unknown): string {
  const content = JSON.stringify(data);
  const hash = createHash("sha256").update(content).digest("hex").slice(0, 12);
  const file = `${name}.${hash}.json`;
  dataFiles.set(file, content);
  return file;
}

// The site's data file: the snapshot plus where each icon is.
const file = dataFile("snapshot", { ...snapshot, generatedAt, icons });

/** The languages the names and perk texts come in besides English, and where each one is. */
const languages: { code: string; file: string }[] = [];
for (const { code } of LANGUAGES) {
  if (manifest.languages[code] === undefined) continue;
  const words = Translation.parse(await readJson(join(GENERATED, "languages", `${code}.json`)));
  languages.push({ code, file: `data/${dataFile(`words.${code}`, words)}` });
}

await mkdir(DATA_DIR, { recursive: true });
for (const old of await readdir(DATA_DIR)) {
  if (/^(snapshot|words)\./.test(old) && !dataFiles.has(old)) await rm(join(DATA_DIR, old));
}
for (const [name, content] of dataFiles) await writeFile(join(DATA_DIR, name), content);

// This week's shrine, from `pnpm shrine`, if it ran and the shrine is still open. Small, so it
// rides in the meta rather than a file of its own.
const shrinePath = join(GENERATED, "shrine.json");
let shrine: Shrine | null = null;
if (existsSync(shrinePath)) {
  const parsed = Shrine.safeParse(await readJson(shrinePath));
  if (parsed.success && Date.parse(parsed.data.end) > Date.now()) shrine = parsed.data;
}

await mkdir(META_DIR, { recursive: true });
const meta = {
  snapshotFile: `data/${file}`,
  gameVersion: manifest.gameVersion,
  generatedAt,
  languages,
  sources: iconIndex ? [...manifest.sources, iconIndex.source] : manifest.sources,
  shrine,
};
await writeFile(join(META_DIR, "data.json"), `${JSON.stringify(meta, null, 2)}\n`);
await writeFile(join(META_DIR, "spin.json"), `${JSON.stringify(spin, null, 2)}\n`);

/**
 * Who's on the card shown on the helper's page, in the order its Roll button goes through them.
 * Behaviour's own characters, with perks from their own chapters: the licensed ones belong to
 * other companies, and aren't for advertising an app with.
 */
const CAST = [
  "The Huntress",
  "Meg Thomas",
  "The Nurse",
  "Dwight Fairfield",
  "The Blight",
  "Claudette Morel",
  "The Plague",
  "Feng Min",
];
const index = createIndex(snapshot);
const theirs = Object.values(snapshot.perks).filter((p) => p.ownerId && licensed.has(p.ownerId));
const prefs = { ...DEFAULT_PREFS, banned: theirs.map((perk) => perk.id) };
const iconAddress = (kind: (typeof ICON_KINDS)[number], id: string) => {
  const name = icons[kind]?.[id];
  return name ? `/icons/${name}` : null;
};
const builds = [];
for (const [seed, name] of CAST.entries()) {
  const character = Object.values(snapshot.characters).find((c) => c.name === name && !c.licensed);
  // A real roll, and the same one every time until the game's perks change.
  const rolled =
    character &&
    roll(index, rollSettingsFrom(prefs, character.role), seed, { characterId: character.id });
  if (!character || !rolled?.ok) {
    // Renamed in the game, say: one loadout fewer to show, and nothing to hold up a deploy for.
    console.warn(`No loadout for ${name}, so the helper's page goes without.`);
    continue;
  }
  const perks = rolled.loadout.perkIds.flatMap((id) => (id && snapshot.perks[id]) || []);
  builds.push({
    character: { name, role: character.role, portrait: iconAddress("characters", character.id) },
    perks: perks.map((perk) => ({ name: perk.name, icon: iconAddress("perks", perk.id) })),
  });
}
await writeFile(join(META_DIR, "builds.json"), `${JSON.stringify(builds, null, 2)}\n`);

// The desktop helper has no build of the site to read the hashed name from, so it asks here
// first. Served uncached, with CORS (deploy/nginx).
await mkdir(HELPER_DIR, { recursive: true });
await writeFile(
  join(HELPER_DIR, "latest.json"),
  JSON.stringify({ ...meta, flags: await helperFlags() }),
);

const kilobytes = (dataFiles.get(file)!.length / 1024).toFixed(0);
console.log(
  `Prepared ${file} (game ${manifest.gameVersion}, ${kilobytes} KB, ${languages.length} more languages)`,
);
