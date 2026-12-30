/**
 * Streak keeping. The state is a log of what happened (match results and resets), and the
 * current and best streak are worked out from it, so undo is just "drop the last entry" and can
 * never leave the numbers out of step.
 *
 * Each match keeps what the player entered (kills, escapes, the hatch, or their own call) and
 * the result the win rules gave it then. Changing the rules or the mode ends a streak, and the
 * log says so even when none was running: a past match fixed later (or an undo) can then never
 * join matches from either side of the change.
 *
 * Every function returns a new state; nothing is mutated. The helper saves the state as JSON.
 */
import { decodeLoadout, type RoleChoice } from "@fogroll/engine";
import type { Role } from "@fogroll/schema";

/**
 * classic:    one character and build; you roll a new one when you want.
 * randomizer: every result rolls a new character and build.
 * ironman:    win with every killer once, in random order; the streak ends at a loss.
 */
export type Mode = "classic" | "randomizer" | "ironman";
export const MODES: readonly Mode[] = ["classic", "randomizer", "ironman"];

export type Outcome = "win" | "loss";
/** draw: one short of the rule, when the rules say that doesn't count. void: doesn't count. */
export type Result = Outcome | "draw" | "void";

export interface KillerRule {
  /** Kills needed to win, 1 to 4. */
  minKills: number;
  /** What a survivor escaping through the hatch counts as. */
  hatch: "escape" | "kill";
  /**
   * Hooks needed as well, 1 to 12 (every survivor hooked three times); missing when off. A
   * match that has the kills but not the hooks is a loss.
   */
  minHooks?: number;
  /** Whether the exit gates being opened makes a match a loss; missing when off. */
  noGates?: true;
}

/** Most hooks a match can have: three for each of the four survivors. */
export const MAX_HOOKS = 12;

export interface SurvivorRule {
  /** me: I escaped. team: at least `minEscapes` survivors escaped. either: one or the other. */
  need: "me" | "team" | "either";
  /** Survivors who must escape (you included) for a team win, 1 to 4. */
  minEscapes: number;
  /** Whether escaping through the hatch counts as escaping. */
  hatchCounts: boolean;
}

export interface Rules {
  killer: KillerRule;
  survivor: SurvivorRule;
  /** One short of a count rule (a 2K on a 3K rule): a loss, or a draw that counts neither way. */
  nearMiss: "loss" | "draw";
  /** Losses a streak survives, 0 to 3. A loss with no streak running uses none of them. */
  lives: number;
}

export interface Preset {
  id: "community" | "hard" | "team";
  name: string;
  description: string;
  rules: Rules;
}

const base: Pick<Rules, "nearMiss" | "lives"> = { nearMiss: "loss", lives: 0 };

export const PRESETS: readonly Preset[] = [
  {
    id: "community",
    name: "Community standard",
    description: "Killer: 3 kills or more. Survivor: you escape.",
    rules: {
      ...base,
      killer: { minKills: 3, hatch: "escape" },
      survivor: { need: "me", minEscapes: 1, hatchCounts: true },
    },
  },
  {
    id: "hard",
    name: "Hard mode",
    description: "Killer: all 4 kills. Survivor: you escape.",
    rules: {
      ...base,
      killer: { minKills: 4, hatch: "escape" },
      survivor: { need: "me", minEscapes: 1, hatchCounts: true },
    },
  },
  {
    id: "team",
    name: "Team player",
    description: "Killer: 3 kills or more. Survivor: 2 or more of the team escape.",
    rules: {
      ...base,
      killer: { minKills: 3, hatch: "escape" },
      survivor: { need: "team", minEscapes: 2, hatchCounts: true },
    },
  },
];

/** Read first, so both list their parts in the same order: rules from disk and a preset may not. */
export const sameRules = (a: Rules | null, b: Rules | null) =>
  JSON.stringify(parseRules(a)) === JSON.stringify(parseRules(b));

/** The preset these rules are, if any. */
export const presetOf = (rules: Rules | null): Preset | null =>
  PRESETS.find((p) => sameRules(p.rules, rules)) ?? null;

