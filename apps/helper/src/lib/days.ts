/** The History page's matches, by the day they were played. A plain function, no state. */
import type { MatchEntry } from "@fogroll/streak";

const day = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const datedDay = new Intl.DateTimeFormat(undefined, { dateStyle: "full" });

export interface Day {
  /** The day's name, with the year unless it's this one. No two days have the same. */
  readonly label: string;
  /** Its matches, newest first. */
  readonly items: MatchEntry[];
}

/**
 * The newest `most` of these matches in days, newest first, by the times they show. The log's own
 * order can differ: the PC's clock may have run ahead for an evening, or a synced PC's does.
 */
export function daysOf(matches: readonly MatchEntry[], most: number, now = new Date()): Day[] {
  const days: Day[] = [];
  for (const match of matches.toSorted((a, b) => b.at - a.at).slice(0, most)) {
    const sameYear = new Date(match.at).getFullYear() === now.getFullYear();
    const label = (sameYear ? day : datedDay).format(match.at);
    const last = days.at(-1);
    if (last?.label === label) last.items.push(match);
    else days.push({ label, items: [match] });
  }
  return days;
}
