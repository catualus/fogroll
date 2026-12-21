/**
 * Tries the fate reader on real end scoreboards: learns the fates from one and reads them on the
 * others. Screenshots stay in .cache/ and are never committed.
 *
 *   node packages/scoreboard/scripts/fates.ts <learn.jpg>=<fates> <read.jpg>=<fates> [...]
 *
 * <fates> lists the four survivor rows top to bottom: e (escaped), s (sacrificed), k (killed),
 * d (disconnected), e.g. "essk". The first picture is learned from; every picture is read. The
 * killer's row and a patch with no icon are read too, and should come back unread.
 */
import sharp from "sharp";
import { fateSample, readFate, type Box, type Fate, type Rgba } from "../src/index.ts";

/** The 1440p layout: the name lines, row by row, the killer last. */
const NAME_LINES = [396, 533, 670, 806, 943];
const SIDE = 48;
const box = (y: number, x = 290): Box => ({ x: x - SIDE / 2, y: y - SIDE / 2, w: SIDE, h: SIDE });
const CODE: Record<string, Fate> = {
  e: "escaped",
  s: "sacrificed",
  k: "killed",
  d: "disconnected",
};

async function load(path: string): Promise<Rgba> {
  const { data, info } = await sharp(path)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

const pictures = await Promise.all(
  process.argv.slice(2).map(async (arg) => {
    const [path, codes] = arg.split("=") as [string, string];
    return { path, image: await load(path), fates: [...codes].map((c) => CODE[c]!) };
  }),
);
const [teacher] = pictures;
if (!teacher) throw new Error("Give at least one <picture>=<fates>.");
const samples = teacher.fates.map((fate, row) =>
  fateSample(teacher.image, box(NAME_LINES[row]!), fate),
);

let right = 0;
let total = 0;
for (const { path, image, fates } of pictures) {
  console.log(path.split(/[\\/]/).pop());
  const rows: [string, Box, Fate | undefined][] = [
    ...fates.map((fate, row): [string, Box, Fate] => [
      `row ${row + 1}`,
      box(NAME_LINES[row]!),
      fate,
    ]),
    ["killer", box(NAME_LINES[4]!), undefined],
    ["no icon", box(NAME_LINES[0]!, 1500), undefined],
  ];
  for (const [label, where, truth] of rows) {
    const read = readFate(image, where, samples);
    const loose = readFate(image, where, samples, { score: -1, lead: -1 });
    const ok = read?.fate === truth;
    right += ok ? 1 : 0;
    total++;
    console.log(
      `  ${label.padEnd(8)} ${(read?.fate ?? "unread").padEnd(11)} ${ok ? "right" : `WRONG (is ${truth ?? "nothing"})`}` +
        `  best ${loose?.fate} ${loose?.score.toFixed(2)}, lead ${loose?.lead.toFixed(2)}`,
    );
  }
}
console.log(`${right} of ${total} right`);
