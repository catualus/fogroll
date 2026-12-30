/**
 * Entering results and putting them right, whether by button, hotkey, phone or scoreboard. Each
 * change says what it came to (`announcement`), and in the modes that roll, the next loadout
 * follows.
 */
import type { CardView } from "@fogroll/overlay/view.ts";
import {
  characterOf,
  correctMatch,
  ironmanLeft,
  MAX_HOOKS,
  record,
  recordEarlier,
  removeMatch,
  reset,
  setLoadout,
  setRole,
  toggleGates,
  toggleHatch,
  undo,
  voidMatch,
  type MatchDetails,
  type MatchEntry,
  type Result,
  type StreakState,
} from "@fogroll/streak";
import type { Helper } from "./helper.svelte.ts";
import { missedBy, RESULT_WORD } from "./labels.ts";
import { loadoutFor, type SeenFor, type SeenMatch } from "./offer.ts";
import { dayName } from "./recover.ts";

/** No two matches end this close together (ms): a second result by then is a second press. */
const TOO_SOON = 1500;

const lower = (result: Result) => RESULT_WORD[result].toLowerCase();

type Uses = Pick<
  Helper,
  | "announcement"
  | "ask"
  | "hooksNeeded"
  | "ironman"
  | "ironmanOf"
  | "killers"
  | "recent"
  | "roller"
  | "scoreboard"
  | "setStreak"
  | "shown"
  | "side"
  | "streak"
  | "summary"
>;

export class Results {
  readonly #helper: Uses;
  /**
   * Hooks counted in the match being played, by hotkey or phone. Kept with a killer result
   * and set back to 0 after any result; not saved, as it only lasts one match.
   */
  hooks = $state(0);
  /** The last result, for the overlay to show off; its id goes up with every one. */
  last = $state.raw<CardView["last"]>(null);
  #count = 0;
  /**
   * The last change to the past: a fix from History, going back to a daily copy, or a missed match
   * put in. To be taken back until the streak changes in another way.
   */
  fixed = $state.raw<{
    /** The streak before it. */
    from: StreakState;
    /** What was said of it. */
    said: string;
    /** The day of the copy gone back to. */
    day?: string;
    /** The result of the missed match put in. */
    missed?: Result;
  } | null>(null);
  /** The match (its `at`) entered with another loadout on show, which stayed: undo leaves it too. */
  #left: number | null = null;
  /**
   * What was chosen before going to Ironman, which is killers only: undoing that change (the log's
   * entry at `at`) brings it back. Not saved, as only the mode and rules are.
   */
  #beforeIronman: ({ at: number } & Pick<StreakState, "role" | "loadout">) | null = null;

  constructor(helper: Uses) {
    this.#helper = helper;
  }

  /**
   * Records a match from what the player entered, for the loadout on show, or the one its match was
   * played with when its scoreboard was seen. `ago`: how long ago that was (ms), for a hotkey
   * pressed while the helper was starting.
   */
  enter(input: { outcome: "win" | "loss" } | { count: number }, ago = 0) {
    const { ask, side, streak } = this.#helper;
    let details: MatchDetails;
    if ("outcome" in input) {
      const won = input.outcome === "win";
      // For a survivor rule about your own escape, Win and Loss mean escaped and died.
      details =
        side === "survivor" && (ask === "escape" || ask === "either")
          ? { side, escaped: won }
          : { side, judged: input.outcome };
    } else if (ask === "kills") {
      details = { side, kills: input.count };
    } else if (ask === "escapes") {
      details = { side, escapes: input.count };
    } else if (ask === "either") {
      // A count is entered "if you died", which the escape rate needs to know. When all four
      // escaped, so did you.
      details = { side, escapes: input.count, escaped: input.count === 4 };
    } else {
      this.#helper.announcement =
        ask === "escape"
          ? "Your survivor rule only asks whether you escaped: press Win or Loss."
          : streak.rules
            ? "Choose Survivor or Killer first to enter kills or escapes; until then, press Win or Loss."
            : "Pick win rules first to enter kills or escapes; until then, press Win or Loss.";
      return;
    }
    const what = "outcome" in input ? input.outcome : `count-${input.count}`;
    const by = this.#helper.scoreboard.matchFor(details);
    this.record(details, loadoutFor(by, side, streak.loadout), what, by, ago);
  }

