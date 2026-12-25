/**
 * The game's own names and perk texts in another language, laid over the snapshot.
 */
import type { Snapshot, Translation } from "@fogroll/schema";

/**
 * The same data with another language's words; what the translation lacks stays English. The ids
 * stay, and with them every roll and link: it's only what's read that changes.
 */
export function translate(snapshot: Snapshot, { names, texts }: Translation): Snapshot {
  const named = <T extends { id: string; name: string | null }>(
    entries: Record<string, T>,
    words: Record<string, string> = {},
  ): Record<string, T> =>
    Object.fromEntries(
      Object.entries(entries).map(([id, entry]) => {
        const name = words[id];
        return [id, name === undefined ? entry : { ...entry, name }];
      }),
    );
  const perks = named(snapshot.perks, names.perks);
  for (const [id, perk] of Object.entries(perks)) {
    const descriptionHtml = texts[id];
    if (descriptionHtml !== undefined) perks[id] = { ...perk, descriptionHtml };
  }
  return {
    ...snapshot,
    characters: named(snapshot.characters, names.characters),
    perks,
    items: named(snapshot.items, names.items),
    powers: named(snapshot.powers, names.powers),
    addons: named(snapshot.addons, names.addons),
    offerings: named(snapshot.offerings, names.offerings),
    dlc: named(snapshot.dlc, names.dlc),
  };
}
