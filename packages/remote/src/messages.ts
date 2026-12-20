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
  "hatch",
  "void",
  "undo",
  "reroll",
  "overlay",
] as const;
export type RemoteAction = (typeof REMOTE_ACTIONS)[number];

/** Phone → helper. */
export interface ActionMessage {
  type: "action";
  /** Random, so the helper can answer it and refuse to run it twice. */
  id: string;
  action: RemoteAction;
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
  ironman: { beaten: number; total: number } | null;
  character: { name: string; role: "survivor" | "killer"; portrait: string | null } | null;
  perks: { name: string; icon: string | null }[];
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
}

/** Helper → phones: everything a phone shows, sent on every change. */
export interface StateMessage {
  type: "state";
  view: RemoteView;
  pad: RemotePad;
  /** What came of a phone's action, for the phone that sent it. */
  reply: { id: string; text: string } | null;
}

export function parseAction(value: unknown): ActionMessage | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Partial<ActionMessage>;
  return v.type === "action" &&
    typeof v.id === "string" &&
    v.id.length <= 64 &&
    typeof v.at === "number" &&
    REMOTE_ACTIONS.includes(v.action as RemoteAction)
    ? { type: "action", id: v.id, action: v.action as RemoteAction, at: v.at }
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
