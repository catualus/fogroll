/**
 * Measures the scoreboard reader on labelled screenshots: whether it finds the end scoreboard (a
 * confusion table, by screen), and how often it reads the menu size, the player's own row and the
 * survivors' fates right, learning fates only from other matches' scoreboards, as a player's own
 * samples would be. The pictures and their labels stay in .cache/scoreboard-eval and are never
 * committed; --write puts the numbers alone in packages/scoreboard/eval/metrics.json, so a change to
 * the reader shows what it did to them.
 *
 *   node packages/scoreboard/scripts/eval.ts [--labels <labels.json>] [--variants] [--write]
 *
 * --variants also tries every picture changed the ways a player's screen may differ: other
 * resolutions, black bars for other aspect ratios, darker or brighter (HDR), more compression.
 * Each variant learns from the same variant of the other matches.
 *
 * labels.json: { "version": 1, "dir": "<pictures, relative to the labels>", "images": { "<file>":
 * { "screen": "scoreboard" | "details" | "pause" | "match" | …, "fates": "essk", "match": "a",
 * "size": 100, "me": 4 } } }
 * fates lists the four survivor rows top to bottom: e escaped, s sacrificed, k killed,
 * d disconnected. size is the game's menu size, in percent; me the player's own row (0–3 a survivor,
 * 4 the killer). Only scoreboards have these.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import sharp, { type Sharp } from "sharp";
import {
  fateBox,
  fateSample,
  findBoard,
  readFates,
  type Fate,
  type FateSample,
  type Rgba,
} from "../src/index.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const { values: args } = parseArgs({
  // `pnpm … eval -- --write` hands on the `--` too.
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  options: {
    labels: { type: "string", default: join(ROOT, ".cache/scoreboard-eval/labels.json") },
    variants: { type: "boolean", default: false },
    write: { type: "boolean", default: false },
  },
});

interface Label {
  screen: string;
  fates?: string;
  match?: string;
  size?: number;
  me?: number;
}
interface Labels {
  version: 1;
  dir: string;
  images: Record<string, Label>;
}

const CODE: Record<string, Fate> = {
  e: "escaped",
  s: "sacrificed",
  k: "killed",
  d: "disconnected",
};

const labelsPath = resolve(args.labels);
const labels = JSON.parse(await readFile(labelsPath, "utf8")) as Labels;
if (labels.version !== 1) throw new Error(`${labelsPath}: not version 1`);
const dir = resolve(dirname(labelsPath), labels.dir);
const pictures = Object.entries(labels.images).map(([file, label]) => {
  const fates = label.fates ? [...label.fates].map((c) => CODE[c]) : undefined;
  const { match, size, me } = label;
  if (
    label.screen === "scoreboard" &&
    (fates?.length !== 4 || fates.includes(undefined) || !match || !size || me === undefined)
  ) {
    throw new Error(`${file}: a scoreboard needs four fates (e, s, k, d), a match, a size and me`);
  }
  return { file, label, fates: fates as Fate[] | undefined };
});

/** A screen as the game might show it on another PC: the picture, changed. */
interface Variant {
  name: string;
  change: (picture: Sharp) => Sharp | Promise<Sharp>;
}

/**
 * The picture with the title cut to its first 105 px, as a short title in another language is:
 * the rest of the title's band painted the fog's slate. Measured on these pictures, whose menus are
 * at 85%.
 */
async function shortTitle(picture: Sharp): Promise<Sharp> {
  const { height = 1440 } = await picture.metadata();
  const k = height / 1440;
  const [width, tall] = [Math.round(220 * k), Math.round(50 * k)];
  const slate = await sharp({
    create: { width, height: tall, channels: 3, background: { r: 46, g: 58, b: 70 } },
  })
    .png()
    .toBuffer();
  return sharp(await picture.toBuffer()).composite([
    { input: slate, left: Math.round(215 * k), top: Math.round(146 * k) },
  ]);
}
const VARIANTS: Variant[] = [
  { name: "as taken", change: (p) => p },
  ...(args.variants
    ? [
        { name: "1080p", change: (p: Sharp) => p.resize(1920, 1080) },
        { name: "720p", change: (p: Sharp) => p.resize(1280, 720) },
        { name: "4K", change: (p: Sharp) => p.resize(3840, 2160) },
        // A 16:9 game shown on a 16:10 or 21:9 screen, with black bars.
        {
          name: "16:10 bars",
          change: (p: Sharp) => p.extend({ top: 80, bottom: 80, background: "#000" }),
        },
        {
          name: "21:9 bars",
          change: (p: Sharp) => p.extend({ left: 440, right: 440, background: "#000" }),
        },
        {
          name: "1080p in 21:9 bars",
          change: (p: Sharp) =>
            p.resize(1920, 1080).extend({ left: 320, right: 320, background: "#000" }),
        },
        { name: "darker 75%", change: (p: Sharp) => p.modulate({ brightness: 0.75 }) },
        { name: "darker 60%", change: (p: Sharp) => p.modulate({ brightness: 0.6 }) },
        { name: "brighter", change: (p: Sharp) => p.modulate({ brightness: 1.3 }) },
        { name: "JPEG 40", change: (p: Sharp) => p.jpeg({ quality: 40 }) },
        { name: "short title", change: shortTitle },
      ]
    : []),
];

