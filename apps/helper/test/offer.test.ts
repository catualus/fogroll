import type { Role } from "@fogroll/schema";
import type { Fate, FateRow } from "@fogroll/scoreboard";
import {
  initialState,
  PRESETS,
  record,
  reset,
  setMode,
  setRules,
  undo,
  voidMatch,
  type MatchDetails,
  type Rules,
  type StreakState,
} from "@fogroll/streak";
import { describe, expect, it } from "vitest";
import {
  JUST_ENTERED,
  loadoutFor,
  matchFor,
  missedOf,
  noteBoard,
  OFFER_FOR,
  offerFor,
  offerWords,
  SAME_MATCH,
  type Playing,
  type SeenMatch,
} from "../src/lib/offer.ts";

const COMMUNITY = PRESETS.find((p) => p.id === "community")!.rules;
const MINUTE = 60_000;
/** When the scoreboard under test is first seen: long after the epoch the log starts from. */
const T = 100 * MINUTE;

/** Five scores as marks: five digits of 96 numbers each. A score `n` differs in its first digit. */
const SIZE = 5 * 96;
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
const killer: Playing = {
  side: "killer",
  rules: COMMUNITY,
  loadout: "c=K1",
  mode: "classic",
};
const ready = (rules = COMMUNITY): StreakState => setRules(initialState(), rules, 0);
const kills = (state: StreakState, n: number, at: number) =>
  record(state, { side: "killer", kills: n }, at)!;

/** A scoreboard as read, your row the killer's unless said. */
const board = (read = THREE_KILLS, scores = mark(1, 2, 3, 4, 5), me: number | null = 4) => ({
  mark: scores,
  rows: read,
  me,
});
const seen = (shown = board(), at = T, before: readonly SeenMatch[] = []) =>
  noteBoard(before, shown, killer, at);

const offer = (matches: readonly SeenMatch[], state = ready(), now = T, read = THREE_KILLS) =>
  offerFor(matches[0], read, state, "killer", now, matches);
const missed = (matches: readonly SeenMatch[], state = ready(), now = matches[0]!.at) =>
  missedOf(matches, (b) => b.rows, state, "killer", now).map((m) => [m.match.at, m.result?.label]);
/** Three matches with 3, 2 and 1 kills, 20 minutes apart, the last one first. */
const TWO_KILLS = rows("sacrificed", "sacrificed", "escaped", "escaped");
const ONE_KILL = rows("sacrificed", "escaped", "escaped", "escaped");
const [T2, T3] = [T + 20 * MINUTE, T + 40 * MINUTE];
const second = seen(board(TWO_KILLS, mark(6, 7, 8, 9, 10)), T2, seen());
const third = seen(board(ONE_KILL, mark(11, 12, 13, 14, 15)), T3, second);

/** Rules by which a survivor's match is judged on `need`: two of the team, if it's a count. */
const needing = (need: Rules["survivor"]["need"]): Rules => ({
  ...COMMUNITY,
  survivor: { need, minEscapes: 2, hatchCounts: true },
});
/** What's offered to a survivor whose row is `me`, when the rules ask for `need`. */
function asSurvivor(need: Rules["survivor"]["need"], me: number | null, ...reads: Read[]) {
  const rules = needing(need);
  const shown = board(rows(...reads), undefined, me);
  const played: Playing = { side: "survivor", rules, loadout: "c=S1", mode: "classic" };
  const matches = noteBoard([], shown, played, T);
  return offerFor(matches[0], shown.rows, ready(rules), "survivor", T);
}

