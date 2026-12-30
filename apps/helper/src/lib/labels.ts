/** What the win rules ask for and how results read, in a few words. Plain functions, no state. */
import {
  MAX_HOOKS,
  type MatchDetails,
  type MatchEntry,
  type Result,
  type Rules,
} from "@fogroll/streak";
import type { Role } from "@fogroll/schema";

export const RESULT_WORD: Record<Result, string> = {
  win: "Win",
  loss: "Loss",
  draw: "Draw",
  void: "Void",
};

/**
 * What the current rules ask for after a match on this side:
 * call: Win or Loss (no rules yet, or the side isn't known).
 * escape: whether you escaped.  kills / escapes: a count.  either: escaped, or a team count.
 */
export type Ask = "call" | "escape" | "kills" | "escapes" | "either";

export function askFor(rules: Rules | null, side: Role | null): Ask {
  if (!rules || !side) return "call";
  if (side === "killer") return "kills";
  const need = rules.survivor.need;
  return need === "me" ? "escape" : need === "team" ? "escapes" : "either";
}

/** The win rule for one side, as a few words. */
export function ruleLabel(rules: Rules | null, side: Role | null): string {
  if (!rules || !side) return "Your call";
  if (side === "killer") {
    const { minKills, minHooks, noGates } = rules.killer;
    const parts = [minKills === 4 ? "4K" : `${minKills}K or more`];
    if (minHooks) parts.push(minHooks === MAX_HOOKS ? "all 12 hooks" : `${minHooks}+ hooks`);
    if (noGates) parts.push("no gates");
    return parts.join(", ");
  }
  const s = rules.survivor;
  if (s.need === "me") return "You escape";
  const all = s.minEscapes === 4;
  if (s.need === "team") return all ? "All 4 escape" : `${s.minEscapes}+ escape`;
  return `You escape or ${all ? "all 4" : `${s.minEscapes}+`} escape`;
}

/** A match's details as a few words, for the results list. */
export function detailLabel(m: MatchEntry): string {
  const d = m.details;
  if (m.result === "void") return "Void";
  if (d.judged) return "Your call";
  const hatch = d.hatch ? ", hatch" : "";
  if (d.kills !== undefined) {
    const hooks = d.hooks !== undefined ? `, ${d.hooks} ${d.hooks === 1 ? "hook" : "hooks"}` : "";
    return `${d.kills}K${hatch}${hooks}${d.gates ? ", gates" : ""}`;
  }
  if (d.escapes !== undefined) {
    const me = d.escaped === true ? "Escaped" : d.escaped === false ? "Died" : "";
    return `${me ? `${me}, ` : ""}${d.escapes} escaped${hatch}`;
  }
  if (d.escaped !== undefined) return `${d.escaped ? "Escaped" : "Died"}${hatch}`;
  return "";
}

/**
 * Why a killer match with enough kills was still a loss under these rules, as a few words; null
 * when it wasn't (including when the kills fell short, which says enough on its own).
 */
export function missedBy(rules: Rules | null, d: MatchDetails): string | null {
  const k = rules?.killer;
  if (!k || d.side !== "killer" || d.judged || d.kills === undefined) return null;
  const hatchKill = d.hatch && k.hatch === "kill" ? 1 : 0;
  if (Math.min(4, d.kills + hatchKill) < k.minKills) return null;
  if (k.noGates && d.gates) return "the gates were opened";
  const hooks = d.hooks ?? 0;
  if (k.minHooks && hooks < k.minHooks) return `${hooks} of ${k.minHooks} hooks`;
  return null;
}
