/**
 * Measures the scoreboard reader on labelled screenshots: whether it finds the end scoreboard (a
 * confusion table, by screen), and how many survivor fates it reads right, learning fates only from
 * other matches' scoreboards, as a player's own samples would be. The pictures and their labels
 * stay in .cache/scoreboard-eval and are never committed; --write puts the numbers alone in
 * packages/scoreboard/eval/metrics.json, so a change to the reader shows what it did to them.
 *
 *   node packages/scoreboard/scripts/eval.ts [--labels <labels.json>] [--variants] [--write]
 *
 * --variants also tries every picture changed the ways a player's screen may differ: other
 * resolutions, black bars for other aspect ratios, darker or brighter (HDR), more compression.
 * Each variant learns from the same variant of the other matches.
 *
 * labels.json: { "version": 1, "dir": "<pictures, relative to the labels>", "images": { "<file>":
 * { "screen": "scoreboard" | "details" | "pause" | "match" | …, "fates": "essk", "match": "a" } } }
 * fates lists the four survivor rows top to bottom: e escaped, s sacrificed, k killed,
 * d disconnected. Only scoreboards have fates and a match.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import sharp, { type Sharp } from "sharp";
import {
  fateBox,
  fateSample,
  isEndScoreboard,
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
  if (
    label.screen === "scoreboard" &&
    (fates?.length !== 4 || fates.includes(undefined) || !label.match)
  ) {
    throw new Error(`${file}: a scoreboard needs four fates (e, s, k, d) and a match`);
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
 * the rest of the title's band painted the fog's slate. Scaled by height, as the layout is.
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
interface Fates {
  rows: number;
  right: number;
  wrong: number;
  unread: number;
}
interface Result {
  detector: Detector;
  fates: Fates;
  /** The pictures the detector got wrong, and the rows read wrong: printed, never written. */
  misses: string[];
}

async function measure(variant: Variant): Promise<Result> {
  // Each scoreboard's samples, learned from its own labels, to read the other matches with.
  const learned = new Map<string, FateSample[]>();
  for (const { file, label, fates } of pictures) {
    if (label.screen !== "scoreboard" || !fates) continue;
    const image = await load(file, variant);
    const samples = fates.map((fate, row) => fateSample(image, fateBox(image, row), fate));
    learned.set(label.match!, [...(learned.get(label.match!) ?? []), ...samples]);
  }

  const detector: Detector = {
    found: 0,
    missed: 0,
    falseAlarms: 0,
    rightlyIgnored: 0,
    byScreen: {},
  };
  const fateCount: Fates = { rows: 0, right: 0, wrong: 0, unread: 0 };
  const misses: string[] = [];
  for (const { file, label, fates } of pictures) {
    const image = await load(file, variant);
    const flagged = isEndScoreboard(image);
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

    if (!isBoard || !fates) continue;
    const samples = [...learned].flatMap(([match, s]) => (match === label.match ? [] : s));
    const rows = readFates(image, samples);
    fates.forEach((truth, row) => {
      fateCount.rows++;
      const read = rows[row]?.read;
      if (!read) {
        fateCount.unread++;
        misses.push(`${file}: row ${row + 1} unread (is ${truth})`);
      } else if (read.fate === truth) {
        fateCount.right++;
      } else {
        fateCount.wrong++;
        misses.push(`${file}: row ${row + 1} read ${read.fate} (is ${truth})`);
      }
    });
  }
  return { detector, fates: fateCount, misses };
}

const results: Record<string, Omit<Result, "misses">> = {};
for (const variant of VARIANTS) {
  const { detector: d, fates: f, misses } = await measure(variant);
  results[variant.name] = { detector: d, fates: f };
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
  console.log(`  fates ${f.right} of ${f.rows} right, ${f.wrong} wrong, ${f.unread} unread`);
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
