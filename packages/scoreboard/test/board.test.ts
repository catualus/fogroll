/**
 * The end scoreboard's layout and the check that a picture is one, on scoreboards drawn by
 * test/boards.ts: none of the game's art.
 */
import { describe, expect, it } from "vitest";
import {
  boardMark,
  fateStrip,
  findBoard,
  gameArea,
  KEEP,
  nameFate,
  readFates,
  rereadFates,
  resample,
  sameBoard,
  withoutRivals,
  type Fate,
  type FateSample,
  type Rgba,
} from "../src/index.ts";
import {
  alike,
  barred,
  board,
  darkEdges,
  dimmed,
  FOUR,
  H,
  ICONS,
  PALE,
  part,
  redAround,
  W,
} from "./boards.ts";

/** What `board(FOUR)`'s icons stand for in these tests. */
const NAMES: Fate[] = ["escaped", "sacrificed", "sacrificed", "killed"];

/** The four rows of the scoreboard in `image`, read with `samples`. */
const read = (image: Rgba, samples: readonly FateSample[] = []) =>
  readFates(image, findBoard(image)!, samples);

describe("gameArea", () => {
  it("is the whole picture without bars", () => {
    expect(gameArea(board(FOUR))).toEqual({ x: 0, y: 0, w: W, h: H });
  });

  it("is the 16:9 picture inside black bars", () => {
    expect(gameArea(barred(board(FOUR), 40, 0))).toEqual({ x: 0, y: 40, w: W, h: H });
    expect(gameArea(barred(board(FOUR), 0, 160))).toEqual({ x: 160, y: 0, w: W, h: H });
  });

  it("takes no dark edge for a bar: one side only, or not leaving 16:9", () => {
    expect(gameArea(darkEdges(board(FOUR), 160, "left"))).toEqual({ x: 0, y: 0, w: W, h: H });
    expect(gameArea(darkEdges(board(FOUR), 100, "both"))).toEqual({ x: 0, y: 0, w: W, h: H });
  });
});

describe("findBoard", () => {
  it.each([
    ["1280 × 720", { width: 1280, height: 720 }],
    ["2560 × 1440", { width: 2560, height: 1440 }],
    // Taller than 16:9, with no bars: the rows keep to the middle.
    ["1920 × 1200", { width: 1920, height: 1200 }],
  ])("finds it at every menu size the game has, at %s", (_, screen) => {
    for (const size of [70, 75, 80, 85, 90, 95, 100]) {
      const found = findBoard(board([ICONS[0]!, null, ICONS[1]!, ICONS[2]!], { ...screen, size }));
      expect(found).toMatchObject({ size, marked: [true, false, true, true], me: 4 });
    }
  });

  it("isn't fooled by the page before it, with the title but no fates", () => {
    expect(findBoard(board([null, null, null, null]))).toBeNull();
  });

  it("needs the title, and a dark red one isn't it", () => {
    expect(findBoard(board(FOUR, { title: null }))).toBeNull();
    expect(findBoard(board(FOUR, { title: [80, 18, 20] }))).toBeNull();
  });

  it("reads a title of any length, as in another language", () => {
    expect(findBoard(board(FOUR, { titleWidth: 124 }))).not.toBeNull();
    expect(findBoard(board(FOUR, { titleWidth: 565 }))).not.toBeNull();
  });

  it("takes no red area for the title: red round it is a red scene", () => {
    expect(findBoard(redAround(board(FOUR)))).toBeNull();
  });

  it("needs the rows' scores, all but one at most", () => {
    expect(findBoard(board(FOUR, { scores: alike(4) }))).not.toBeNull();
    expect(findBoard(board(FOUR, { scores: alike(3) }))).toBeNull();
    expect(findBoard(board(FOUR, { scores: [] }))).toBeNull();
  });

  it("leaves out one with a description open over its scores, not to be told from another", () => {
    const scores = alike(5, "001");
    expect(findBoard(board(FOUR, { scores }))).not.toBeNull();
    expect(findBoard(board(FOUR, { scores, described: true }))).toBeNull();
  });

  it("finds it inside black bars, as on a 16:10 or 21:9 screen", () => {
    expect(findBoard(barred(board(FOUR), 40, 0))).not.toBeNull();
    expect(findBoard(barred(board(FOUR), 0, 160))).not.toBeNull();
  });

  it("finds it on a dimmer picture, judging white by the title, and over a pale one", () => {
    expect(findBoard(dimmed(board(FOUR), 0.55, 0.7))).not.toBeNull();
    expect(findBoard(dimmed(board([null, null, null, null]), 0.55, 0.7))).toBeNull();
    expect(findBoard(board(FOUR, { ground: PALE }))).toMatchObject({ size: 100, me: 4 });
  });

  it("knows the player's own row by its white score", () => {
    for (const me of [0, 1, 2, 3, 4]) {
      expect(findBoard(board(FOUR, { me }))?.me).toBe(me);
      expect(findBoard(dimmed(board(FOUR, { me }), 0.6, 0.7))?.me).toBe(me);
    }
  });

  it("claims no row when none stands out", () => {
    expect(findBoard(board(FOUR, { me: null }))).toMatchObject({ size: 100, me: null });
  });
});