describe("the overlay's words for an offer", () => {
  it("name the hotkey that enters it, when there's one", () => {
    const three = offer(seen())!;
    expect(offerWords(three, "Ctrl+Alt+3").notice).toBe(
      "Scoreboard: 3 kills? Ctrl+Alt+3 enters it",
    );
    expect(offerWords(three).notice).toBe("Scoreboard: 3 kills? Enter it in the helper");
    const died = asSurvivor("me", 1, "escaped", "killed", "killed", "killed")!;
    expect(offerWords(died, "Ctrl+Alt+L")).toEqual({
      said: "You died: enter it on the Run page.",
      notice: "Scoreboard: you died? Ctrl+Alt+L enters it",
    });
  });

  it("don't invite a second entry of a match that's probably in", () => {
    const likely = offer(seen(), kills(ready(), 3, T - MINUTE))!;
    expect(offerWords(likely, "Ctrl+Alt+3").notice).toBe("Scoreboard seen: looks already entered");
  });
});

describe("a scoreboard's offer", () => {
  it("is the count it shows", () => {
    expect(offer(seen())).toEqual({
      kind: "enter",
      likely: false,
      details: { side: "killer", kills: 3 },
      action: "count-3",
      label: "3 kills",
      entry: "3 kills",
      note: "",
    });
  });

  it("leaves disconnects out of the kills, and says so", () => {
    const left = rows("sacrificed", "escaped", "escaped", "disconnected");
    expect(offer(seen(), ready(), T, left)).toMatchObject({
      label: "1 kill",
      note: "1 disconnected, not counted.",
    });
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
    const next = seen(board(undefined, mark(6, 7, 8, 9, 10)), T + 20 * MINUTE, seen());
    expect(next).toHaveLength(2);
    expect(offer(next, entered, T + 20 * MINUTE)).toMatchObject({ kind: "enter", likely: false });
  });

  it("is made for the next match when its scores are the same but you're in another row", () => {
    const out = rows("sacrificed", "playing", "playing", "playing");
    const first = seen(board(out, undefined, 0));
    expect(seen(board(out, undefined, 0), T + MINUTE, first)).toHaveLength(1);
    expect(seen(board(out, undefined, null), T + MINUTE, first)).toHaveLength(1);
    expect(seen(board(out, undefined, 1), T + MINUTE, first)).toHaveLength(2);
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
    // Without rules, knowing the icon settles nothing.
    expect(ask(initialState())).toEqual({ kind: "rules" });
  });

  it("knows a scoreboard that filled in, though the others' scores went on changing", () => {
    const half = rows("sacrificed", "playing", "killed", "playing");
    const first = seen(board(half));
    const full = seen(board(undefined, mark(1, 22, 3, 44, 55)), T + 5 * MINUTE, first);
    expect(full).toHaveLength(1);
    expect(full[0]).toMatchObject({ at: T, board: { rows: THREE_KILLS } });
    // Entered by hand meanwhile: not offered again once everyone is out.
    expect(offer(full, kills(ready(), 3, T + MINUTE), T + 5 * MINUTE)).toBeNull();
    // Seen half-filled again (a passing frame) keeps the full one's scores.
    const back = seen(board(half), T + 6 * MINUTE, full);
    expect(back[0]!.board).toBe(full[0]!.board);
  });

  it("isn't judged by rules changed since", () => {
    const strict: Rules = { ...COMMUNITY, killer: { ...COMMUNITY.killer, minKills: 4 } };
    expect(offer(seen(), setRules(ready(), strict, T + 1))).toEqual({ kind: "changed" });
  });

  it("isn't made for another mode's streak, until the mode is back", () => {
    const played = kills(ready(), 4, T - 30 * MINUTE);
    for (const mode of ["randomizer", "ironman"] as const) {
      const switched = setMode(played, mode, T + MINUTE);
      expect(offer(seen(), switched)).toEqual({ kind: "changed" });
      expect(offer(seen(), undo(switched)!.state)).toMatchObject({ kind: "enter" });
    }
  });

  it("asks for win rules, and is made once they're picked", () => {
    const none: Playing = { side: "killer", rules: null, loadout: null, mode: "classic" };
    const matches = noteBoard([], board(), none, T);
    expect(offer(matches, initialState())).toEqual({ kind: "rules" });
    expect(offer(matches, ready())).toMatchObject({ kind: "enter" });
  });
});

