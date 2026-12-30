/**
 * What to make of an end scoreboard: whether its result is offered, and why not when it isn't.
 * Plain functions, so the rules that keep a match from being counted twice, or under another
 * match's side, can be tested on their own.
 *
 * A match is told apart by its scores (boardMark), so its scoreboard seen again later, or saved
 * by hotkey after the watcher saw it, is the same match and not another one to enter.
 */
import type { Role } from "@fogroll/schema";
import { sameBoard, type Fate, type FateRow } from "@fogroll/scoreboard";
import type { MatchDetails, Mode, Rules, StreakState } from "@fogroll/streak";
import type { HotkeyAction } from "./bridge.ts";
import { askFor, type Ask } from "./labels.ts";

/** What was being played: a result is judged and kept by this, whatever is rolled since. */
export interface Playing {
  readonly side: Role | null;
  readonly rules: Rules | null;
  readonly loadout: string | null;
  readonly mode: Mode;
}

/** What's read of a scoreboard, as far as an offer goes. */
export interface SeenBoard {
  readonly mark: readonly number[];
  readonly rows: readonly FateRow[];
  readonly me: number | null;
}

/** A match whose scoreboard was seen. */
export interface SeenMatch<B extends SeenBoard = SeenBoard> extends Playing {
  /** Its scoreboard, as seen with the most survivors out of the match. */
  readonly board: B;
  /** Your row, a survivor's (0–3) or the killer's (4), which says your side; null if not clear. */
  readonly me: number | null;
  /** When its scoreboard was first seen. No two matches' are the same. */
  readonly at: number;
  readonly declined: boolean;
  /** Its hooks, once those of the next match are being counted; null while they still are its. */
  readonly hooks: number | null;
  /**
   * The log's entry (its `at`) that's known to be this match's. `sure`: it can't be the next
   * match's either, entered before that one's scoreboard was seen.
   */
  readonly entry: { readonly at: number; readonly sure: boolean } | null;
}

/** A result the scoreboard shows, offered to enter. */
export interface Implied {
  /** What's recorded for it; hooks, which the player counts, come on top. */
  readonly details: MatchDetails;
  /** The hotkey that enters the same; null when none says just this. */
  readonly action: HotkeyAction | null;
  /** What the scoreboard shows: "3 kills", "1 escaped", "you escaped". */
  readonly label: string;
  /** The same, as something to enter: "3 kills", "1 escaped", "your escape". */
  readonly entry: string;
  /** What else to know, such as what a count leaves out; "" when nothing. */
  readonly note: string;
}

/** What a scoreboard comes to. */
export type Offer =
  /** A result to enter. `likely`: one entered just before it was seen is probably this match's. */
  | ({ readonly kind: "enter"; readonly likely: boolean } & Implied)
  /** Some icons aren't known yet: the player says what they mean, and that settles the result. */
  | { readonly kind: "unnamed"; readonly likely: boolean }
  /** No win rules picked, or the side isn't known: nothing to judge a result by. */
  | { readonly kind: "rules" }
  /** You played the side that isn't chosen. `fixed`: it can't be, as Ironman is killers only. */
  | { readonly kind: "side"; readonly played: Role; readonly fixed: boolean }
  /** The mode, side or win rules changed since: it would count in another streak, or be misjudged. */
  | { readonly kind: "changed" }
  /** A fate the result needs doesn't show yet, as while others are still in the match. */
  | { readonly kind: "playing" }
  /** The rules ask whether you escaped, and the scoreboard doesn't say. */
  | { readonly kind: "yours" };

/** How long a scoreboard's result stays on offer. */
export const OFFER_FOR = 3 * 60 * 60 * 1000;
/**
 * A result entered this shortly before a scoreboard was first seen is probably its own: entered by
 * hotkey as you died, with the others played on and watched. A match can be over in that time, but
 * then its result only takes a second press, where asking for one twice would count it twice.
 */
export const JUST_ENTERED = 10 * 60 * 1000;
/**
 * For this long after a scoreboard, what's entered or counted is still for its match: no other can
 * have been found, played and lost by then.
 */
