/** What the overlay draws. The main window works it out and sends it over. */
import type { Mode, Outcome } from "@fogroll/streak";

export interface OverlayView {
  current: number;
  best: number;
  mode: Mode;
  character: { name: string; role: "survivor" | "killer"; portrait: string | null } | null;
  perks: { name: string; icon: string | null }[];
  /** The last few results, newest first. */
  recent: Outcome[];
  /** The latest result, to animate; `id` changes each time one is recorded. */
  last: { outcome: Outcome; id: number } | null;
  /** Overlay transparency, 0.4 to 1. */
  opacity: number;
  /** Size, 0.75 to 1.5; the window is resized to match. */
  scale: number;
}
