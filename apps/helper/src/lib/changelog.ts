/**
 * Reads CHANGELOG.md: a version's number as a heading ("## 0.2.10"), and under it a list of what
 * players will notice. A release sends its own part of the file and the older ones along with the
 * update (scripts/release-manifest.ts), so an older helper can say what a newer one brings.
 */
export interface Release {
  version: string;
  changes: string[];
}

export const isVersion = (value: unknown): value is string =>
  typeof value === "string" && /^\d+\.\d+\.\d+$/.test(value);

/** Below 0 when `a` is the older one. Numbers count as numbers: 0.2.10 comes after 0.2.9. */
export const compareVersions = (a: string, b: string): number =>
  a.localeCompare(b, "en", { numeric: true });

/** The versions in `text`, in its order. Whatever isn't about one is left out, such as "Next". */
export const parseChangelog = (text: string): Release[] =>
  text
    .split(/^## /m)
    .map((part) => {
      const [version = "", ...changes] = part
        .split(/^- /m)
        .map((words) => words.replace(/\s+/g, " ").trim());
      return { version, changes };
    })
    .filter(({ version }) => isVersion(version));

/**
 * What `to` brings to someone who has `from`, the versions between them included, newest first.
 * With null for `from`, everything up to `to`.
 */
export const changesBetween = (text: string, from: string | null, to: string): string[] =>
  parseChangelog(text)
    .filter(
      ({ version }) =>
        compareVersions(version, to) <= 0 && (from === null || compareVersions(version, from) > 0),
    )
    .flatMap(({ changes }) => changes);
