/**
 * The end scoreboard's layout and the check that a picture is one, on scoreboards drawn at
 * 1280 × 720 (test/boards.ts): none of the game's art.
 */
import { describe, expect, it } from "vitest";
import {
  boardMark,
  fateStrip,
  gameArea,
  isEndScoreboard,
  KEEP,
  nameFate,
  readFates,
  rereadFates,
  resample,
  sameBoard,
  withoutRivals,
  type Fate,
  type Rgba,
} from "../src/index.ts";
import {
  barred,
  board,
  darkEdges,
  dimmed,
  FOUR,
  H,
  ICONS,
  K,
  part,
  RED,
  redAround,
  W,
} from "./boards.ts";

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

describe("isEndScoreboard", () => {
  it("knows the end scoreboard: its title and fates", () => {
    expect(isEndScoreboard(board([ICONS[0]!, ICONS[1]!, ICONS[1]!, ICONS[2]!]))).toBe(true);
  });

  it("isn't fooled by the page before it, with the title but no fates", () => {
    expect(isEndScoreboard(board([null, null, null, null]))).toBe(false);
  });

  it("needs the title, and a dark red one isn't it", () => {
    expect(isEndScoreboard(board(FOUR, null))).toBe(false);
    expect(isEndScoreboard(board(FOUR, [80, 18, 20]))).toBe(false);
  });

  it("reads a title of any length, as in another language", () => {
    expect(isEndScoreboard(board(FOUR, RED, { titleWidth: 105 }))).toBe(true);
    expect(isEndScoreboard(board(FOUR, RED, { titleWidth: 480 }))).toBe(true);
  });

  it("takes no red area for the title: red round it is a red scene", () => {
    expect(isEndScoreboard(redAround(board(FOUR)))).toBe(false);
  });

  it("needs the rows' scores, all but one at most", () => {
    expect(isEndScoreboard(board(FOUR, RED, { scores: 4 }))).toBe(true);
    expect(isEndScoreboard(board(FOUR, RED, { scores: 3 }))).toBe(false);
    expect(readFates(board(FOUR, RED, { scores: 0 }), [])).toEqual([]);
  });

  it("finds it inside black bars, as on a 16:10 or 21:9 screen", () => {
    expect(isEndScoreboard(barred(board(FOUR), 40, 0))).toBe(true);
    expect(isEndScoreboard(barred(board(FOUR), 0, 160))).toBe(true);
  });

  it("finds it on a dimmer picture, judging white by the title", () => {
    expect(isEndScoreboard(dimmed(board(FOUR), 0.55, 0.7))).toBe(true);
    expect(isEndScoreboard(dimmed(board([null, null, null, null]), 0.55, 0.7))).toBe(false);
  });
});

/** `image` with two of the digits of `row`'s score drawn as "1"s where there were "0"s. */
function rescored(image: Rgba, row: number): Rgba {
  const data = new Uint8ClampedArray(image.data);
  const line = [396, 533, 670, 806, 943][row]!;
  for (const digit of [962, 984]) {
    for (let y = Math.round((line + 52) * K); y < (line + 80) * K; y++) {
      for (let x = Math.round(digit * K); x < (digit + 16) * K; x++) {
        const stroke = x >= (digit + 6) * K && x < (digit + 10) * K;
        data.set(stroke ? [180, 180, 180] : [46, 64, 80], (y * image.width + x) * 4);
      }
    }
  }
  return { ...image, data };
}

describe("boardMark", () => {
  const first = board(FOUR);
  const all = (from: Rgba) => [0, 1, 2, 3, 4].reduce(rescored, from);

  it("is the same for one match, dimmed, inside bars, or with fates still to come", () => {
    const later = board([ICONS[0]!, null, null, ICONS[2]!]);
    for (const image of [later, dimmed(first, 0.6, 0.7), barred(first, 40, 0)]) {
      expect(sameBoard(boardMark(first), boardMark(image))).toBe(true);
    }
  });

  it("differs when the scores do", () => {
    expect(sameBoard(boardMark(first), boardMark(all(first)))).toBe(false);
    expect(sameBoard(boardMark(first), [])).toBe(false);
  });

  it("can go by only the survivors who are out, whose scores have stopped", () => {
    const later = [1, 3, 4].reduce(rescored, first);
    const marks = [boardMark(first), boardMark(later)] as const;
    expect(sameBoard(...marks, [0, 2])).toBe(true);
    expect(sameBoard(...marks, [1, 3])).toBe(false);
    expect(sameBoard(...marks, [])).toBe(false);
  });
});

