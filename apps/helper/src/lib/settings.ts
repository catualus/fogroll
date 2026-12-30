/**
 * What settings.json holds. Each part is read on its own: one that's missing, as in files from
 * before it was added, or that isn't what it should be gets its default, and the rest stand.
 */
import { DEFAULT_PREFS, parsePrefs, serializePrefs, type RollPrefs } from "@fogroll/engine";
import { isSecret } from "@fogroll/remote";
import { isLanguage, type LanguageCode } from "@fogroll/schema/languages";
import type { Corner } from "./bridge.ts";
import { isVersion } from "./changelog.ts";
import { parseAchievements, type SteamAchievements } from "./steam-profile.ts";

export interface OverlaySettings {
  enabled: boolean;
  /** Show only while the game is running. */
  autoHide: boolean;
  corner: Corner;
  scale: number;
  opacity: number;
}

/** Phone control: whether it's on, and the pairing secret phones were given (phone.svelte.ts). */
export interface PhoneSettings {
  enabled: boolean;
  secret: string | null;
}

/** The scoreboard watcher (watcher.rs): off unless the player turns it on. */
export interface WatchSettings {
  /** Looks for the end scoreboard by itself, and offers the result it shows. */
  on: boolean;
  /** Keeps a picture of each scoreboard seen, names hidden: the newest 10. */
  keep: boolean;
}

/** The Steam profile whose achievements were read (steam-profile.ts), and what they said. */
export interface SteamSaved {
  /** As the player typed it: a profile link, SteamID64 or custom name. */
  profile: string;
  achievements: SteamAchievements;
  /** When it was read, in ms. */
  checkedAt: number;
  /** In the Adept challenge, leave out characters with no Adept left to earn while others remain. */
  skipAdepts: boolean;
}

/** How long a chat vote can be open (vote.svelte.ts). */
export const VOTE_SECONDS: readonly number[] = [30, 45, 60, 90];
export interface VoteSettings {
  /** One of VOTE_SECONDS. */
  seconds: number;
}

/** What the game's names are in (language.svelte.ts). "game": the one it's played in. */
export type LanguageChoice = "game" | LanguageCode;

export interface Settings {
  overlay: OverlaySettings;
  phone: PhoneSettings;
  /** Owned characters, perk pool and filters, as last synced from the website. */
  prefs: RollPrefs;
  /** The first-run guide has been put away. */
  welcomed: boolean;
  /** Null until a profile is read. */
  steam: SteamSaved | null;
  watch: WatchSettings;
  language: LanguageChoice;
  /** The last version whose news was put away (news.svelte.ts). Null in files up to 0.2.10. */
  newsSeen: string | null;
  vote: VoteSettings;
}

export const DEFAULT_SETTINGS: Settings = {
  overlay: { enabled: true, autoHide: true, corner: "top-right", scale: 1, opacity: 0.92 },
  phone: { enabled: false, secret: null },
  prefs: DEFAULT_PREFS,
  welcomed: false,
  steam: null,
  watch: { on: false, keep: false },
  language: "game",
  newsSeen: null,
  vote: { seconds: 45 },
};

/** The file. Whatever was added after the first version is missing from older files. */
interface SettingsV1 {
  version: 1;
  overlay: OverlaySettings;
  phone?: PhoneSettings;
  /** As serializePrefs writes them. */
  prefs?: string;
  welcomed?: boolean;
  steam?: SteamSaved;
  watch?: WatchSettings;
  /** Missing while the names follow the game's. */
  language?: LanguageCode;
  newsSeen?: string;
  vote?: VoteSettings;
}

export function parseSettings(text: string | null): Settings {
  const saved = fieldsOf(text);
  return {
    overlay: overlayFrom(saved.overlay),
    phone: {
      enabled: saved.phone?.enabled === true,
      secret: isSecret(saved.phone?.secret) ? saved.phone.secret : null,
    },
    prefs: parsePrefs(typeof saved.prefs === "string" ? saved.prefs : null),
    welcomed: saved.welcomed === true,
    steam: steamFrom(saved.steam),
    watch: { on: saved.watch?.on === true, keep: saved.watch?.keep === true },
    language: isLanguage(saved.language) ? saved.language : "game",
    newsSeen: isVersion(saved.newsSeen) ? saved.newsSeen : null,
    vote: {
      seconds:
        VOTE_SECONDS.find((seconds) => seconds === saved.vote?.seconds) ??
        DEFAULT_SETTINGS.vote.seconds,
    },
  };
}

export function serializeSettings(settings: Settings): string {
  const { overlay, phone, prefs, welcomed, steam, watch, language, newsSeen, vote } = settings;
  return JSON.stringify({
    version: 1,
    overlay,
    phone,
    prefs: serializePrefs(prefs),
    ...(welcomed ? { welcomed } : {}),
    ...(steam ? { steam } : {}),
    ...(watch.on || watch.keep ? { watch } : {}),
    ...(language === "game" ? {} : { language }),
    ...(newsSeen ? { newsSeen } : {}),
    ...(vote.seconds === DEFAULT_SETTINGS.vote.seconds ? {} : { vote }),
  } satisfies SettingsV1);
}

/** The file's fields, none of them checked yet; none at all when it can't be read. */
function fieldsOf(text: string | null): Partial<SettingsV1> {
  try {
    const saved = JSON.parse(text ?? "null") as Partial<SettingsV1> | null;
    return saved?.version === 1 ? saved : {};
  } catch {
    return {};
  }
}

const CORNERS: readonly Corner[] = ["top-left", "top-right", "bottom-left", "bottom-right"];

function overlayFrom(saved: Partial<OverlaySettings> | null | undefined): OverlaySettings {
  const normal = DEFAULT_SETTINGS.overlay;
  const flag = (x: unknown, otherwise: boolean) => (typeof x === "boolean" ? x : otherwise);
  const between = (x: unknown, low: number, high: number, otherwise: number) =>
    typeof x === "number" && x >= low && x <= high ? x : otherwise;
  return {
    enabled: flag(saved?.enabled, normal.enabled),
    autoHide: flag(saved?.autoHide, normal.autoHide),
    corner: CORNERS.find((corner) => corner === saved?.corner) ?? normal.corner,
    scale: between(saved?.scale, 0.75, 1.5, normal.scale),
    opacity: between(saved?.opacity, 0.4, 1, normal.opacity),
  };
}

function steamFrom(saved: Partial<SteamSaved> | null | undefined): SteamSaved | null {
  const achievements = parseAchievements(saved?.achievements);
  if (typeof saved?.profile !== "string" || !achievements || typeof saved.checkedAt !== "number") {
    return null;
  }
  return {
    profile: saved.profile,
    achievements,
    checkedAt: saved.checkedAt,
    skipAdepts: saved.skipAdepts !== false,
  };
}