/**
 * What the player entered for a match. `judged` is their own call and overrides the rest;
 * otherwise the rules decide from the counts.
 */
export interface MatchDetails {
  /** The side played; null when unknown (then only `judged` can be used). */
  side: Role | null;
  judged?: Outcome;
  /** Killer: survivors killed or sacrificed, 0 to 4. */
  kills?: number;
  /** Survivor: whether I escaped. */
  escaped?: boolean;
  /** Survivor: how many survivors escaped, me included, 0 to 4. */
  escapes?: number;
  /**
   * Killer: the last survivor took the hatch. Survivor: I escaped through it, or with a count,
   * one of those who escaped did.
   */
  hatch?: boolean;
  /** Killer: hooks counted in the match, 0 to MAX_HOOKS. */
  hooks?: number;
  /** Killer: the exit gates were opened. */
  gates?: boolean;
}

export interface MatchEntry {
  kind: "match";
  result: Result;
  details: MatchDetails;
  /** The rules' lives when this was recorded, so the numbers never change afterwards. */
  lives: number;
  /** When it was recorded, in ms since the epoch. */
  at: number;
  /** The loadout played, as its share-link code; null if none was set. */
  loadout: string | null;
  /** The mode it was played in; missing on matches recorded before modes were. */
  mode?: Mode;
}

/** Ends the current streak without a loss: by hand, or because the mode or rules changed. */
export interface ResetEntry {
  kind: "reset";
  at: number;
  reason: "manual" | "mode" | "rules";
  /**
   * What the mode and rules were before a change of either, so undoing it puts them back with the
   * streak. Missing on a manual reset, and on changes logged before this was kept.
   */
  from?: { mode: Mode; rules: Rules | null };
}

export type Entry = MatchEntry | ResetEntry;

/** What the trimmed-away start of the log added up to, so trimming never changes the numbers. */
export interface Carry {
  /** The best streak among trimmed entries. */
  best: number;
  /** The streak still running where the log now starts. */
  run: number;
  /** Losses already taken in that streak. */
  lost: number;
  /** Characters won with in that streak, for Ironman. */
  beaten: string[];
}

export interface StreakState {
  version: 2;
  mode: Mode;
  role: RoleChoice;
  /** Null until the player picks rules; until then only their own win or loss call counts. */
  rules: Rules | null;
  /** The loadout being played now, as its share-link code. */
  loadout: string | null;
  carry: Carry;
  /** Oldest first. */
  log: Entry[];
}

/** The log keeps this many entries; older ones are folded into `carry`. */
export const LOG_LIMIT = 500;

const EMPTY_CARRY: Carry = { best: 0, run: 0, lost: 0, beaten: [] };

export function initialState(): StreakState {
  return {
    version: 2,
    mode: "classic",
    role: "any",
    rules: null,
    loadout: null,
    carry: EMPTY_CARRY,
    log: [],
  };
}

/**
 * Loadout codes already decoded: the summary walks the whole log after every change, and the
 * codes in it never change.
 */
const decoded = new Map<string, string | null>();

/** The character a loadout code names. */
export function characterOf(loadout: string | null): string | null {
  if (!loadout) return null;
  let id = decoded.get(loadout);
  if (id === undefined) {
    if (decoded.size >= 5000) decoded.clear();
    id = decodeLoadout(loadout)?.characterId ?? null;
    decoded.set(loadout, id);
  }
  return id;
}

function step(acc: Carry, entry: Entry): Carry {
  if (entry.kind === "reset") return { ...EMPTY_CARRY, best: acc.best };
  switch (entry.result) {
    case "win": {
      const run = acc.run + 1;
      const id = characterOf(entry.loadout);
      const beaten = id && !acc.beaten.includes(id) ? [...acc.beaten, id] : acc.beaten;
      return { run, lost: acc.lost, beaten, best: Math.max(acc.best, run) };
    }
    case "loss": {
      // With no streak running there's nothing for a life to save.
      if (acc.run === 0) return { ...EMPTY_CARRY, best: acc.best };
      const lost = acc.lost + 1;
      return lost > entry.lives ? { ...EMPTY_CARRY, best: acc.best } : { ...acc, lost };
    }
    default:
      return acc;
  }
}

