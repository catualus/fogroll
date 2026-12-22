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
import {
  fateBox,
  fateSample,
  findBoard,
  readFate,
  type Box,
  type Fate,
  type Rgba,
} from "../src/index.ts";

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
    const image = await load(path);
    const found = findBoard(image);
    if (!found) throw new Error(`${path}: no end scoreboard found`);
    return { path, image, found, fates: [...codes].map((c) => CODE[c]!) };
  }),
);
const [teacher] = pictures;
if (!teacher) throw new Error("Give at least one <picture>=<fates>.");
const samples = teacher.fates.map((fate, row) =>
  fateSample(teacher.image, fateBox(teacher.found, row), fate),
);

let right = 0;
let total = 0;
for (const { path, image, found, fates } of pictures) {
  console.log(`${path.split(/[\\/]/).pop()} (menus at ${found.size}%)`);
  const first = fateBox(found, 0);
  const rows: [string, Box, Fate | undefined][] = [
    ...fates.map((fate, row): [string, Box, Fate] => [`row ${row + 1}`, fateBox(found, row), fate]),
    ["killer", fateBox(found, 4), undefined],
    ["no icon", { ...first, x: image.width / 2 }, undefined],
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