async function load(file: string, variant: Variant): Promise<Rgba> {
  // Changed, then decoded again, so a resize or a JPEG pass is really applied.
  const changed = await (await variant.change(sharp(join(dir, file)))).toBuffer();
  const { data, info } = await sharp(changed)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

interface Detector {
  found: number;
  missed: number;
  falseAlarms: number;
  rightlyIgnored: number;
  /** Per screen: pictures, and how many were taken for the scoreboard. */
  byScreen: Record<string, { pictures: number; flagged: number }>;
}
/** How often something was read right, of the times it was there to read. */
interface Tally {
  of: number;
  right: number;
  wrong: number;
  unread: number;
}
interface Result {
  detector: Detector;
  /** The game's menu size, and the player's own row, on each scoreboard. */
  sizes: Tally;
  own: Tally;
  /** Each survivor's fate. */
  fates: Tally;
  /** The pictures the detector got wrong, and what was read wrong: printed, never written. */
  misses: string[];
}

const nothing = (): Tally => ({ of: 0, right: 0, wrong: 0, unread: 0 });

/** `work` done on each of `items`, four at a time, as sharp decodes on threads of its own. */
async function pooled<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  const left = items.entries();
  const worker = async () => {
    for (const [i, item] of left) results[i] = await work(item);
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return results;
}

async function measure(variant: Variant): Promise<Result> {
  const looked = await pooled(pictures, async (picture) => {
    const image = await load(picture.file, variant);
    // Only a scoreboard's picture is needed again, for its fates.
    const kept = picture.label.screen === "scoreboard" ? image : null;
    return { ...picture, found: findBoard(image), image: kept };
  });
  // Each scoreboard's samples, learned from its own labels, to read the other matches with.
  const learned = new Map<string, FateSample[]>();
  for (const { label, fates, found, image } of looked) {
    if (!image || !fates || !found) continue;
    const samples = fates.map((fate, row) => fateSample(image, fateBox(found, row), fate));
    learned.set(label.match!, [...(learned.get(label.match!) ?? []), ...samples]);
  }

  const detector: Detector = {
    found: 0,
    missed: 0,
    falseAlarms: 0,
    rightlyIgnored: 0,
    byScreen: {},
  };
  const [sizes, own, fateCount] = [nothing(), nothing(), nothing()];
  const misses: string[] = [];
  /** Adds one reading of `what` in `file` to `tally`: `read`, where `truth` is right. */
  const count = <T>(tally: Tally, file: string, what: string, read: T | null, truth: T) => {
    tally.of++;
    if (read === truth) return void tally.right++;
    if (read === null) tally.unread++;
    else tally.wrong++;
    misses.push(`${file}: ${what} ${read === null ? "unread" : `read ${read}`} (is ${truth})`);
  };
  for (const { file, label, fates, found, image } of looked) {
    const flagged = found !== null;
    const screen = (detector.byScreen[label.screen] ??= { pictures: 0, flagged: 0 });
    screen.pictures++;
    if (flagged) screen.flagged++;
    const isBoard = label.screen === "scoreboard";
    if (isBoard && flagged) detector.found++;
    else if (isBoard) detector.missed++;
    else if (flagged) detector.falseAlarms++;
    else detector.rightlyIgnored++;
    if (isBoard !== flagged)
      misses.push(`${file}: ${isBoard ? "missed" : `taken for one (${label.screen})`}`);

    if (!image || !fates) continue;
    const samples = [...learned].flatMap(([match, s]) => (match === label.match ? [] : s));
    const rows = found ? readFates(image, found, samples) : [];
    count(sizes, file, "menu size", found?.size ?? null, label.size!);
    count(own, file, "own row", found?.me ?? null, label.me!);
    fates.forEach((truth, row) => {
      count(fateCount, file, `row ${row + 1}`, rows[row]?.read?.fate ?? null, truth);
    });
  }
  return { detector, sizes, own, fates: fateCount, misses };
}

const results: Record<string, Omit<Result, "misses">> = {};
for (const variant of VARIANTS) {
  const { misses, ...numbers } = await measure(variant);
  const d = numbers.detector;
  results[variant.name] = numbers;
  console.log(`\n${variant.name}`);
  console.log(
    `  scoreboard found ${d.found} of ${d.found + d.missed}; ` +
      `false alarms ${d.falseAlarms} of ${d.falseAlarms + d.rightlyIgnored}`,
  );
  for (const [screen, s] of Object.entries(d.byScreen).sort()) {
    console.log(
      `    ${screen.padEnd(11)} ${String(s.flagged).padStart(3)} of ${s.pictures} taken for the scoreboard`,
    );
  }
  const tallies = { "menu sizes": numbers.sizes, "own rows": numbers.own, fates: numbers.fates };
  for (const [what, t] of Object.entries(tallies)) {
    console.log(`  ${what}: ${t.right} of ${t.of} right, ${t.wrong} wrong, ${t.unread} unread`);
  }
  for (const miss of misses) console.log(`    ${miss}`);
}

if (args.write) {
  const screens: Record<string, number> = {};
  for (const { label } of pictures) screens[label.screen] = (screens[label.screen] ?? 0) + 1;
  const metrics = {
    about:
      "Written by packages/scoreboard/scripts/eval.ts from screenshots kept on the maintainer's PC. Numbers only.",
    corpus: {
      pictures: pictures.length,
      matches: new Set(pictures.flatMap(({ label }) => (label.match ? [label.match] : []))).size,
      screens,
    },
    results,
  };
  const out = join(ROOT, "packages/scoreboard/eval/metrics.json");
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify(metrics, null, 2)}\n`);
  console.log(`\nWrote ${out}`);
}
