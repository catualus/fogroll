import { describe, expect, it } from "vitest";
import { buildIconReport } from "../src/icons-cli.ts";
import {
  buildIndex,
  extractWikiFiles,
  iconKey,
  resolveIcon,
  type IconRequest,
  type ImageOverrides,
} from "../src/icons.ts";

const noOverrides: ImageOverrides = { perks: {}, characters: {} };

describe("iconKey", () => {
  it("matches game assets to wiki file names despite capitalization and prefixes", () => {
    const pairs: [string, string][] = [
      ["/Game/UI/UMGAssets/Icons/Perks/DLC3/iconPerks_aceInTheHole", "IconPerks_aceInTheHole.png"],
      [
        "/Game/UI/UMGAssets/Icons/Perks/Lasagna/T_UI_iconPerks_Conviction",
        "IconPerks_conviction.png",
      ],
      [
        "/Game/UI/UMGAssets/Icons/Perks/Waffle/T_UI_iconsPerks_KillSpree",
        "IconPerks_killSpree.png",
      ],
      ["UI/Icons/CharPortraits/S04_JakePark_Portrait.png", "S04_JakePark_Portrait.png"],
    ];
    for (const [asset, file] of pairs) expect(iconKey(asset)).toBe(iconKey(file));
  });

  it("keeps different icons apart", () => {
    expect(iconKey("IconPerks_resilience.png")).not.toBe(iconKey("IconPerks_resurgence.png"));
  });
});

describe("extractWikiFiles", () => {
  const html = `
    <img src="/images/thumb/IconPerks_conviction.png/96px-IconPerks_conviction.png?abc123" />
    <img srcset="/images/thumb/IconPerks_conviction.png/192px-IconPerks_conviction.png?abc123 2x" />
    <img src="/images/S04_JakePark_Portrait.png?def456" />
    <a href="/wiki/File:IconPerks_ignored.png">a File: page link, not an image URL</a>
    <img src="/images/thumb/Hex%3A_Name.png/64px-Hex%3A_Name.png" />
  `;

  it("finds each image once, with its version, and skips thumbnail names", () => {
    expect(extractWikiFiles(html)).toEqual([
      { name: "IconPerks_conviction.png", version: "abc123" },
      { name: "S04_JakePark_Portrait.png", version: "def456" },
      { name: "Hex:_Name.png", version: "" },
    ]);
  });
});

describe("resolveIcon", () => {
  const index = buildIndex([
    { name: "IconPerks_conviction.png", version: "a1" },
    { name: "IconPerks_hexBloodFavour.png", version: "b2" },
    { name: "IconPerks_darkSense.png", version: "c3" },
  ]);
  const perk = (id: string, name: string, asset: string | null): IconRequest => ({
    kind: "perks",
    id,
    name,
    asset,
  });

  it("matches by asset path first", () => {
    const r = resolveIcon(
      perk("Conviction", "Conviction", "x/T_UI_iconPerks_Conviction"),
      index,
      noOverrides,
    );
    expect(r).toMatchObject({ status: "resolved", via: "asset", file: { version: "a1" } });
  });

  it("falls back to the perk's display name", () => {
    const r = resolveIcon(
      perk("DarkSense", "Dark Sense", "x/iconPerks_somethingElse"),
      index,
      noOverrides,
    );
    expect(r).toMatchObject({ status: "resolved", via: "name" });
  });

  it("works when upstream has no asset path", () => {
    const r = resolveIcon(perk("DarkSense", "Dark Sense", null), index, noOverrides);
    expect(r).toMatchObject({ status: "resolved", via: "name" });
  });

  it("uses an override before anything else, keeping the indexed version", () => {
    const overrides = { perks: { HexBloodFavor: "IconPerks_hexBloodFavour.png" }, characters: {} };
    const r = resolveIcon(
      perk("HexBloodFavor", "Hex: Blood Favor", "x/iconPerks_hexBloodFavor"),
      index,
      overrides,
    );
    expect(r).toMatchObject({ status: "resolved", via: "override", file: { version: "b2" } });
  });

  it("trusts an override the pages don't mention", () => {
    const overrides = { perks: {}, characters: { "7": "S99_Someone_Portrait.png" } };
    const r = resolveIcon(
      { kind: "characters", id: "7", name: "Someone", asset: "x.png" },
      index,
      overrides,
    );
    expect(r).toMatchObject({
      status: "resolved",
      file: { name: "S99_Someone_Portrait.png", version: "" },
    });
  });

  it("reports a miss", () => {
    expect(resolveIcon(perk("Nope", "Nope", "x/iconPerks_nope"), index, noOverrides).status).toBe(
      "missing",
    );
  });
});

describe("buildIconReport", () => {
  it("lists missing icons with what to add to the overrides", () => {
    const report = buildIconReport({
      total: 3,
      licensedSkipped: 1,
      missing: [
        { request: { kind: "perks", id: "Nope", name: "Nope", asset: null }, status: "missing" },
      ],
      failed: [],
      downloads: 2,
      written: 2,
    });
    expect(report).toContain("**Resolved:** 2 of 3");
    expect(report).toContain("| perks | `Nope` | Nope | none |");
    expect(report).toContain("overrides/images.json");
  });
});
