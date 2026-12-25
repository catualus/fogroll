/**
 * The characters, in the order the game added them, for the roster wall and the portrait grids.
 */
import type { Character, Role, Snapshot } from "@fogroll/schema";
import { fold, words } from "./search.ts";

export interface RosterEntry {
  character: Character;
  /** "Base game" or the chapter's name. */
  chapter: string;
  /** Both names, folded for searching, and the English ones. */
  haystack: string;
}

export interface Chapter {
  id: string;
  name: string;
  characters: Character[];
}

/** The base game first, then chapters by release date. */
function chapterOrder(snapshot: Snapshot, dlcId: string | null): string {
  return dlcId === null ? "0000" : (snapshot.dlc[dlcId]?.releasedAt ?? "9999");
}

export function chapterName(snapshot: Snapshot, dlcId: string | null): string {
  if (dlcId === null) return "Base game";
  return snapshot.dlc[dlcId]?.name ?? "DLC";
}

/**
 * Everyone of one side, oldest first. With the names in another language, `english` is the data
 * they were laid over, for searches to find those names too.
 */
export function roster(snapshot: Snapshot, role: Role, english = snapshot): RosterEntry[] {
  return Object.values(snapshot.characters)
    .filter((character) => character.role === role)
    .sort(
      (a, b) =>
        chapterOrder(snapshot, a.dlcId).localeCompare(chapterOrder(snapshot, b.dlcId)) ||
        a.name.localeCompare(b.name),
    )
    .map((character) => {
      const chapter = chapterName(snapshot, character.dlcId);
      const searched = [
        character.name,
        chapter,
        english.characters[character.id]?.name,
        chapterName(english, character.dlcId),
      ];
      return { character, chapter, haystack: fold(searched.filter(Boolean).join(" ")) };
    });
}

/** Characters grouped by chapter, oldest first; survivors before killers within one. */
export function chapters(snapshot: Snapshot): Chapter[] {
  const byDlc = new Map<string, Character[]>();
  for (const character of Object.values(snapshot.characters)) {
    const key = character.dlcId ?? "";
    byDlc.set(key, [...(byDlc.get(key) ?? []), character]);
  }
  return [...byDlc]
    .map(([key, characters]) => ({
      id: key || "base",
      name: chapterName(snapshot, key || null),
      order: chapterOrder(snapshot, key || null),
      characters: characters.sort((a, b) =>
        a.role === b.role ? a.name.localeCompare(b.name) : a.role === "survivor" ? -1 : 1,
      ),
    }))
    .sort((a, b) => a.order.localeCompare(b.order) || a.name.localeCompare(b.name))
    .map(({ id, name, characters }) => ({ id, name, characters }));
}

/** Whether a search finds them, by their name and chapter. */
export function matches(entry: RosterEntry, query: string): boolean {
  return words(query).every((word) => entry.haystack.includes(word));
}
