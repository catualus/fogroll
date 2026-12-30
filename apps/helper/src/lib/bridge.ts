/** The Rust side's commands and events (src-tauri/src/lib.rs), typed. */
import type { CardView } from "@fogroll/overlay/view.ts";
import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen, type UnlistenFn } from "@tauri-apps/api/event";

/** The helper's own version: "0.2.10". */
export { getVersion as helperVersion } from "@tauri-apps/api/app";

export type HelperFile =
  | "streak.json"
  | "history.json"
  | "settings.json"
  | "data-cache.json"
  | "words-cache.json"
  | "sync.json"
  | "fates.json";

export type HotkeyAction =
  | "win"
  | "loss"
  | `count-${0 | 1 | 2 | 3 | 4}`
  | "hook"
  | "hook-minus"
  | "hatch"
  | "gates"
  | "void"
  | "undo"
  | "reroll"
  | "overlay"
  | "scoreboard"
  | "vote";

export interface HotkeyStatus {
  action: HotkeyAction;
  /** Written the shortcut library's way, e.g. "control+alt+KeyW"; null when turned off. */
  keys: string | null;
  /** False when another program already holds these keys. */
  registered: boolean;
  /**
   * The keys also type a character on one of the player's keyboard layouts (Windows makes AltGr
   * out of Ctrl+Alt), so they only work while the game is in front.
   */
  typing: boolean;
  /** What's on a punctuation key on the player's own keyboard ("Ü"), as that differs so much. */
  sign?: string;
}

export interface GameStatus {
  running: boolean;
  store: "steam" | "epic" | "microsoft" | null;
  /** 0 exclusive fullscreen, 1 borderless, 2 windowed; null if the settings file wasn't found. */
  fullscreenMode: number | null;
  /** The language the game is played in, as its settings file writes it: "en", "pt-BR". */
  language: string | null;
  /** Whether the game's window is the one in front. */
  inFront: boolean;
}

export type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

/** What the overlay draws and where. The main window works it out (view.ts) and sends it over. */
export interface OverlayView extends CardView {
  /** The screen corner the overlay sits in; the card keeps to that corner of its window. */
  corner: Corner;
}

export const loadText = (name: HelperFile) => invoke<string | null>("load_text", { name });
/** The copy of a file from before its last save. */
export const loadBackup = (name: HelperFile) => invoke<string | null>("load_backup", { name });
/** The streak as it was before the first save of `day` ("2026-12-22"). */
export interface DailyCopy {
  day: string;
  text: string;
}
/** The streak's daily copies, newest first; the last two weeks of days it changed. */
export const streakCopies = () => invoke<DailyCopy[]>("streak_copies");
/** Renames a file that can't be read out of the way, so it isn't saved over. */
export const setAside = (name: HelperFile) => invoke<void>("set_aside", { name });

/** Each file's last save: the Rust side saves on several threads, so saves are queued here. */
const saving = new Map<HelperFile, Promise<unknown>>();

/** Saves a file; a file's saves land in the order they were asked for, the last one winning. */
export function saveText(name: HelperFile, text: string): Promise<void> {
  const done = (saving.get(name) ?? Promise.resolve())
    .catch(() => {})
    .then(() => invoke<void>("save_text", { name, text }));
  saving.set(name, done);
  return done;
}
/** Waits for every save asked for so far to land (or fail). */
export async function flushSaves(): Promise<void> {
  await Promise.allSettled([...saving.values()]);
}

/** Saves what the Rust side keeps (the window's place) before an update ends the helper. */
export const prepareUpdate = () => invoke<void>("prepare_update");
/**
 * A Steam profile's public Dead by Daylight stats page, as XML (steam-profile.ts reads it), from
 * a profile link, SteamID64 or custom name. Rejects with a message for the player.
 */
export const steamAchievements = (profile: string) =>
  invoke<string>("steam_achievements", { profile });

/** Whose Twitch chat can vote. The Rust side keeps the sign-in itself (twitch.rs). */
export interface TwitchStatus {
  /** Whether this helper can sign in to Twitch at all. */
  available: boolean;
  /** The channel that's signed in, by the name in its address. */
  login: string | null;
}
export const twitchStatus = () => invoke<TwitchStatus>("twitch_status");
/** The same, after asking Twitch whether the helper is still let in. */
export const twitchCheck = () => invoke<TwitchStatus>("twitch_check");
/** Begins signing in: the code to confirm on Twitch's page. Rejects with a message. */
export const twitchSignIn = () => invoke<string>("twitch_sign_in");
/**
 * Resolves once the code is confirmed, which can take minutes, or the sign-in is called off.
 * Rejects with a message when it won't be confirmed any more.
 */
export const twitchConfirmed = () => invoke<TwitchStatus>("twitch_confirmed");
/** Has the chat's messages sent to a connection to Twitch, by its session's ID (chat.ts). */
export const twitchListen = (session: string) => invoke<void>("twitch_listen", { session });
/** Signs out, or calls off a sign-in that waits. */
export const twitchSignOut = () => invoke<void>("twitch_sign_out");
/** Opens a web page in the browser: Twitch's for the sign-in that waits, or Fogroll's own. */
export const openPage = (page: "twitch" | "privacy") => invoke<void>("open_page", { page });

export const gameStatus = () => invoke<GameStatus>("game_status");