describe("withoutRivals", () => {
  it("lets a wrong name be put right: the icon reads as the new one from then on", () => {
    const image = board(FOUR);
    const rows = readFates(image, []);
    const wrong = [
      nameFate(image, rows[0]!, "killed"),
      nameFate(image, rows[1]!, "sacrificed"),
      nameFate(image, rows[3]!, "killed"),
    ];
    const right = nameFate(image, rows[0]!, "escaped");
    // Kept, the old name ties with the new one, and neither is read.
    expect(readFates(image, [...wrong, right])[0]!.read).toBeUndefined();
    const samples = [...withoutRivals(image, rows[0]!.box, "escaped", wrong), right];
    expect(samples).toHaveLength(3);
    expect(readFates(image, samples).map((r) => r.read?.fate)).toEqual([
      "escaped",
      "sacrificed",
      "sacrificed",
      "killed",
    ]);
  });
});

describe("fateStrip", () => {
  const names: Fate[] = ["escaped", "sacrificed", "sacrificed", "killed"];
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
    const rows = readFates(image, []);
    const strip = fateStrip(image, rows);
    expect(strip.image.data).toHaveLength(strip.image.width * strip.image.height * 4);
    expect(strip.image.data.length).toBeLessThan(image.data.length / 50);

    const taught = rows.filter((r) => r.marked);
    expect(taught.map((r) => r.row)).toEqual([0, 1, 3]);
    const samples = taught.map((r) => nameFate(image, r, names[r.row]!));
    for (const [i, row] of strip.rows.filter((r) => r.marked).entries()) {
      const { signature } = nameFate(strip.image, row, names[row.row]!);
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
  it("asks about every fate at first, then reads them once named", () => {
    const first = board([ICONS[0]!, ICONS[1]!, ICONS[1]!, ICONS[2]!]);
    const rows = readFates(first, []);
    expect(rows.map((r) => r.marked)).toEqual([true, true, true, true]);
    expect(rows.every((r) => r.read === undefined)).toBe(true);

    const names: Fate[] = ["escaped", "sacrificed", "sacrificed", "killed"];
    const samples = [0, 1, 3].map((i) => nameFate(first, rows[i]!, names[i]!));
    const next = board([ICONS[2]!, ICONS[0]!, null, ICONS[1]!]);
    expect(readFates(next, samples).map((r) => r.read?.fate)).toEqual([
      "killed",
      "escaped",
      undefined,
      "sacrificed",
    ]);
    expect(readFates(next, samples)[2]!.marked).toBe(false);
  });

  it("reads nothing from a picture that isn't the scoreboard", () => {
    expect(readFates(board([ICONS[0]!], null), [])).toEqual([]);
  });

  it("reads a part of the picture, given where the game is in it", () => {
    const plain = board(FOUR);
    const names: Fate[] = ["escaped", "sacrificed", "sacrificed", "killed"];
    const samples = readFates(plain, []).map((row) => nameFate(plain, row, names[row.row]!));
    // A 21:9 screen: the game starts 160 in; the helper keeps KEEP of its height from there.
    const wide = barred(plain, 0, 160);
    const area = gameArea(wide);
    const left = part(wide, area.x, Math.ceil(area.h * KEEP));
    const inPart = { ...area, x: 0 };
    expect(isEndScoreboard(left, inPart)).toBe(true);
    expect(readFates(left, samples, inPart).map((r) => r.read?.fate)).toEqual(names);
    // Without the area, the part alone doesn't show where the game is.
    expect(gameArea(part(wide, 0, 400))).toEqual({ x: 0, y: 0, w: 400, h: H });
  });

  it("reads fates inside black bars with samples named without them", () => {
    const plain = board(FOUR);
    const names: Fate[] = ["escaped", "sacrificed", "sacrificed", "killed"];
    const samples = readFates(plain, []).map((row) => nameFate(plain, row, names[row.row]!));
    for (const image of [barred(plain, 40, 0), barred(plain, 0, 160)]) {
      expect(readFates(image, samples).map((r) => r.read?.fate)).toEqual(names);
    }
  });
});
