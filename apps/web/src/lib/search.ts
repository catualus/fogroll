/**
 * Finding perks and characters by what people type: any case, with or without the accents, hyphens
 * and apostrophes. The game writes apostrophes both ways ("Dead Man’s Switch", "Franklin's
 * Demise"), and phones type the curly one where a PC's keyboard has the straight.
 */
export const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\p{M}\p{Pd}'‘’"“”]/gu, "")
    .toLowerCase();

/** The words of a search, each to be found somewhere in what's searched; none for an empty one. */
export const words = (query: string) => fold(query).split(/\s+/).filter(Boolean);

/** For the search fields: a phone would make everyday words of the names ("Nea" into "Near"). */
export const asTyped = { autocorrect: "off", autocapitalize: "off", spellcheck: false } as const;
