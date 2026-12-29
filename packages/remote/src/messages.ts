/** What the helper and its phones say to each other, inside the sealed messages. */
import type { Mode, Result } from "@fogroll/streak";

export type { Mode, Result };

/** What a phone can ask for: the same as the hotkeys. */
export const REMOTE_ACTIONS = [
  "win",
  "loss",
  "count-0",
  "count-1",
  "count-2",
  "count-3",
  "count-4",
  "hook",
  "hook-minus",
  "hatch",
  "gates",
  "void",
  "undo",
  "reroll",
  "overlay",
  "vote",
] as const;
export type RemoteAction = (typeof REMOTE_ACTIONS)[number];

/** What a phone's button for "vote" said when it was pressed. */
export const VOTE_WISHES = ["start", "end"] as const;
export type VoteWish = (typeof VOTE_WISHES)[number];

/** Phone → helper. */
export interface ActionMessage {
  type: "action";
  /**
   * Random, so the helper can answer it and refuse to run it twice. Asking again for the same
   * thing, when no answer came, uses the same one (asking.ts).
   */
  id: string;
  action: RemoteAction;
  /**
   * For "vote", which can do either: a vote may have ended by itself as its end was asked for.
   * Helpers up to 0.2.12 don't look at it.
   */
  vote?: VoteWish;
  /** When it was sent (ms since 1970), so an old message replayed later is refused. */
  at: number;
}

/** The streak and loadout, as the overlay shows them. */
export interface RemoteView {
  current: number;
  best: number;
  mode: Mode;
  rule: string;
  lives: { left: number; max: number } | null;
  /** Missing from helpers older than this. */
  hooks?: { count: number; need: number } | null;
  ironman: { beaten: number; total: number } | null;
  character: { name: string; role: "survivor" | "killer"; portrait: string | null } | null;
  perks: { name: string; icon: string | null }[];
  /** The language of every name in the message; missing from older helpers, whose are English. */
  lang?: string;
  /** The challenge the loadout was rolled under; missing from helpers older than this. */
  challenge?: string | null;
  recent: Result[];
  last: { result: Result; id: number } | null;
}

/** What the win rule asks after a match, as the helper's own result buttons do. */
export type Ask = "call" | "kills" | "escapes" | "escape" | "either";

/** How to draw the result buttons. */
export interface RemotePad {
  ask: Ask;
  /** What 0 to 4 kills or escapes would count as, for kills, escapes and either. */
  counts: Result[];
  /** Whether marking the hatch can change a result under these rules. */
  hatch: boolean;
  /** Whether the overlay is turned on. */
  overlay: boolean;
  /**
   * Hooks counted in the match being played, when the rules need some; null otherwise. Missing
   * from helpers older than this.
   */
  hooks?: { count: number; need: number } | null;
  /** Whether marking the exit gates opened can change a result. Missing from older helpers. */
  gates?: boolean;
  /**
   * Whether the stream's chat is voting on the perks now, which "vote" starts and ends, and what
   * there is to say of it, if anything: that it's on, or what came of it. Missing where there can't
   * be a vote, as with nobody signed in to Twitch, and from older helpers.
   */
  vote?: { on: boolean; said: string };
}

/** One of the latest results, for the phone's list. */
export interface RemoteMatch {
  result: Result;
  /** The character's name; empty when no loadout was set. */
  character: string;
  portrait: string | null;
  /** The details as a few words: "3K", "Escaped, hatch". */
  detail: string;
  at: number;
}

/** A character's record. Rates are 0 to 1, or null with nothing to count. */
export interface RemoteCharacter {
  name: string;
  side: "survivor" | "killer" | null;
  matches: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number | null;
  /** Killer: kills per match. */
  kills: number | null;
  /** Survivor: the share of matches escaped. */
  escaped: number | null;
}

