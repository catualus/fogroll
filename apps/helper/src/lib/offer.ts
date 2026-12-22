/**
 * What to make of an end scoreboard: whether its result is offered, and why not when it isn't.
 * Plain functions, so the rules that keep a match from being counted twice, or under another
 * match's side, can be tested on their own.
 *
 * A match is told apart by its scores (boardMark), so its scoreboard seen again later, or saved
 * by hotkey after the watcher saw it, is the same match and not another one to enter.
 */
import type { Role } from "@fogroll/schema";
import { sameBoard, type FateRow } from "@fogroll/scoreboard";
import type { Rules, StreakState } from "@fogroll/streak";
import { impliedCount, type Implied } from "./fate-samples.ts";
import { askFor } from "./labels.ts";

/** What was being played: a result is judged and kept by this, whatever is rolled since. */
export interface Playing {
  readonly side: Role | null;
  readonly rules: Rules | null;
  readonly loadout: string | null;
}

/** A match whose scoreboard was seen. */
export interface SeenMatch extends Playing {
  readonly mark: readonly number[];
  /** The survivors (0–3) who were out of the match when `mark` was taken. */
  readonly out: readonly number[];
  /** When its scoreboard was first seen. */
  readonly at: number;
  readonly declined: boolean;
}

/** What a scoreboard comes to. */
export type Offer =
  /** A count to enter. `likely`: a result entered just before it was seen is probably this one. */
  | ({ readonly kind: "enter"; readonly likely: boolean } & Implied)
  /** Some icons aren't known yet: the player says who escaped, and that settles the count. */
  | { readonly kind: "unnamed"; readonly likely: boolean }
  /** No win rules picked, or the side isn't known: nothing to judge a count by. */
  | { readonly kind: "rules" }
  /** The side or the win rules changed since: the count would be judged as another match's. */
  | { readonly kind: "changed" }
  /** Some survivors are still in the match. */
  | { readonly kind: "playing" }
  /** The rules ask whether you escaped, and the scoreboard doesn't say which survivor is you. */
  | { readonly kind: "yours" };

/** How long a scoreboard's result stays on offer. */
export const OFFER_FOR = 3 * 60 * 60 * 1000;
/**
 * A result entered this shortly before a scoreboard was first seen is probably its own: entered
 * by hotkey as the match ended. Hardly any match is played from start to end in that time.
 */
export const JUST_ENTERED = 3 * 60 * 1000;
/** How many matches are remembered: only the last few can still be on screen. */
const REMEMBERED = 5;

const outOf = (rows: readonly FateRow[]) => rows.filter((r) => r.marked).map((r) => r.row);

/**
 * `matches` (newest first) with the scoreboard just read at the front. One seen before keeps the
 * time it was first seen and what was being played then.
 */
export function noteBoard(
  matches: readonly SeenMatch[],
  board: { readonly mark: readonly number[]; readonly rows: readonly FateRow[] },
  playing: Playing,
  at: number,
): SeenMatch[] {
  const out = outOf(board.rows);
  const known = matches.find((m) => {
    const both = out.filter((row) => m.out.includes(row));
    // The killer's score is final once every survivor is out.
    return sameBoard(m.mark, board.mark, both.length === 4 ? undefined : both);
  });
  const { side, rules, loadout } = playing;
  const match: SeenMatch = known
    ? {
        ...known,
        ...(out.length >= known.out.length ? { mark: board.mark, out } : {}),
        at: Math.min(known.at, at),
      }
    : { mark: board.mark, out, at, declined: false, side, rules, loadout };
  return [match, ...matches.filter((m) => m !== known)].slice(0, REMEMBERED);
}

/** When the last match was entered (a void included); 0 with none. A reset isn't a match. */
export function lastMatchAt(streak: StreakState): number {
  return streak.log.findLast((entry) => entry.kind === "match")?.at ?? 0;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * What to offer for `match`, whose rows now read `rows`; null when there's nothing left to do:
 * its result was entered since, it was turned down, or it's too old.
 */
export function offerFor(
  match: SeenMatch | undefined,
  rows: readonly FateRow[],
  streak: StreakState,
  side: Role | null,
  now: number,
): Offer | null {
  if (!match || match.declined || now - match.at > OFFER_FOR) return null;
  const last = lastMatchAt(streak);
  if (last >= match.at) return null;
  if (outOf(rows).length < 4) return { kind: "playing" };
  // What the player is asked for next is always something that brings the result closer: the
  // icons last, once everything else about the match can be judged.
  const ask = askFor(streak.rules, side);
  if (ask === "call") return { kind: "rules" };
  // Rules or a side picked since there were none are what was asked for, not a change.
  if ((match.side && match.side !== side) || (match.rules && !same(match.rules, streak.rules))) {
    return { kind: "changed" };
  }
  if (ask === "escape") return { kind: "yours" };
  const likely = last > 0 && match.at - last < JUST_ENTERED;
  if (rows.some((r) => !r.read)) return { kind: "unnamed", likely };
  const count = impliedCount(rows, ask, streak.rules?.survivor.minEscapes ?? 1);
  return count ? { kind: "enter", likely, ...count } : { kind: "yours" };
}

/**
 * What's said of an offer (after the fates read), and the overlay's few words for it. `keys`: the
 * hotkey that enters the count on offer ("Ctrl+Alt+3"), when there's one.
 */
export function offerWords(offer: Offer, keys?: string | null): { said: string; notice: string } {
  switch (offer.kind) {
    case "enter":
      return offer.likely
        ? {
            said: "It looks like the match you just entered.",
            notice: "Scoreboard seen: looks already entered",
          }
        : {
            said: `That's ${offer.label}: enter it on the Run page.`,
            notice: `Scoreboard: ${offer.label}? ${keys ? `${keys} enters it` : "Enter it in the helper"}`,
          };
    case "unnamed":
      return offer.likely
        ? {
            said: "It looks like the match you just entered. Tick who escaped on the Run page, and the helper reads the next one by itself.",
            notice: "Scoreboard seen: looks already entered",
          }
        : {
            said: "Tick who escaped on the Run page to enter the result.",
            notice: "Scoreboard seen: tick who escaped in the helper",
          };
    case "rules":
      return {
        said: "Pick win rules on the Streak page, and the result is offered to you.",
        notice: "Scoreboard seen: pick win rules in the helper",
      };
    case "changed":
      return {
        said: "The side or the win rules changed since, so enter that match yourself.",
        notice: "Scoreboard seen: enter the result yourself",
      };
    case "playing":
      return {
        said: "Not everyone's fate shows yet, so there's no result to offer.",
        notice: "Scoreboard seen: not everyone's fate shows yet",
      };
    case "yours":
      return {
        said: "It doesn't say which survivor is you, so enter that match yourself.",
        notice: "Scoreboard seen: did you escape? Enter it yourself",
      };
  }
}
