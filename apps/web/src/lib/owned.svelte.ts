/**
 * Which characters the visitor owns, for the names of the perks (data.svelte.ts). The session has
 * the answer (session.ts) and puts it here itself, so the landing page, which names no perks, comes
 * without the session's code.
 */
class Owned {
  /** Reads the ids; null means all of them. */
  read = $state.raw<() => ReadonlySet<string> | null>(() => null);
}

export const owned = new Owned();