export const SAME_MATCH = 3 * 60 * 1000;
/** How many matches are remembered: only the last few can still be on screen. */
const REMEMBERED = 5;

const outOf = (rows: readonly FateRow[]) => rows.filter((r) => r.marked).map((r) => r.row);

/** `playing`, put right by your own row: the side it says, and never the other side's loadout. */
function playedAs({ side, rules, loadout, mode }: Playing, me: number | null): Playing {
  const own = me === null ? side : me === 4 ? "killer" : "survivor";
  return { side: own, rules, loadout: side && side !== own ? null : loadout, mode };
}

/**
 * `matches` (the last one played first) with the scoreboard just read among them, by when it was
 * seen: a picture saved before goes behind the matches since. One seen before keeps the time it was
 * first seen and what was being played then.
 */
export function noteBoard<B extends SeenBoard>(
  matches: readonly SeenMatch<B>[],
  board: B,
  playing: Playing,
  at: number,
): SeenMatch<B>[] {
  const out = outOf(board.rows);
  const known = matches.find((m) => {
    if (m.me !== null && board.me !== null && m.me !== board.me) return false;
    const before = outOf(m.board.rows);
    const both = out.filter((row) => before.includes(row));
    // The killer's score is final once every survivor is out.
    return sameBoard(m.board.mark, board.mark, both.length === 4 ? undefined : both);
  });
  const me = board.me ?? known?.me ?? null;
  const others = matches.filter((m) => m !== known);
  let first = Math.min(known?.at ?? at, at);
  while (others.some((m) => m.at === first)) first++;
  const match: SeenMatch<B> = {
    ...playedAs(known ?? playing, me),
    board: !known || out.length >= outOf(known.board.rows).length ? board : known.board,
    me,
    at: first,
    declined: known?.declined ?? false,
    hooks: known?.hooks ?? null,
    entry: known?.entry ?? null,
  };
  return [match, ...others].sort((a, b) => b.at - a.at).slice(0, REMEMBERED);
}

/**
 * Whether `match`'s result is in the log: the entry known to be its own, or else one made after its
 * scoreboard and before the next match's, that isn't known to be another's.
 */
function isEntered(match: SeenMatch, matches: readonly SeenMatch[], { log }: StreakState) {
  const next = matches.findLast((m) => m.at > match.at)?.at ?? Infinity;
  return log.some(
    ({ kind, at }) =>
      kind === "match" &&
      (at === match.entry?.at ||
        (at >= match.at && at < next && !matches.some((m) => m.entry?.at === at))),
  );
}