/** The stats on the helper's History page, across all modes. */
export interface RemoteStats {
  matches: number;
  winRate: number | null;
  best: number;
  killer: { matches: number; winRate: number | null; kills: number | null } | null;
  survivor: { matches: number; winRate: number | null; escaped: number | null } | null;
  /** The character being played now. */
  current: RemoteCharacter | null;
  /** Most played first, up to REMOTE_CHARACTERS. */
  characters: RemoteCharacter[];
  /** Characters played beyond those listed. */
  more: number;
}

/** How many characters a state message lists, to keep it well inside the relay's size limit. */
export const REMOTE_CHARACTERS = 40;

/** Helper → phones: everything a phone shows, sent on every change. */
export interface StateMessage {
  type: "state";
  view: RemoteView;
  pad: RemotePad;
  /** The latest results, newest first. Missing from helpers older than this. */
  history?: RemoteMatch[];
  stats?: RemoteStats;
  /** What came of a phone's action, for the phone that sent it. */
  reply: { id: string; text: string } | null;
  /**
   * The PC's clock when this was sent, so a phone whose clock is off stamps its actions in the
   * PC's time and they aren't refused as too old. Missing from helpers older than this.
   */
  clock?: number;
}

/**
 * The most bytes a state message may take as JSON. Sealed and base64-encoded it grows by about a
 * third, and the relay refuses anything over 16 KiB.
 */
export const STATE_LIMIT = 11_000;

/** How many bytes a message is sealed from: a Japanese letter is three. */
const bytes = (message: StateMessage) => new TextEncoder().encode(JSON.stringify(message)).length;

/** Leaves the last characters out of the table until the message fits under STATE_LIMIT. */
export function fit(message: StateMessage) {
  const stats = message.stats;
  while (stats && stats.characters.length > 0 && bytes(message) > STATE_LIMIT) {
    stats.characters = stats.characters.slice(0, -1);
    stats.more++;
  }
}

/**
 * What the helper answered, without the perks of a new loadout. Helpers up to 0.2.9 name them all;
 * a phone shows them already, and has little room.
 */
export function brief(answer: string): string {
  return answer.replace(/(New loadout: .+?), with [^.]+\./, "$1.");
}

export function parseAction(value: unknown): ActionMessage | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Partial<ActionMessage>;
  return v.type === "action" &&
    typeof v.id === "string" &&
    v.id.length <= 64 &&
    typeof v.at === "number" &&
    REMOTE_ACTIONS.includes(v.action as RemoteAction)
    ? {
        type: "action",
        id: v.id,
        action: v.action as RemoteAction,
        ...(VOTE_WISHES.includes(v.vote as VoteWish) && { vote: v.vote }),
        at: v.at,
      }
    : null;
}

/**
 * A light check: a state message can only come from the paired helper (it's sealed with the
 * shared key), so this only guards against a different version's shape.
 */
export function parseState(value: unknown): StateMessage | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Partial<StateMessage>;
  return v.type === "state" &&
    typeof v.view === "object" &&
    v.view !== null &&
    Array.isArray(v.view.perks) &&
    Array.isArray(v.view.recent) &&
    typeof v.pad === "object" &&
    v.pad !== null &&
    Array.isArray(v.pad.counts)
    ? (v as StateMessage)
    : null;
}

/** How far a phone's clock may be from the PC's, and how long an action stays good. */
export const ACTION_WINDOW_MS = 5 * 60 * 1000;

/** Refuses an action seen before or sent too long ago, so a recorded one can't be replayed. */
export class ReplayGuard {
  #seen = new Map<string, number>();

  accept(message: ActionMessage, now = Date.now()): boolean {
    if (Math.abs(now - message.at) > ACTION_WINDOW_MS) return false;
    for (const [id, at] of this.#seen) if (now - at > 2 * ACTION_WINDOW_MS) this.#seen.delete(id);
    if (this.#seen.has(message.id)) return false;
    this.#seen.set(message.id, now);
    return true;
  }
}

export function newActionId(): string {
  return crypto.randomUUID();
}
