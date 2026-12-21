/** What the overlay draws. The main window works it out and sends it over. */
import type { Mode, Result } from "@fogroll/streak";
import type { Corner } from "./bridge.ts";

export interface OverlayView {
  current: number;
  best: number;
  mode: Mode;
  /** The win rule for the side being played, in a few words. */
  rule: string;
  /** Null when the rules allow no lost matches. */
  lives: { left: number; max: number } | null;
  /** Hooks counted this match, when the rules need some; null otherwise. */
  hooks: { count: number; need: number } | null;
  /** Ironman progress: killers won with, out of all of them. */
  ironman: { beaten: number; total: number } | null;
  character: { name: string; role: "survivor" | "killer"; portrait: string | null } | null;
  perks: { name: string; icon: string | null }[];
  /** The challenge the loadout was rolled under, e.g. "Themed: Tracking"; null without one. */
  challenge: string | null;
  /** The last few results, newest first. */
  recent: Result[];
  /** The latest result, to animate; `id` changes each time one is recorded or changed. */
  last: { result: Result; id: number } | null;
  /** What a hotkey just did, shown for a few seconds in place of the results; null otherwise. */
  notice: { text: string; id: number } | null;
  /** How solid the card's background is, 0.4 to 1; the text and icons stay solid. */
  opacity: number;
  /** Size, 0.75 to 1.5; the window is resized to match. */
  scale: number;
  /** The screen corner the overlay sits in; the card keeps to that corner of its window. */
  corner: Corner;
}