describe("the matches before the last one", () => {
  it("are missed until each has a result of its own", () => {
    expect(missed(third)).toEqual([
      [T, "3 kills"],
      [T2, "2 kills"],
    ]);
    // Entered before the next one's scoreboard, so it's the first one's; the last one's is no
    // answer for either.
    const first = kills(ready(), 3, T + MINUTE);
    expect(missed(third, first)).toEqual([[T2, "2 kills"]]);
    expect(missed(third, kills(first, 1, T3 + MINUTE), T3 + MINUTE)).toEqual([[T2, "2 kills"]]);
  });

  it("aren't once turned down, or their result is probably in, or it's too late", () => {
    const declined = third.map((m) => (m.at === T ? { ...m, declined: true } : m));
    expect(missed(declined)).toEqual([[T2, "2 kills"]]);
    expect(missed(third, kills(ready(), 3, T - MINUTE))).toEqual([[T2, "2 kills"]]);
    expect(missed(third, ready(), T + OFFER_FOR + 1)).toEqual([[T2, "2 kills"]]);
  });

  it("wait for their icons to be known, and leave out what only the player can say", () => {
    const unnamed = seen(board(rows("sacrificed", "unnamed", "escaped", "escaped")));
    expect(missed(seen(board(TWO_KILLS, mark(6, 7, 8, 9, 10)), T2, unnamed))).toEqual([
      [T, undefined],
    ]);
    const half = seen(board(rows("sacrificed", "playing", "escaped", "escaped")));
    expect(missed(seen(board(TWO_KILLS, mark(6, 7, 8, 9, 10)), T2, half))).toEqual([]);
  });

  it("aren't part of a run begun since, in another mode", () => {
    const before = kills(ready(), 4, T - 30 * MINUTE);
    expect(missed(second, before)).toEqual([[T, "3 kills"]]);
    expect(missed(second, setMode(before, "ironman", T + MINUTE))).toEqual([]);
  });

  it("go behind the one on show when an older picture is read", () => {
    const late = seen(board(ONE_KILL, mark(11, 12, 13, 14, 15)), T - 60 * MINUTE, seen());
    expect(late.map((m) => m.at)).toEqual([T, T - 60 * MINUTE]);
    expect(offer(late)).toMatchObject({ label: "3 kills" });
  });
});

describe("a result entered by hand", () => {
  const byHand = (details: MatchDetails, now: number, state = ready(), matches = second) => {
    const rowsOf = (b: SeenMatch["board"]) => b.rows;
    const earlier = missedOf(matches, rowsOf, state, "killer", now);
    const now0 = offerFor(matches[0], matches[0]!.board.rows, state, "killer", now, matches);
    const found = matchFor(details, matches[0], now0, earlier, now);
    return found && [found.match.at, found.sure];
  };
  const count = (n: number): MatchDetails => ({ side: "killer", kills: n });

  it("is the last match's, or a missed one's that it fits better", () => {
    expect(byHand(count(2), T2 + MINUTE)).toEqual([T2, true]);
    expect(byHand(count(3), T2 + MINUTE)).toEqual([T, true]);
    // It fits neither: the last one is what's on the player's mind.
    expect(byHand(count(4), T2 + MINUTE)).toEqual([T2, true]);
    expect(byHand(count(2), T2 + SAME_MATCH)).toEqual([T2, false]);
  });

  it("goes with its match's loadout, unless it may be for the one being played", () => {
    const match = seen()[0]!;
    const by = (sure: boolean, fits: boolean) =>
      loadoutFor({ match, sure, fits }, "killer", "c=K2");
    expect(by(true, false)).toBe("c=K1");
    expect(by(false, true)).toBe("c=K1");
    expect(by(false, false)).toBe("c=K2");
    expect(loadoutFor(null, "killer", "c=K2")).toBe("c=K2");
    // The other side was chosen since: a killer's loadout is none of a survivor's.
    expect(loadoutFor({ match, sure: true, fits: false }, "survivor", "c=S1")).toBe("c=S1");
  });

  it("is the match being played when the last one's is in, or none was seen", () => {
    const state = kills(ready(), 2, T2 + MINUTE);
    expect(byHand(count(3), T2 + 10 * MINUTE, state)).toBeNull();
    expect(byHand(count(3), T2 + 2 * MINUTE, state)).toEqual([T, true]);
    expect(matchFor(count(3), undefined, null, [], T)).toBeNull();
  });
});

