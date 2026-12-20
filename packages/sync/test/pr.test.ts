import { describe, expect, it } from "vitest";
import type { DataLock } from "../src/lock.ts";
import { missingIconsSection, pullRequestBody, pullRequestTitle } from "../src/pr.ts";

const lock = (gameVersion: string, counts: Record<string, number>): DataLock => ({
  schemaVersion: 1,
  gameVersion,
  snapshotHash: "0".repeat(64),
  overridesHash: "0".repeat(16),
  counts,
  upstreamVersions: {},
});

const ICONS_REPORT = `# Fogroll icon report

| Kind | Resolved |
| --- | --- |
| Perks | 3 of 3 |

## Missing

No wiki file matched these.

| Kind | Id | Name | Game asset |
| --- | --- | --- | --- |
| addons | \`A\` | Thing | \`/x\` |
| offerings | \`B\` | Other | \`/y\` |
`;

describe("pullRequestTitle", () => {
  it("sums up what was added and removed, and the missing icons", () => {
    const before = lock("10.3.2", { characters: 100, perks: 327, maps: 58, dlc: 53 });
    const after = lock("10.4.0", { characters: 102, perks: 333, maps: 57, dlc: 54 });
    expect(pullRequestTitle(before, after, 3)).toBe(
      "Data 10.4.0: +2 characters, +6 perks, −1 map, +1 DLC, 3 icons missing",
    );
  });

  it("says entries changed when no count did", () => {
    const same = lock("10.3.2", { perks: 327 });
    expect(pullRequestTitle(same, same, 0)).toBe("Data 10.3.2: changed entries");
  });

  it("counts everything as added when there's no previous lock", () => {
    expect(pullRequestTitle(null, lock("10.3.2", { perks: 1 }), 1)).toBe(
      "Data 10.3.2: +1 perk, 1 icon missing",
    );
  });
});

describe("missingIconsSection", () => {
  it("counts the rows of the Missing table", () => {
    const section = missingIconsSection(ICONS_REPORT);
    expect(section.count).toBe(2);
    expect(section.text).toContain("| addons | `A` | Thing | `/x` |");
  });

  it("handles a report with nothing missing, and no report", () => {
    expect(missingIconsSection("# Fogroll icon report\n").count).toBe(0);
    expect(missingIconsSection(null).text).toMatch(/didn't run/);
  });
});

describe("pullRequestBody", () => {
  it("puts the report under its own heading and cuts an oversized body short", () => {
    const body = pullRequestBody("# Fogroll data sync report\n\nAll fine.\n", { text: "None." });
    expect(body).toContain("## Sync report\n\nAll fine.");
    expect(body).not.toContain("# Fogroll data sync report");

    const huge = pullRequestBody(`# R\n${"x".repeat(70_000)}`, { text: "" });
    expect(huge.length).toBeLessThan(65_536);
    expect(huge).toMatch(/cut short/);
  });
});
