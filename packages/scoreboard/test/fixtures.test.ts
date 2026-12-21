/**
 * The fixtures the helper's Rust check is held to (scripts/fixtures.ts): still the boards drawn
 * now, and still what this package's check makes of them. When this fails, run
 * `pnpm --filter @fogroll/scoreboard fixtures` and commit fixtures/.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { readFates } from "../src/index.ts";
import { fixtureBoards } from "./boards.ts";

const DIR = resolve(import.meta.dirname, "..", "fixtures");
const expected = JSON.parse(readFileSync(join(DIR, "expected.json"), "utf8")) as {
  cases: { file: string; marked: boolean[] | null }[];
};

describe("fixtures", () => {
  const boards = fixtureBoards();

  it("has one for every drawn board", () => {
    expect(expected.cases.map((c) => c.file)).toEqual(boards.map((b) => b.file));
  });

  it.each(boards)("$file is the board drawn now, read as expected", async ({ file, image }) => {
    const { data, info } = await sharp(readFileSync(join(DIR, file)))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([image.width, image.height]);
    expect(Buffer.compare(data, Buffer.from(image.data as Uint8ClampedArray))).toBe(0);
    const rows = readFates(image, []);
    const marked = rows.length ? rows.map((r) => r.marked) : null;
    expect(marked).toEqual(expected.cases.find((c) => c.file === file)?.marked);
  });
});
