import { describe, expect, it } from "vitest";
import { named } from "./data.ts";
import { characterName, loadoutWords, lookUp, nameIn, withoutPerks } from "./loadout.ts";
import { DATA, GERMAN } from "./test-data.ts";

/** A killer with an empty perk slot, a perk the data doesn't have, one add-on and an offering. */
const KILLER = "c=k0&p=kpk0_0..kg1.gone&a=power_k0_a1&o=killer_o1";
const SURVIVOR = "c=s0&p=sg0.sg1.sg2.sg3&i=medkit";

const shown = (code: string) => lookUp(DATA, code)!;
const extras = (code: string) => shown(code).extras.map((e) => [e.label, e.name, e.slot, e.id]);

describe("the loadout on show", () => {
  it("is nothing without a code, the data, or a character the data knows", () => {
    expect(lookUp(DATA, null)).toBeNull();
    expect(lookUp(null, KILLER)).toBeNull();
    expect(lookUp(DATA, "c=gone&p=kg0")).toBeNull();
    expect(lookUp(DATA, "not a loadout")).toBeNull();
  });

  it("leaves out what the data doesn't have, and knows which slot the rest are in", () => {
    const { character, perks, perkSlots } = shown(KILLER);
    expect(character.name).toBe("Character k0");
    expect(perks.map((p) => p.id)).toEqual(["kpk0_0", "kg1"]);
    expect(perkSlots).toEqual([0, 2]);
  });

  it("has a killer's power, which can't be rolled again, then the add-ons and offering", () => {
    expect(extras(KILLER)).toEqual([
      ["Power", "Power k0", null, null],
      ["Add-on", "Add-on power_k0_a1", "addon-0", "power_k0_a1"],
      ["Offering", "Offering killer_o1", "offering", "killer_o1"],
    ]);
  });

  it("has a survivor's item, or says there's none", () => {
    expect(extras(SURVIVOR)).toEqual([["Item", "Item medkit", "item", "medkit"]]);
    expect(extras("c=s0&p=sg0&i=none")).toEqual([["Item", "No item", "item", null]]);
  });

  it("knows an Adept build, whose perks are the character's own", () => {
    expect(shown("c=k0&p=kpk0_0.kpk0_1.kpk0_2&x=adept").adept).toBe(true);
    expect(shown("c=k0&p=kpk0_0.kpk0_1.kpk0_2").adept).toBe(false);
    expect(shown("c=k0&p=kg0&x=themed.tracking").adept).toBe(false);
  });

  it("has the icons from the site, where there are some", () => {
    const icons = { ...DATA.icons, items: { medkit: "items/medkit.webp" } };
    const [item] = lookUp({ ...DATA, icons }, SURVIVOR)!.extras;
    expect(item!.icon).toMatch(/^http.+\/icons\/items\/medkit\.webp$/);
    expect(shown(SURVIVOR).extras[0]!.icon).toBeNull();
  });
});

describe("how it's said", () => {
  it("names the character and perks, and the challenge unless it's only a perk count", () => {
    expect(loadoutWords(shown(KILLER))).toBe(
      "New loadout: Character k0, with Perk kpk0_0, Perk kg1.",
    );
    expect(loadoutWords(shown("c=k0&p=kg0&x=themed.tracking"))).toBe(
      "New loadout: Character k0, with Perk kg0. Themed: Tracking.",
    );
    expect(loadoutWords(shown("c=k0&p=&x=fewer.0"))).toBe(
      "New loadout: Character k0, with no perks.",
    );
    expect(shown("c=k0&p=&x=fewer.0").challenge).not.toBeNull();
  });

  it("leaves out the perks for a phone, and nothing else that was said", () => {
    const loadout = shown("c=k0&p=kg0.kg1&x=themed.tracking");
    const said = `Win recorded. Streak 4. ${loadoutWords(loadout)}`;
    const short = "Win recorded. Streak 4. New loadout: Character k0. Themed: Tracking.";
    expect(withoutPerks(said, loadout)).toBe(short);
    expect(withoutPerks("Win recorded. Streak 4.", loadout)).toBe("Win recorded. Streak 4.");
    expect(withoutPerks("Nothing to undo.", null)).toBe("Nothing to undo.");

    // Names with full stops and commas of their own.
    const german = lookUp(named(DATA, GERMAN, ""), "c=k0&p=kg0.kg1")!;
    expect(loadoutWords(german)).toBe(
      "New loadout: Fräulein Dr. k0, with K. o., Stufe kg0, K. o., Stufe kg1.",
    );
    expect(withoutPerks(loadoutWords(german), german)).toBe("New loadout: Fräulein Dr. k0.");
  });

  it("names what's in each slot, and says when there's nothing", () => {
    const names = (code: string) =>
      (["character", 0, 1, "item", "addon-0", "addon-1", "offering"] as const).map((slot) =>
        nameIn(shown(code), slot),
      );
    expect(names(KILLER)).toEqual([
      "Character k0",
      "Perk kpk0_0",
      "no perk",
      "no item",
      "Add-on power_k0_a1",
      "no add-on",
      "Offering killer_o1",
    ]);
    expect(names("c=s0&p=sg0&i=none").slice(3)).toEqual([
      "no item",
      "no add-on",
      "no add-on",
      "no offering",
    ]);
    expect(nameIn(null, "character")).toBe("nobody");
  });

  it("names a past match's character, or nobody when it isn't known", () => {
    expect(characterName(DATA, SURVIVOR)).toBe("Character s0");
    expect(characterName(DATA, "c=gone&p=")).toBe("");
    expect(characterName(DATA, null)).toBe("");
    expect(characterName(null, SURVIVOR)).toBe("");
  });
});
