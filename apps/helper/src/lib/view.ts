/** What the overlay draws and where. The main window works it out and sends it over. */
import type { CardView } from "@fogroll/overlay/view.ts";
import type { Corner } from "./bridge.ts";

export interface OverlayView extends CardView {
  /** The screen corner the overlay sits in; the card keeps to that corner of its window. */
  corner: Corner;
}
