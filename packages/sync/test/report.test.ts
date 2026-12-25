import { describe, expect, it } from "vitest";
import { normalize } from "../src/normalize.ts";
import { buildReport, diffSnapshots } from "../src/report.ts";
import { FIXED_NOW, makeOverrides, makeRaw } from "./fixture.ts";

const snapshotOf = (raw = makeRaw()) => normalize(raw, makeOverrides(), FIXED_NOW).snapshot;

describe("diffSnapshots", () => {
  it("lists added, removed and changed entities by name", () => {
    const before = snapshotOf();
    const raw = makeRaw();
    delete raw.maps["Map_A"];
    raw.maps["Map_C"] = { name: "New Swamp", realm: "Swamp", dlc: null, image: null };
    raw.items["Item_Toolbox"]!.rarity = "rare";
    raw.killswitch = [];
    const diff = diffSnapshots(before, snapshotOf(raw));

    expect(diff.maps.added).toEqual(["New Swamp (Map_C)"]);
    expect(diff.maps.removed).toEqual(["Old Farm (Map_A)"]);
    expect(diff.items.changed).toEqual(["Toolbox (Item_Toolbox)"]);
    expect(diff.perks).toEqual({ added: [], removed: [], changed: [] });
    expect(diff.disabledRemoved).toEqual(["offering:Off_Killer"]);
  });
});

describe("buildReport", () => {
  it("says when a snapshot was blocked and lists the errors", () => {
    const report = buildReport({
      snapshot: snapshotOf(),
      previous: null,
      languages: [],
      issues: [{ level: "error", code: "count.drop", message: "perks shrank" }],
      written: false,
    });
    expect(report).toContain("blocked by 1 error(s)");
    expect(report).toContain("- `count.drop` perks shrank");
    expect(report).toContain("| characters | 3 | 3 | 0 | 0 |");
    expect(report).not.toContain("## Translations");
  });

  it("lists the translations, and how much of each stays English", () => {
    const names = {
      characters: {},
      perks: {},
      items: {},
      powers: {},
      addons: {},
      offerings: {},
      dlc: {},
    };
    const report = buildReport({
      snapshot: snapshotOf(),
      previous: null,
      languages: [
        {
          translation: { version: 1, language: "de", names, texts: {} },
          state: "behind",
          missing: { names: 2, texts: 1 },
        },
      ],
      issues: [],
      written: true,
    });
    expect(report).toContain("| de | some from before the last update | 2 | 1 |");
  });
});
