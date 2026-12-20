/**
 * Streak keeping. The state is a log of what happened (match results, and resets), and the
 * current and best streak are worked out from it, so undo is just "drop the last entry" and can
 * never leave the numbers out of step.
 *
 * Every function returns a new state; nothing is mutated. The helper saves the state as JSON.
 */
import type { RoleChoice } from "@fogroll/engine";

/**
 * classic:    one character and build; you re-roll by hand when you want something new.
 * randomizer: every recorded match rolls a fresh character and build.
 */
export type Mode = "classic" | "randomizer";
export const MODES: readonly Mode[] = ["classic", "randomizer"];

export type Outcome = "win" | "loss";

export interface MatchEntry {
  kind: "match";
  outcome: Outcome;
  /** When it was recorded, in ms since the epoch. */
  at: number;
  /** The loadout played, as its share-link code; null if none was set. */
  loadout: string | null;
}

/** Ends the current streak without a loss: by hand, or because the mode changed. */
export interface ResetEntry {
  kind: "reset";
  at: number;
  reason: "manual" | "mode";
}

export type Entry = MatchEntry | ResetEntry;

/** What the trimmed-away start of the log added up to, so trimming never changes the numbers. */
export interface Carry {
  /** The best streak among trimmed entries. */
  best: number;
  /** The streak still running where the log now starts. */
  run: number;
}

export interface StreakState {
  version: 1;
  mode: Mode;
  role: RoleChoice;
  /** The loadout being played now, as its share-link code. */
  loadout: string | null;
  carry: Carry;
  /** Oldest first. */
  log: Entry[];
}

/** The log keeps this many entries; older ones are folded into `carry`. */
export const LOG_LIMIT = 500;

export function initialState(): StreakState {
  return {
    version: 1,
    mode: "classic",
    role: "any",
    loadout: null,
    carry: { best: 0, run: 0 },
    log: [],
  };
}

function step(acc: Carry, entry: Entry): Carry {
  if (entry.kind === "match" && entry.outcome === "win") {
    const run = acc.run + 1;
    return { run, best: Math.max(acc.best, run) };
  }
  return { run: 0, best: acc.best };
}

export interface Summary {
  current: number;
  best: number;
  wins: number;
  losses: number;
}

/** The current and best streak, and the win and loss counts in the log. */
export function summarize(state: StreakState): Summary {
  const { run, best } = state.log.reduce(step, state.carry);
  let wins = 0;
  let losses = 0;
  for (const entry of state.log) {
    if (entry.kind !== "match") continue;
    if (entry.outcome === "win") wins++;
    else losses++;
  }
  return { current: run, best, wins, losses };
}

function withEntry(state: StreakState, entry: Entry): StreakState {
  const log = [...state.log, entry];
  let carry = state.carry;
  while (log.length > LOG_LIMIT) carry = step(carry, log.shift()!);
  return { ...state, carry, log };
}

/** Records a match result, with the loadout being played. */
export function record(state: StreakState, outcome: Outcome, at: number): StreakState {
  return withEntry(state, { kind: "match", outcome, at, loadout: state.loadout });
}

/** Ends the current streak (the best is kept). Does nothing if there's no streak to end. */
export function reset(state: StreakState, at: number): StreakState {
  if (summarize(state).current === 0) return state;
  return withEntry(state, { kind: "reset", at, reason: "manual" });
}

/** Takes back the last entry. Returns null when there's nothing to undo. */
export function undo(state: StreakState): { state: StreakState; undone: Entry } | null {
  const undone = state.log.at(-1);
  if (!undone) return null;
  return { state: { ...state, log: state.log.slice(0, -1) }, undone };
}

/**
 * Switches mode. A streak in one mode doesn't carry into another, so a running streak ends
 * (the best is kept).
 */
export function setMode(state: StreakState, mode: Mode, at: number): StreakState {
  if (mode === state.mode) return state;
  const next = { ...state, mode };
  return summarize(state).current === 0
    ? next
    : withEntry(next, { kind: "reset", at, reason: "mode" });
}

export function setRole(state: StreakState, role: RoleChoice): StreakState {
  return role === state.role ? state : { ...state, role };
}

export function setLoadout(state: StreakState, loadout: string | null): StreakState {
  return loadout === state.loadout ? state : { ...state, loadout };
}

/** The last `count` match results, newest first. */
export function recentMatches(state: StreakState, count: number): MatchEntry[] {
  const matches: MatchEntry[] = [];
  for (let i = state.log.length - 1; i >= 0 && matches.length < count; i--) {
    const entry = state.log[i]!;
    if (entry.kind === "match") matches.push(entry);
  }
  return matches;
}

const ROLE_CHOICES: readonly RoleChoice[] = ["any", "survivor", "killer"];

const count = (value: unknown) =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;

function parseEntry(value: unknown): Entry | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.at !== "number" || !Number.isFinite(v.at)) return null;
  if (v.kind === "match" && (v.outcome === "win" || v.outcome === "loss")) {
    return {
      kind: "match",
      outcome: v.outcome,
      at: v.at,
      loadout: typeof v.loadout === "string" && v.loadout.length > 0 ? v.loadout : null,
    };
  }
  if (v.kind === "reset") {
    return { kind: "reset", at: v.at, reason: v.reason === "mode" ? "mode" : "manual" };
  }
  return null;
}

/** Reads a saved state, leaving out anything malformed. Unreadable data gives a fresh state. */
export function parseState(raw: string | null): StreakState {
  if (raw === null) return initialState();
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return initialState();
  }
  if (typeof value !== "object" || value === null) return initialState();
  const v = value as Partial<Record<keyof StreakState, unknown>>;
  if (v.version !== 1) return initialState();
  const carry = (typeof v.carry === "object" && v.carry !== null ? v.carry : {}) as Record<
    string,
    unknown
  >;
  const run = count(carry.run);
  return {
    version: 1,
    mode: MODES.includes(v.mode as Mode) ? (v.mode as Mode) : "classic",
    role: ROLE_CHOICES.includes(v.role as RoleChoice) ? (v.role as RoleChoice) : "any",
    loadout: typeof v.loadout === "string" && v.loadout.length > 0 ? v.loadout : null,
    carry: { run, best: Math.max(count(carry.best), run) },
    log: (Array.isArray(v.log) ? v.log : [])
      .map(parseEntry)
      .filter((e): e is Entry => e !== null)
      .slice(-LOG_LIMIT),
  };
}

export function serializeState(state: StreakState): string {
  return JSON.stringify(state);
}
