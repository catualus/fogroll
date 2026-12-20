/**
 * The perk browser's list: every perk of a side, with what it's searched by, and the filters.
 */
import type { Character, Perk, Role, Snapshot } from "@fogroll/schema";

export interface PerkEntry {
  perk: Perk;
  /** The character it belongs to; null for a general perk. */
  owner: Character | null;
  /** Behaviour has turned it off for now, so it's never rolled. */
  disabled: boolean;
  /** Name, owner and effect, folded for searching. */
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

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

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

/** Every perk of a side, by name. */
export function perkEntries(snapshot: Snapshot, role: Role): PerkEntry[] {
  const disabled = new Set(snapshot.disabled.map((d) => d.id));
  return Object.values(snapshot.perks)
    .filter((perk) => perk.role === role)
    .map((perk) => {
      const owner = perk.ownerId === null ? null : (snapshot.characters[perk.ownerId] ?? null);
      return {
        perk,
        owner,
        disabled: disabled.has(perk.id),
        haystack: fold(`${perk.name} ${owner?.name ?? ""} ${plainText(perk.descriptionHtml)}`),
      };
    })
    .sort((a, b) => a.perk.name.localeCompare(b.perk.name));
}

/** Whether you can equip it: a general perk, or one of a character you own. */
export function canEquip(entry: PerkEntry, owned: ReadonlySet<string> | null): boolean {
  return entry.owner === null || owned === null || owned.has(entry.owner.id);
}

export function filterPerks(entries: readonly PerkEntry[], filter: PerkFilter): PerkEntry[] {
  const words = fold(filter.query).split(/\s+/).filter(Boolean);
  return entries.filter(
    (entry) =>
      (filter.show !== "banned" || filter.banned.has(entry.perk.id)) &&
      (filter.show !== "equip" || canEquip(entry, filter.owned)) &&
      (filter.category === "" || entry.perk.categories.includes(filter.category)) &&
      words.every((word) => entry.haystack.includes(word)),
  );
}

/** The categories used by a side's perks, by name. */
export function perkCategories(entries: readonly PerkEntry[]): string[] {
  return [...new Set(entries.flatMap((e) => e.perk.categories))].sort();
}

/** Upstream spells one of them "hinderance". */
const CATEGORY: Record<string, string> = { hinderance: "hindrance" };

export function categoryLabel(category: string): string {
  const word = CATEGORY[category] ?? category;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function ownerLabel(entry: PerkEntry): string {
  return entry.owner ? `${entry.owner.name}’s perk` : "General perk";
}

/** The element id of a perk's entry, which links point at: /perks/#perk-<id>. */
export const perkAnchor = (perkId: string) => `perk-${perkId}`;
