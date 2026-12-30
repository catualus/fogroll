import type { Snapshot } from "@fogroll/schema";
import { describe, expect, it } from "vitest";
import {
  canEquip,
  categoryLabel,
  filterPerks,
  perkCategories,
  perkEntries,
  plainText,
  type PerkFilter,
} from "../src/lib/perks.ts";

const perk = (
  id: string,
  name: string,
  ownerId: string | null,
  categories: string[],
  html = "",
) => ({
  id,
  name,
  role: "survivor",
  ownerId,
  categories,
  teachableLevel: null,
  descriptionHtml: html,
  iconAsset: "",
});

// Only the fields the perk browser reads.
const snapshot = {
  characters: { "1": { id: "1", name: "Zoë Vasquez", role: "survivor" } },
  perks: {
    kindred: perk("kindred", "Kindred", null, ["support"], "You see <em>Auras</em> of allies."),
    sprint: perk(
      "sprint",
      "Sprint Burst",
      "1",
      ["navigation"],
      "Break into a sprint.<br />Causes <b>Exhausted</b>.",
    ),
    old: perk("old", "Ace in the Hole", null, ["hinderance"], "Chests."),
    hag: { ...perk("hag", "Make Your Choice", null, []), role: "killer" },
    curly: { ...perk("curly", "Dead Man’s Switch", null, []), role: "killer" },
    straight: { ...perk("straight", "Franklin's Demise", null, []), role: "killer" },
    hyphen: { ...perk("hyphen", "All-Shaking Thunder", null, []), role: "killer" },
  },
  disabled: [{ id: "old", kind: "perk" }],
} as unknown as Snapshot;

const entries = perkEntries(snapshot, "survivor");
const none: PerkFilter = { query: "", show: "all", category: "", owned: null, banned: new Set() };
const names = (filter: Partial<PerkFilter>) =>
  filterPerks(entries, { ...none, ...filter }).map((e) => e.perk.name);

describe("the perk browser", () => {
  it("lists one side's perks by name, marking the disabled ones", () => {
    expect(entries.map((e) => e.perk.name)).toEqual(["Ace in the Hole", "Kindred", "Sprint Burst"]);
    expect(entries.find((e) => e.perk.id === "old")?.disabled).toBe(true);
    expect(entries.map((e) => e.owner?.name)).toEqual([undefined, undefined, "Zoë Vasquez"]);
  });

  it("finds a perk by both its names, when those without its character have it under another", () => {
    const sprint = { ...snapshot.perks["sprint"]!, generalName: "Quick Start" };
    const data = { ...snapshot, perks: { ...snapshot.perks, sprint } };
    const general = { ...sprint, name: "Quick Start", ownerId: null };
    const without = { ...data, perks: { ...data.perks, sprint: general } };
    for (const shown of [data, without]) {
      const list = perkEntries(shown, "survivor", data);
      for (const query of ["sprint burst", "quick start"]) {
        const found = filterPerks(list, { ...none, query });
        expect(found.map((e) => e.perk)).toEqual([shown.perks["sprint"]]);
      }
    }
  });

  it("finds perks by name, owner or effect, whatever the case or accents", () => {
    expect(names({ query: "sprint" })).toEqual(["Sprint Burst"]);
    expect(names({ query: "zoe" })).toEqual(["Sprint Burst"]);
    expect(names({ query: "AURAS allies" })).toEqual(["Kindred"]);
    expect(names({ query: "exhausted break" })).toEqual(["Sprint Burst"]);
    expect(names({ query: "nothing like this" })).toEqual([]);
  });

  it("finds perks however their apostrophes and hyphens are typed, or not", () => {
    const killers = perkEntries(snapshot, "killer");
    const found = (query: string) =>
      filterPerks(killers, { ...none, query }).map((e) => e.perk.name);
    for (const query of ["dead man's", "dead man’s", "dead mans"]) {
      expect(found(query), query).toEqual(["Dead Man’s Switch"]);
    }
    for (const query of ["franklin's", "franklin’s", "franklins"]) {
      expect(found(query), query).toEqual(["Franklin's Demise"]);
    }
    for (const query of ["all-shaking", "all shaking", "allshaking"]) {
      expect(found(query), query).toEqual(["All-Shaking Thunder"]);
    }
  });

  it("finds perks in another language by its words, and by the English names", () => {
    const german = {
      ...snapshot,
      characters: { "1": { ...snapshot.characters["1"], name: "Die Läuferin" } },
      perks: {
        ...snapshot.perks,
        sprint: perk("sprint", "Kurzer Spurt", "1", ["navigation"], "Du bist <b>erschöpft</b>."),
      },
    } as unknown as Snapshot;
    const found = (query: string) =>
      filterPerks(perkEntries(german, "survivor", snapshot), { ...none, query }).map(
        (e) => e.perk.name,
      );
    for (const query of ["spurt", "lauferin", "erschopft", "sprint burst", "zoe", "spurt zoe"]) {
      expect(found(query), query).toEqual(["Kurzer Spurt"]);
    }
    // Of the English, only the names: nobody looks for words of a text they can't see.
    expect(found("exhausted")).toEqual([]);
    expect(found("")).toEqual(["Ace in the Hole", "Kindred", "Kurzer Spurt"]);
  });

  it("filters by what you can equip, what you banned, and category", () => {
    expect(names({ show: "equip", owned: new Set() })).toEqual(["Ace in the Hole", "Kindred"]);
    expect(names({ show: "equip", owned: new Set(["1"]) })).toHaveLength(3);
    expect(names({ show: "banned", banned: new Set(["kindred"]) })).toEqual(["Kindred"]);
    expect(names({ category: "navigation" })).toEqual(["Sprint Burst"]);
    expect(canEquip(entries[2]!, null)).toBe(true);
  });

  it("names categories and reads effects as plain text", () => {
    expect(perkCategories(entries)).toEqual(["hinderance", "navigation", "support"]);
    expect(categoryLabel("hinderance")).toBe("Hindrance");
    expect(plainText("A<br />B <em>C</em><ul><li>d</li><li>e</li></ul>")).toBe("A B C d e");
  });
});
