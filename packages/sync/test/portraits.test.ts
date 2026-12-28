import { LARGE_PORTRAIT_SIZE, PORTRAIT_SIZE } from "@fogroll/schema/portraits";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { convert, iconName } from "../src/icons-cli.ts";
import { softenCuts, type Pixels } from "../src/portraits.ts";

const SIZE = 512;
/** The first and last pixels inside the game's frame on a portrait of that size. */
const FRAME = { left: 64, right: 444, top: 21 };

/** A drawn picture in one colour, as solid at each place as `alpha` says (0 to 255). */
function draw(alpha: (x: number, y: number) => number, size = SIZE): Pixels {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) data.set([200, 90, 30, alpha(x, y)], (y * size + x) * 4);
  }
  return { data, width: size, height: size };
}

/** As solid as `alpha`, inside a box whose sides belong to it. */
const box =
  (left: number, right: number, top: number, bottom: number, alpha = 255) =>
  (x: number, y: number) =>
    x >= left && x <= right && y >= top && y <= bottom ? alpha : 0;

const alphaAt = ({ data, width }: Pixels, x: number, y: number) => data[(y * width + x) * 4 + 3]!;

function soften(alpha: (x: number, y: number) => number, size = SIZE): Pixels {
  const picture = draw(alpha, size);
  softenCuts(picture);
  return picture;
}

/** How many bytes of the picture that changes. */
function changes(alpha: (x: number, y: number) => number): number {
  const { data } = draw(alpha);
  return soften(alpha).data.reduce((count, byte, i) => (byte === data[i] ? count : count + 1), 0);
}

describe("softenCuts", () => {
  // Each side's cut, and the way from the frame's line inward through its middle.
  const cuts = [
    { side: "left", cut: box(FRAME.left, 300, 150, 350), from: [FRAME.left, 250], way: [1, 0] },
    { side: "right", cut: box(200, FRAME.right, 150, 350), from: [FRAME.right, 250], way: [-1, 0] },
    { side: "top", cut: box(150, 350, FRAME.top, 300), from: [250, FRAME.top], way: [0, 1] },
  ];

  it.each(cuts)("fades a cut at the $side from nothing to all of it", ({ cut, from, way }) => {
    const picture = soften(cut);
    const alphas = Array.from({ length: 120 }, (_, inward) =>
      alphaAt(picture, from[0]! + inward * way[0]!, from[1]! + inward * way[1]!),
    );
    expect(alphas[0]).toBeLessThanOrEqual(1);
    expect(alphas.at(-1)).toBe(255);
    const steps = alphas.slice(1).map((alpha, i) => alpha - alphas[i]!);
    // Never back, and no step an eye would take for a line.
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...steps)).toBeLessThan(10);
  });

  it("fades a short cut over less than a long one", () => {
    const reach = (picture: Pixels) => {
      let x = FRAME.left;
      while (alphaAt(picture, x, 250) < 250) x += 1;
      return x - FRAME.left;
    };
    const blade = reach(soften(box(FRAME.left, 300, 238, 262)));
    const hair = reach(soften(box(FRAME.left, 300, 100, 400)));
    expect(blade).toBeGreaterThan(25);
    expect(hair).toBeGreaterThan(blade * 1.5);
  });

  it("fades what's half transparent at the frame, too", () => {
    const picture = soften(box(FRAME.left, 300, 150, 350, 110));
    expect(alphaAt(picture, FRAME.left, 250)).toBeLessThanOrEqual(1);
    expect(alphaAt(picture, 250, 250)).toBe(110);
  });

  it("finds a cut whose own edge is rough", () => {
    // Solid only from a few pixels inside the frame, as the game leaves some of them.
    const picture = soften(box(FRAME.left + 9, 300, 150, 350));
    expect(alphaAt(picture, FRAME.left + 9, 250)).toBeLessThan(30);
  });

  it("leaves no line where a cut ends, either", () => {
    // A round shape, cut off at the left: it goes on beside the cut, just inside the frame.
    const round = (x: number, y: number) =>
      x >= FRAME.left && Math.hypot(x - 200, y - 250) < 150 ? 255 : 0;
    const picture = soften(round);
    expect(alphaAt(picture, FRAME.left, 250)).toBeLessThanOrEqual(1);
    let steepest = 0;
    for (let y = 100; y < 400; y++) {
      for (let x = FRAME.left; x < 200; x++) {
        if (!round(x, y) || !round(x, y + 1)) continue;
        const step = Math.abs(alphaAt(picture, x, y) - alphaAt(picture, x, y + 1));
        steepest = Math.max(steepest, step);
      }
    }
    expect(steepest).toBeLessThan(60);
  });

  it("changes nothing on an outline that ends by itself, near the frame or at the feet", () => {
    expect(changes(box(FRAME.left + 14, FRAME.right - 14, FRAME.top + 14, SIZE - 1))).toBe(0);
  });

  it("fades only around the cut", () => {
    // An arm that's cut off, and a foot that isn't.
    const arm = box(FRAME.left, 300, 100, 160);
    const foot = box(FRAME.left + 14, 300, 300, 400);
    const picture = soften((x, y) => arm(x, y) + foot(x, y));
    expect(alphaAt(picture, FRAME.left + 2, 130)).toBeLessThan(10);
    expect(alphaAt(picture, FRAME.left + 14, 350)).toBe(255);
  });

  it("clears the faint specks outside the frame, and leaves the colours alone", () => {
    const specks = (x: number, y: number) => (x >= 470 && y >= 440 ? 14 : 0);
    const picture = soften((x, y) => box(200, FRAME.right, 150, 350)(x, y) + specks(x, y));
    expect(alphaAt(picture, 480, 450)).toBe(0);
    const colours = new Set<string>();
    for (let at = 0; at < picture.data.length; at += 4) {
      colours.add(picture.data.subarray(at, at + 3).join());
    }
    expect([...colours]).toEqual(["200,90,30"]);
  });

  it("leaves a picture alone that isn't in the game's frame", () => {
    // Wider to the left, wider to the right, higher.
    expect(changes(box(20, 400, 100, 400))).toBe(0);
    expect(changes(box(100, 480, 100, 400))).toBe(0);
    expect(changes(box(200, 300, 5, 400))).toBe(0);
    // One that is in it changes.
    expect(changes(box(FRAME.left, 400, 100, 400))).toBeGreaterThan(0);
  });

  it("does the same at any size", () => {
    const half = soften(box(FRAME.left / 2, 150, 75, 175), SIZE / 2);
    const whole = soften(box(FRAME.left, 301, 150, 351));
    for (let x = FRAME.left / 2; x <= 150; x++) {
      expect(Math.abs(alphaAt(half, x, 125) - alphaAt(whole, 2 * x, 250))).toBeLessThan(12);
    }
  });
});

