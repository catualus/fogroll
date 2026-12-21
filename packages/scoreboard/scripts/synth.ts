/**
 * Practice scoreboards: draws icons the way the game does (over a tile of their rarity, shrunk to
 * a slot's size, softened and compressed like a screenshot) and checks the matcher names each one.
 * Uses the icons and data `pnpm sync` and `pnpm icons` put in generated/, the same 128 px icons
 * the helper gets; writes nothing but the misses it's asked for.
 *
 *   node packages/scoreboard/scripts/synth.ts [--kind perks|addons|offerings|items]
 *     [--trials 400] [--seed 1] [--offset 0.08] [--narrow] [--failures <dir>]
 *
 * --narrow compares an add-on only with the others for the same killer or item, as a real
 * scoreboard allows.
 */
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import sharp from "sharp";
import {
  byRarity,
  identify,
  template,
  TILE_COLOURS,
  type Rarity,
  type Rgba,
  type Template,
} from "../src/index.ts";

const KINDS = ["perks", "addons", "offerings", "items"] as const;
type Kind = (typeof KINDS)[number];

const { values: args } = parseArgs({
  options: {
    kind: { type: "string", default: "perks" },
    trials: { type: "string", default: "400" },
    seed: { type: "string", default: "1" },
    // How far off the slot box may be, as a share of the slot: position either way, and size.
    offset: { type: "string", default: "0.08" },
    narrow: { type: "boolean", default: false },
    failures: { type: "string" },
  },
});
const kind = args.kind as Kind;
if (!KINDS.includes(kind)) throw new Error(`--kind must be one of ${KINDS.join(", ")}`);

const generated = new URL("../../../generated/", import.meta.url);
const index: Record<Kind, Record<string, string>> = JSON.parse(
  await readFile(new URL("icons/index.json", generated), "utf8"),
);
interface Entry {
  readonly rarity?: Rarity;
  readonly parentIds?: readonly string[];
  readonly itemType?: string | null;
}
const snapshot: Record<Kind, Record<string, Entry>> = JSON.parse(
  await readFile(new URL("snapshot.json", generated), "utf8"),
);

/** Every icon of the kind: its id, its picture's file, and what the data says about it. */
const icons = Object.entries(index[kind])
  .filter(([id]) => snapshot[kind][id])
  .map(([id, file]) => ({ id, file, entry: snapshot[kind][id]! }))
  .sort((a, b) => a.id.localeCompare(b.id));
const byId = new Map(icons.map((i) => [i.id, i]));
const iconPath = (file: string) => fileURLToPath(new URL(`icons/${file}`, generated));
console.log(`${icons.length} ${kind}, ${new Set(icons.map((i) => i.file)).size} pictures`);

const started = performance.now();
const shape = kind === "perks" ? "diamond" : "square";
const bank = new Map<string, Template>();
for (const { id, file } of icons) {
  const { data, info } = await sharp(iconPath(file))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  bank.set(id, template(id, { width: info.width, height: info.height, data }, shape));
}
console.log(`bank built in ${Math.round(performance.now() - started)} ms`);

/** The add-ons a real scoreboard would leave in play beside this one. */
function family(entry: Entry): (e: Entry) => boolean {
  if (entry.itemType) return (e) => e.itemType === entry.itemType;
  const parent = entry.parentIds?.[0];
  return (e) => e.parentIds?.[0] === parent;
}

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

/**
 * The icon's tile, glowing its rarity's colour (a little lighter or darker each time, as
 * brightness settings make it), on the scoreboard's dark ground: 160 × 160, the icon at 16–144.
 */