describe("boardMark", () => {
  const mark = (image: Rgba) => boardMark(image, findBoard(image)!);
  const first = board(FOUR);

  it("is the same for one match, dimmed, inside bars, or with fates still to come", () => {
    const later = board([ICONS[0]!, null, null, ICONS[2]!]);
    for (const image of [later, dimmed(first, 0.6, 0.7), barred(first, 40, 0)]) {
      expect(sameBoard(mark(first), mark(image))).toBe(true);
    }
  });

  it("differs when the scores do", () => {
    const other = board(FOUR, { scores: alike(5, "110") });
    expect(sameBoard(mark(first), mark(other))).toBe(false);
    expect(sameBoard(mark(first), [])).toBe(false);
  });

  it("can go by only the survivors who are out, whose scores have stopped", () => {
    const later = board(FOUR, { scores: ["000", "110", "000", "110", "110"] });
    const marks = [mark(first), mark(later)] as const;
    expect(sameBoard(...marks, [0, 2])).toBe(true);
    expect(sameBoard(...marks, [1, 3])).toBe(false);
    expect(sameBoard(...marks, [])).toBe(false);
  });

  it("tells one score from another by its first digit alone", () => {
    const scores = (first: string) => [first, ...alike(4, "01010")];
    const marks = ["01010", "11010", "1010"].map((s) => mark(board(FOUR, { scores: scores(s) })));
    const [a, b, short] = marks as [number[], number[], number[]];
    expect(sameBoard(a, a, [0])).toBe(true);
    expect(sameBoard(a, b, [0])).toBe(false);
    expect(sameBoard(a, short, [0])).toBe(false);
    // With all five to go by, one digit may be misread.
    expect(sameBoard(a, b)).toBe(true);
  });
});

describe("withoutRivals", () => {
  it("lets a wrong name be put right: the icon reads as the new one from then on", () => {
    const image = board(FOUR);
    const rows = read(image);
    const wrong = [
      nameFate(image, rows[0]!, "killed"),
      nameFate(image, rows[1]!, "sacrificed"),
      nameFate(image, rows[3]!, "killed"),
    ];
    const right = nameFate(image, rows[0]!, "escaped");
    // Kept, the old name ties with the new one, and neither is read.
    expect(read(image, [...wrong, right])[0]!.read).toBeUndefined();
    const samples = [...withoutRivals(image, rows[0]!.box, "escaped", wrong), right];
    expect(samples).toHaveLength(3);
    expect(read(image, samples).map((r) => r.read?.fate)).toEqual(NAMES);
  });
});

