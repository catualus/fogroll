/**
 * A tiny, made-up upstream dataset in the same shape as dbd.tricky.lol's. It's synthetic on
 * purpose: tests need the structure, not Behaviour's text, and game data stays out of the repo.
 */
import type { Overrides } from "../src/overrides.ts";
import type { RawData } from "../src/upstream.ts";

const KILLER_ID = "268435456";

function perk(
  name: string,
  role: "survivor" | "killer",
  character: number | null,
  extra: Partial<RawData["perks"][string]> = {},
): RawData["perks"][string] {
  return {
    name,
    description: `${name} does a thing.`,
    role,
    character,
    categories: ["support"],
    tunables: null,
    teachable: 30,
    image: `/Game/UI/Icons/Perks/${name}`,
    ...extra,
  };
}

export function makeRaw(): RawData {
  return {
    versions: {
      characters: { version: "10.3.2", lastupdate: 3 },
      perks: { version: "10.3.2", lastupdate: 3 },
      items: { version: "10.3.0", lastupdate: 2 },
      addons: { version: "10.3.2", lastupdate: 3 },
      offerings: { version: "10.3.2", lastupdate: 3 },
      maps: { version: "9.4.1", lastupdate: 1 },
      dlc: { version: "10.3.2", lastupdate: 3 },
      archives: { version: "11.0.0", lastupdate: 9 },
    },
    characters: {
      "0": {
        id: "Runner",
        name: "Robin Runner",
        role: "survivor",
        difficulty: "easy",
        image: "UI/Icons/CharPortraits/Runner.png",
        item: null,
        dlc: null,
        perks: ["Sprint", "Hide", "Mend"],
      },
      "1": {
        id: "Guest",
        name: "Gale Guest",
        role: "survivor",
        difficulty: "hard",
        image: "UI/Icons/CharPortraits/Guest.png",
        item: null,
        // Upstream case differs from the dlc key "Licensed_Pack".
        dlc: "LICENSED_PACK",
        perks: ["Borrowed", "Lent", "Loaned"],
      },
      [KILLER_ID]: {
        id: "Trapper",
        name: "The Snarer",
        role: "killer",
        difficulty: "intermediate",
        image: "UI/Icons/CharPortraits/Snarer.png",
        item: "Item_Slasher_Snare",
        dlc: "OriginalPack",
        perks: ["Snap", "Lure", "Hunt"],
      },
    },
    perks: {
      Sprint: perk("Sprint", "survivor", 0, {
        description:
          "Gain {Keyword.Haste} of {Tunable.S01P01.HasteBoost}% for {Tunable.S01P01.Duration} seconds. Press {Input.ActivatableButton1}.",
        tunables: { hasteboost: [150, 150, 150], duration: [3] },
      }),
      Hide: perk("Hide", "survivor", 0),
      Mend: perk("Mend", "survivor", 0),
      Borrowed: perk("Borrowed", "survivor", 1),
      Lent: perk("Lent", "survivor", 1),
      Loaned: perk("Loaned", "survivor", 1),
      Luck: perk("Luck", "survivor", -1),
      Snap: perk("Snap", "killer", 268435456),
      Lure: perk("Lure", "killer", 268435456),
      Hunt: perk("Hunt", "killer", 268435456),
      Gloom: perk("Gloom", "killer", null, {
        description: "Lasts {Tunable.K00.MissingValue} seconds.",
      }),
    },
    items: {
      Item_Toolbox: {
        type: "item",
        item_type: "toolbox",
        name: "Toolbox",
        role: "survivor",
        rarity: "common",
        bloodweb: 1,
        event: null,
        image: "items/toolbox",
      },
      Item_Pickup: {
        type: "item",
        item_type: null,
        name: "Glowing Thing",
        role: "survivor",
        rarity: "none",
        bloodweb: 0,
        event: null,
        image: null,
      },
      Item_Turret: {
        type: "none",
        item_type: null,
        name: "Turret",
        role: "survivor",
        rarity: "none",
        bloodweb: 0,
        event: null,
        image: null,
      },
      Item_Slasher_Snare: {
        type: "power",
        item_type: null,
        name: "Snare Trap",
        role: "killer",
        rarity: "none",
        bloodweb: 0,
        event: null,
        image: "powers/snare",
      },
    },
    addons: {
      Addon_Toolbox_1: {
        type: "itemaddon",
        item_type: "toolbox",
        parents: [],
        name: "Spare Wrench",
        role: "survivor",
        rarity: "uncommon",
        bloodweb: 1,
        image: "addons/wrench",
      },
      Addon_Snare_1: {
        type: "poweraddon",
        item_type: null,
        parents: ["Item_Slasher_Snare"],
        name: "Rusty Spring",
        role: "killer",
        rarity: "rare",
        bloodweb: 1,
        image: "addons/spring",
      },
      Addon_Unnamed: {
        type: "poweraddon",
        item_type: null,
        parents: ["Item_Slasher_Snare"],
        name: "@#Addon_Unnamed_NAME",
        role: "killer",
        rarity: "rare",
        bloodweb: 1,
        image: null,
      },
    },
    offerings: {
      Off_Both: {
        type: "points",
        tags: null,
        name: "Shared Pudding",
        role: null,
        rarity: "common",
        retired: 0,
        image: null,
      },
      Off_Killer: {
        type: "world",
        tags: ["theme", "not_available_for_trapper"],
        name: "Dark Fog",
        role: "killer",
        rarity: "veryrare",
        retired: 1,
        image: null,
      },
    },
    maps: {
      Map_A: { name: "Old Farm", realm: "Farmlands", dlc: null, image: "maps/farm" },
      Map_B: { name: "Quiet Lab", realm: "Labs", dlc: "originalpack", image: "maps/lab" },
    },
    dlc: {
      Licensed_Pack: { name: "A Licensed Chapter", steamid: 123, time: 1_600_000_000 },
      OriginalPack: { name: "An Original Chapter", steamid: null, time: 0 },
      NewPack: { name: "@#DLC_NewPack_SHORT_NAME", steamid: null, time: null },
    },
    killswitch: [{ item: "Off_Killer", type: "offering" }],
  };
}

export function makeOverrides(): Overrides {
  return {
    text: {
      placeholders: {},
      inputs: { ActivatableButton1: "Ability 1 button" },
      keywords: {},
    },
    licensing: {
      licensedDlc: ["Licensed_Pack"],
      originalDlc: ["OriginalPack"],
      licensedCharacters: [],
    },
    offerings: { retired: [], event: [], permanent: ["Off_Both"] },
    perks: { generalNames: {}, categories: {} },
    characters: { names: {} },
    words: {
      de: {
        decimal: ",",
        inputs: { ActivatableButton1: "Knopf eins" },
        keywords: { Haste: "Tempo" },
      },
    },
  };
}

export const FIXED_NOW = new Date("2026-01-02T03:04:05.000Z");
export { KILLER_ID };
