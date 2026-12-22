import type { Fate, FateRow } from "@fogroll/scoreboard";
import {
  initialState,
  PRESETS,
  record,
  reset,
  setRules,
  undo,
  voidMatch,
  type Rules,
  type StreakState,
} from "@fogroll/streak";
import { describe, expect, it } from "vitest";
import {
  JUST_ENTERED,
  noteBoard,
  OFFER_FOR,
  offerFor,
  offerWords,
  type Playing,
  type SeenMatch,
} from "../src/lib/offer.ts";

const COMMUNITY = PRESETS.find((p) => p.id === "community")!.rules;
const MINUTE = 60_000;
/** When the scoreboard under test is first seen: long after the epoch the log starts from. */
const T = 100 * MINUTE;

/** Five scores as marks: each row's score `n` is its own direction, so only equal ones match. */
const SIZE = 45 * 17;
const mark = (...scores: number[]) =>
  scores.flatMap((n) => Array.from({ length: SIZE }, (_, i) => (i === n ? 1 : 0)));

type Read = Fate | "unnamed" | "playing";
const rows = (...reads: Read[]): FateRow[] =>
  reads.map((read, row) => ({
    row,
    box: { x: 0, y: 0, w: 48, h: 48 },
    marked: read !== "playing",
    read:
      read === "playing" || read === "unnamed" ? undefined : { fate: read, score: 0.95, lead: 0.3 },
  }));

const THREE_KILLS = rows("sacrificed", "sacrificed", "killed", "escaped");
const killer: Playing = { side: "killer", rules: COMMUNITY, loadout: "c=K1" };
const ready = (): StreakState => setRules(initialState(), COMMUNITY, 0);
const kills = (state: StreakState, n: number, at: number) =>
  record(state, { side: "killer", kills: n }, at)!;

const seen = (
  board = { mark: mark(1, 2, 3, 4, 5), rows: THREE_KILLS },
  at = T,
  before: readonly SeenMatch[] = [],
) => noteBoard(before, board, killer, at);

const offer = (matches: readonly SeenMatch[], state = ready(), now = T, read = THREE_KILLS) =>
  offerFor(matches[0], read, state, "killer", now);

describe("the overlay's words for an offer", () => {
  it("name the hotkey that enters it, when there's one", () => {
    const three = offer(seen())!;
    expect(offerWords(three, "Ctrl+Alt+3").notice).toBe(
      "Scoreboard: 3 kills? Ctrl+Alt+3 enters it",
    );
    expect(offerWords(three).notice).toBe("Scoreboard: 3 kills? Enter it in the helper");
  });

  it("don't invite a second entry of a match that's probably in", () => {
    const likely = offer(seen(), kills(ready(), 3, T - MINUTE))!;
    expect(offerWords(likely, "Ctrl+Alt+3").notice).toBe("Scoreboard seen: looks already entered");
  });
});

