/**
 * Rolling a loadout: a role, a character and four perks.
 *
 * Order of draws (fixed, so a seed always reproduces the same loadout):
 *   1. role, only when it isn't decided by the settings or a lock
 *   2. character, unless locked
 *   3. the unlocked perk slots, filled in slot order
 */
import type { Character, Perk, Role } from "@fogroll/schema";
import type { EngineIndex } from "./index-data.ts";
import { createRng, pickOne, sample } from "./rng.ts";

export const PERK_SLOTS = 4;
export const ROLES: readonly Role[] = ["survivor", "killer"];

export type RoleChoice = Role | "any";

/**
 * Which perks can be rolled:
 * - `all`: every perk of the role.
 * - `owned`: what you can actually equip: your owned characters' perks plus the general perks.
 */
export type PerkPool = "all" | "owned";

export interface RollSettings {
  role: RoleChoice;
  /** Characters you own. `null` means all of them. */
  ownedCharacterIds: ReadonlySet<string> | null;
  perkPool: PerkPool;
}

/** Slots to keep. A perk lock's array index is its slot. */
export interface Locks {
  characterId?: string | null;
  perkIds?: readonly (string | null | undefined)[];
}

export interface Loadout {
  role: Role;
  characterId: string;
  /** Always PERK_SLOTS long, unique, in slot order. */
  perkIds: string[];
}

export type RollError =
  | { code: "no-characters"; role: Role }
  | { code: "not-enough-perks"; role: Role; available: number; needed: number };

export type RollResult =
  | {
      ok: true;
      loadout: Loadout;
      /** Locks that were dropped: unknown or disabled ids, duplicates, or the other role's perks. */
      ignoredLocks: string[];
    }
  | { ok: false; error: RollError };

export interface RollOptions {
  /** Ids not to roll this time (used to make a single-slot re-roll actually change the slot). */
  exclude?: ReadonlySet<string>;
}

/** The set of perk ids the settings allow for a role. */
export function perkPoolFor(index: EngineIndex, settings: RollSettings, role: Role): Perk[] {
  const perks = index.perks[role];
  if (settings.perkPool === "all" || settings.ownedCharacterIds === null) return [...perks];

  const owned = settings.ownedCharacterIds;
  const allowed = new Set<string>();
  // All characters, not just rollable ones: a disabled character's perks are still yours.
  for (const character of Object.values(index.snapshot.characters)) {
    if (character.role === role && owned.has(character.id)) {
      for (const id of character.perkIds) allowed.add(id);
    }
  }
  return perks.filter((p) => p.ownerId === null || allowed.has(p.id));
}

/** The characters the settings allow for a role. */
export function characterPoolFor(
  index: EngineIndex,
  settings: RollSettings,
  role: Role,
): Character[] {
  const owned = settings.ownedCharacterIds;
  return index.characters[role].filter((c) => owned === null || owned.has(c.id));
}

interface Plan {
  role: Role;
  character: Character | undefined;
  characterCandidates: Character[];
  perkCandidates: Perk[];
  lockedPerks: (Perk | undefined)[];
  needed: number;
}

function plan(
  index: EngineIndex,
  settings: RollSettings,
  role: Role,
  lockedCharacter: Character | undefined,
  lockedPerks: (Perk | undefined)[],
  exclude: ReadonlySet<string>,
): Plan | RollError {
  const characterCandidates = lockedCharacter
    ? [lockedCharacter]
    : characterPoolFor(index, settings, role).filter((c) => !exclude.has(c.id));
  if (characterCandidates.length === 0) return { code: "no-characters", role };

  const lockedIds = new Set(lockedPerks.flatMap((p) => (p ? [p.id] : [])));
  const perkCandidates = perkPoolFor(index, settings, role).filter(
    (p) => !lockedIds.has(p.id) && !exclude.has(p.id),
  );
  const needed = PERK_SLOTS - lockedIds.size;
  if (perkCandidates.length < needed) {
    return { code: "not-enough-perks", role, available: perkCandidates.length, needed };
  }
  return {
    role,
    character: lockedCharacter,
    characterCandidates,
    perkCandidates,
    lockedPerks,
    needed,
  };
}

