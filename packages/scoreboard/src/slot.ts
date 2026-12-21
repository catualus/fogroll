/**
 * Whether a slot holds an icon at all. The matcher always names whatever comes closest, even in
 * a slot left empty, so its answer counts only when it's strong and well clear of the next.
 *
 * Measured on the first real scoreboard (1440p, PLAN.md §8.8): icons scored 0.65–0.84 and led the
 * next guess by 0.20–0.39; empty slots scored 0.31–0.46 and led by 0.02–0.10. The tile's colour
 * can't decide it: icon packs redraw the tiles, and the scoreboard's empty slots sit on a blue
 * panel that reads as a colour.
 */
import type { Match } from "./match.ts";

export interface FilledOptions {
  /** The least score an icon gets. */
  readonly score?: number;
  /** How far ahead of the next drawing it must be. */
  readonly lead?: number;
  /**
   * Which picture an id is drawn with. Some icons share one (Faint and Murky Reagent), and score
   * the same, so the lead is taken over the best candidate drawn differently. By default each id
   * is its own drawing.
   */
  readonly drawingOf?: (id: string) => string | undefined;
}

/** Defaults set from the first real scoreboard, halfway across the gap between the two. */
export const FILLED = { score: 0.55, lead: 0.15 } as const;

/**
 * Whether `matches` (best first, from `identify`) say the slot holds an icon. Asks for at least
 * two candidates' worth of matches to judge the lead; with one, only the score counts.
 */
export function filled(matches: readonly Match[], options: FilledOptions = {}): boolean {
  const [best] = matches;
  if (!best || best.score < (options.score ?? FILLED.score)) return false;
  const drawing = options.drawingOf ?? ((id: string) => id);
  const own = drawing(best.id) ?? best.id;
  const rival = matches.find((m) => (drawing(m.id) ?? m.id) !== own);
  return !rival || best.score - rival.score >= (options.lead ?? FILLED.lead);
}
