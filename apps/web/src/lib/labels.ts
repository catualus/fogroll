/**
 * Display words for game data codes.
 */
import type { Rarity } from "@fogroll/schema";

/** The game's own rarity names. Upstream calls the top rarity "visceral"; the game says ultra rare. */
const RARITY: Record<Rarity, string> = {
  common: "Common",
  uncommon: "Uncommon",
  rare: "Rare",
  veryrare: "Very rare",
  visceral: "Ultra rare",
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
