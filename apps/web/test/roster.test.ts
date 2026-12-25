import type { Character } from "@fogroll/schema";
import { describe, expect, it } from "vitest";
import { matches } from "../src/lib/roster.ts";

const entry = (name: string, chapter: string) => ({ character: { name } as Character, chapter });

describe("finding a character", () => {
  const yunJin = entry("Yun-Jin Lee", "All-Kill");
  const elodie = entry("Élodie Rakoto", "Descend Beyond");
  const hag = entry("The Hag", "Of Flesh and Mud");

  it("goes by name or chapter, whatever the case or accents", () => {
    expect(matches(elodie, "elodie")).toBe(true);
    expect(matches(elodie, "RAKOTO ")).toBe(true);
    expect(matches(hag, "flesh")).toBe(true);
    expect(matches(hag, "elodie")).toBe(false);
  });

  it("doesn't mind a hyphen, or the words the other way round", () => {
    for (const query of ["yun-jin", "yun jin", "yunjin", "lee yun", "all kill"]) {
      expect(matches(yunJin, query), query).toBe(true);
    }
    expect(matches(yunJin, "yun kate")).toBe(false);
  });

  it("finds everyone when nothing is typed yet", () => {
    expect(matches(hag, "")).toBe(true);
    expect(matches(hag, "  ")).toBe(true);
  });
});
