/**
 * Display words for game data codes.
 */
import type { Rarity } from "@fogroll/schema";

/** The game's own rarity names. Patch 8.7.0 renamed ultra rare to visceral. */
const RARITY: Record<Rarity, string> = {
  common: "Common",
  uncommon: "Uncommon",
  rare: "Rare",
  veryrare: "Very rare",
  visceral: "Visceral",
  none: "",
};

const ITEM_TYPE: Record<string, string> = {
  fogvial: "fog vial",
  medkit: "med-kit",
};

/** "Very rare med-kit", "Common add-on": a rarity and a noun, as one phrase. */
export function rarityLabel(rarity: Rarity, noun: string): string {
  const word = RARITY[rarity];
  return word ? `${word} ${noun}` : noun.charAt(0).toUpperCase() + noun.slice(1);
}

export function itemTypeLabel(itemType: string): string {
  return ITEM_TYPE[itemType] ?? itemType;
}

const MONTHS =
  "January February March April May June July August September October November December".split(
    " ",
  );

/**
 * "December 24, 2026": the day of a date in UTC, as Intl.DateTimeFormat writes it in English. By
 * hand, as every page shows one while it starts, and getting Intl's going holds up a slow phone.
 */
export function longDate(date: string): string {
  const at = new Date(date);
  return `${MONTHS[at.getUTCMonth()]} ${at.getUTCDate()}, ${at.getUTCFullYear()}`;
}
