/** What the card draws. */
import type { Mode, Result } from "@fogroll/streak";

/** A vote on which perk goes, to be rolled again. */
export interface CardVote {
  /** "closing": the last votes are on their way. "over": what came of it, for a few seconds. */
  state: "open" | "closing" | "over";
  /** The votes for each perk on the card, in order, then those for keeping them all. */
  counts: number[];
  /** When it closes, in ms since 1970. */
  ends: number;
  /** Once it's over, what won, by its place in `counts`; null when nobody voted. */
  won: number | null;
  /** The name of the perk that went; its place on the card has the new one. */
  out: string | null;
  /** Once it's over, whether the chat's connection was lost by then, so that votes may be missing. */
  lost?: boolean;
}

/** How each option stands: its votes, how they compare with the most any has, and if it leads. */
export function standings({ state, counts, won }: CardVote) {
  // With no votes yet, nothing leads.
  const most = Math.max(1, ...counts);
  return counts.map((votes, option) => ({
    votes,
    share: votes / most,
    leads: state === "over" ? option === won : votes === most,
  }));
}

/** A number of votes in at most four characters, as there's no room for more beside a bar. */
export const shortCount = (votes: number) =>
  votes < 10_000 ? String(votes) : `${Math.floor(votes / 1000)}K`;

export interface CardView {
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
  /** The language those names are in. */
  lang: string;
  /** The challenge the loadout was rolled under, e.g. "Themed: Tracking"; null without one. */
  challenge: string | null;
  /** The last few results, newest first. */
  recent: Result[];
  /** The latest result, to animate; `id` changes each time one is recorded or changed. */
  last: { result: Result; id: number } | null;
  /** What a hotkey just did, shown for a few seconds in place of the results; null otherwise. */
  notice: { text: string; id: number } | null;
  /** The stream's chat voting on the perks; missing where it never does, as on the website. */
  vote?: CardVote | null;
  /** How solid the card's background is, 0.4 to 1; the text and icons stay solid. */
  opacity: number;
  /** Size, 0.75 to 1.5; the overlay window is resized to match. */
  scale: number;
}
