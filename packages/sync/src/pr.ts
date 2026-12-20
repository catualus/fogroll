/**
 * The title and body of the daily sync's pull request.
 *
 * The title comes from comparing the committed lock with the new one, which is always possible,
 * even when CI has no previous snapshot to diff against. The body is the sync report (names of
 * what was added, removed or changed), the icons that still need an override, and the
 * new-chapter checklist from the README.
 */
import type { DataLock } from "./lock.ts";

/** GitHub rejects bodies over 65,536 characters. */
const MAX_BODY = 60_000;

const SINGULAR: Record<string, string> = {
  characters: "character",
  perks: "perk",
  items: "item",
  powers: "power",
  addons: "add-on",
  offerings: "offering",
  maps: "map",
  dlc: "DLC",
};

function plural(count: number, collection: string): string {
  const one = SINGULAR[collection] ?? collection;
  return count === 1 || one === "DLC" ? one : `${one}s`;
}

export function pullRequestTitle(
  previous: DataLock | null,
  next: DataLock,
  missingIcons: number,
): string {
  const parts: string[] = [];
  for (const [collection, count] of Object.entries(next.counts)) {
    const delta = count - (previous?.counts[collection] ?? 0);
    if (delta !== 0) {
      parts.push(
        `${delta > 0 ? "+" : "−"}${Math.abs(delta)} ${plural(Math.abs(delta), collection)}`,
      );
    }
  }
  if (parts.length === 0) parts.push("changed entries");
  if (missingIcons > 0)
    parts.push(`${missingIcons} ${missingIcons === 1 ? "icon" : "icons"} missing`);
  return `Data ${next.gameVersion}: ${parts.join(", ")}`;
}

/** The "Missing" table from generated/icons-report.md, or null when nothing is missing. */
export function missingIconsSection(iconsReport: string | null): { text: string; count: number } {
  if (iconsReport === null) {
    return { text: "The icon job didn't run, so missing icons aren't known.", count: 0 };
  }
  const start = iconsReport.indexOf("## Missing");
  if (start === -1) return { text: "Every icon resolved.", count: 0 };
  const section = iconsReport
    .slice(start)
    .replace(/^## Missing/, "")
    .trim();
  // Table rows, minus the header row and its "| --- |" separator.
  const rows = section.split("\n").filter((line) => line.startsWith("|") && !/^\|\s*-/.test(line));
  const count = rows.length - 1;
  return { text: section, count: Math.max(count, 0) };
}

export function pullRequestBody(report: string, icons: { text: string }): string {
  const body = [
    "Opened by the daily data sync. Merging deploys the site with this data.",
    "",
    "Before merging, check the warnings below. On a chapter day:",
    "",
    "- [ ] New DLC added to `licensedDlc` or `originalDlc` in `packages/sync/overrides/licensing.json`",
    "- [ ] Perk numbers upstream left out filled in `packages/sync/overrides/text.json`",
    "- [ ] Missing icons added to `packages/sync/overrides/images.json`",
    "",
    "After changing an override, run `pnpm sync` locally and push the new `data/lock.json` to this branch.",
    "",
    "## Icons",
    "",
    icons.text,
    "",
    // The report starts with its own title; demote it under this PR's headings.
    report.replace(/^# .*\n/, "## Sync report\n"),
  ].join("\n");
  return body.length <= MAX_BODY
    ? body
    : `${body.slice(0, MAX_BODY)}\n\n…cut short. The full report is in the workflow run's log.`;
}
