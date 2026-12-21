/**
 * Tries the matcher on a real screenshot: names what's in each box, with the runners-up, and
 * saves each box as the matcher sees it. For measuring the layout from screenshots the player
 * saved (kept in .cache/, never committed).
 *
 *   node packages/scoreboard/scripts/try.ts <image> --kind perks [--role killer|survivor]
 *     --box x,y,size [--box ...] [--crops <dir>]
 *
 * A box is the icon's square, its top-left corner and side in the screenshot's pixels: for a
 * perk, the square around its diamond (the diamond's corners touch its edges, a little inside).
 */
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import sharp from "sharp";
import {
  byRarity,
  identify,
  rarityOf,
  template,
  type Rarity,
  type Template,
} from "../src/index.ts";

const KINDS = ["perks", "addons", "offerings", "items"] as const;
type Kind = (typeof KINDS)[number];

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    kind: { type: "string", default: "perks" },
    role: { type: "string" },
    box: { type: "string", multiple: true, default: [] },
    crops: { type: "string" },
  },
});
const kind = args.kind as Kind;
if (!KINDS.includes(kind)) throw new Error(`--kind must be one of ${KINDS.join(", ")}`);
const file = positionals[0];
if (!file) throw new Error("Give the screenshot's path.");

const generated = new URL("../../../generated/", import.meta.url);
const index: Record<Kind, Record<string, string>> = JSON.parse(
  await readFile(new URL("icons/index.json", generated), "utf8"),
);
interface Entry {
  readonly name?: string;
  readonly role?: string;
  readonly rarity?: Rarity;
}
const snapshot: Record<Kind, Record<string, Entry>> = JSON.parse(
  await readFile(new URL("snapshot.json", generated), "utf8"),
);

const shape = kind === "perks" ? "diamond" : "square";
const bank: Template[] = [];
for (const [id, icon] of Object.entries(index[kind])) {
  const entry = snapshot[kind][id];
  if (!entry || (args.role && entry.role !== args.role)) continue;
  const path = fileURLToPath(new URL(`icons/${icon}`, generated));
  const { data, info } = await sharp(path)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  bank.push(template(id, { width: info.width, height: info.height, data }, shape));
}
console.log(`${bank.length} ${args.role ?? ""} ${kind}`.replace("  ", " "));

const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const image = { width: info.width, height: info.height, data };
if (args.crops) await mkdir(args.crops, { recursive: true });

const name = (id: string) => snapshot[kind][id]?.name ?? id;
for (const [n, spec] of args.box.entries()) {
  const [x, y, size] = spec.split(",").map(Number) as [number, number, number];
  const box = { x, y, w: size, h: size };
  const t0 = performance.now();
  const found = identify(image, box, bank, { top: 5 });
  const answer = byRarity(found, (id) => snapshot[kind][id]?.rarity);
  const ms = performance.now() - t0;
  const best = found[0];
  const tile = best ? rarityOf(best.tile) : null;
  // Whatever comes closest is named even in an empty slot, so a match counts only when it's
  // strong and well ahead of the next. On the first real scoreboard, icons scored 0.65 or more
  // and led by 0.20 or more; empty slots scored 0.46 at most and led by 0.10 at most. The tile
  // colour can't settle it: icon packs change tiles, and the scoreboard's empty slots sit on a
  // blue panel. A grey tile still means empty (the HUD in a cutscene, say).
  const lead = found.length > 1 ? found[0]!.score - found[1]!.score : 1;
  const weak = !best || best.score < 0.55 || lead < 0.15;
  const said = !answer
    ? "nothing"
    : !tile
      ? `nothing (grey tile; closest ${name(answer.id)})`
      : weak
        ? `nothing (weak: ${best?.score.toFixed(2)}, lead ${lead.toFixed(2)}; closest ${name(answer.id)})`
        : name(answer.id);
  console.log(
    `\nbox ${n + 1} (${spec}): ${said}  [${ms.toFixed(0)} ms, tile ${best?.tile.map(Math.round).join(",")} reads ${tile?.rarity ?? "grey"}]`,
  );
  for (const m of found) console.log(`  ${m.score.toFixed(3)}  ${name(m.id)}`);
  if (args.crops) {
    await sharp(file)
      .extract({ left: Math.round(x), top: Math.round(y), width: size, height: size })
      .resize(128, 128)
      .png()
      .toFile(`${args.crops}/box-${n + 1}.png`);
  }
}