export interface Summary {
  current: number;
  best: number;
  /** Losses the current streak can still take. */
  livesLeft: number;
  /** Characters won with in the current streak, in order, each once. */
  beaten: string[];
  wins: number;
  losses: number;
  draws: number;
  voids: number;
}

/**
 * The current and best streak, and the result counts: those in the log, and in the `older`
 * entries dropped from it, where they were kept (history.ts).
 */
export function summarize(state: StreakState, older: readonly Entry[] = []): Summary {
  const end = state.log.reduce(step, state.carry);
  const counts = { win: 0, loss: 0, draw: 0, void: 0 };
  for (const entries of [older, state.log]) {
    for (const entry of entries) if (entry.kind === "match") counts[entry.result]++;
  }
  return {
    current: end.run,
    best: end.best,
    livesLeft: Math.max(0, (state.rules?.lives ?? 0) - end.lost),
    beaten: end.beaten,
    wins: counts.win,
    losses: counts.loss,
    draws: counts.draw,
    voids: counts.void,
  };
}

const running = (state: StreakState) => {
  const end = state.log.reduce(step, state.carry);
  return end.run > 0 || end.lost > 0;
};

/** What the rules make of a match; null when the details don't fit them (e.g. no count). */
export function judge(rules: Rules | null, d: MatchDetails): Result | null {
  if (d.judged) return d.judged;
  if (!rules || !d.side) return null;
  const near = (have: number, need: number): Result =>
    have >= need
      ? "win"
      : need >= 2 && have === need - 1 && rules.nearMiss === "draw"
        ? "draw"
        : "loss";

  if (d.side === "killer") {
    if (d.kills === undefined) return null;
    const k = rules.killer;
    const hatchKill = d.hatch && k.hatch === "kill" ? 1 : 0;
    const byKills = near(Math.min(4, d.kills + hatchKill), k.minKills);
    // The gate and hook rules are part of what a win is: missing one is a loss, never a draw.
    if (byKills !== "win") return byKills;
    if (k.noGates && d.gates) return "loss";
    if (k.minHooks && (d.hooks ?? 0) < k.minHooks) return "loss";
    return "win";
  }

  const r = rules.survivor;
  const meWin = d.escaped === true && (!d.hatch || r.hatchCounts);
  if (r.need === "me") return d.escaped === undefined ? null : meWin ? "win" : "loss";
  if (r.need === "either" && meWin) return "win";
  if (d.escapes !== undefined) {
    // Only the last survivor left can take the hatch, so it's one of those who escaped.
    const byHatch = d.hatch && !r.hatchCounts ? 1 : 0;
    return near(Math.max(0, d.escapes - byHatch), r.minEscapes);
  }
  return r.need === "team" || d.escaped === undefined ? null : "loss";
}

function withEntry(state: StreakState, entry: Entry): StreakState {
  const log = [...state.log, entry];
  let carry = state.carry;
  while (log.length > LOG_LIMIT) carry = step(carry, log.shift()!);
  return { ...state, carry, log };
}

/**
 * Records a match with the loadout being played. Returns null when the rules can't judge the
 * details given (a kill count with no rules picked, say).
 */
export function record(state: StreakState, details: MatchDetails, at: number): StreakState | null {
  const result = judge(state.rules, details);
  if (!result) return null;
  return withEntry(state, {
    kind: "match",
    result,
    details,
    lives: state.rules?.lives ?? 0,
    at,
    loadout: state.loadout,
    mode: state.mode,
  });
}

/**
 * Records a match that ended at `at`, before others that are in the log already, such as one
 * forgotten: it goes in its own place, and the streak is counted as if it had been entered then.
 * Null when the rules can't judge it. `entry` can be a little later than `at`, as no two are at one
 * time.
 */
