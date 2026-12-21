/**
 * Owned chapters from Steam. The Steam store keeps a list of everything on the signed-in account,
 * DLC included, at an undocumented address (it's how SteamDB's extension knows). The player opens
 * it in their own browser, signed in, and pastes the page here. Only the app ids in it are read;
 * nothing of the paste is kept or sent anywhere.
 */
import type { Snapshot } from "@fogroll/schema";
import type { Chapter } from "./roster.ts";

export const STEAM_OWNED_URL = "https://store.steampowered.com/dynamicstore/userdata/";

/** Dead by Daylight's own Steam app id. */
const DBD_APP_ID = 381210;

/**
 * The app ids in a pasted copy of Steam's owned-apps page (its `rgOwnedApps` list); null when the
 * text isn't that page. An empty set means Steam answered for no one: not signed in.
 */
export function steamOwnedApps(text: string): Set<number> | null {
  const list = /"rgOwnedApps"\s*:\s*\[([\d,\s]*)\]/.exec(text)?.[1];
  if (list === undefined) return fromViewer(text);
  const ids = list
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .map(Number)
    .filter((n) => Number.isSafeInteger(n) && n > 0);
  return new Set(ids);
}

/**
 * The app ids from a copy of a browser's JSON viewer (Firefox shows the page as a tree, and
 * copying that gives one "index: id" line per app rather than the raw text): the lines after
 * the rgOwnedApps key, up to the next key.
 */
function fromViewer(text: string): Set<number> | null {
  // The raw page has the key in quotes: that one was read above, or isn't Steam's list.
  if (text.includes('"rgOwnedApps"')) return null;
  const start = text.search(/\brgOwnedApps\b/);
  if (start < 0) return null;
  const after = text.slice(start + "rgOwnedApps".length);
  const next = after.search(/\brg[A-Z]\w*/);
  const section = next < 0 ? after : after.slice(0, next);
  const ids = [...section.matchAll(/^\s*\d+\s*[:\t ]\s*(\d+)\s*$/gm)]
    .map((match) => Number(match[1]))
    .filter((n) => Number.isSafeInteger(n) && n > 0);
  // No ids is only an answer when the viewer shows the list as empty.
  if (ids.length === 0 && !/^\s*[:\t ]?\s*\[\s*\]/.test(section)) return null;
  return new Set(ids);
}

export interface SteamOwnership {
  /** Whether the account has Dead by Daylight itself on Steam. */
  ownsGame: boolean;
  /** Chapters on the account. */
  owned: Chapter[];
  /** Chapters Steam sells that aren't on the account (perhaps bought in the game instead). */
  missing: Chapter[];
  /** Chapters with no known Steam app id: the paste says nothing about them. */
  unknown: Chapter[];
}

/** Sorts the chapters by what the owned apps say of them. The base game is left out. */
export function steamOwnership(
  snapshot: Snapshot,
  chapterList: readonly Chapter[],
  apps: ReadonlySet<number>,
): SteamOwnership {
  const result: SteamOwnership = {
    ownsGame: apps.has(DBD_APP_ID),
    owned: [],
    missing: [],
    unknown: [],
  };
  for (const chapter of chapterList) {
    if (chapter.id === "base") continue;
    const appId = snapshot.dlc[chapter.id]?.steamAppId ?? null;
    if (appId === null) result.unknown.push(chapter);
    else (apps.has(appId) ? result.owned : result.missing).push(chapter);
  }
  return result;
}

/**
 * The characters owned once Steam's answer is applied: the base game and the chapters on the
 * account, plus, for chapters Steam can't speak for, whoever was owned before. Chapters Steam
 * sells but doesn't list keep whoever was owned before too (bought in the game with shards or
 * Auric Cells, they're not on Steam's list), unless `untickMissing` says to take them away.
 */
export function ownedFromSteam(
  chapterList: readonly Chapter[],
  ownership: SteamOwnership,
  ownedBefore: (characterId: string) => boolean,
  { untickMissing = false }: { untickMissing?: boolean } = {},
): string[] {
  const base = chapterList.find((c) => c.id === "base")?.characters ?? [];
  const kept = (chapters: readonly Chapter[]) =>
    chapters.flatMap((c) => c.characters.map((ch) => ch.id).filter(ownedBefore));
  return [
    ...base.map((c) => c.id),
    ...ownership.owned.flatMap((c) => c.characters.map((ch) => ch.id)),
    ...kept(ownership.unknown),
    ...(untickMissing ? [] : kept(ownership.missing)),
  ];
}
