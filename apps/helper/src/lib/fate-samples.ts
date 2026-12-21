/**
 * The fates as the player sees them, and the learned samples as fates.json keeps them. Plain
 * functions, kept apart from the reading (fates.svelte.ts) so they can be tested on their own.
 */
import type { Fate, FateRow, FateSample } from "@fogroll/scoreboard";

export const FATES: readonly Fate[] = ["escaped", "sacrificed", "killed", "disconnected"];

/** How a fate is named to the player. */
export const FATE_WORD: Record<Fate, string> = {
  escaped: "Escaped",
  sacrificed: "Sacrificed",
  killed: "Killed",
  disconnected: "Disconnected",
};
/** What each fate's icon looks like, to help name it. */
export const FATE_HINT: Record<Fate, string> = {
  escaped: "a figure running out of a door",
  sacrificed: "a screaming skull with a spike, from the hook",
  killed: "a plain skull, from a mori or bleeding out",
  disconnected: "left the match",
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
        FATES.includes((s as FateSample).fate) &&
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

/** The rows as one sentence: "1 escaped, 2 sacrificed and 1 killed." plus any left to name. */
export function describeFates(rows: readonly FateRow[]): string {
  const known = FATES.flatMap((fate) => {
    const n = rows.filter((r) => r.read?.fate === fate).length;
    return n ? [`${n} ${FATE_WORD[fate].toLowerCase()}`] : [];
  });
  const unknown = rows.filter((r) => r.marked && !r.read).length;
  const list = known.length > 1 ? `${known.slice(0, -1).join(", ")} and ${known.at(-1)}` : known[0];
  const read = list ? `${list.charAt(0).toUpperCase()}${list.slice(1)}.` : "";
  const ask =
    unknown === 0
      ? ""
      : `${unknown} ${unknown === 1 ? "fate" : "fates"} to name on the Scoreboard page.`;
  return [read, ask].filter(Boolean).join(" ") || "No fates shown.";
}

/** How many samples each fate has. */
export function counts(samples: readonly FateSample[]): Record<Fate, number> {
  const out = { escaped: 0, sacrificed: 0, killed: 0, disconnected: 0 };
  for (const s of samples) out[s.fate]++;
  return out;
}
