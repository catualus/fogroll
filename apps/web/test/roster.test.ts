import type { Snapshot } from "@fogroll/schema";
import { describe, expect, it } from "vitest";
import { matches, roster } from "../src/lib/roster.ts";

/** Survivors with these names, each with a chapter of their own; only the fields the list reads. */
function snapshot(survivors: [name: string, chapter: string | null][]) {
  const all = survivors.map(([name, chapter], i) => ({ id: String(i), name, chapter }));
  return {
    characters: Object.fromEntries(
      all.map(({ id, name, chapter }) => [
        id,
        { id, name, role: "survivor", dlcId: chapter && `dlc-${id}` },
      ]),
    ),
    dlc: Object.fromEntries(
      all.map(({ id, chapter }) => [`dlc-${id}`, { name: chapter, releasedAt: `202${id}-01-01` }]),
    ),
  } as unknown as Snapshot;
}

const english = snapshot([
  ["Yun-Jin Lee", "All-Kill"],
  ["Élodie Rakoto", "Descend Beyond"],
  ["Hattie Flesher", "Of Flesh and Mud"],
  ["Zoe Aber", null],
]);
const names = (entries: ReturnType<typeof roster>, query: string) =>
  entries.filter((entry) => matches(entry, query)).map((entry) => entry.character.name);

describe("finding a character", () => {
  const entries = roster(english, "survivor");
  const found = (query: string) => names(entries, query);

  it("goes by name or chapter, whatever the case or accents", () => {
    expect(found("elodie")).toEqual(["Élodie Rakoto"]);
    expect(found("RAKOTO ")).toEqual(["Élodie Rakoto"]);
    expect(found("mud")).toEqual(["Hattie Flesher"]);
    expect(found("base game")).toEqual(["Zoe Aber"]);
    expect(found("mud elodie")).toEqual([]);
  });

  it("doesn't mind a hyphen, or the words the other way round", () => {
    for (const query of ["yun-jin", "yun jin", "yunjin", "lee yun", "all kill"]) {
      expect(found(query), query).toEqual(["Yun-Jin Lee"]);
    }
    expect(found("yun kate")).toEqual([]);
  });

  it("finds everyone when nothing is typed yet, the base game's first", () => {
    const everyone = ["Zoe Aber", "Yun-Jin Lee", "Élodie Rakoto", "Hattie Flesher"];
    expect(found("")).toEqual(everyone);
    expect(found("  ")).toEqual(everyone);
  });

  it("goes by the names in another language, and by the English ones too", () => {
    const translated = snapshot([
      ["李允珍", "皆殺"],
      ["Élodie Rakoto", "Hinab ins Jenseits"],
      ["Die Fleischerin", "Aus Matsch"],
      ["Zoe Aber", null],
    ]);
    const german = roster(translated, "survivor", english);
    for (const query of ["die fleischerin", "matsch", "hattie", "mud", "matsch hattie"]) {
      expect(names(german, query), query).toEqual(["Die Fleischerin"]);
    }
    expect(names(german, "李允")).toEqual(["李允珍"]);
    expect(names(german, "yunjin")).toEqual(["李允珍"]);
    expect(german[3]!.chapter).toBe("Aus Matsch");
  });
});
