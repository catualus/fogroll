/**
 * Which characters the visitor owns, for the names of the perks (data.svelte.ts). The session has
 * the answer (session.ts) and puts it here itself, so the landing page, which names no perks but
 * the shrine's, comes without the session's code: until then it's read from what's saved.
 */
export const SETTINGS_KEY = "fogroll:settings";

/** The owned characters in the saved settings; null means all of them. */
export function savedOwned(): ReadonlySet<string> | null {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null") as {
      version?: unknown;
      owned?: unknown;
    } | null;
    const ids = saved?.version === 1 ? saved.owned : null;
    return Array.isArray(ids) && ids.every((id) => typeof id === "string") ? new Set(ids) : null;
  } catch {
    // Storage blocked, or a page being built.
    return null;
  }
}

class Owned {
  /** Reads the ids; null means all of them. */
  read = $state.raw<() => ReadonlySet<string> | null>(savedOwned);
}

export const owned = new Owned();
