/**
 * Practice scoreboards: draws icons the way the game does (over a rarity tile, shrunk to a slot's
 * size, softened and compressed like a screenshot) and checks the matcher names each one. Uses
 * the icons `pnpm icons` keeps in .cache/icons; writes nothing but the failures it's asked for.
 *
 *   node packages/scoreboard/scripts/synth.ts [--kind perks|addons|offerings|items]
 *     [--trials 400] [--seed 1] [--offset 0.08] [--failures <dir>]
 */
import { mkdir, readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { identify, template, type Rgba, type Template } from "../src/index.ts";

const KINDS = {
  perks: /^(IconPerks|IconsPerks|T_UI_iconPerks)_/i,
  addons: /^(IconAddon|T_UI_iconAddon)_/i,
  offerings: /^(IconFavors|IconsFavors|T_UI_iconFavors)_/i,
  items: /^IconItems_/i,
} as const;
type Kind = keyof typeof KINDS;

/** Rarity colours, as the game's tiles glow: centre and rim. */
const RARITIES = [
  ["#8a5a2e", "#2c1a0c"],
  ["#c9a92a", "#3a2e08"],
  ["#36a046", "#0c2a12"],
  ["#8a48cc", "#231034"],
  ["#d0245a", "#3a0818"],
] as const;

const { values: args } = parseArgs({
  options: {
    kind: { type: "string", default: "perks" },
    trials: { type: "string", default: "400" },
    seed: { type: "string", default: "1" },
    failures: { type: "string" },
    // How far off the slot box may be, as a share of the slot: position either way, and size.
    offset: { type: "string", default: "0.08" },
  },
});
const kind = args.kind as Kind;
if (!(kind in KINDS)) throw new Error(`--kind must be one of ${Object.keys(KINDS).join(", ")}`);

const root = new URL("../../../", import.meta.url);
const folder = new URL(".cache/icons/originals/", root);
/** The same picture is sometimes kept under two names; those count as the same answer. */
const hashes: Record<string, string> = JSON.parse(
  await readFile(new URL(".cache/icons/originals.json", root), "utf8"),
);

const files = (await readdir(folder)).filter((f) => KINDS[kind].test(f)).sort();
console.log(`${files.length} ${kind} icons`);

async function load(file: string): Promise<Rgba> {
  const { data, info } = await sharp(fileURLToPath(new URL(file, folder)))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

const started = performance.now();
const bank: Template[] = [];
for (const f of files)
  bank.push(template(f, await load(f), kind === "perks" ? "diamond" : "square"));
console.log(`bank built in ${Math.round(performance.now() - started)} ms`);

/** A small seeded random, so a run can be repeated. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = random(Number(args.seed));
const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;

/** The icon on its tile, on the scoreboard's dark ground, 320 × 320 with the icon at 32–288. */
function backdrop(diamond: boolean, [centre, rim]: readonly [string, string]): Buffer {
  const tile = diamond
    ? `<rect x="${160 - 85}" y="${160 - 85}" width="170" height="170" transform="rotate(45 160 160)" fill="url(#g)" stroke="${centre}" stroke-opacity="0.8" stroke-width="5"/>`
    : `<rect x="34" y="34" width="252" height="252" rx="10" fill="url(#g)" stroke="${centre}" stroke-opacity="0.6" stroke-width="5"/>`;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320">
      <defs><radialGradient id="g"><stop offset="0" stop-color="${centre}"/><stop offset="1" stop-color="${rim}"/></radialGradient></defs>
      <rect width="320" height="320" fill="#0e1215"/>${tile}</svg>`,
  );
}

const trials = Number(args.trials);
const buckets = new Map<string, { right: number; all: number }>();
const failures: { file: string; got: string; size: number; image: Buffer }[] = [];
let right = 0;
let spent = 0;
const margins: number[] = [];
if (args.failures) await mkdir(args.failures, { recursive: true });

for (let n = 0; n < trials; n++) {
  const file = pick(files);
  const size = Math.round(26 + rand() * 38);
  const k = size / 256;
  const scene = await sharp(backdrop(kind === "perks", pick(RARITIES)))
    .composite([{ input: fileURLToPath(new URL(file, folder)), left: 32, top: 32 }])
    .png()
    .toBuffer();
  let shot = sharp(scene).resize(Math.round(320 * k));
  if (rand() < 0.5) shot = shot.blur(0.3 + rand() * 0.6);
  const encoded =
    rand() < 0.7
      ? await shot.jpeg({ quality: Math.round(55 + rand() * 40) }).toBuffer()
      : await shot.png().toBuffer();
  const { data, info } = await sharp(encoded)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const image: Rgba = { width: info.width, height: info.height, data };

  // Where a calibrated layout would say the slot is: a few percent off, either way.
  const off = Number(args.offset);
  const scale = 1 + (rand() - 0.5) * off * 0.75;
  const w = 256 * k * scale;
  const box = {
    x: 32 * k + (256 * k - w) / 2 + (rand() - 0.5) * off * size,
    y: 32 * k + (256 * k - w) / 2 + (rand() - 0.5) * off * size,
    w,
    h: w,
  };

  const t0 = performance.now();
  const [best, second] = identify(image, box, bank, { top: 2 });
  spent += performance.now() - t0;
  const ok = best !== undefined && hashes[best.id] === hashes[file];
  if (ok) right++;
  if (best && second) margins.push(best.score - second.score);
  const bucket = size < 36 ? "26–35 px" : size < 48 ? "36–47 px" : "48–64 px";
  const b = buckets.get(bucket) ?? { right: 0, all: 0 };
  b.all++;
  if (ok) b.right++;
  buckets.set(bucket, b);
  if (!ok) failures.push({ file, got: best?.id ?? "nothing", size, image: encoded });
}

const pct = (a: number, b: number) => `${((100 * a) / b).toFixed(1)}%`;
console.log(`\n${kind}: ${pct(right, trials)} right of ${trials}`);
for (const [name, b] of [...buckets].sort())
  console.log(`  ${name}: ${pct(b.right, b.all)} of ${b.all}`);
margins.sort((a, b) => a - b);
console.log(`  median lead over the runner-up: ${margins[margins.length >> 1]?.toFixed(3)}`);
console.log(`  ${(spent / trials).toFixed(1)} ms a slot`);
for (const f of failures.slice(0, 15))
  console.log(`  missed ${f.file} at ${f.size} px, said ${f.got}`);
if (args.failures) {
  for (const [i, f] of failures.entries()) {
    await sharp(f.image)
      .resize({ width: 160, kernel: "nearest" })
      .png()
      .toFile(`${args.failures}/${i}-${f.file.replace(/\.png$/, "")}.png`);
  }
}
