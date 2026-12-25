import { describe, expect, it } from "vitest";
import { buildIconReport } from "../src/icons-cli.ts";
import type { IconRequest } from "../src/icons.ts";
import type { DataLock } from "../src/lock.ts";
import { missingIconsSection, pullRequestBody, pullRequestTitle } from "../src/pr.ts";

const lock = (gameVersion: string, counts: Record<string, number>): DataLock => ({
  schemaVersion: 1,
  gameVersion,
  snapshotHash: "0".repeat(64),
  overridesHash: "0".repeat(16),
  counts,
  languages: { de: "current" },
  upstreamVersions: {},
});

const icon = (kind: IconRequest["kind"], id: string): IconRequest => ({
  kind,
  id,
  name: `The ${id}`,
  asset: `/${id}`,
});
const icons = [icon("perks", "P"), icon("addons", "A"), icon("offerings", "O")];
const iconReport = (gaps: Partial<Parameters<typeof buildIconReport>[0]>) =>
  buildIconReport({
    requests: icons,
    missing: [],
    failed: [],
    kept: [],
    downloads: 0,
    written: 3,
    ...gaps,
  });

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

  it("says when only the translations changed", () => {
    const next = lock("10.3.2", { perks: 327 });
    const behind: DataLock = { ...next, languages: { de: "behind" } };
    expect(pullRequestTitle(behind, next, 0)).toBe("Data 10.3.2: translations");
    // A lock from before there were any.
    const { languages: _, ...older } = next;
    expect(pullRequestTitle(older as DataLock, next, 0)).toBe("Data 10.3.2: translations");
    const changed: DataLock = { ...behind, snapshotHash: "1".repeat(64) };
    expect(pullRequestTitle(changed, next, 0)).toBe("Data 10.3.2: changed entries");
  });

  it("counts everything as added when there's no previous lock", () => {
    expect(pullRequestTitle(null, lock("10.3.2", { perks: 1 }), 1)).toBe(
      "Data 10.3.2: +1 perk, 1 icon missing",
    );
  });
});

describe("missingIconsSection", () => {
  it("lists and counts the icons with no file and those that didn't download", () => {
    const section = missingIconsSection(
      iconReport({
        missing: icons.slice(0, 2).map((request) => ({ request, status: "missing" })),
        failed: icons
          .slice(2)
          .map((request) => ({ resolution: { request, status: "missing" }, reason: "404" })),
      }),
    );
    expect(section.count).toBe(3);
    expect(section.text).toMatch(/^### Missing\n/);
    expect(section.text).toContain("| addons | `A` | The A | `/A` |");
    expect(section.text).toContain("### Failed to download");
  });

  it("says which are only there from earlier runs, without counting them as missing", () => {
    const section = missingIconsSection(iconReport({ kept: icons }));
    expect(section.count).toBe(0);
    expect(section.text).toContain("Perks 1, Add-ons 1, Offerings 1");
  });

  it("handles a report with nothing missing, and no report", () => {
    expect(missingIconsSection(iconReport({}))).toEqual({ text: "Every icon resolved.", count: 0 });
    expect(missingIconsSection(null).text).toMatch(/didn't finish/);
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