/** Whether a result entered shortly before `match`'s scoreboard is probably its own. */
function isLikelyEntered(match: SeenMatch, matches: readonly SeenMatch[], { log }: StreakState) {
  return log.some(
    ({ kind, at }) =>
      kind === "match" &&
      at < match.at &&
      match.at - at < JUST_ENTERED &&
      !matches.some((m) => m !== match && m.entry?.sure && m.entry.at === at),
  );
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Your own escape or death, as a result. */
const yourOwn = (escaped: boolean): Implied => ({
  details: { side: "survivor", escaped },
  action: escaped ? "win" : "loss",
  label: escaped ? "you escaped" : "you died",
  entry: escaped ? "your escape" : "your death",
  note: "",
});

/**
 * The result `rows` give for what the rules ask, or what's missing for one (Offer's kinds). `me`
 * is your own row: your fate is final, whoever still plays, while a count needs all four.
 * Disconnects are left out of counts and said, since rules differ on them.
 */
function settle(
  rows: readonly FateRow[],
  ask: Exclude<Ask, "call">,
  me: number | null,
  minEscapes: number,
): Implied | "playing" | "unnamed" | "yours" {
  const own = rows.find((r) => r.row === me);
  const fate = own?.read?.fate;
  if (ask === "escape" && !own) return "yours";
  if (own && (ask === "escape" || ask === "either")) {
    if (!own.marked) return "playing";
    if (!fate) return "unnamed";
    if (fate === "escaped") return yourOwn(true);
    // Under "you or the team" it's up to how many escaped now.
    if (ask === "escape") return fate === "disconnected" ? "yours" : yourOwn(false);
  }

  if (outOf(rows).length < 4) return "playing";
  if (rows.some((r) => !r.read)) return "unnamed";
  const n = (...fates: Fate[]) => rows.filter((r) => fates.includes(r.read!.fate)).length;
  const count = ask === "kills" ? n("sacrificed", "killed", "died") : n("escaped");
  const action = `count-${count as 0 | 1 | 2 | 3 | 4}` as const;
  const left = n("disconnected");
  const without = left ? `${left} disconnected, not counted.` : "";
  if (ask === "kills") {
    const label = `${count} ${count === 1 ? "kill" : "kills"}`;
    const details: MatchDetails = { side: "killer", kills: count };
    return { details, action, label, entry: label, note: without };
  }

  // Whether you're one of them: your own row says, or everybody's fate was the same.
  const told = fate !== undefined && fate !== "disconnected";
  const alike = count === 0 || count === 4;
  const escaped = told ? fate === "escaped" : alike ? count === 4 : undefined;
  if (ask === "either" && escaped === undefined && count < minEscapes) return "yours";
  const you = told && !alike ? (escaped ? "You're one of them." : "You died.") : "";
  const label = `${count} escaped`;
  return {
    details: { side: "survivor", escapes: count, ...(escaped === undefined ? {} : { escaped }) },
    // Under "you or the team", a count entered by hotkey says that you died.
    action: ask === "either" && escaped === undefined ? null : action,
    label,
    entry: label,
    note: [you, without].filter(Boolean).join(" "),
  };
}

/**
 * What to offer for `match`, one of `matches`, whose rows now read `rows`; null when there's
 * nothing left to do: its result was entered since, it was turned down, or it's too old.
 */
export function offerFor(
  match: SeenMatch | undefined,
  rows: readonly FateRow[],
  streak: StreakState,
  side: Role | null,
  now: number,
  matches: readonly SeenMatch[] = match ? [match] : [],
): Offer | null {
  if (!match || match.declined || now - match.at > OFFER_FOR) return null;
  if (isEntered(match, matches, streak)) return null;
  // What the player is asked for next is always something that brings the result closer: the
  // icons last, once everything else about the match can be judged.
  const { rules, mode } = streak;
  const fixed = mode === "ironman";
  if (rules && match.me !== null && match.side && match.side !== side) {
    if (fixed || match.mode === mode) return { kind: "side", played: match.side, fixed };
  }
  // Its streak ended with its mode, whatever else is chosen by now.
  if (match.mode !== mode) return { kind: "changed" };
  const ask = askFor(rules, side);
  if (!rules || ask === "call") return { kind: "rules" };
  // Rules or a side picked since there were none are what was asked for, not a change.
  if ((match.side && match.side !== side) || (match.rules && !same(match.rules, rules))) {
    return { kind: "changed" };
  }
  const result = settle(rows, ask, match.me, rules.survivor.minEscapes);
  if (result === "playing" || result === "yours") return { kind: result };
  const likely = isLikelyEntered(match, matches, streak);
  return result === "unnamed" ? { kind: result, likely } : { kind: "enter", likely, ...result };
}

/** A match before the last one whose result still isn't in, and that result; null if not known. */
export interface Missed<B extends SeenBoard = SeenBoard> {
  readonly match: SeenMatch<B>;
  readonly result: Implied | null;
}

/**
 * The matches before the last one that nothing was entered for, oldest first. They're judged by the
 * side they were played as, whichever is chosen by now. Those only the player can settle are left
 * out, as that was said when they were seen. `rowsOf` reads a scoreboard's rows as of now.
 */
export function missedOf<B extends SeenBoard>(
  matches: readonly SeenMatch<B>[],
  rowsOf: (board: B) => readonly FateRow[],
  streak: StreakState,
  side: Role | null,
  now: number,
): Missed<B>[] {
  return matches
    .slice(1)
    .reverse()
    .flatMap((match) => {
      const played = match.side ?? side;
      // Played in another mode, or not part of an Ironman run: it isn't this streak's.
      if (streak.log.some((e) => e.kind === "reset" && e.reason === "mode" && e.at > match.at)) {
        return [];
      }
      if (streak.mode === "ironman" && played !== "killer") return [];
      const offer = offerFor(match, rowsOf(match.board), streak, played, now, matches);
      if ((offer?.kind !== "enter" && offer?.kind !== "unnamed") || offer.likely) return [];
      return [{ match, result: offer.kind === "enter" ? offer : null }];
    });
}

/** The match a result is for; `sure` as in SeenMatch's `entry`. */
export interface SeenFor<B extends SeenBoard = SeenBoard> {
  readonly match: SeenMatch<B>;
  readonly sure: boolean;
  /** Whether it's what that match's scoreboard shows. */
  readonly fits: boolean;
}

/**
 * The loadout a result was played with. One that's a match's by its time or by what it says goes
 * with that match's, whatever was rolled since; any other may be for the one being played, `now`.
 */
export function loadoutFor(by: SeenFor | null, side: Role | null, now: string | null) {
  return by && (by.sure || by.fits) && by.match.side === side ? by.match.loadout : now;
}

/**
 * Which match a result entered by hand is for: the last one, or a missed one if it's that one's
 * result and not the last one's. None when the last one is in already: it's probably the match
 * being played.
 */
export function matchFor<B extends SeenBoard>(
  details: MatchDetails,
  last: SeenMatch<B> | undefined,
  offer: Offer | null,
  missed: readonly Missed<B>[],
  now: number,
): SeenFor<B> | null {
  if (!last) return null;
  const sure = now - last.at < SAME_MATCH;
  if (!offer && !sure) return null;
  const fits = offer?.kind === "enter" && same(offer.details, details);
  const earlier = missed.find(({ result }) => result && same(result.details, details));
  if (earlier && !fits) return { match: earlier.match, sure, fits: true };
  return offer ? { match: last, sure, fits } : null;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * What's said of an offer (after the fates read), and the overlay's few words for it. `keys`: the
 * hotkey that enters the result on offer ("Ctrl+Alt+3"), when there's one.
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
            said: `${capital(offer.label)}: enter it on the Run page.`,
            notice: `Scoreboard: ${offer.label}? ${keys ? `${keys} enters it` : "Enter it in the helper"}`,
          };
    case "unnamed":
      return offer.likely
        ? {
            said: "It looks like the match you just entered. Say what its icons mean on the Run page, and the helper reads the next one by itself.",
            notice: "Scoreboard seen: looks already entered",
          }
        : {
            said: "Say who escaped on the Run page to enter the result.",
            notice: "Scoreboard seen: say who escaped in the helper",
          };
    case "rules":
      return {
        said: "Pick win rules on the Streak page, and the result is offered to you.",
        notice: "Scoreboard seen: pick win rules in the helper",
      };
    case "side":
      return {
        said: offer.fixed
          ? `That was a ${offer.played} match, so it isn't part of your Ironman run.`
          : `That was a ${offer.played} match. If it counts, choose ${capital(offer.played)} on the Run page.`,
        notice: `Scoreboard seen: a ${offer.played} match, so not offered`,
      };
    case "changed":
      return {
        said: "The mode, the side or the win rules changed since. If that match counts, enter it yourself.",
        notice: "Scoreboard seen: enter the result yourself",
      };
    case "playing":
      return {
        said: "Not everyone's fate shows yet, so there's no result to offer.",
        notice: "Scoreboard seen: not everyone's fate shows yet",
      };
    case "yours":
      return {
        said: "It doesn't say whether you escaped, so enter that match yourself.",
        notice: "Scoreboard seen: did you escape? Enter it yourself",
      };
  }
}
