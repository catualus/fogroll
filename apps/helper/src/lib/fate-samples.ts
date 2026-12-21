/**
 * The fates as the player sees them, and the learned samples as fates.json keeps them. Plain
 * functions, kept apart from the reading (fates.svelte.ts) so they can be tested on their own.
 */
import type { Fate, FateRow, FateSample } from "@fogroll/scoreboard";

/** The fates an icon can be named, one icon each. */
export const FATES: readonly Fate[] = ["escaped", "sacrificed", "killed", "disconnected"];
/** Every fate a sample can have: "died" comes from ticking who escaped, which doesn't say how. */
export const LEARNED: readonly Fate[] = [...FATES, "died"];

/** How a fate is named to the player. */
export const FATE_WORD: Record<Fate, string> = {
  escaped: "Escaped",
  sacrificed: "Sacrificed",
  killed: "Killed",
  disconnected: "Disconnected",
  died: "Died",
};
/** What each fate's icon looks like, to help name it. */
export const FATE_HINT: Record<Fate, string> = {
  escaped: "a figure running out of a door",
  sacrificed: "a screaming skull with a spike, from the hook",
  killed: "a plain skull, from a mori or bleeding out",
  disconnected: "left the match",
  died: "you said they didn't escape, not how they died",
};

/** The most samples kept for one fate; naming another drops its oldest. */
export const KEEP = 6;

/** fates.json's samples, keeping only well-formed ones. */
export function parseSamples(text: string | null): FateSample[] {
  if (!text) return [];
  try {
    const saved = JSON.parse(text) as { samples?: unknown };
    if (!Array.isArray(saved.samples)) return [];
    return saved.samples.filter(
      (s): s is FateSample =>
        typeof s === "object" &&
        s !== null &&
        LEARNED.includes((s as FateSample).fate) &&
        Array.isArray((s as FateSample).signature) &&
        (s as FateSample).signature.every((n) => typeof n === "number" && Number.isFinite(n)),
    );
  } catch {
    return [];
  }
}

/** The samples as fates.json keeps them: four decimals is far finer than the reader needs. */
export function serializeSamples(samples: readonly FateSample[]): string {
  const rounded = samples.map((s) => ({
    fate: s.fate,
    signature: s.signature.map((n) => Math.round(n * 1e4) / 1e4),
  }));
  return JSON.stringify({ version: 1, samples: rounded });
}

/** `samples` with `added`, keeping at most KEEP of its fate (the newest). */
export function withSample(samples: readonly FateSample[], added: FateSample): FateSample[] {
  const same = samples.filter((s) => s.fate === added.fate);
  const drop = new Set(same.slice(0, Math.max(0, same.length + 1 - KEEP)));
  return [...samples.filter((s) => !drop.has(s)), added];
}

/** The rows as one sentence: "1 escaped, 2 sacrificed and 1 killed." plus any not known yet. */
export function describeFates(rows: readonly FateRow[]): string {
  const known = LEARNED.flatMap((fate) => {
    const n = rows.filter((r) => r.read?.fate === fate).length;
    return n ? [`${n} ${FATE_WORD[fate].toLowerCase()}`] : [];
  });
  const unknown = rows.filter((r) => r.marked && !r.read).length;
  const list = known.length > 1 ? `${known.slice(0, -1).join(", ")} and ${known.at(-1)}` : known[0];
  const read = list ? `${list.charAt(0).toUpperCase()}${list.slice(1)}.` : "";
  const ask =
    unknown === 0
      ? ""
      : `${unknown} ${unknown === 1 ? "icon" : "icons"} the helper doesn't know yet.`;
  return [read, ask].filter(Boolean).join(" ") || "No fates shown.";
}

/** When a scoreboard picture was saved, from its name (scoreboard-YYYY-MM-DD-HHMMSS.png). */
export function boardTime(name: string): number | null {
  const m = /(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(name);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m.map(Number) as number[];
  return new Date(y!, mo! - 1, d!, h!, mi!, s!).getTime();
}

/** Whether a row's read fits the player saying who escaped (`escaped`: row numbers). */
export const fits = (row: FateRow, escaped: readonly number[]) =>
  row.read !== undefined && (row.read.fate === "escaped") === escaped.includes(row.row);

/**
 * The rows as the player says they are, having ticked who escaped: a read that fits is kept, as
 * it can say more (a disconnect isn't a kill), and any other becomes escaped or died.
 */
export function asTicked(rows: readonly FateRow[], escaped: readonly number[]): FateRow[] {
  return rows.map((row) =>
    !row.marked || fits(row, escaped)
      ? row
      : {
          ...row,
          read: { fate: escaped.includes(row.row) ? "escaped" : "died", score: 1, lead: 1 },
        },
  );
}

/** A count the scoreboard shows, offered as the result to enter. */
export interface Implied {
  count: number;
  /** "3 kills", "1 escaped". */
  label: string;
  /** Anything the count leaves out, said beside it; "" when nothing. */
  note: string;
}

/**
 * The count the fates on a scoreboard give for the result being asked: kills (however they
 * died) for a killer, or how many escaped for a survivor's team rule. Null unless all four
 * fates show and are named (while someone still plays, the count isn't the match's), or when the
 * count can't settle it: the reader can't tell which survivor is you, so with "you or the team"
 * only no escapes, or enough of them, decide the match alone. Disconnects are left out of both
 * counts and said, since rules differ on them.
 */
export function impliedCount(
  rows: readonly FateRow[],
  ask: "call" | "escape" | "kills" | "escapes" | "either",
  minEscapes: number,
): Implied | null {
  if (rows.length !== 4 || rows.some((r) => !r.marked || !r.read)) return null;
  const n = (...fates: Fate[]) => rows.filter((r) => fates.includes(r.read!.fate)).length;
  const left = n("disconnected");
  const note = left ? `${left} disconnected, not counted.` : "";
  if (ask === "kills") {
    const count = n("sacrificed", "killed", "died");
    return { count, label: `${count} ${count === 1 ? "kill" : "kills"}`, note };
  }
  const count = n("escaped");
  if (ask === "escapes" || (ask === "either" && (count === 0 || count >= minEscapes))) {
    return { count, label: `${count} escaped`, note };
  }
  return null;
}

/** How many samples each fate has. */
export function counts(samples: readonly FateSample[]): Record<Fate, number> {
  const out = { escaped: 0, sacrificed: 0, killed: 0, disconnected: 0, died: 0 };
  for (const s of samples) out[s.fate]++;
  return out;
}
