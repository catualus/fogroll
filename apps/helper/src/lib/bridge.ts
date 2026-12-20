/** The Rust side's commands and events (src-tauri/src/lib.rs), typed. */
import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { OverlayView } from "./view.ts";

export type HelperFile = "streak.json" | "settings.json" | "data-cache.json";

export type HotkeyAction =
  "win" | "loss" | `count-${0 | 1 | 2 | 3 | 4}` | "hatch" | "void" | "undo" | "reroll" | "overlay";

export interface HotkeyStatus {
  action: HotkeyAction;
  keys: string;
  /** False when another program already holds these keys. */
  registered: boolean;
}

export interface GameStatus {
  running: boolean;
  store: "steam" | "epic" | "microsoft" | null;
  /** 0 exclusive fullscreen, 1 borderless, 2 windowed; null if the settings file wasn't found. */
  fullscreenMode: number | null;
}

export type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export const loadText = (name: HelperFile) => invoke<string | null>("load_text", { name });
export const saveText = (name: HelperFile, text: string) =>
  invoke<void>("save_text", { name, text });
export const gameStatus = () => invoke<GameStatus>("game_status");
export const hotkeyStatus = () => invoke<HotkeyStatus[]>("hotkey_status");
export const placeOverlay = (corner: Corner, scale: number) =>
  invoke<void>("place_overlay", { corner, scale });
export const setOverlayVisible = (visible: boolean) =>
  invoke<void>("set_overlay_visible", { visible });

export const onHotkey = (handler: (action: HotkeyAction) => void): Promise<UnlistenFn> =>
  listen<HotkeyAction>("hotkey", (event) => handler(event.payload));
export const onGame = (handler: (status: GameStatus) => void): Promise<UnlistenFn> =>
  listen<GameStatus>("game", (event) => handler(event.payload));

/** Main window → overlay: what to draw. The overlay asks for it when it loads. */
export const sendView = (view: OverlayView) => emitTo("overlay", "view", view);
export const onView = (handler: (view: OverlayView) => void): Promise<UnlistenFn> =>
  listen<OverlayView>("view", (event) => handler(event.payload));
export const askForView = () => emitTo("main", "overlay-ready");
export const onOverlayReady = (handler: () => void): Promise<UnlistenFn> =>
  listen("overlay-ready", handler);