describe("convert", () => {
  const { data, width, height } = draw(box(FRAME.left, 300, 100, 400));
  const png = sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
  const read = async (webp: Buffer) => {
    const { data, info } = await sharp(webp).raw().toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  };

  it.each([PORTRAIT_SIZE, LARGE_PORTRAIT_SIZE])(
    "softens a portrait's cuts at %i pixels",
    async (size) => {
      const portrait = await read(await convert(await png, "characters", size));
      expect(portrait.width).toBe(size);
      const at = (x: number, y: number) =>
        alphaAt(portrait, Math.round((x * size) / SIZE), Math.round((y * size) / SIZE));
      expect(at(FRAME.left + 1, 250)).toBeLessThan(10);
      expect(at(192, 250)).toBe(255);
    },
  );

  it("makes the smaller portrait when no size is asked for", async () => {
    expect((await read(await convert(await png, "characters"))).width).toBe(PORTRAIT_SIZE);
  });

  it("leaves every other icon as it is", async () => {
    const perk = await read(await convert(await png, "perks"));
    expect(perk.width).toBe(128);
    expect(alphaAt(perk, 17, 62)).toBe(255);
  });

  it("takes a portrait saved in greys", async () => {
    const grey = await sharp(await png)
      .toColourspace("b-w")
      .png()
      .toBuffer();
    expect((await sharp(grey).metadata()).channels).toBe(2);
    const portrait = await read(await convert(grey, "characters"));
    expect(alphaAt(portrait, 41, 156)).toBeLessThan(10);
    expect(alphaAt(portrait, 120, 156)).toBe(255);
  });

  it("leaves a portrait saved without transparency as it is", async () => {
    const dark = { r: 60, g: 50, b: 40 };
    const solid = await sharp({
      create: { width: SIZE, height: SIZE, channels: 3, background: dark },
    })
      .png()
      .toBuffer();
    const { channels, isOpaque } = await sharp(await convert(solid, "characters")).stats();
    expect(isOpaque).toBe(true);
    for (const [i, colour] of Object.values(dark).entries()) {
      expect(Math.abs(channels[i]!.min - colour)).toBeLessThan(4);
      expect(Math.abs(channels[i]!.max - colour)).toBeLessThan(4);
    }
  });
});

describe("iconName", () => {
  const [small, large, another] = ["small", "large", "another"].map((words) => Buffer.from(words));

  it("is a new one when either of a portrait's files changes", () => {
    const name = iconName(small!, large!);
    expect(name).toMatch(/^[0-9a-f]{12}\.webp$/);
    expect(iconName(small!, large!)).toBe(name);
    expect(iconName(another!, large!)).not.toBe(name);
    expect(iconName(small!, another!)).not.toBe(name);
  });
});
