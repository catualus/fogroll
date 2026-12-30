/**
 * The perk browser's list: every perk of a side, with what it's searched by, and the filters.
 */
import type { Character, Perk, Role, Snapshot } from "@fogroll/schema";
import { fold, words } from "./search.ts";

export interface PerkEntry {
  perk: Perk;
  /** The character it belongs to; null for a general perk. */
  owner: Character | null;
  /** Behaviour has turned it off for now, so it's never rolled. */
  disabled: boolean;
  /** Name, owner and effect, folded for searching, and the English name and owner. */
  haystack: string;
}

/** What the list shows. */
export type PerkShow = "all" | "equip" | "banned";

export interface PerkFilter {
  query: string;
  show: PerkShow;
  /** A category, or "" for any. */
  category: string;
  /** Owned character ids; null means all of them. */
  owned: ReadonlySet<string> | null;
  banned: ReadonlySet<string>;
}

/** The effect as plain text: the description holds only b, em, br, ul and li. */
export function plainText(html: string): string {
  return html
    .replace(/<br\s*\/?>|<\/?(?:ul|li)>/g, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Every perk of a side, by name. With the names in another language, `english` is the data they
 * were laid over: guides and streams mostly use the English ones, so those are found too. A perk
 * with another name for those without its character is found by both.
 */
export function perkEntries(snapshot: Snapshot, role: Role, english = snapshot): PerkEntry[] {
  const disabled = new Set(snapshot.disabled.map((d) => d.id));
  return Object.values(snapshot.perks)
    .filter((perk) => perk.role === role)
    .map((perk) => {
      const owner = perk.ownerId === null ? null : (snapshot.characters[perk.ownerId] ?? null);
      const searched = [
        perk.name,
        owner?.name,
        plainText(perk.descriptionHtml),
        english.perks[perk.id]?.name,
        perk.generalName,
        owner && english.characters[owner.id]?.name,
      ];
      return {
        perk,
        owner,
        disabled: disabled.has(perk.id),
        haystack: fold(searched.filter(Boolean).join(" ")),
      };
    })
    .sort((a, b) => a.perk.name.localeCompare(b.perk.name));
}

/** Whether you can equip it: a general perk, or one of a character you own. */
export function canEquip(entry: PerkEntry, owned: ReadonlySet<string> | null): boolean {
  return entry.owner === null || owned === null || owned.has(entry.owner.id);
}

export function filterPerks(entries: readonly PerkEntry[], filter: PerkFilter): PerkEntry[] {
  const wanted = words(filter.query);
  return entries.filter(
    (entry) =>
      (filter.show !== "banned" || filter.banned.has(entry.perk.id)) &&
      (filter.show !== "equip" || canEquip(entry, filter.owned)) &&
      (filter.category === "" || entry.perk.categories.includes(filter.category)) &&
      wanted.every((word) => entry.haystack.includes(word)),
  );
}

/** The categories used by a side's perks, by name. */
export function perkCategories(entries: readonly PerkEntry[]): string[] {
  return [...new Set(entries.flatMap((e) => e.perk.categories))].sort();
}

export { categoryLabel } from "@fogroll/engine";

/** What a link to a perk's entry ends in: /perks/#perk-<id>. */
export const perkAnchor = (perkId: string) => `perk-${perkId}`;

/**
 * The element id of that entry. Another name than the link's, as the page scrolls there itself: a
 * browser that finds what a link names scrolls to it too, once everything has loaded.
 */
export const perkCard = (perkId: string) => `card-${perkId}`;