const isError = (value: Plan | RollError): value is RollError => "code" in value;

export function roll(
  index: EngineIndex,
  settings: RollSettings,
  seed: number,
  locks: Locks = {},
  options: RollOptions = {},
): RollResult {
  const rng = createRng(seed);
  const exclude = options.exclude ?? new Set<string>();
  const ignoredLocks: string[] = [];

  // Resolve locks against the snapshot; anything unusable is dropped and reported.
  let lockedCharacter: Character | undefined;
  if (locks.characterId) {
    const character = index.snapshot.characters[locks.characterId];
    if (character && !index.disabled.has(character.id)) lockedCharacter = character;
    else ignoredLocks.push(locks.characterId);
  }
  let lockedPerks: (Perk | undefined)[] = Array.from({ length: PERK_SLOTS }, (_, slot) => {
    const id = locks.perkIds?.[slot];
    if (!id) return undefined;
    const perk = index.snapshot.perks[id];
    if (perk && !index.disabled.has(perk.id)) return perk;
    ignoredLocks.push(id);
    return undefined;
  });
  const seen = new Set<string>();
  lockedPerks = lockedPerks.map((perk) => {
    if (!perk) return undefined;
    if (seen.has(perk.id)) {
      ignoredLocks.push(perk.id);
      return undefined;
    }
    seen.add(perk.id);
    return perk;
  });

  // A lock decides the role; then the settings; then a draw between the roles that can roll.
  let role: Role | undefined =
    lockedCharacter?.role ?? lockedPerks.find((p) => p !== undefined)?.role;
  if (role !== undefined) {
    lockedPerks = lockedPerks.map((perk) => {
      if (perk && perk.role !== role) {
        ignoredLocks.push(perk.id);
        return undefined;
      }
      return perk;
    });
  } else if (settings.role !== "any") {
    role = settings.role;
  }

  let chosen: Plan | RollError;
  if (role !== undefined) {
    chosen = plan(index, settings, role, lockedCharacter, lockedPerks, exclude);
  } else {
    const plans = ROLES.map((r) => plan(index, settings, r, undefined, lockedPerks, exclude));
    const viable = plans.filter((p): p is Plan => !isError(p));
    chosen = pickOne(rng, viable) ?? (plans[0] as RollError);
  }
  if (isError(chosen)) return { ok: false, error: chosen };

  const character = chosen.character ?? (pickOne(rng, chosen.characterCandidates) as Character);
  const drawn = sample(rng, chosen.perkCandidates, chosen.needed);
  const perkIds = chosen.lockedPerks.map((perk) => perk?.id ?? (drawn.shift() as Perk).id);

  return {
    ok: true,
    loadout: { role: chosen.role, characterId: character.id, perkIds },
    ignoredLocks,
  };
}

export type Slot = "character" | number;

/**
 * Re-rolls one slot and keeps everything else. The slot gets a different value when there is one
 * to give; otherwise it may come back unchanged.
 */
export function rerollSlot(
  index: EngineIndex,
  settings: RollSettings,
  current: Loadout,
  slot: Slot,
  seed: number,
): RollResult {
  const locks: Locks = {
    characterId: slot === "character" ? null : current.characterId,
    perkIds: current.perkIds.map((id, i) => (i === slot ? null : id)),
  };
  const currentValue = slot === "character" ? current.characterId : current.perkIds[slot];
  if (currentValue !== undefined) {
    const changed = roll(index, settings, seed, locks, { exclude: new Set([currentValue]) });
    if (changed.ok) return changed;
  }
  return roll(index, settings, seed, locks);
}

/** A short, human explanation of why a roll couldn't be made. */
export function describeRollError(error: RollError): string {
  switch (error.code) {
    case "no-characters":
      return `You have no ${error.role}s selected. Pick at least one ${error.role} in your settings.`;
    case "not-enough-perks":
      return `Only ${error.available} ${error.role} perk${error.available === 1 ? "" : "s"} can be rolled, but ${error.needed} ${error.needed === 1 ? "is" : "are"} needed. Select more ${error.role}s or allow all perks.`;
  }
}