describe("a survivor's offer", () => {
  it("is their own escape or death, by their own row", () => {
    expect(asSurvivor("me", 2, "sacrificed", "killed", "escaped", "killed")).toEqual({
      kind: "enter",
      likely: false,
      details: { side: "survivor", escaped: true },
      action: "win",
      label: "you escaped",
      entry: "your escape",
      note: "",
    });
    expect(asSurvivor("me", 0, "sacrificed", "killed", "escaped", "killed")).toMatchObject({
      details: { side: "survivor", escaped: false },
      action: "loss",
      label: "you died",
      entry: "your death",
    });
    // Said to have died, which doesn't say how.
    expect(asSurvivor("me", 0, "died", "escaped", "escaped", "escaped")).toMatchObject({
      action: "loss",
    });
  });

  it("doesn't wait for the others when only your own fate counts", () => {
    const first = ["playing", "sacrificed", "playing", "playing"] as const;
    expect(asSurvivor("me", 1, ...first)).toMatchObject({ kind: "enter", label: "you died" });
    // Nor for icons that aren't yours.
    expect(asSurvivor("me", 1, "unnamed", "escaped", "playing", "unnamed")).toMatchObject({
      kind: "enter",
      label: "you escaped",
    });
    expect(asSurvivor("me", 1, "sacrificed", "unnamed", "playing", "playing")).toEqual({
      kind: "unnamed",
      likely: false,
    });
    expect(asSurvivor("me", 1, "sacrificed", "playing", "playing", "playing")).toEqual({
      kind: "playing",
    });
  });

  it("is left to you when your row isn't clear, or you left the match", () => {
    const all = ["sacrificed", "disconnected", "escaped", "killed"] as const;
    expect(asSurvivor("me", null, ...all)).toEqual({ kind: "yours" });
    expect(asSurvivor("me", 1, ...all)).toEqual({ kind: "yours" });
  });

  it("is how many escaped under a team rule, saying whether you're one of them", () => {
    const two = ["escaped", "escaped", "sacrificed", "killed"] as const;
    expect(asSurvivor("team", 1, ...two)).toMatchObject({
      details: { side: "survivor", escapes: 2, escaped: true },
      action: "count-2",
      label: "2 escaped",
      note: "You're one of them.",
    });
    expect(asSurvivor("team", 2, ...two)).toMatchObject({
      details: { escapes: 2, escaped: false },
      note: "You died.",
    });
    const unclear = asSurvivor("team", null, ...two);
    expect(unclear).toMatchObject({ details: { side: "survivor", escapes: 2 }, note: "" });
    expect(unclear).not.toHaveProperty("details.escaped");
    // Whoever is you, everybody's fate was the same.
    const none = ["sacrificed", "sacrificed", "sacrificed", "killed"] as const;
    expect(asSurvivor("team", null, ...none)).toMatchObject({
      details: { escapes: 0, escaped: false },
      note: "",
    });
    expect(asSurvivor("team", 1, "escaped", "escaped", "playing", "killed")).toEqual({
      kind: "playing",
    });
  });

  it("under 'you or the team' is your escape, or else how many of the team did", () => {
    const one = ["escaped", "killed", "killed", "sacrificed"] as const;
    expect(asSurvivor("either", 0, ...one)).toMatchObject({
      details: { side: "survivor", escaped: true },
      action: "win",
    });
    expect(asSurvivor("either", 0, "escaped", "playing", "unnamed", "playing")).toMatchObject({
      label: "you escaped",
    });
    expect(asSurvivor("either", 3, ...one)).toMatchObject({
      details: { side: "survivor", escapes: 1, escaped: false },
      action: "count-1",
      label: "1 escaped",
      note: "You died.",
    });
    expect(asSurvivor("either", 3, "playing", "killed", "killed", "sacrificed")).toEqual({
      kind: "playing",
    });
  });

  it("under 'you or the team' needs a count that settles it when your row isn't clear", () => {
    const some = (n: number) =>
      asSurvivor("either", null, ...[0, 1, 2, 3].map((i): Read => (i < n ? "escaped" : "killed")));
    expect(some(0)).toMatchObject({ details: { escapes: 0, escaped: false }, action: "count-0" });
    expect(some(1)).toEqual({ kind: "yours" });
    // No hotkey says just this: the one for a count also says that you died.
    expect(some(2)).toMatchObject({ details: { escapes: 2 }, action: null });
    expect(some(2)).not.toHaveProperty("details.escaped");
    expect(some(4)).toMatchObject({ details: { escapes: 4, escaped: true }, action: "count-4" });
  });
});

