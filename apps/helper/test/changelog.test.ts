import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { changesBetween, compareVersions, parseChangelog } from "../src/lib/changelog.ts";

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const TEXT = `# What's new

Some words about this file.

## Next

- Not out yet.

## 0.3.0

- A change too long for one
  line of the file.
- Another.

## 0.2.10

- Older.

## 0.2.9

- Oldest.
`;

describe("the changelog", () => {
  it("is read by version, without what isn't out yet", () => {
    const releases = [
      { version: "0.3.0", changes: ["A change too long for one line of the file.", "Another."] },
      { version: "0.2.10", changes: ["Older."] },
      { version: "0.2.9", changes: ["Oldest."] },
    ];
    expect(parseChangelog(TEXT)).toEqual(releases);
    expect(parseChangelog(TEXT.replaceAll("\n", "\r\n"))).toEqual(releases);
  });

  it("says what an update brings, also when some versions were skipped", () => {
    expect(changesBetween(TEXT, "0.2.10", "0.3.0")).toHaveLength(2);
    expect(changesBetween(TEXT, "0.2.9", "0.3.0")).toHaveLength(3);
    expect(changesBetween(TEXT, "0.2.9", "0.2.10")).toEqual(["Older."]);
    // From before the changelog, or from a version that doesn't say.
    expect(changesBetween(TEXT, "0.1.0", "0.2.10")).toEqual(["Older.", "Oldest."]);
    expect(changesBetween(TEXT, null, "0.2.10")).toEqual(["Older.", "Oldest."]);
  });

  it("says nothing without an update, or when there's nothing to read", () => {
    expect(changesBetween(TEXT, "0.3.0", "0.3.0")).toEqual([]);
    // Back to an older version.
    expect(changesBetween(TEXT, "0.3.0", "0.2.9")).toEqual([]);
    // What releases up to 0.2.10 sent along: a link to their page.
    const link = "https://github.com/catualus/fogroll/releases/tag/helper-v0.2.10";
    expect(changesBetween(link, "0.2.9", "0.2.10")).toEqual([]);
    expect(changesBetween("", null, "0.2.10")).toEqual([]);
  });

  it("counts the numbers of a version as numbers", () => {
    const versions = ["1.0.0", "0.2.9", "0.10.0", "0.2.10", "0.2.1"];
    expect(versions.sort(compareVersions)).toEqual(["0.2.1", "0.2.9", "0.2.10", "0.10.0", "1.0.0"]);
    expect(compareVersions("0.2.10", "0.2.10")).toBe(0);
  });
});

describe("CHANGELOG.md", () => {
  const text = read("CHANGELOG.md");

  it("says what's new in this version, above the older ones", () => {
    const { version } = JSON.parse(read("package.json")) as { version: string };
    const versions = parseChangelog(text).map((release) => release.version);
    // A new version fails this until "Next" has become its number (docs/maintaining.md).
    expect(versions[0]).toBe(version);
    expect(versions).toEqual(versions.toSorted(compareVersions).reverse());
  });

  it("says it in whole sentences that need no formatting", () => {
    // What isn't out yet too, so there's nothing left to put right on the day of a release.
    const releases = parseChangelog(text.replace("\n## Next\n", "\n## 99.0.0\n"));
    for (const { version, changes } of releases) {
      expect(changes, version).not.toEqual([]);
      for (const change of changes) expect(change).toMatch(/^[A-Z][^`*_<>[\]]{10,200}\.$/);
    }
  });
});
