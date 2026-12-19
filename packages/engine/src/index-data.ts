/**
 * Lookup tables built once per snapshot, so each roll is cheap.
 */
import type { Character, Perk, Role, Snapshot } from "@fogroll/schema";

export interface EngineIndex {
  readonly snapshot: Snapshot;
  /** Ids Behaviour has temporarily disabled. Never rolled, whatever the settings. */
  readonly disabled: ReadonlySet<string>;
  /** Rollable characters per role, sorted by id so rolls don't depend on JSON key order. */
  readonly characters: Readonly<Record<Role, readonly Character[]>>;
  /** Rollable perks per role, sorted by id. */
  readonly perks: Readonly<Record<Role, readonly Perk[]>>;
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function createIndex(snapshot: Snapshot): EngineIndex {
  const disabled = new Set(snapshot.disabled.map((d) => d.id));
  const enabled = <T extends { id: string }>(items: T[]) =>
    items.filter((item) => !disabled.has(item.id)).sort(byId);

  const characters = Object.values(snapshot.characters);
  const perks = Object.values(snapshot.perks);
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
  };
}
