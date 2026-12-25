/**
 * The human-readable result of a sync run: what changed, what's broken, what needs a look.
 * On a scheduled run this becomes the pull request description.
 */
import { COLLECTIONS, type CollectionName, type Snapshot } from "@fogroll/schema";
import type { Issue } from "./issues.ts";
import type { LanguageResult } from "./languages.ts";

export interface CollectionDiff {
  added: string[];
  removed: string[];
  changed: string[];
}

export type SnapshotDiff = Record<CollectionName, CollectionDiff> & {
  disabledAdded: string[];
  disabledRemoved: string[];
};

function label(entity: unknown, id: string): string {
  const name =
    typeof entity === "object" && entity !== null && "name" in entity ? entity.name : null;
  return typeof name === "string" ? `${name} (${id})` : id;
}

export function diffSnapshots(previous: Snapshot | null, next: Snapshot): SnapshotDiff {
  const result = {} as SnapshotDiff;
  for (const name of COLLECTIONS) {
    const before: Record<string, unknown> = previous?.[name] ?? {};
    const after: Record<string, unknown> = next[name];
    result[name] = {
      added: Object.keys(after)
        .filter((id) => !(id in before))
        .map((id) => label(after[id], id)),
      removed: Object.keys(before)
        .filter((id) => !(id in after))
        .map((id) => label(before[id], id)),
      changed: Object.keys(after)
        .filter((id) => id in before && JSON.stringify(before[id]) !== JSON.stringify(after[id]))
        .map((id) => label(after[id], id)),
    };
  }
  const key = (d: Snapshot["disabled"][number]) => `${d.type}:${d.id}`;
  const before = new Set((previous?.disabled ?? []).map(key));
  const after = new Set(next.disabled.map(key));
  result.disabledAdded = [...after].filter((k) => !before.has(k));
  result.disabledRemoved = [...before].filter((k) => !after.has(k));
  return result;
}

const MAX_LISTED = 25;

function list(items: string[]): string {
  const shown = items.slice(0, MAX_LISTED).join(", ");
  return items.length > MAX_LISTED ? `${shown}, and ${items.length - MAX_LISTED} more` : shown;
}

/** Each translation, and what in it stays English. */
function languageSection(languages: readonly LanguageResult[]): string[] {
  if (languages.length === 0) return ["None: every name and text is in English."];
  return [
    "| Language | Lists | Names left in English | Perk texts left in English |",
    "|---|---|---|---|",
    ...languages.map(({ translation, state, missing }) => {
      const lists = state === "current" ? "up to date" : "some from before the last update";
      return `| ${translation.language} | ${lists} | ${missing.names} | ${missing.texts} |`;
    }),
  ];
}

export interface ReportInput {
  snapshot: Snapshot;
  previous: Snapshot | null;
  languages: readonly LanguageResult[];
  issues: Issue[];
  written: boolean;
}

export function buildReport({
  snapshot,
  previous,
  languages,
  issues,
  written,
}: ReportInput): string {
  const errors = issues.filter((i) => i.level === "error");
  const warnings = issues.filter((i) => i.level === "warning");
  const diff = diffSnapshots(previous, snapshot);
  const lines: string[] = [];

  lines.push("# Fogroll data sync report", "");
  lines.push(
    `- **Game version:** ${snapshot.gameVersion}${previous ? ` (previous snapshot: ${previous.gameVersion})` : " (no previous snapshot)"}`,
  );
  lines.push(`- **Generated:** ${snapshot.generatedAt}`);
  lines.push(
    written
      ? "- **Result:** snapshot written"
      : `- **Result:** blocked by ${errors.length} error(s); the previous snapshot was kept`,
  );
  lines.push("");

  lines.push(
    "## Counts",
    "",
    "| Collection | Count | Added | Removed | Changed |",
    "|---|---|---|---|---|",
  );
  for (const name of COLLECTIONS) {
    const d = diff[name];
    lines.push(
      `| ${name} | ${Object.keys(snapshot[name]).length} | ${d.added.length} | ${d.removed.length} | ${d.changed.length} |`,
    );
  }
  lines.push(
    `| disabled (killswitch) | ${snapshot.disabled.length} | ${diff.disabledAdded.length} | ${diff.disabledRemoved.length} | |`,
  );
  lines.push("");

  if (previous !== null) {
    const sections: string[] = [];
    for (const name of COLLECTIONS) {
      const d = diff[name];
      if (d.added.length) sections.push(`- **${name} added:** ${list(d.added)}`);
      if (d.removed.length) sections.push(`- **${name} removed:** ${list(d.removed)}`);
      if (d.changed.length) sections.push(`- **${name} changed:** ${list(d.changed)}`);
    }
    if (diff.disabledAdded.length)
      sections.push(`- **Newly disabled:** ${list(diff.disabledAdded)}`);
    if (diff.disabledRemoved.length)
      sections.push(`- **Re-enabled:** ${list(diff.disabledRemoved)}`);
    lines.push("## Changes since the previous snapshot", "");
    lines.push(...(sections.length ? sections : ["No changes."]), "");
  }

  if (written) lines.push("## Translations", "", ...languageSection(languages), "");

  lines.push(`## Errors (${errors.length})`, "");
  lines.push(
    ...(errors.length ? errors.map((i) => `- \`${i.code}\` ${i.message}`) : ["None."]),
    "",
  );
  lines.push(`## Warnings (${warnings.length})`, "");
  lines.push(
    ...(warnings.length ? warnings.map((i) => `- \`${i.code}\` ${i.message}`) : ["None."]),
    "",
  );

  return lines.join("\n");
}