export function recordEarlier(
  state: StreakState,
  details: MatchDetails,
  at: number,
): { state: StreakState; entry: MatchEntry } | null {
  let free = at;
  while (state.log.some((entry) => entry.at === free)) free++;
  const recorded = record({ ...state, log: [] }, details, free);
  if (!recorded) return null;
  const entry = recorded.log[0] as MatchEntry;
  const place = state.log.findLastIndex((other) => other.at < free) + 1;
  const log = state.log.toSpliced(place, 0, entry);
  let carry = state.carry;
  while (log.length > LOG_LIMIT) carry = step(carry, log.shift()!);
  return { state: { ...state, carry, log }, entry };
}

/** Records a match that shouldn't count either way (a disconnect, a crash). */
export function voidMatch(state: StreakState, side: Role | null, at: number): StreakState {
  return withEntry(state, {
    kind: "match",
    result: "void",
    details: { side },
    lives: state.rules?.lives ?? 0,
    at,
    loadout: state.loadout,
    mode: state.mode,
  });
}

/**
 * Changes what was entered for the last match (the hatch, the gates, the hook count) and judges
 * it again. Null when the last entry isn't a match judged from counts (your own call or a void
 * has nothing to change) or the change doesn't fit its side.
 */
export function amendLast(
  state: StreakState,
  change: (details: MatchDetails) => MatchDetails,
): StreakState | null {
  const last = state.log.at(-1);
  if (last?.kind !== "match" || last.result === "void" || last.details.judged) return null;
  const details = change(last.details);
  const result = judge(state.rules, details);
  if (!result) return null;
  return { ...state, log: [...state.log.slice(0, -1), { ...last, details, result }] };
}

/** Marks or unmarks the hatch on the last match and judges it again. */
export const toggleHatch = (state: StreakState) =>
  amendLast(state, (d) => ({ ...d, hatch: !d.hatch }));

/** Marks or unmarks the exit gates on the last match, a killer one, and judges it again. */
export function toggleGates(state: StreakState): StreakState | null {
  const last = state.log.at(-1);
  if (last?.kind !== "match" || last.details.side !== "killer") return null;
  return amendLast(state, (d) => ({ ...d, gates: !d.gates }));
}

/**
 * Puts right what any past match counts as (a wrong key, a misread count), found by when it was
 * recorded. Its counts are kept for the stats; a win or loss becomes the player's own call, so
 * the rules don't judge it again. The streak and stats are counted from the log, so both follow.
 * Null when no match in the log was recorded at `at`, or it's already `result`.
 */
export function correctMatch(state: StreakState, at: number, result: Result): StreakState | null {
  const index = state.log.findIndex((e) => e.kind === "match" && e.at === at);
  const entry = state.log[index];
  if (entry?.kind !== "match" || entry.result === result) return null;
  const { judged: _, ...counts } = entry.details;
  const details: MatchDetails =
    result === "win" || result === "loss" ? { ...counts, judged: result } : counts;
  const log = state.log.with(index, { ...entry, result, details });
  return { ...state, log };
}

/** Takes any past match out of the log (one entered twice, or by mistake). Null if not found. */
export function removeMatch(state: StreakState, at: number): StreakState | null {
  const index = state.log.findIndex((e) => e.kind === "match" && e.at === at);
  if (index < 0) return null;
  return { ...state, log: state.log.toSpliced(index, 1) };
}

/** Ends the current streak (the best is kept). Does nothing if there's no streak to end. */
export function reset(state: StreakState, at: number): StreakState {
  if (!running(state)) return state;
  return withEntry(state, { kind: "reset", at, reason: "manual" });
}

/**
 * Takes back the last entry; a change of mode or rules goes back with the streak it ended.
 * Returns null when there's nothing to undo, or when the last entry is a change that doesn't say
 * what it changed from (logged by an older helper): the streak would carry on under other rules.
 */
export function undo(state: StreakState): { state: StreakState; undone: Entry } | null {
  const undone = state.log.at(-1);
  if (!undone) return null;
  if (undone.kind === "reset" && undone.reason !== "manual" && !undone.from) return null;
  const from = undone.kind === "reset" ? undone.from : undefined;
  return { state: { ...state, ...from, log: state.log.slice(0, -1) }, undone };
}

