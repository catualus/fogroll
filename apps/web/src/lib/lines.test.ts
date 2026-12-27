import { afterEach, describe, expect, it, vi } from "vitest";
import { breakName, type Place } from "./lines.ts";

/** Letters half as wide as they're high, and Asian ones as wide. */
const measure = (words: string) =>
  [...words].reduce((sum, letter) => sum + (letter > "\u2fff" ? 1 : 0.5), 0);
/** Room for 20 plain letters at the largest size, or 10 Asian ones, in one line or two. */
const PLACE: Place = { width: 400, height: 90, size: 40, leading: 1 };

/** The lines a name comes in. The names are made up; none is the game's. */
const lines = (name: string, lang = "en", place: Partial<Place> = {}, whole = false) =>
  breakName(name, { lang, whole }, measure, { ...PLACE, ...place }).text;
const size = (name: string, place: Partial<Place> = {}) =>
  breakName(name, { lang: "en" }, measure, { ...PLACE, ...place }).size;

afterEach(() => vi.unstubAllGlobals());

describe("how large a name gets", () => {
  it("is as large as its place allows, but no larger than it may be", () => {
    expect(size("Owl")).toBe(40);
    expect(size("Owl", { size: 90, height: 60 })).toBe(60);
    // One long word can't break: 40 letters in 400.
    expect(size("O".repeat(40))).toBe(20);
    // Two lines take the height of two.
    expect(size("Lantern Lantern Lantern", { height: 50 })).toBe(34);
    expect(size("Lantern Lantern Lantern Lantern Lantern", { height: 60 })).toBe(30);
  });

  it("takes another line only where that makes it a good deal larger", () => {
    // 21 letters in one line are nearly as large as they'd be in two.
    expect(lines("A lantern in the fog.")).toEqual(["A lantern in the fog."]);
    expect(lines("A lantern in the thick fog")).toEqual(["A lantern in", "the thick fog"]);
  });

  it("takes three at most", () => {
    const name = Array(12).fill("lantern").join(" ");
    expect(lines(name, "en", { height: 400 })).toHaveLength(3);
  });
});

describe("where a name breaks", () => {
  it("is after its colon, or else where its lines are about as long as each other", () => {
    expect(lines("Omen: A Lantern in the Fog")).toEqual(["Omen:", "A Lantern in the Fog"]);
    expect(lines("The Old Lantern of the Keeper")).toEqual(["The Old Lantern", "of the Keeper"]);
    // Not after the colon if that costs too much.
    expect(lines("Omen: The Lantern of the Old Keeper of the Fog")).toEqual([
      "Omen: The Lantern of the",
      "Old Keeper of the Fog",
    ]);
  });

  it("is never before a French colon or inside its quotation marks", () => {
    expect(lines("Présage lointain : La lanterne", "fr")).toEqual([
      "Présage lointain :",
      "La lanterne",
    ]);
    expect(lines("Le gardien et sa « Lanterne »", "fr")).toEqual([
      "Le gardien et",
      "sa « Lanterne »",
    ]);
  });

  it("may be after a hyphen", () => {
    expect(lines("Nebellaternen-Glasscherbe", "de")).toEqual(["Nebellaternen-", "Glasscherbe"]);
  });

  it("is only at the dots or spaces of a person's name", () => {
    expect(lines("アレクサンドラ・モントゴメリー", "ja", {}, true)).toEqual([
      "アレクサンドラ・",
      "モントゴメリー",
    ]);
    expect(lines("灯台守の番人", "ja", { width: 120 }, true)).toEqual(["灯台守の番人"]);
  });
});

describe("where a name in Japanese or Chinese breaks, which has no spaces", () => {
  it("is between two words, each with its ending", () => {
    expect(lines("古い灯台の番人が残した手紙", "ja", { width: 320 })).toEqual([
      "古い灯台の",
      "番人が残した手紙",
    ]);
    expect(lines("霧中燈塔守望者的舊提燈", "zh-TW", { width: 320 })).toEqual([
      "霧中燈塔守望者的",
      "舊提燈",
    ]);
    // What's behind a colon has nothing to do with the word before it.
    expect(lines("予感：ひかりの差す灯台", "ja", { width: 320 })).toEqual([
      "予感：",
      "ひかりの差す灯台",
    ]);
    // "For keepers" first, then what's for them.
    expect(lines("灯台守用手紙ランプ", "ja", { width: 240 })).toEqual(["灯台守用", "手紙ランプ"]);
    // Even if lines as long as each other would be larger.
    expect(lines("灯台見張番の手紙", "ja", { width: 160 })).toEqual(["灯台見張番の", "手紙"]);
    expect(lines("燈塔守望的提燈", "zh-TW", { width: 160 })).toEqual(["燈塔守望的", "提燈"]);
    expect(lines("燈塔守望鑰匙", "zh-TW", { width: 120 })).toEqual(["燈塔", "守望鑰匙"]);
  });

  it("is rather where the letters change than between two words in the same ones", () => {
    expect(lines("古いランタンケース", "ja", { width: 280 })).toEqual(["古い", "ランタンケース"]);
    // That's still better than a small name, or lines as long as each other.
    expect(lines("ランタンケース", "ja", { width: 160 })).toEqual(["ランタン", "ケース"]);
    expect(lines("オイルランプケース", "ja", { width: 200 })).toEqual(["オイル", "ランプケース"]);
  });

  it("is hardly ever next to a bit of a word that the browser doesn't know", () => {
    // It takes this one for "コル", "ネ", "リオ" and "ランタン".
    const name = "コルネリオランタン";
    expect(lines(name, "ja", { width: 250 })).toEqual([name]);
    expect(lines(name, "ja", { width: 160 })).toEqual(["コルネリオ", "ランタン"]);
  });

  it.each(["with", "without"])(
    "is never at a mark or a small letter, %s the browser's help",
    (help) => {
      if (help === "without") vi.stubGlobal("Intl", {});
      for (let width = 60; width <= 400; width += 20) {
        for (const name of [
          "灯台守の「フィヨルドッティ」、ジョー",
          "（霧笛）フェリーッチョのチェロ。",
          // The browser takes this one for "イン", "ヴ", "ィ", "ッ", "キ" and "ランプ".
          "インヴィッキランプ",
        ]) {
          const text = lines(name, "ja", { width, height: 400 });
          expect(text.join("")).toBe(name);
          for (const line of text) expect(line).not.toMatch(/^[」）、。ィョッーェャ]|[「（]$/u);
        }
      }
    },
  );

  it("is in good places in an older browser, too", () => {
    vi.stubGlobal("Intl", {});
    expect(lines("古い灯台の番人が残した手紙", "ja", { width: 320 })).toEqual([
      "古い灯台の",
      "番人が残した手紙",
    ]);
  });
});
