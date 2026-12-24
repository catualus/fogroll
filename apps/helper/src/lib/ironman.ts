/** Ironman's killers: which ones a run goes through, and how many it has won with. */
import type { RollPrefs } from "@fogroll/engine";
import { ironmanLeft, type StreakState } from "@fogroll/streak";

export interface IronmanKillers {
  readonly ids: readonly string[];
  /** Which killers those are, to say after "win with": "every killer you own". */
  readonly words: string;
}

/**
 * The killers to win with, of `all` the randomizer can roll: the ones you own (ticked on the
 * website and synced here), or all of them when you haven't said which you own, or own none of
 * these; without those you banned.
 */
export function ironmanKillers(
  all: readonly string[],
  { owned, banned }: Pick<RollPrefs, "owned" | "banned">,
): IronmanKillers {
  const mine = owned === null ? all : all.filter((id) => owned.includes(id));
  const yours = mine.length > 0 ? mine : all;
  const ids = yours.filter((id) => !banned.includes(id));
  const some = ids.length < yours.length;
  const words =
    yours.length < all.length
      ? `every killer you own${some ? " and haven't banned" : ""}`
      : `every killer${some ? " you haven't banned" : ""}`;
  return { ids, words };
}

/** How far a run through `killers` is. */
export function ironmanProgress(streak: StreakState, killers: readonly string[]) {
  const total = killers.length;
  const left = ironmanLeft(streak, killers).length;
  return { beaten: total - left, total, complete: total > 0 && left === 0 };
}
