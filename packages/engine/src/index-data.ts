/**
 * Lookup tables built once per snapshot, so each roll is cheap.
 */
import type { Addon, Character, Item, Offering, Perk, Role, Snapshot } from "@fogroll/schema";

export interface EngineIndex {
  readonly snapshot: Snapshot;
  /** Ids Behaviour has temporarily disabled. Never rolled, whatever the settings. */
  readonly disabled: ReadonlySet<string>;
  /** Rollable characters per role, sorted by id so rolls don't depend on JSON key order. */
  readonly characters: Readonly<Record<Role, readonly Character[]>>;
  /** Rollable perks per role, sorted by id. */
  readonly perks: Readonly<Record<Role, readonly Perk[]>>;
  /** Rollable survivor items, sorted by id. */
  readonly items: readonly Item[];
  /**
   * Rollable add-ons by what they attach to, sorted by id: `item:<itemType>` for item add-ons,
   * `power:<powerId>` for power add-ons.
   */
  readonly addons: ReadonlyMap<string, readonly Addon[]>;
  /** Rollable offerings, sorted by id. */
  readonly offerings: readonly Offering[];
  /** Killer id by power id. */
  readonly killerByPower: ReadonlyMap<string, Character>;
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export const itemAddonKey = (itemType: string) => `item:${itemType}`;
export const powerAddonKey = (powerId: string) => `power:${powerId}`;

export function createIndex(snapshot: Snapshot): EngineIndex {
  const disabled = new Set(snapshot.disabled.map((d) => d.id));
  const enabled = <T extends { id: string }>(items: T[]) =>
    items.filter((item) => !disabled.has(item.id)).sort(byId);

  const characters = Object.values(snapshot.characters);
  const perks = Object.values(snapshot.perks);

  const addons = new Map<string, Addon[]>();
  for (const addon of enabled(Object.values(snapshot.addons))) {
    const keys =
      addon.kind === "item"
        ? addon.itemType === null
          ? []
          : [itemAddonKey(addon.itemType)]
        : addon.parentIds.map(powerAddonKey);
    for (const key of keys) addons.set(key, [...(addons.get(key) ?? []), addon]);
  }

  const killerByPower = new Map<string, Character>();
  for (const character of characters) {
    if (character.role === "killer" && character.powerId !== null) {
      killerByPower.set(character.powerId, character);
    }
  }

  return {
    snapshot,
    disabled,
    characters: {
      survivor: enabled(characters.filter((c) => c.role === "survivor")),
      killer: enabled(characters.filter((c) => c.role === "killer")),
    },
    perks: {
      survivor: enabled(perks.filter((p) => p.role === "survivor")),
      killer: enabled(perks.filter((p) => p.role === "killer")),
    },
    items: enabled(Object.values(snapshot.items)),
    addons,
    offerings: enabled(Object.values(snapshot.offerings)),
    killerByPower,
  };
}
