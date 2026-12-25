import { describe, expect, it } from "vitest";
import { fold, words } from "../src/lib/search.ts";

const finds = (name: string, query: string) =>
  words(query).every((word) => fold(name).includes(word));

describe("a search", () => {
  // Made-up names, with what's special about each language's letters.
  it.each([
    ["Zoë Vasquez", ["zoe", "ZOË", "vasquez zoe"]],
    ["Die Straßenfegerin", ["strassen", "straße", "STRASSE"]],
    ["„Müder“ Türsteher", ["muder tursteher", "müder", '"müder"', "„müder“"]],
    ["L’Œil du Cœur", ["l'oeil", "loeil", "l’œil", "coeur"]],
    ["Cri «\u00a0perçant\u00a0»", ["cri percant", "« perçant »"]],
    ["Łucja Żółć", ["lucja zolc", "ŁUCJA", "żółć"]],
    ["Ёлка: Ночь", ["елка ночь", "ЁЛКА"]],
    ["カタカナ・ナマエ", ["かたかな", "カタカナナマエ", "カタカナ・ナ", "ｶﾀｶﾅ", "なまえ かたかな"]],
    ["「漢字」の技：Ａ１", ["漢字の技", "「漢字」", "a1", "技:a"]],
    ["가나다-라마", ["가나", "가나다라", "라마 가나다", "ㄱ"]],
    ["《書名》‧某某•某", ["書名某", "某某某"]],
  ])("finds %s", (name, queries) => {
    for (const query of queries) expect(finds(name, query), query).toBe(true);
    expect(finds(name, "xyz")).toBe(false);
  });

  it("doesn't take one letter for another in the scripts without accents", () => {
    expect(finds("カタカナ", "カナタ")).toBe(false);
    expect(finds("漢字", "字漢")).toBe(false);
  });
});
