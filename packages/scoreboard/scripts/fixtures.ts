/**
 * `pnpm --filter @fogroll/scoreboard fixtures`: writes the drawn boards of test/boards.ts to
 * fixtures/ as PNGs, with expected.json: what this package's check makes of each (found or not, at
 * which menu size, and which survivors have a fate). The helper's Rust check (apps/helper/
 * src-tauri/src/scoreboard.rs) is tested against the same files, so the two can't drift apart:
 * after changing either check, or the drawings, run this and commit the result.
 * test/fixtures.test.ts fails while they're out of date.
 */
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { findBoard } from "../src/index.ts";
import { fixtureBoards } from "../test/boards.ts";

const OUT = resolve(import.meta.dirname, "..", "fixtures");

await mkdir(OUT, { recursive: true });
const cases = [];
for (const { file, image } of fixtureBoards()) {
  const png = await sharp(Buffer.from(image.data as Uint8ClampedArray), {
    raw: { width: image.width, height: image.height, channels: 4 },
  })
    .png({ compressionLevel: 9 })
    .toBuffer();
  await writeFile(join(OUT, file), png);
  const found = findBoard(image);
  cases.push({ file, size: found?.size ?? null, marked: found?.marked ?? null });
}
const expected = {
  about:
    "Written by packages/scoreboard/scripts/fixtures.ts. size: the game's menu size, in percent; marked: which survivors have a fate. Both null when it isn't the end scoreboard.",
  cases,
};
await writeFile(join(OUT, "expected.json"), `${JSON.stringify(expected, null, 2)}\n`);
// A drawing that's gone, or has another name now, leaves nothing behind.
const drawn = new Set(cases.map(({ file }) => file));
for (const file of await readdir(OUT)) {
  if (file.endsWith(".png") && !drawn.has(file)) await rm(join(OUT, file));
}
console.log(`Wrote ${cases.length} fixtures to ${OUT}`);
