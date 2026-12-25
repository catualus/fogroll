/**
 * The helper's card, to try on the page about the helper: the card the overlay draws
 * (packages/overlay), counted by the code the helper counts with (packages/streak), with a method
 * for each hotkey. After each one it says what the helper says.
 */
import type { CardView } from "@fogroll/overlay/view.ts";
import type { Role } from "@fogroll/schema";
import {
  initialState,
  recentMatches,
  record,
  summarize,
  undo,
  type Outcome,
  type StreakState,
} from "@fogroll/streak";

/** A loadout as the card draws it. scripts/prepare-data.ts rolls the ones on the page. */
export interface Build {
  character: { name: string; role: Role; portrait: string | null };
  perks: { name: string; icon: string | null }[];
}

/** The community's usual win rule for each side, as the card puts it. */
const RULE: Record<Role, string> = { killer: "3K or more", survivor: "You escape" };
const WORD: Record<Outcome, string> = { win: "Win", loss: "Loss" };
/** How long the card says what a key did before the results are back, as in the helper. */
const NOTICE = 3000;

/** `streak` with one more match on it. */
const played = (streak: StreakState, judged: Outcome, at: number): StreakState =>
  record(streak, { side: null, judged }, at) ?? streak;

/** A streak to start from: a best of 9, a loss, and 4 wins since. */
const EVENING = [..."WWWWWWWWWLWWWW"].reduce(
  (streak, letter, at) => played(streak, letter === "W" ? "win" : "loss", at),
  initialState(),
);

/** The card for a streak and a loadout, at the helper's own settings. */
export function cardView(
  streak: StreakState,
  build: Build | undefined,
  shown: Partial<Pick<CardView, "last" | "notice">> = {},
): CardView {
  const { current, best } = summarize(streak);
  return {
    current,
    best,
    mode: streak.mode,
    rule: RULE[build?.character.role ?? "killer"],
    lives: null,
    hooks: null,
    ironman: null,
    character: build?.character ?? null,
    perks: build?.perks ?? [],
    lang: "en",
    challenge: null,
    recent: recentMatches(streak, 6).map((match) => match.result),
    last: null,
    notice: null,
    opacity: 0.92,
    scale: 1,
    ...shown,
  };
}

/** The card as it stands at the end of a match, saying what it read from the scoreboard. */
export const cardAtScoreboard = (build: Build | undefined, text: string): CardView =>
  cardView(EVENING, build, { notice: { text, id: 0 } });

export class CardDemo {
  readonly #builds: readonly Build[];
  #streak = $state.raw(EVENING);
  #at = $state(0);
  #last = $state.raw<CardView["last"]>(null);
  #notice = $state.raw<CardView["notice"]>(null);
  #count = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(builds: readonly Build[]) {
    this.#builds = builds;
  }

  view = $derived.by(() =>
    cardView(this.#streak, this.#builds[this.#at], { last: this.#last, notice: this.#notice }),
  );

  /** The loadout Roll brings next, for its pictures to be fetched ahead. */
  next = $derived.by(() => this.#builds[(this.#at + 1) % this.#builds.length]);

  enter(result: Outcome) {
    this.#streak = played(this.#streak, result, Date.now());
    this.#last = { result, id: ++this.#count };
    this.#say(`${WORD[result]} recorded. Streak ${this.view.current}.`);
  }

  undo() {
    const taken = undo(this.#streak);
    if (taken?.undone.kind !== "match") return this.#say("Nothing to undo.");
    this.#streak = taken.state;
    this.#last = null;
    const { result } = taken.undone;
    this.#say(`Took back the ${result}. Streak ${this.view.current}.`);
  }

  roll() {
    if (this.#builds.length === 0) return;
    this.#at = (this.#at + 1) % this.#builds.length;
    const { character, perks } = this.#builds[this.#at]!;
    this.#say(`New loadout: ${character.name}, with ${perks.map((p) => p.name).join(", ")}.`);
  }

  /** Call when the card goes away. */
  stop() {
    clearTimeout(this.#timer);
  }

  #say(text: string) {
    clearTimeout(this.#timer);
    this.#notice = { text, id: ++this.#count };
    this.#timer = setTimeout(() => (this.#notice = null), NOTICE);
  }
}
