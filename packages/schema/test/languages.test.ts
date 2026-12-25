import { describe, expect, it } from "vitest";
import { isLanguage, LANGUAGES, matchLanguage } from "../src/languages.ts";

describe("matchLanguage", () => {
  it.each([
    ["en-GB", "en"],
    ["de", "de"],
    ["de-AT", "de"],
    ["fr-CA", "fr"],
    ["pl_PL", "pl"],
    ["ru", "ru"],
    ["ja-JP", "ja"],
    ["ko-KR", "ko"],
    ["pt-BR", "pt-BR"],
    ["pt", "pt-BR"],
    ["es", "es"],
    ["es-ES", "es"],
    ["zh-TW", "zh-TW"],
    ["zh-Hant", "zh-TW"],
    ["zh-Hant-HK", "zh-TW"],
    ["ZH-hk", "zh-TW"],
  ])("%s → %s", (tag, code) => {
    expect(matchLanguage(tag)).toBe(code);
  });

  // The game comes in these, but upstream has no words for them.
  it.each(["es-MX", "es-419", "zh", "zh-CN", "zh-Hans", "zh-Hans-HK", "it-IT", "tr", "th"])(
    "has nothing for %s",
    (tag) => {
      expect(matchLanguage(tag)).toBeNull();
    },
  );

  it("has nothing for a language the game doesn't have, or for no tag at all", () => {
    for (const tag of ["pt-PT", "sv", "", "-", "constructor"])
      expect(matchLanguage(tag)).toBeNull();
  });

  it("finds every language by its own code", () => {
    for (const { code } of LANGUAGES) expect(matchLanguage(code)).toBe(code);
  });
});

describe("isLanguage", () => {
  it("only takes a code as it's written in the list", () => {
    expect(isLanguage("pt-BR")).toBe(true);
    for (const other of ["pt", "PT-BR", "", null, undefined, 1])
      expect(isLanguage(other)).toBe(false);
  });
});