describe("a scoreboard of the side that isn't chosen", () => {
  const died = rows("escaped", "killed", "killed", "sacrificed");
  /** A survivor's match, in row 1, while a killer is on show. */
  const other = noteBoard([], board(died, undefined, 1), killer, T);
  const chosen = (side: Role | null, state = ready(needing("me"))) =>
    offerFor(other[0], died, state, side, T);

  it("isn't offered as that side's, and says which to choose", () => {
    const wrong = chosen("killer")!;
    expect(wrong).toEqual({ kind: "side", played: "survivor", fixed: false });
    expect(offerWords(wrong).said).toBe(
      "That was a survivor match. If it counts, choose Survivor on the Run page.",
    );
    expect(chosen(null)).toEqual(wrong);
  });

  it("is offered once its side is chosen, without the other side's loadout", () => {
    const [match] = noteBoard([], board(died, undefined, 1), { ...killer, rules: null }, T);
    expect(match).toMatchObject({ side: "survivor", loadout: null });
    expect(offerFor(match, died, ready(needing("me")), "survivor", T)).toMatchObject({
      kind: "enter",
      label: "you died",
    });
  });

  it("isn't part of an Ironman run, which has no side to choose", () => {
    const wrong = chosen("killer", { ...ready(needing("me")), mode: "ironman" })!;
    expect(wrong).toEqual({ kind: "side", played: "survivor", fixed: true });
    expect(offerWords(wrong).said).toBe(
      "That was a survivor match, so it isn't part of your Ironman run.",
    );
  });

  it("goes by what was chosen when your row isn't clear", () => {
    const unclear = noteBoard([], board(died, undefined, null), killer, T);
    expect(unclear[0]).toMatchObject({ side: "killer", loadout: "c=K1" });
    expect(offerFor(unclear[0], died, ready(), "killer", T)).toMatchObject({ label: "3 kills" });
    expect(offerFor(unclear[0], died, ready(), "survivor", T)).toEqual({ kind: "changed" });
    // Clear when it's seen again: put right from then on.
    const clear = noteBoard(unclear, board(died, undefined, 1), killer, T + MINUTE);
    expect(clear).toHaveLength(1);
    expect(clear[0]).toMatchObject({ side: "survivor", loadout: null, me: 1, at: T });
    const again = noteBoard(clear, board(died, undefined, null), killer, T + 2 * MINUTE);
    expect(again[0]).toMatchObject({ side: "survivor", loadout: null, me: 1 });
  });
});