/** `next`, which differs from `before` in mode or rules, with the change logged. */
function switched(
  before: StreakState,
  next: StreakState,
  at: number,
  reason: "mode" | "rules",
): StreakState {
  const last = before.log.at(-1);
  // Nothing played yet, so there's nothing on the other side of the change.
  if (!last && !running(before)) return next;
  // Changed again with nothing played since: the first change already ended the streak, and
  // remembers what to go back to.
  if (last?.kind === "reset" && last.from) return next;
  const from = { mode: before.mode, rules: before.rules };
  return withEntry(next, { kind: "reset", at, reason, from });
}

/** Switches mode. A streak doesn't carry into another mode, so a running one ends. */
export function setMode(state: StreakState, mode: Mode, at: number): StreakState {
  return mode === state.mode ? state : switched(state, { ...state, mode }, at, "mode");
}

/** Changes the win rules. A running streak ends, so it's judged by one set of rules. */
export function setRules(state: StreakState, rules: Rules, at: number): StreakState {
  return sameRules(rules, state.rules) ? state : switched(state, { ...state, rules }, at, "rules");
}

export function setRole(state: StreakState, role: RoleChoice): StreakState {
  return role === state.role ? state : { ...state, role };
}

export function setLoadout(state: StreakState, loadout: string | null): StreakState {
  return loadout === state.loadout ? state : { ...state, loadout };
}

/**
 * Whether `later` is `earlier` played on: all it still holds of the same entries, and perhaps more
 * after them. Both as read by parseState, which writes an entry's fields in one order.
 */
export function goesOnFrom(later: StreakState, earlier: StreakState): boolean {
  const first = later.log[0];
  const from = earlier.log.findIndex((e) => e.at === first?.at && e.kind === first.kind);
  if (from < 0) return false;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  // Beginning further on, it has let go of the oldest entries, as only a full log does.
  if (from > 0 ? later.log.length < LOG_LIMIT : !same(later.carry, earlier.carry)) return false;
  return earlier.log.slice(from).every((entry, i) => same(entry, later.log[i]));
}

/** The last `count` matches, newest first. */
export function recentMatches(state: StreakState, count: number): MatchEntry[] {
  const matches: MatchEntry[] = [];
  for (let i = state.log.length - 1; i >= 0 && matches.length < count; i--) {
    const entry = state.log[i]!;
    if (entry.kind === "match") matches.push(entry);
  }
  return matches;
}

/** Ironman: the killers of `all` not yet won with in the current streak. */
export function ironmanLeft(state: StreakState, all: readonly string[]): string[] {
  const beaten = new Set(summarize(state).beaten);
  return all.filter((id) => !beaten.has(id));
}

// Reading saved state. Anything malformed is repaired or left out, never trusted.

const ROLE_CHOICES: readonly RoleChoice[] = ["any", "survivor", "killer"];

