/**
 * A player's public Steam stats page for Dead by Daylight, read when they ask (the Rust side
 * fetches it, steam.rs): how many achievements they have, whose Adepts, and their hours in the
 * last two weeks. Steam's community pages don't carry lifetime hours or career stats without a
 * key; this is what a public profile shows anyone.
 */
import type { Character } from "@fogroll/schema";

export interface SteamAchievements {
  /** Achievements earned, of `total`. */
  earned: number;
  total: number;
  /** Characters whose Adept is earned, by id. */
  adepts: string[];
  /** Characters whose Adept Steam lists, earned or not, by id. */
  adeptsListed: string[];
  /** Hours played in the last two weeks; null when the page doesn't say. */
  recentHours: number | null;
}

export type SteamRead =
  | { ok: true; achievements: SteamAchievements }
  | { ok: false; reason: "private" | "not-found" | "no-game" | "unreadable"; message: string };

/** Adepts named otherwise than any word of the character's name: the word to look for. */
const ALIASES: Record<string, string> = {
  ash: "ashley",
  // Aestri Yazar and Baermar Uraz share one Adept; the roster lists Aestri.
  troupe: "aestri",
};

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/**
 * The character an achievement is the Adept of, by its English name ("Adept Jake", "Adept
 * Trapper"): the one whose name, or a word of it, is the name after "Adept". Null when it isn't an
 * Adept, or no one or more than one character fits.
 */
export function adeptCharacter(name: string, characters: readonly Character[]): Character | null {
  const who = /^Adept\s+(.+)$/i.exec(name.trim())?.[1];
  if (who === undefined) return null;
  const folded = fold(who);
  const word = ALIASES[folded] ?? folded;
  const fits = characters.filter((c) => {
    const full = fold(c.name).replace(/^the /, "");
    return full === word || full.split(/[\s"“”.]+/).includes(word);
  });
  return fits.length === 1 ? fits[0]! : null;
}

const cdata = (block: string, tag: string) =>
  new RegExp(`<${tag}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${tag}>`)
    .exec(block)?.[1]
    ?.trim();

/** Reads Steam's XML stats page. Never says "no Adepts" for an answer that's empty. */
export function readSteamStats(xml: string, characters: readonly Character[]): SteamRead {
  if (/<response>\s*<error>/.test(xml)) {
    const missing = /could not be found/i.test(cdata(xml, "error") ?? "");
    return missing
      ? {
          ok: false,
          reason: "not-found",
          message: "Steam has no profile by that name. Check the link or name.",
        }
      : {
          ok: false,
          reason: "unreadable",
          message: "Steam couldn't show that profile's stats. Try again later.",
        };
  }
  if (!/<playerstats>/.test(xml)) {
    return {
      ok: false,
      reason: "unreadable",
      message: "Steam didn't answer with the stats page. Try again later.",
    };
  }
  const privacy = cdata(xml, "privacyState");
  if (privacy !== undefined && privacy !== "public") {
    return {
      ok: false,
      reason: "private",
      message:
        "That profile is private, so Steam won't show its achievements. Make your profile and game details public on Steam, then check again.",
    };
  }

  const blocks = [
    ...xml.matchAll(/<achievement\b[^>]*\bclosed="([01])"[^>]*>([\s\S]*?)<\/achievement>/g),
  ];
  if (blocks.length === 0) {
    return {
      ok: false,
      reason: "no-game",
      message:
        "Steam shows no Dead by Daylight achievements for that profile. Its game details may be private, or it doesn't have the game.",
    };
  }
  const adepts = new Set<string>();
  const adeptsListed = new Set<string>();
  let earned = 0;
  for (const [, closed, block] of blocks) {
    const done = closed === "1";
    if (done) earned++;
    const character = adeptCharacter(cdata(block!, "name") ?? "", characters);
    if (!character) continue;
    adeptsListed.add(character.id);
    if (done) adepts.add(character.id);
  }
  const hours = cdata(xml, "hoursPlayed");
  const recentHours = hours === undefined ? null : Number(hours.replace(/,/g, ""));
  return {
    ok: true,
    achievements: {
      earned,
      total: blocks.length,
      adepts: [...adepts].sort(),
      adeptsListed: [...adeptsListed].sort(),
      recentHours: recentHours !== null && Number.isFinite(recentHours) ? recentHours : null,
    },
  };
}

/** A saved read's shape, checked, for settings.json; null when it isn't one. */
export function parseAchievements(value: unknown): SteamAchievements | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const ids = (x: unknown) =>
    Array.isArray(x) && x.every((id) => typeof id === "string") ? (x as string[]) : null;
  const adepts = ids(v.adepts);
  const adeptsListed = ids(v.adeptsListed);
  if (
    typeof v.earned !== "number" ||
    typeof v.total !== "number" ||
    adepts === null ||
    adeptsListed === null
  ) {
    return null;
  }
  return {
    earned: v.earned,
    total: v.total,
    adepts,
    adeptsListed,
    recentHours: typeof v.recentHours === "number" ? v.recentHours : null,
  };
}
