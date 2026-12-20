/**
 * This week's Shrine of Secrets, ready to show: shared by the website and the desktop helper.
 */
import type { Character, Perk, Shrine, Snapshot } from "@fogroll/schema";

export interface ShrineEntry {
  perk: Perk;
  /** The character who teaches it; null for a general perk. */
  owner: Character | null;
  /** Price in Iridescent Shards. */
  shards: number;
}

/** The shrine's perks, in the shrine's order, with their owners. Unknown perks are skipped. */
export function shrineEntries(snapshot: Snapshot, shrine: Shrine): ShrineEntry[] {
  return shrine.perks.flatMap(({ id, shards }) => {
    const perk = snapshot.perks[id];
    if (!perk) return [];
    const owner = perk.ownerId ? (snapshot.characters[perk.ownerId] ?? null) : null;
    return [{ perk, owner, shards }];
  });
}

/** The shrine if it's still open at `now` (ms), else null. */
export function openShrine(shrine: Shrine | null | undefined, now: number): Shrine | null {
  return shrine && Date.parse(shrine.start) <= now && now < Date.parse(shrine.end) ? shrine : null;
}

const HOUR = 3_600_000;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** How long until the shrine changes, in words: "3 days, 4 hours", "5 hours", "under an hour". */
export function shrineTimeLeft(shrine: Shrine, now: number): string {
  const hours = Math.floor((Date.parse(shrine.end) - now) / HOUR);
  if (hours < 1) return "under an hour";
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  if (days === 0) return plural(hours, "hour");
  return rest === 0 ? plural(days, "day") : `${plural(days, "day")}, ${plural(rest, "hour")}`;
}