function backdrop(rarity: Rarity): Buffer {
  const light = 0.8 + rand() * 0.4;
  const [r, g, b] = TILE_COLOURS[rarity].map((c) => Math.min(255, Math.round(c * light)));
  const centre = `rgb(${r},${g},${b})`;
  const rim = `rgb(${Math.round(r! * 0.3)},${Math.round(g! * 0.3)},${Math.round(b! * 0.3)})`;
  const tile =
    shape === "diamond"
      ? `<rect x="37.5" y="37.5" width="85" height="85" transform="rotate(45 80 80)" fill="url(#g)" stroke="${centre}" stroke-opacity="0.8" stroke-width="2.5"/>`
      : `<rect x="17" y="17" width="126" height="126" rx="5" fill="url(#g)" stroke="${centre}" stroke-opacity="0.6" stroke-width="2.5"/>`;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160">
      <defs><radialGradient id="g"><stop offset="0" stop-color="${centre}"/><stop offset="1" stop-color="${rim}"/></radialGradient></defs>
      <rect width="160" height="160" fill="#0e1215"/>${tile}</svg>`,
  );
}

const rarities = Object.keys(TILE_COLOURS) as Rarity[];
const trials = Number(args.trials);
const buckets = new Map<string, { right: number; all: number }>();
const failures: { id: string; got: string; size: number; image: Buffer }[] = [];
let drawn = 0;
let right = 0;
let spent = 0;
let banked = 0;
if (args.failures) await mkdir(args.failures, { recursive: true });

for (let n = 0; n < trials; n++) {
  const truth = pick(icons);
  const rarity = truth.entry.rarity ?? pick(rarities);
  const size = Math.round(26 + rand() * 38);
  const k = size / 128;
  const scene = await sharp(backdrop(rarity))
    .composite([{ input: iconPath(truth.file), left: 16, top: 16 }])
    .png()
    .toBuffer();
  let shot = sharp(scene).resize(Math.round(160 * k));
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
  const w = size * scale;
  const box = {
    x: 16 * k + (size - w) / 2 + (rand() - 0.5) * off * size,
    y: 16 * k + (size - w) / 2 + (rand() - 0.5) * off * size,
    w,
    h: w,
  };

  const inPlay =
    args.narrow && kind === "addons" ? icons.filter((i) => family(truth.entry)(i.entry)) : icons;
  const candidates = inPlay.map((i) => bank.get(i.id)!);
  banked += candidates.length;
  const t0 = performance.now();
  const found = identify(image, box, candidates, { top: 6 });
  const answer = byRarity(found, (id) => byId.get(id)?.entry.rarity);
  spent += performance.now() - t0;

  // Ids that share the picture and the rarity can't be told apart, by us or by anyone.
  const got = answer ? byId.get(answer.id) : undefined;
  if (got?.file === truth.file) drawn++;
  const ok = got?.file === truth.file && got.entry.rarity === truth.entry.rarity;
  if (ok) right++;
  const bucket = size < 36 ? "26–35 px" : size < 48 ? "36–47 px" : "48–64 px";
  const b = buckets.get(bucket) ?? { right: 0, all: 0 };
  b.all++;
  if (ok) b.right++;
  buckets.set(bucket, b);
  if (!ok) failures.push({ id: truth.id, got: answer?.id ?? "nothing", size, image: encoded });
}

const pct = (a: number, b: number) => `${((100 * a) / b).toFixed(1)}%`;
console.log(
  `\n${kind}${args.narrow ? " (narrowed)" : ""}: ${pct(right, trials)} right of ${trials}`,
);
console.log(`  the right drawing: ${pct(drawn, trials)}`);
for (const [name, b] of [...buckets].sort()) {
  console.log(`  ${name}: ${pct(b.right, b.all)} of ${b.all}`);
}
console.log(
  `  ${(spent / trials).toFixed(1)} ms a slot, ${Math.round(banked / trials)} candidates`,
);
for (const f of failures.slice(0, 15))
  console.log(`  missed ${f.id} at ${f.size} px, said ${f.got}`);
if (args.failures) {
  for (const [i, f] of failures.entries()) {
    await sharp(f.image)
      .resize({ width: 160, kernel: "nearest" })
      .png()
      .toFile(`${args.failures}/${i}-${f.id}.png`);
  }
}
