/**
 * The OBS browser sources the helper serves: the whole card, or one piece of it. The size is the
 * layout's own, in pixels; a source of that size (or any multiple) shows it 1:1.
 */
export const STREAM_PIECES = [
  { id: "card", label: "Whole card", width: 360, height: 176 },
  { id: "streak", label: "Streak", width: 136, height: 176 },
  { id: "loadout", label: "Loadout", width: 280, height: 112 },
  { id: "results", label: "Last results", width: 168, height: 44 },
] as const;

export type StreamPiece = (typeof STREAM_PIECES)[number];