describe("a scoreboard's offer", () => {
  it("is the count it shows", () => {
    expect(offer(seen())).toMatchObject({ kind: "enter", label: "3 kills", likely: false });
  });

  it("goes once a result is entered, and comes back when that's undone", () => {
    const entered = kills(ready(), 3, T + 5000);
    expect(offer(seen(), entered)).toBeNull();
    expect(offer(seen(), voidMatch(ready(), "killer", T + 5000))).toBeNull();
    expect(offer(seen(), undo(entered)!.state)).toMatchObject({ kind: "enter" });
  });

  it("isn't made again when the same scoreboard is seen later", () => {
    const entered = kills(ready(), 3, T + 5000);
    const again = seen(undefined, T + 40_000, seen());
    expect(again).toHaveLength(1);
    expect(again[0]!.at).toBe(T);
    expect(offer(again, entered, T + 40_000)).toBeNull();
  });

  it("is made for the next match, whose scores differ", () => {
    const entered = kills(ready(), 3, T + 5000);
    const next = seen({ mark: mark(6, 7, 8, 9, 10), rows: THREE_KILLS }, T + 20 * MINUTE, seen());
    expect(next).toHaveLength(2);
    expect(offer(next, entered, T + 20 * MINUTE)).toMatchObject({ kind: "enter", likely: false });
  });

  it("says a result entered just before is probably this match's", () => {
    const early = (before: number) => offer(seen(), kills(ready(), 3, T - before));
    expect(early(5000)).toMatchObject({ kind: "enter", likely: true });
    expect(early(JUST_ENTERED + 1)).toMatchObject({ kind: "enter", likely: false });
  });

  it("isn't settled by ending the streak, which enters nothing", () => {
    const state = reset(kills(ready(), 3, T - 30 * MINUTE), T + 5000);
    expect(offer(seen(), state)).toMatchObject({ kind: "enter" });
  });

  it("stays turned down when the scoreboard is seen again", () => {
    const declined = seen().map((m) => ({ ...m, declined: true }));
    expect(offer(declined)).toBeNull();
    expect(offer(seen(undefined, T + MINUTE, declined), ready(), T + MINUTE)).toBeNull();
  });

  it("runs out after a few hours", () => {
    expect(offer(seen(), ready(), T + OFFER_FOR)).not.toBeNull();
    expect(offer(seen(), ready(), T + OFFER_FOR + 1)).toBeNull();
  });

  it("waits for every survivor's fate", () => {
    const partial = rows("sacrificed", "playing", "killed", "playing");
    expect(offer(seen(), ready(), T, partial)).toEqual({ kind: "playing" });
    const both = rows("sacrificed", "unnamed", "killed", "playing");
    expect(offer(seen(), ready(), T, both)).toEqual({ kind: "playing" });
  });

  it("asks who escaped when it doesn't know an icon, and says if the match is probably in", () => {
    const unnamed = rows("sacrificed", "unnamed", "killed", "escaped");
    const ask = (state: StreakState) => offer(seen(), state, T, unnamed);
    expect(ask(ready())).toEqual({ kind: "unnamed", likely: false });
    expect(ask(kills(ready(), 3, T - 5000))).toEqual({ kind: "unnamed", likely: true });
  });

  it("asks about icons only once the answer gives a result", () => {
    const unnamed = rows("sacrificed", "unnamed", "killed", "escaped");
    // No rules, or a rule about your own escape: knowing the icon settles nothing.
    expect(offer(seen(), initialState(), T, unnamed)).toEqual({ kind: "rules" });
    const survivor: Playing = { side: "survivor", rules: COMMUNITY, loadout: null };
    const matches = noteBoard([], { mark: mark(1, 2, 3, 4, 5), rows: unnamed }, survivor, T);
    expect(offerFor(matches[0], unnamed, ready(), "survivor", T)).toEqual({ kind: "yours" });
  });

  it("knows a scoreboard that filled in, though the others' scores went on changing", () => {
    const first = seen({
      mark: mark(1, 2, 3, 4, 5),
      rows: rows("sacrificed", "playing", "killed", "playing"),
    });
    const full = seen({ mark: mark(1, 22, 3, 44, 55), rows: THREE_KILLS }, T + 5 * MINUTE, first);
    expect(full).toHaveLength(1);
    expect(full[0]).toMatchObject({ at: T, out: [0, 1, 2, 3] });
    // Entered by hand meanwhile: not offered again once everyone is out.
    expect(offer(full, kills(ready(), 3, T + MINUTE), T + 5 * MINUTE)).toBeNull();
    // Seen half-filled again (a passing frame) keeps the full one's scores.
    const back = seen(
      { mark: mark(1, 2, 3, 4, 5), rows: rows("sacrificed", "playing", "killed", "playing") },
      T + 6 * MINUTE,
      full,
    );
    expect(back[0]!.mark).toEqual(full[0]!.mark);
  });

  it("isn't judged as another side's, or by rules changed since", () => {
    const strict: Rules = { ...COMMUNITY, killer: { ...COMMUNITY.killer, minKills: 4 } };
    expect(offer(seen(), setRules(ready(), strict, T + 1))).toEqual({ kind: "changed" });
    expect(offerFor(seen()[0], THREE_KILLS, ready(), "survivor", T)).toEqual({ kind: "changed" });
  });

  it("asks for win rules, and is made once they're picked", () => {
    const none: Playing = { side: "killer", rules: null, loadout: null };
    const matches = noteBoard([], { mark: mark(1, 2, 3, 4, 5), rows: THREE_KILLS }, none, T);
    expect(offer(matches, initialState())).toEqual({ kind: "rules" });
    expect(offer(matches, ready())).toMatchObject({ kind: "enter" });
  });

  it("leaves your own escape to you", () => {
    const survivor: Playing = { side: "survivor", rules: COMMUNITY, loadout: null };
    const matches = noteBoard([], { mark: mark(1, 2, 3, 4, 5), rows: THREE_KILLS }, survivor, T);
    expect(offerFor(matches[0], THREE_KILLS, ready(), "survivor", T)).toEqual({ kind: "yours" });
  });
});