  /**
   * Records a match played with `loadout`, `ago` ms ago. `what` was entered: the action of the
   * hotkey for it, so that and a button for the same count as one result pressed twice. `by`: the
   * match whose scoreboard was seen that it's for, if any.
   */
  record(details: MatchDetails, loadout: string | null, what: string, by: SeenFor | null, ago = 0) {
    if (this.#tooSoon(what, ago)) return;
    const { streak } = this.#helper;
    const full = this.#withHooks(details, by?.match.hooks ?? this.hooks);
    const next = record({ ...streak, loadout }, full, Date.now() - ago);
    if (next) this.#after({ ...next, loadout: streak.loadout }, by);
  }

  /** `details` with the hooks counted, if any: kept when the rules need it, so 0 isn't noise. */
  #withHooks(details: MatchDetails, hooks: number): MatchDetails {
    const hooked = details.kills !== undefined && (this.#helper.hooksNeeded || hooks > 0);
    return hooked ? { ...details, hooks } : details;
  }

  /**
   * Records a match missed before the last one, in its own place in the log. A change to the past,
   * as a fix is: the match being played keeps its loadout and hooks, and nothing new is rolled.
   */
  recordMissed(details: MatchDetails, match: SeenMatch, time: string) {
    if (this.#tooSoon(`missed-${match.at}`, 0)) return;
    const helper = this.#helper;
    const before = helper.streak;
    const full = this.#withHooks(details, match.hooks ?? 0);
    const added = recordEarlier({ ...before, loadout: match.loadout }, full, match.at);
    if (!added) return;
    helper.setStreak({ ...added.state, loadout: before.loadout });
    helper.scoreboard.link({ match, sure: true }, added.entry.at);
    this.last = null;
    const { result } = added.entry;
    const note = `${RESULT_WORD[result]} recorded for the match from ${time}. Streak ${helper.summary.current}.`;
    helper.announcement = note;
    if (this.#entered) this.#entered.said = note;
    // Won with the killer on show already, it turns out.
    if (helper.streak.mode === "ironman") this.#ironmanOn();
    this.fixed = { from: before, said: helper.announcement, missed: result };
  }

  voidMatch(ago = 0) {
    if (this.#tooSoon("void", ago)) return;
    const { scoreboard, side, streak } = this.#helper;
    const by = scoreboard.matchFor({ side });
    const loadout = loadoutFor(by, side, streak.loadout);
    const next = voidMatch({ ...streak, loadout }, side, Date.now() - ago);
    this.#after({ ...next, loadout: streak.loadout }, by);
  }

  /**
   * The last result entered: when, which, and what was said of it. Cleared by Undo, so a quick
   * correction still goes in.
   */
  #entered: { at: number; what: string; said: string } | null = null;

  /**
   * True for a second result within a moment of the first: a double click, or a hotkey pressed
   * twice. The first one stands, and that's said: a result left out without a word looks like one
   * that was counted. Not by the PC's clock: set back, that would turn every result away until it
   * caught up.
   */
  #tooSoon(what: string, ago: number): boolean {
    const at = performance.now() - ago;
    const last = this.#entered;
    if (last && at - last.at < TOO_SOON) {
      this.#helper.announcement =
        last.what === what
          ? `${last.said} Pressed twice, counted once.`
          : "Not counted, as it came right after the last result. To change that one, undo it first.";
      return true;
    }
    this.#entered = { at, what, said: "" };
    return false;
  }

  /** Marks or unmarks the hatch on the last match. */
  toggleHatch() {
    const next = toggleHatch(this.#helper.streak);
    if (!next) {
      this.#helper.announcement =
        "The hatch can only be marked on a result entered as kills, escapes or your escape.";
      return;
    }
    this.#marked(next, ({ hatch }) => (hatch ? "Hatch marked" : "Hatch unmarked"));
  }

  /** Marks or unmarks the exit gates being opened on the last match. */
  toggleGates() {
    const next = toggleGates(this.#helper.streak);
    if (!next) {
      this.#helper.announcement =
        "The gates can only be marked on a killer result entered as kills.";
      return;
    }
    this.#marked(next, ({ gates }) => (gates ? "Gates marked as opened" : "Gates unmarked"));
  }

  /** Puts in `next`, whose last match had something marked, which can change its result. */
  #marked(next: StreakState, what: (details: MatchDetails) => string) {
    const helper = this.#helper;
    const last = next.log.at(-1) as MatchEntry;
    helper.setStreak(next);
    this.last = { result: last.result, id: ++this.#count };
    helper.announcement = `${what(last.details)}: that match is now a ${lower(last.result)}. Streak ${helper.summary.current}.`;
    if (helper.streak.mode === "ironman") this.#ironmanNext(last);
  }

  /** Adds a hook to the count for the match being played, or takes one off. */
  countHook(change: 1 | -1) {
    const helper = this.#helper;
    // The first hook of the next match, with the last one's result still to enter.
    const last = change > 0 ? helper.scoreboard.keepHooks(this.hooks) : null;
    if (last !== null) this.hooks = 0;
    const kept = last ? ` The last match keeps its ${last}.` : "";
    const hooks = Math.max(0, Math.min(MAX_HOOKS, this.hooks + change));
    if (hooks === this.hooks) {
      helper.announcement =
        hooks === 0 ? "No hooks counted yet." : `All ${MAX_HOOKS} hooks counted.`;
      return;
    }
    this.hooks = hooks;
    const need = helper.hooksNeeded;
    helper.announcement = `${need ? `Hooks: ${hooks} of ${need}.` : `Hooks: ${hooks}.`}${kept}`;
  }

  #after(next: StreakState, by: SeenFor | null) {
    const helper = this.#helper;
    const entry = next.log.at(-1) as MatchEntry;
    const { current: before, livesLeft: livesBefore } = helper.summary;
    if (by) helper.scoreboard.link(by, entry.at);
    helper.setStreak(next);
    this.last = { result: entry.result, id: ++this.#count };
    // The count was for the match just entered, unless the next one's was begun; that one starts
    // from nothing.
    if ((by?.match.hooks ?? null) === null) this.hooks = 0;
    const { current, livesLeft } = helper.summary;
    const { mode, rules } = helper.streak;
    const lives = rules?.lives ?? 0;
    const missed = entry.result === "loss" ? missedBy(rules, entry.details) : null;
    let note = `${RESULT_WORD[entry.result]} recorded${missed ? `: ${missed}` : ""}. Streak ${current}.`;
    // With no streak running, a loss uses no life, so there's nothing to say about them.
    if (entry.result === "loss" && lives > 0 && before > 0) {
      note += livesLeft < livesBefore ? ` ${livesLeft} of ${lives} lives left.` : " Out of lives.";
    }
    helper.announcement = note;
    if (this.#entered) this.#entered.said = note;

    // Something else was rolled since that match: the next loadout is there already.
    const { loadout } = next;
    const rolled = entry.loadout !== loadout;
    // A void match doesn't count, so it's played again with the same loadout. What was recorded is
    // said first, then the loadout that comes next.
    if (entry.result !== "void") {
      if (mode === "randomizer" && !rolled) helper.announcement = `${note} ${helper.roller.next()}`;
      if (mode === "ironman") this.#ironmanNext(entry);
    }
    if (rolled && helper.streak.loadout === loadout) this.#left = entry.at;
  }

  /** Ironman was chosen, with the streak as it was `before`. */
  wentIronman({ role, loadout }: StreakState) {
    const at = this.#helper.streak.log.at(-1)?.at;
    // Changed again with nothing played since, one undo takes all of it back.
    if (at !== undefined && at !== this.#beforeIronman?.at) {
      this.#beforeIronman = { at, role, loadout };
    }
  }

  /** Whether the streak just ended on this entry (a loss with no lives left). */
  #ended(entry: MatchEntry): boolean {
    const { streak, summary } = this.#helper;
    const lives = streak.rules?.lives ?? 0;
    return entry.result === "loss" && summary.current === 0 && summary.livesLeft === lives;
  }

  /**
   * Ironman: after a result, a win moves on to a killer not yet beaten, and a streak that ended
   * starts over with any killer. Anything else replays the same killer and build.
   */
  #ironmanNext(entry: MatchEntry) {
    const helper = this.#helper;
    if (entry.result === "win" || this.#ended(entry)) {
      this.#ironmanOn(characterOf(entry.loadout));
    } else if (entry.loadout && helper.streak.loadout !== entry.loadout) {
      helper.setStreak(setLoadout(helper.streak, entry.loadout));
    }
  }

  /**
   * Ironman: rolls the next killer when the one on show is already beaten, or is `played`, the one
   * just finished with. Says so after what's been said, or that every killer is beaten.
   */
  #ironmanOn(played: string | null = null) {
    const helper = this.#helper;
    const current = helper.shown?.character.id ?? null;
    if (helper.ironman?.complete) {
      helper.announcement += ` Ironman complete: you won with ${helper.ironmanOf}.`;
    } else if (
      (played && current === played) ||
      !ironmanLeft(helper.streak, helper.killers).includes(current!)
    ) {
      helper.announcement += ` ${helper.roller.next()}`;
    }
  }

  /**
   * Puts right any past match: counts it as another result, or (with null) takes it out. The
   * streak and stats are counted again from there.
   */
  fix(at: number, result: Result | null) {
    const helper = this.#helper;
    const before = helper.streak;
    const next = result === null ? removeMatch(before, at) : correctMatch(before, at, result);
    if (!next) return;
    helper.setStreak(next);
    this.last = null;
    helper.announcement =
      result === null
        ? `Match removed. Streak ${helper.summary.current}.`
        : `That match now counts as a ${lower(result)}. Streak ${helper.summary.current}.`;
    if (helper.streak.mode === "ironman") {
      // The last match put right moves on as if it had been entered so; an older one only when
      // the killer on show turns out to be beaten.
      const last = helper.recent[0];
      if (result !== null && last?.at === at) this.#ironmanNext(last);
      else this.#ironmanOn();
    }
    if (helper.streak.mode === "randomizer" && result !== null) {
      // The last match counts after all, so the loadout kept to play it again has been played.
      const was = before.log.at(-1);
      const kept = was?.kind === "match" && was.at === at && was.result === "void";
      if (kept && was.loadout === before.loadout) helper.announcement += ` ${helper.roller.next()}`;
    }
    // After any new loadout, which is a change of its own: taking the fix back undoes both.
    this.fixed = { from: before, said: helper.announcement };
  }

  /** Puts back the streak a daily copy holds; undoFix takes that back too. */
  restore(copy: StreakState, day: string) {
    const helper = this.#helper;
    const before = helper.streak;
    helper.setStreak(copy);
    this.last = null;
    helper.announcement = `The streak from the start of ${dayName(day)} is back. Streak ${helper.summary.current}.`;
    this.fixed = { from: before, said: helper.announcement, day };
  }

  /** Takes back the last fix, or going back to a daily copy, if nothing was entered since. */
  undoFix() {
    const helper = this.#helper;
    if (!this.fixed) return;
    helper.setStreak(this.fixed.from);
    helper.announcement = `Taken back. Streak ${helper.summary.current}.`;
  }

  undo() {
    const helper = this.#helper;
    // The last thing entered was a missed match, which isn't the last one in the log.
    if (this.fixed?.missed) {
      const { from, missed } = this.fixed;
      this.#entered = null;
      helper.setStreak(from);
      helper.announcement = `Took back the ${lower(missed)}. Streak ${helper.summary.current}.`;
      return;
    }
    const result = undo(helper.streak);
    if (!result) {
      helper.announcement =
        helper.streak.log.length === 0
          ? "Nothing to undo."
          : "The last change, to the mode or the win rules, came from an older version and can't be undone.";
      return;
    }
    this.#entered = null;
    const { undone } = result;
    let next = result.state;
    // In modes that roll after each result, taking one back brings back the loadout it was
    // played with, unless entering it left the one on show.
    if (undone.kind === "match" && next.mode !== "classic" && undone.loadout) {
      if (undone.at !== this.#left) next = setLoadout(next, undone.loadout);
    }
    if (undone.kind === "reset" && undone.at === this.#beforeIronman?.at) {
      const { role, loadout } = this.#beforeIronman;
      next = setLoadout(setRole(next, role), loadout);
    }
    helper.setStreak(next);
    this.last = null;
    // Bring back the hook count it was entered with, so it can be fixed and entered again.
    // With the next match's being counted already, it goes back to its own.
    if (undone.kind === "match") {
      const { hooks } = undone.details;
      const kept = helper.scoreboard.hooksBack(undone.at, hooks ?? 0);
      if (!kept && hooks !== undefined) this.hooks = hooks;
    }
    const what =
      undone.kind === "match"
        ? `Took back the ${lower(undone.result)}.`
        : undone.reason === "manual"
          ? "Took back ending the streak."
          : `Took back the change of ${undone.reason === "mode" ? "mode" : "win rules"}.`;
    helper.announcement = `${what} Streak ${helper.summary.current}.`;
    // Back in an Ironman streak, the killer on show may be one already won with, or a survivor.
    if (undone.kind === "reset" && helper.streak.mode === "ironman") {
      helper.setStreak(setRole(helper.streak, "killer"));
      this.#ironmanOn();
    }
  }

  endStreak() {
    const helper = this.#helper;
    helper.setStreak(reset(helper.streak, Date.now()));
    helper.announcement = "Streak ended.";
    if (helper.streak.mode === "ironman") helper.announcement += ` ${helper.roller.next()}`;
  }
}
