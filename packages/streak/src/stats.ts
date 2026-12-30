/**
 * Stats from the streak log: totals, each side, and each character played. Worked out from the
 * log on demand, like the streak itself, so undo and the hatch toggle are reflected at once.
 *
 * The log keeps the last LOG_LIMIT entries. Older matches are counted when they're handed in from
 * the history (history.ts); `trimmed` says there were some.
 */
import type { Role } from "@fogroll/schema";
import { isTrimmed } from "./history.ts";
import { characterOf, type Entry, type MatchEntry, type Mode, type StreakState } from "./index.ts";

export interface Tally {
  /** Every match, voids included. */
  matches: number;
  wins: number;
  losses: number;
  draws: number;
  voids: number;
}

export interface CharacterStats extends Tally {
  id: string;
  side: Role | null;
  /** Killer: kills per counted match. */
  kills: number | null;
  /** Survivor: the share of matches you escaped, 0 to 1, where that was entered. */
  escaped: number | null;
  /** When it was last played. */
  last: number;
}

export interface Stats {
  all: Tally;
  killer: Tally & { kills: number | null };
  survivor: Tally & { escaped: number | null };
  /** Most played first. */
  characters: CharacterStats[];
  /** The longest streak in these matches. */
  best: number;
  /** When the first of these matches was played. */
  from: number | null;
  /** Older matches were dropped from the log: only those handed in from the history count. */
  trimmed: boolean;
  /** With a mode chosen: matches recorded before modes were, so left out. */
  unrecorded: number;
}

export interface StatsOptions {
  /** Only matches played in this mode. */
  mode?: Mode;
  /** A character's side, for matches entered as your own call with no side. */
  roleOf?: (id: string) => Role | null;
  /** The entries dropped from the log, from the history (olderThan). */
  older?: readonly Entry[];
}

/** Wins out of decided matches (draws and voids count neither way), 0 to 1. */
export function winRate(t: Tally): number | null {
  const decided = t.wins + t.losses;
  return decided === 0 ? null : t.wins / decided;
}

const emptyTally = (): Tally => ({ matches: 0, wins: 0, losses: 0, draws: 0, voids: 0 });

function add(t: Tally, m: MatchEntry) {
  t.matches++;
  if (m.result === "win") t.wins++;
  else if (m.result === "loss") t.losses++;
  else if (m.result === "draw") t.draws++;
  else t.voids++;
}

/** A running mean. */
class Mean {
  sum = 0;
  count = 0;
  add(value: number) {
    this.sum += value;
    this.count++;
  }
  get value() {
    return this.count === 0 ? null : this.sum / this.count;
  }
}

/**
 * The longest run of wins, by the same rules as the streak: lives, and resets ending it. `from`:
 * the streak still running where the entries start.
 */
function longest(entries: readonly Entry[], from = { run: 0, lost: 0 }): number {
  let { run, lost } = from;
  let best = run;
  for (const entry of entries) {
    if (entry.kind === "reset") {
      run = 0;
      lost = 0;
    } else if (entry.result === "win") {
      run++;
      best = Math.max(best, run);
    } else if (entry.result === "loss" && run > 0 && ++lost > entry.lives) {
      run = 0;
      lost = 0;
    }
  }
  return best;
}

export function stats(state: StreakState, options: StatsOptions = {}): Stats {
  const all = emptyTally();
  const killer = emptyTally();
  const survivor = emptyTally();
  const kills = new Mean();
  const escaped = new Mean();
  const byCharacter = new Map<string, { s: CharacterStats; kills: Mean; escaped: Mean }>();
  let unrecorded = 0;
  let from: number | null = null;

  const older = options.older ?? [];
  for (const entry of [...older, ...state.log]) {
    if (entry.kind === "reset") continue;
    if (options.mode && entry.mode !== options.mode) {
      if (!entry.mode) unrecorded++;
      continue;
    }
    from ??= entry.at;
    add(all, entry);

    const id = characterOf(entry.loadout);
    const side = entry.details.side ?? (id ? (options.roleOf?.(id) ?? null) : null);
    const played = entry.result !== "void";
    if (side === "killer") {
      add(killer, entry);
      if (played && entry.details.kills !== undefined) kills.add(entry.details.kills);
    } else if (side === "survivor") {
      add(survivor, entry);
      if (played && entry.details.escaped !== undefined) escaped.add(+entry.details.escaped);
    }

    if (!id) continue;
    let c = byCharacter.get(id);
    if (!c) {
      c = {
        s: { id, side, ...emptyTally(), kills: null, escaped: null, last: entry.at },
        kills: new Mean(),
        escaped: new Mean(),
      };
      byCharacter.set(id, c);
    }
    add(c.s, entry);
    c.s.last = entry.at;
    c.s.side ??= side;
    if (played && entry.details.kills !== undefined) c.kills.add(entry.details.kills);
    if (played && entry.details.escaped !== undefined) c.escaped.add(+entry.details.escaped);
  }

  const characters = [...byCharacter.values()]
    .map(({ s, kills, escaped }) => ({ ...s, kills: kills.value, escaped: escaped.value }))
    .sort((a, b) => b.matches - a.matches || b.last - a.last);

  const { carry, log } = state;
  /** An entry that says how long a streak got: a match of the mode asked for, or any reset. */
  const counts = (entry: Entry | undefined) =>
    !!entry && (entry.kind === "reset" || !options.mode || entry.mode === options.mode);
  // The streak running where the log starts is of its first match's mode: a change ends it.
  const goesOn = log[0]?.kind === "match" && counts(log[0]);

  return {
    all,
    killer: { ...killer, kills: kills.value },
    survivor: { ...survivor, escaped: escaped.value },
    characters,
    // Without a mode, the best streak also counts what was trimmed away.
    best: Math.max(
      options.mode ? 0 : carry.best,
      longest(older.filter(counts)),
      longest(log.filter(counts), goesOn ? carry : undefined),
    ),
    from,
    trimmed: isTrimmed(state),
    unrecorded,
  };
}
