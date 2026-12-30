/**
 * The perks of characters that aren't sold anymore. Those who own the character have them as they
 * always were; everyone else has the same perks as general ones, under other names.
 */
import type { Snapshot } from "@fogroll/schema";

/**
 * The characters whose perks are general ones for this player, as one string of ids: what it says
 * decides what `asOwned` returns, so the data is only laid out again when that changes. Empty for a
 * player who owns everyone (`owned` null).
 */
export function generalOwners(snapshot: Snapshot, owned: Iterable<string> | null): string {
  if (owned === null) return "";
  const has = new Set(owned);
  const missing = new Set<string>();
  for (const { ownerId, generalName } of Object.values(snapshot.perks)) {
    if (generalName !== undefined && ownerId !== null && !has.has(ownerId)) missing.add(ownerId);
  }
  return [...missing].sort().join(" ");
}

/**
 * The same data as a player without those characters (`generalOwners`) has it in the game. The ids
 * stay, so links, bans and locks mean the same perk for everyone. The general names are in English
 * in every language, so this goes over a translation, not under it.
 */
export function asOwned(snapshot: Snapshot, general: string): Snapshot {
  if (general === "") return snapshot;
  const owners = new Set(general.split(" "));
  const perks = Object.fromEntries(
    Object.entries(snapshot.perks).map(([id, perk]) => [
      id,
      perk.generalName !== undefined && perk.ownerId !== null && owners.has(perk.ownerId)
        ? { ...perk, name: perk.generalName, ownerId: null }
        : perk,
    ]),
  );
  return { ...snapshot, perks };
}
