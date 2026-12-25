import type { Translation } from "@fogroll/schema";
import { describe, expect, it } from "vitest";
import { createIndex, DEFAULT_PREFS, encodeLoadout, roll, rollSettingsFrom } from "../src/index.ts";
import { translate } from "../src/translate.ts";
import { makeSnapshot } from "./fixture.ts";

const snapshot = {
  ...makeSnapshot(),
  dlc: { d1: { id: "d1", name: null, steamAppId: null, releasedAt: null } },
};
/** Every name in reverse, so a list by name would come out the other way round. */
const reversed = (entries: Record<string, { id: string; name: string | null }>) =>
  Object.fromEntries(
    Object.values(entries).map(({ id, name }) => [id, [...(name ?? id)].reverse().join("")]),
  );
const translation: Translation = {
  version: 1,
  language: "de",
  names: {
    characters: reversed(snapshot.characters),
    perks: reversed(snapshot.perks),
    items: reversed(snapshot.items),
    powers: reversed(snapshot.powers),
    addons: reversed(snapshot.addons),
    offerings: reversed(snapshot.offerings),
    dlc: reversed(snapshot.dlc),
  },
  texts: { sg0: "<b>Tut etwas.</b>" },
};

describe("translate", () => {
  it("lays the names and texts over the data, and changes nothing else", () => {
    const before = structuredClone(snapshot);
    const german = translate(snapshot, translation);
    expect(snapshot).toEqual(before);
    expect(german.characters["s0"]).toEqual({ ...snapshot.characters["s0"], name: "0s retcarahC" });
    expect(german.perks["sg0"]).toEqual({
      ...snapshot.perks["sg0"],
      name: "0gs kreP",
      descriptionHtml: "<b>Tut etwas.</b>",
    });
    expect(german.items["medkit"]!.name).toBe("tikdem metI");
    expect(german.powers["power_k0"]!.name).toBe("0k rewoP");
    expect(german.addons["medkit_a0"]!.name).toBe("0a_tikdem no-ddA");
    expect(german.offerings["both_o0"]!.name).toBe("0o_htob gnireffO");
    expect(german.dlc["d1"]!.name).toBe("1d");
    expect(german.disabled).toBe(snapshot.disabled);
  });

  it("leaves in English what the translation doesn't have", () => {
    const { perks, dlc } = translation.names;
    const some: Partial<Translation["names"]> = {
      perks: { kg0: perks["kg0"]!, unknown: "?" },
      dlc,
    };
    const german = translate(snapshot, {
      ...translation,
      names: some as Translation["names"],
      texts: { unknown: "?" },
    });
    expect(german.perks["kg0"]!.name).toBe("0gk kreP");
    expect(german.perks["kg1"]).toBe(snapshot.perks["kg1"]);
    expect(german.perks).not.toHaveProperty("unknown");
    expect(german.items).toEqual(snapshot.items);
  });

  it("rolls the same builds in every language", () => {
    const english = createIndex(snapshot);
    const german = createIndex(translate(snapshot, translation));
    for (const role of ["survivor", "killer"] as const) {
      const settings = rollSettingsFrom(DEFAULT_PREFS, role);
      for (let seed = 0; seed < 50; seed++) {
        const [a, b] = [roll(english, settings, seed), roll(german, settings, seed)];
        expect(b).toEqual(a);
        if (a.ok && b.ok) expect(encodeLoadout(b.loadout)).toBe(encodeLoadout(a.loadout));
      }
    }
  });
});
