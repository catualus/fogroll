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
  if (parts.length === 0) {
    // The same English data: a translation that was behind has caught up, or the other way round.
    const same = previous?.snapshotHash === next.snapshotHash;
    const languages = JSON.stringify(previous?.languages) !== JSON.stringify(next.languages);
    parts.push(same && languages ? "translations" : "changed entries");
  }
  if (missingIcons > 0)
    parts.push(`${missingIcons} ${missingIcons === 1 ? "icon" : "icons"} missing`);
  return `Data ${next.gameVersion}: ${parts.join(", ")}`;
}

/** What generated/icons-report.md has below its counts, and how many icons are missing. */
export function missingIconsSection(iconsReport: string | null): { text: string; count: number } {
  if (iconsReport === null) {
    return { text: "The icon job didn't finish, so missing icons aren't known.", count: 0 };
  }
  const start = iconsReport.indexOf("\n## ");
  if (start === -1) return { text: "Every icon resolved.", count: 0 };
  // One level down: these come under this PR's own "Icons" heading.
  const text = iconsReport.slice(start).trim().replace(/^## /gm, "### ");
  // A table row each for those with no file, a list item each for those that didn't download:
  // the kind, then the id in backticks.
  const count = text.match(/^(?:\| \w+ \||- \w+) `/gm)?.length ?? 0;
  return { text, count };
}

export function pullRequestBody(report: string, icons: { text: string }): string {
  const body = [
    "Opened by the daily data sync. Merging deploys the site with this data.",
    "",
    "Before merging, check the warnings below. On a chapter day:",
    "",
    "- [ ] New DLC added to `licensedDlc` or `originalDlc` in `packages/sync/overrides/licensing.json`",
    "- [ ] Perk numbers upstream left out filled in `packages/sync/overrides/text.json`",
    "- [ ] New perks given a category in `packages/sync/overrides/perks.json`, if upstream has none",
    "- [ ] New status effects given their word in each language in `packages/sync/overrides/words.json`",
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