type Loose = Record<string, unknown>;
const obj = (value: unknown): Loose | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : null;
const count = (value: unknown) =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
const intIn = (value: unknown, lo: number, hi: number, fallback: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= lo && value <= hi
    ? value
    : fallback;
const text = (value: unknown) => (typeof value === "string" && value.length > 0 ? value : null);

function parseRules(value: unknown): Rules | null {
  const v = obj(value);
  const k = obj(v?.killer);
  const s = obj(v?.survivor);
  if (!v || !k || !s) return null;
  const killer: KillerRule = {
    minKills: intIn(k.minKills, 1, 4, 3),
    hatch: k.hatch === "kill" ? "kill" : "escape",
  };
  // Left out when off, so rules saved before these existed read and compare as they did.
  const minHooks = intIn(k.minHooks, 1, MAX_HOOKS, 0);
  if (minHooks > 0) killer.minHooks = minHooks;
  if (k.noGates === true) killer.noGates = true;
  return {
    killer,
    survivor: {
      need: s.need === "team" || s.need === "either" ? s.need : "me",
      minEscapes: intIn(s.minEscapes, 1, 4, 2),
      hatchCounts: s.hatchCounts !== false,
    },
    nearMiss: v.nearMiss === "draw" ? "draw" : "loss",
    lives: intIn(v.lives, 0, 3, 0),
  };
}

function parseDetails(value: unknown): MatchDetails {
  const v = obj(value) ?? {};
  const d: MatchDetails = { side: v.side === "killer" || v.side === "survivor" ? v.side : null };
  if (v.judged === "win" || v.judged === "loss") d.judged = v.judged;
  if (v.kills !== undefined) d.kills = intIn(v.kills, 0, 4, 0);
  if (typeof v.escaped === "boolean") d.escaped = v.escaped;
  if (v.escapes !== undefined) d.escapes = intIn(v.escapes, 0, 4, 0);
  if (v.hatch === true) d.hatch = true;
  if (v.hooks !== undefined) d.hooks = intIn(v.hooks, 0, MAX_HOOKS, 0);
  if (v.gates === true) d.gates = true;
  return d;
}

const RESULTS: readonly Result[] = ["win", "loss", "draw", "void"];

/** One log entry, as a saved state of `version` holds it; null when it doesn't read. */
export function parseEntry(value: unknown, version: number): Entry | null {
  const v = obj(value);
  if (!v || typeof v.at !== "number" || !Number.isFinite(v.at)) return null;
  if (v.kind === "match") {
    // Version 1 kept only the player's own call, as `outcome`.
    const result = version === 1 ? v.outcome : v.result;
    if (!RESULTS.includes(result as Result)) return null;
    const match: MatchEntry = {
      kind: "match",
      result: result as Result,
      details: version === 1 ? { side: null, judged: result as Outcome } : parseDetails(v.details),
      lives: intIn(v.lives, 0, 3, 0),
      at: v.at,
      loadout: text(v.loadout),
    };
    if (MODES.includes(v.mode as Mode)) match.mode = v.mode as Mode;
    return match;
  }
  if (v.kind === "reset") {
    const reason = v.reason === "mode" || v.reason === "rules" ? v.reason : "manual";
    const from = obj(v.from);
    const rules = parseRules(from?.rules);
    // Kept only when whole: rules that don't read aren't the ones to go back to.
    if (reason === "manual" || !from || !MODES.includes(from.mode as Mode)) {
      return { kind: "reset", at: v.at, reason };
    }
    if (from.rules !== null && !rules) return { kind: "reset", at: v.at, reason };
    return { kind: "reset", at: v.at, reason, from: { mode: from.mode as Mode, rules } };
  }
  return null;
}

/** Whether `raw` is a saved streak of a version this one reads (parseState starts over if not). */
export function readsState(raw: string): boolean {
  try {
    const v = obj(JSON.parse(raw));
    return v?.version === 1 || v?.version === 2;
  } catch {
    return false;
  }
}

/** Reads a saved state (this version or the one before), repairing what it can. */
export function parseState(raw: string | null): StreakState {
  if (raw === null) return initialState();
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return initialState();
  }
  const v = obj(value);
  if (!v || (v.version !== 1 && v.version !== 2)) return initialState();
  const carry = obj(v.carry) ?? {};
  const run = count(carry.run);
  return {
    version: 2,
    mode: MODES.includes(v.mode as Mode) ? (v.mode as Mode) : "classic",
    role: ROLE_CHOICES.includes(v.role as RoleChoice) ? (v.role as RoleChoice) : "any",
    rules: parseRules(v.rules),
    loadout: text(v.loadout),
    carry: {
      run,
      best: Math.max(count(carry.best), run),
      lost: count(carry.lost),
      beaten: Array.isArray(carry.beaten)
        ? carry.beaten.filter((id): id is string => typeof id === "string")
        : [],
    },
    log: (Array.isArray(v.log) ? v.log : [])
      .map((e) => parseEntry(e, v.version as number))
      .filter((e): e is Entry => e !== null)
      .slice(-LOG_LIMIT),
  };
}

export function serializeState(state: StreakState): string {
  return JSON.stringify(state);
}