describe("fateStrip", () => {
  const drawn = board([ICONS[0]!, ICONS[1]!, null, ICONS[2]!]);
  /** `drawn` 1123 wide, in whole numbers as every picture is. */
  const resized = () => {
    const small = resample(drawn, { x: 0, y: 0, w: W, h: H }, 1123, Math.round((1123 * 9) / 16));
    return { ...small, data: Uint8ClampedArray.from(small.data) };
  };

  it.each([
    ["at its drawn size", drawn],
    // Where a box starts and ends between two pixels.
    ["at another size", resized()],
    ["inside black bars", barred(drawn, 40, 0)],
  ])("names and reads the icons as the whole picture does, %s", (_, image) => {
    const rows = read(image);
    const strip = fateStrip(image, rows);
    expect(strip.image.data).toHaveLength(strip.image.width * strip.image.height * 4);
    expect(strip.image.data.length).toBeLessThan(image.data.length / 50);

    const taught = rows.filter((r) => r.marked);
    expect(taught.map((r) => r.row)).toEqual([0, 1, 3]);
    const samples = taught.map((r) => nameFate(image, r, NAMES[r.row]!));
    for (const [i, row] of strip.rows.filter((r) => r.marked).entries()) {
      const { signature } = nameFate(strip.image, row, NAMES[row.row]!);
      expect(signature.every((v, at) => Math.abs(v - samples[i]!.signature[at]!) < 1e-6)).toBe(
        true,
      );
    }

    // Two of the three are known, so one icon is left unread both ways.
    const known = samples.slice(0, 2);
    const again = rereadFates(strip.image, strip.rows, known);
    for (const [i, row] of rereadFates(image, rows, known).entries()) {
      expect(again[i]!.read?.fate).toBe(row.read?.fate);
      expect(again[i]!.read?.score ?? 0).toBeCloseTo(row.read?.score ?? 0, 6);
      expect(withoutRivals(strip.image, again[i]!.box, "killed", known)).toEqual(
        withoutRivals(image, row.box, "killed", known),
      );
    }
    expect(again.map((r) => r.read?.fate)).toEqual(["escaped", "sacrificed", undefined, undefined]);
  });
});

describe("readFates", () => {
  const first = board(FOUR);
  const samples = read(first).map((row) => nameFate(first, row, NAMES[row.row]!));

  it("asks about every fate at first, then reads them once named", () => {
    const rows = read(first);
    expect(rows.map((r) => r.marked)).toEqual([true, true, true, true]);
    expect(rows.every((r) => r.read === undefined)).toBe(true);

    const next = read(board([ICONS[2]!, ICONS[0]!, null, ICONS[1]!]), samples);
    expect(next.map((r) => r.read?.fate)).toEqual(["killed", "escaped", undefined, "sacrificed"]);
    expect(next[2]!.marked).toBe(false);
  });

  it("reads a part of the picture, given where the game is in it", () => {
    // A 21:9 screen: the game starts 160 in; the helper keeps KEEP of its height from there.
    const wide = barred(first, 0, 160);
    const area = gameArea(wide);
    const left = part(wide, area.x, Math.ceil(area.h * KEEP));
    const found = findBoard(left, { ...area, x: 0 });
    expect(found).toMatchObject({ size: 100, me: 4 });
    expect(readFates(left, found!, samples).map((r) => r.read?.fate)).toEqual(NAMES);
    // Without the area, the part alone doesn't show where the game is.
    expect(gameArea(part(wide, 0, 400))).toEqual({ x: 0, y: 0, w: 400, h: H });
  });

  it("reads fates inside black bars, or at another menu size, with samples named without", () => {
    const others = [barred(first, 40, 0), barred(first, 0, 160), board(FOUR, { size: 85 })];
    for (const image of others) {
      expect(read(image, samples).map((r) => r.read?.fate)).toEqual(NAMES);
    }
  });
});
