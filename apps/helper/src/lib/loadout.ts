/** The loadout on show: what a loadout's code stands for in the game data, and how it's said. */
import { addonSlot, challengeLabel, decodeLoadout, type Slot } from "@fogroll/engine";
import type { Character, Perk, Rarity } from "@fogroll/schema";
import { iconUrl, type GameData } from "./data.ts";

export interface ShownLoadout {
  character: Character;
  perks: Perk[];
  /** Each shown perk's slot in the loadout (a challenge can leave slots empty). */
  perkSlots: number[];
  /** What the challenge came to, e.g. "Themed: Tracking"; null without one. */
  challenge: string | null;
  /** Whether the label adds anything to a spoken loadout: a perk count doesn't. */
  sayChallenge: boolean;
  /** An Adept build: its perks come with the character, so there's nothing to change them to. */
  adept: boolean;
  /** Item or power, add-ons and offering, as name, icon and bloodweb rarity. */
  extras: {
    label: string;
    name: string;
    icon: string | null;
    rarity: Rarity;
    /** Null for what can't be re-rolled or banned on its own: a killer's power. */
    slot: Slot | null;
    /** What's in the slot; null for the power or no item. */
    id: string | null;
  }[];
}

/**
 * The loadout `code` names, looked up in the data; parts the data lacks are left out. Null without
 * the data or a character it knows.
 */
export function lookUp(data: GameData | null, code: string | null): ShownLoadout | null {
  const locks = code ? decodeLoadout(code) : null;
  if (!data || !locks?.characterId) return null;
  const { snapshot } = data.index;
  const character = snapshot.characters[locks.characterId];
  if (!character) return null;
  const perks: Perk[] = [];
  const perkSlots: number[] = [];
  (locks.perkIds ?? []).forEach((id, slot) => {
    const perk = id ? snapshot.perks[id] : undefined;
    if (perk) {
      perks.push(perk);
      perkSlots.push(slot);
    }
  });
  const extras: ShownLoadout["extras"] = [];
  if (character.role === "killer") {
    const power = character.powerId ? snapshot.powers[character.powerId] : undefined;
    if (power) {
      extras.push({
        label: "Power",
        name: power.name,
        icon: iconUrl(data.icons.powers[power.id]),
        rarity: "none",
        slot: null,
        id: null,
      });
    }
  } else {
    const item = locks.itemId ? snapshot.items[locks.itemId] : undefined;
    extras.push(
      item
        ? {
            label: "Item",
            name: item.name,
            icon: iconUrl(data.icons.items[item.id]),
            rarity: item.rarity,
            slot: "item",
            id: item.id,
          }
        : { label: "Item", name: "No item", icon: null, rarity: "none", slot: "item", id: null },
    );
  }
  (locks.addonIds ?? []).forEach((id, i) => {
    const addon = id ? snapshot.addons[id] : undefined;
    if (addon) {
      extras.push({
        label: "Add-on",
        name: addon.name,
        icon: iconUrl(data.icons.addons[addon.id]),
        rarity: addon.rarity,
        slot: addonSlot(i),
        id: addon.id,
      });
    }
  });
  const offering = locks.offeringId ? snapshot.offerings[locks.offeringId] : undefined;
  if (offering) {
    extras.push({
      label: "Offering",
      name: offering.name,
      icon: iconUrl(data.icons.offerings[offering.id]),
      rarity: offering.rarity,
      slot: "offering",
      id: offering.id,
    });
  }
  const challenge = locks.challenge ? challengeLabel(locks.challenge) : null;
  const sayChallenge = !!locks.challenge && locks.challenge.kind !== "fewer";
  const adept = locks.challenge?.kind === "adept";
  return { character, perks, perkSlots, challenge, sayChallenge, adept, extras };
}

/** The name of the character `code` was rolled with; empty when the data doesn't know them. */
export function characterName(data: GameData | null, code: string | null): string {
  const id = code ? decodeLoadout(code)?.characterId : null;
  return (id && data?.index.snapshot.characters[id]?.name) || "";
}

/** Whether two loadouts have the same perks in the same slots, whatever else changed. */
export function samePerks(one: string | null, other: string | null): boolean {
  const perks = (code: string | null) => (code ? decodeLoadout(code)?.perkIds : null)?.join();
  return one === other || perks(one) === perks(other);
}

/** The name of what's in one slot of the loadout on show: "no perk", "no add-on" when empty. */
export function nameIn(shown: ShownLoadout | null, slot: Slot): string {
  if (slot === "character") return shown?.character.name ?? "nobody";
  if (typeof slot === "number") {
    return shown?.perks[shown.perkSlots.indexOf(slot)]?.name ?? "no perk";
  }
  const extra = shown?.extras.find((e) => e.slot === slot);
  return extra?.id ? extra.name : `no ${slot.startsWith("addon-") ? "add-on" : slot}`;
}

/**
 * A loadout just rolled, as it's announced: with its perks, for someone who pressed a hotkey with
 * the window out of sight.
 */
export function loadoutWords(shown: ShownLoadout): string {
  const perks = shown.perks.length > 0 ? shown.perks.map((p) => p.name).join(", ") : "no perks";
  return words(shown, `, with ${perks}`);
}

/** What was announced, without a new loadout's perks: a phone shows them, and has little room. */
export function withoutPerks(said: string, shown: ShownLoadout | null): string {
  return shown ? said.replace(loadoutWords(shown), () => words(shown, "")) : said;
}

function words(shown: ShownLoadout, perks: string): string {
  const challenge = shown.sayChallenge ? ` ${shown.challenge}.` : "";
  return `New loadout: ${shown.character.name}${perks}.${challenge}`;
}