/** A picture of the game's window, saved for the scoreboard reader to learn from. */
export interface SavedScoreboard {
  path: string;
  width: number;
  height: number;
}
/** Rejects with a message for the player when the game can't be captured. */
export const saveScoreboard = () => invoke<SavedScoreboard>("save_scoreboard");
/** What capturing can do on this PC. */
export interface CaptureCapabilities {
  /** False where Windows draws a yellow border around the game while a picture is taken. */
  borderless: boolean;
}
export const captureCapabilities = () => invoke<CaptureCapabilities>("capture_capabilities");
export const openScoreboards = () => invoke<void>("open_scoreboards");
/** The newest saved scoreboard's file name, or null when none has been saved. */
export const latestScoreboard = () => invoke<string | null>("latest_scoreboard");
/** A saved scoreboard's PNG, by file name. */
export const scoreboardPicture = (name: string) =>
  invoke<ArrayBuffer>("scoreboard_picture", { name });
/**
 * Turns the scoreboard watcher on or off; `keep` saves each scoreboard it sees, names hidden, in
 * the scoreboards folder's "seen" folder.
 */
export const setWatching = (on: boolean, keep: boolean) =>
  invoke<void>("set_watching", { on, keep });
/** What the watcher is doing: "waiting" while the game isn't open, or is minimised. */
export type WatchStatus =
  | { state: "off" | "waiting" | "watching" }
  /** Windows won't let the game be captured; tried again every minute. */
  | { state: "refused"; why: string };
export const watchStatus = () => invoke<WatchStatus>("watch_status");
export const onWatch = (handler: (status: WatchStatus) => void): Promise<UnlistenFn> =>
  listen<WatchStatus>("watch", (event) => handler(event.payload));
/** A scoreboard the watcher saw: its picture waits, by id, for watchedPicture. */
export interface SeenScoreboard {
  id: number;
  /** The left of the game's picture, from its top left corner, at the game's full height. */
  width: number;
  height: number;
  /** How wide the game's whole picture is. */
  across: number;
  /** Which of the four survivors have a fate, top to bottom. */
  marked: [boolean, boolean, boolean, boolean];
}
/** The picture of scoreboard `id`, RGBA; given once, and never saved. */
export const watchedPicture = (id: number) => invoke<ArrayBuffer>("watched_picture", { id });
export const onScoreboard = (handler: (seen: SeenScoreboard) => void): Promise<UnlistenFn> =>
  listen<SeenScoreboard>("scoreboard", (event) => handler(event.payload));
export const hotkeyStatus = () => invoke<HotkeyStatus[]>("hotkey_status");
/** Another program took some of the keys, or is done with them. */
export const onHotkeys = (handler: (hotkeys: HotkeyStatus[]) => void): Promise<UnlistenFn> =>
  listen<HotkeyStatus[]>("hotkeys", (event) => handler(event.payload));
export const pauseHotkeys = () => invoke<void>("pause_hotkeys");
export const resumeHotkeys = () => invoke<HotkeyStatus[]>("resume_hotkeys");
/** Rejects with a message for the player when the keys can't be used. */
export const setHotkey = (action: HotkeyAction, keys: string | null) =>
  invoke<HotkeyStatus[]>("set_hotkey", { action, keys });
export const resetHotkeys = () => invoke<HotkeyStatus[]>("reset_hotkeys");
export interface DesktopStatus {
  /** Closing the window keeps the helper running in the tray. */
  closeToTray: boolean;
  /** Starts at sign-in, waiting in the tray. */
  startWithWindows: boolean;
}
export const desktopStatus = () => invoke<DesktopStatus>("desktop_status");
export const setCloseToTray = (on: boolean) => invoke<DesktopStatus>("set_close_to_tray", { on });
export const setStartWithWindows = (on: boolean) =>
  invoke<DesktopStatus>("set_start_with_windows", { on });
/** Puts the overlay in its corner, and says how much of its screen's width it takes there. */
export const placeOverlay = (corner: Corner, scale: number) =>
  invoke<number | null>("place_overlay", { corner, scale });
export const setOverlayVisible = (visible: boolean) =>
  invoke<void>("set_overlay_visible", { visible });

export interface StreamInfo {
  /** The OBS address without the piece, ending in "/"; null when the server isn't running. */
  base: string | null;
  /** Why it isn't running, for the player. */
  problem: string | null;
  /** True when an address given out before doesn't work now, as another program has its port. */
  oldTaken: boolean;
}
export const streamInfo = () => invoke<StreamInfo>("stream_info");
/** The old address stops working; returns the new one. */
export const newStreamToken = () => invoke<StreamInfo>("stream_new_token");
/** Main window → OBS browser sources: the same view the overlay window draws. */
export const sendStreamView = (view: OverlayView) => invoke<void>("stream_view", { view });

export const onHotkey = (handler: (action: HotkeyAction) => void): Promise<UnlistenFn> =>
  listen<HotkeyAction>("hotkey", (event) => handler(event.payload));
/** A hotkey pressed while the helper was starting, `ago` ms before it was asked for. */
export interface EarlyPress {
  action: HotkeyAction;
  ago: number;
}
/**
 * The hotkeys pressed while the helper was starting, oldest first; given once. onHotkey only
 * hears those pressed after this is asked, so listen first.
 */
export const earlyPresses = () => invoke<EarlyPress[]>("early_presses");
export const onGame = (handler: (status: GameStatus) => void): Promise<UnlistenFn> =>
  listen<GameStatus>("game", (event) => handler(event.payload));

/** Main window → overlay: what to draw. The overlay asks for it when it loads. */
export const sendView = (view: OverlayView) => emitTo("overlay", "view", view);
export const onView = (handler: (view: OverlayView) => void): Promise<UnlistenFn> =>
  listen<OverlayView>("view", (event) => handler(event.payload));
export const askForView = () => emitTo("main", "overlay-ready");
export const onOverlayReady = (handler: () => void): Promise<UnlistenFn> =>
  listen("overlay-ready", handler);
