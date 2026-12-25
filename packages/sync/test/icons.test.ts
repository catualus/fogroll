import { describe, expect, it } from "vitest";
import { buildIconReport, exitCode } from "../src/icons-cli.ts";
import {
  buildIndex,
  extractWikiFiles,
  iconKey,
  markAmbiguous,
  partPages,
  resolveIcon,
  type IconRequest,
  type ImageOverrides,
} from "../src/icons.ts";

const noOverrides: ImageOverrides = {
  perks: {},
  characters: {},
  items: {},
  addons: {},
  offerings: {},
  powers: {},
};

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

describe("partPages", () => {
  // As the wiki's Add-ons page links since December 2026.
  const html = `
    <a href="/wiki/Add-ons/Bear_Trap" title="Add-ons/Bear Trap">Bear Trap Add-ons</a>
    <a href="/wiki/Add-ons/Yamaoka%27s_Haunting">Yamaoka's Haunting Add-ons</a>
    <a href="/wiki/Add-ons/Bear_Trap#Overview">Bear Trap Add-ons again</a>
    <a href="/wiki/Toolboxes#Add-ons">Toolbox Add-ons</a>
    <a href="/wiki/Add-ons#Stacking">a section of this page</a>
    <a href="/wiki/Add-ons">this page</a>
    <a href="/wiki/Killers">another page</a>
    <a href="/wiki/Killers#Powers">another page's other section</a>
    <a href="/wiki/Talk:Add-ons">its discussion</a>
    <a href="/wiki/File:Add-ons/x.png#Add-ons">a file's page</a>
    <a href="/wiki/Add-ons/Bear_Trap?action=edit">an action</a>
    <a href="https://example.com/wiki/Add-ons/Elsewhere">another site</a>
  `;

  it("finds a list's subpages and other pages' sections of its name, each once", () => {
    expect(partPages(html, "Add-ons")).toEqual([
      "Add-ons/Bear_Trap",
      "Add-ons/Yamaoka%27s_Haunting",
      "Toolboxes",
    ]);
  });

  it("finds none on a list that's whole", () => {
    expect(partPages(html, "Perks")).toEqual([]);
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
    const overrides = { ...noOverrides, perks: { HexBloodFavor: "IconPerks_hexBloodFavour.png" } };
    const r = resolveIcon(
      perk("HexBloodFavor", "Hex: Blood Favor", "x/iconPerks_hexBloodFavor"),
      index,
      overrides,
    );
    expect(r).toMatchObject({ status: "resolved", via: "override", file: { version: "b2" } });
  });

  it("trusts an override the pages don't mention", () => {
    const overrides = { ...noOverrides, characters: { "7": "S99_Someone_Portrait.png" } };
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

  describe("add-ons that share a file name", () => {
    const addons = buildIndex([
      { name: "IconAddon_pocketWatchSpencersLastBreath.png", version: "n1" },
      { name: "IconAddon_pocketWatch.png", version: "p1" },
      { name: "IconAddon_honingStone.png", version: "h1" },
    ]);
    const addon = (id: string, power: string, name = "Pocket Watch"): IconRequest => ({
      kind: "addons",
      id,
      name,
      asset: `Icons/ItemAddons/${id}/iconAddon_pocketWatch`,
      qualifier: power,
    });
    const [nurse, vampire] = markAmbiguous([
      addon("Nurse", "Spencer's Last Breath"),
      addon("Vampire", "Vampiric Shift"),
    ]);

    it("aren't ambiguous when they use the very same game image", () => {
      const chains = (id: string): IconRequest => ({
        kind: "addons",
        id,
        name: "Begrimed Chains",
        asset: "Icons/ItemAddons/iconAddon_chainsBloody",
      });
      const marked = markAmbiguous([chains("Hillbilly"), chains("Bubba")]);
      expect(marked.map((r) => r.shared)).toEqual([
        { asset: false, name: false },
        { asset: false, name: false },
      ]);
    });

    it("are flagged as sharing both keys", () => {
      expect([nurse?.shared, vampire?.shared]).toEqual([
        { asset: true, name: true },
        { asset: true, name: true },
      ]);
    });

    it("match by file name plus power name", () => {
      expect(resolveIcon(nurse!, addons, noOverrides)).toMatchObject({
        status: "resolved",
        file: { version: "n1" },
      });
    });

    it("never fall back to the shared plain name, which may be another killer's", () => {
      expect(resolveIcon(vampire!, addons, noOverrides).status).toBe("missing");
    });

    it("still match plainly when the name is unique", () => {
      const [stone] = markAmbiguous([
        {
          kind: "addons",
          id: "Stone",
          name: "Honing Stone",
          asset: "x/iconAddon_honingStone",
          qualifier: "Bear Trap",
        },
      ]);
      expect(resolveIcon(stone!, addons, noOverrides)).toMatchObject({ via: "asset" });
    });
  });

  it("matches by name when upstream swapped two perks' asset paths", () => {
    const teamwork = buildIndex([
      { name: "IconPerks_teamworkToughenUp.png", version: "t1" },
      { name: "IconPerks_teamworkThrowDown.png", version: "d1" },
    ]);
    const [toughen, throwDown] = markAmbiguous([
      perk("S47P03", "Teamwork: Toughen Up", "x/T_UI_iconPerks_TeamworkThrowDown"),
      perk("S48P03", "Teamwork: Throw Down", "x/T_UI_iconPerks_TeamworkToughenUp"),
    ]);
    expect(resolveIcon(toughen!, teamwork, noOverrides)).toMatchObject({
      via: "name",
      file: { version: "t1" },
    });
    expect(resolveIcon(throwDown!, teamwork, noOverrides)).toMatchObject({
      via: "name",
      file: { version: "d1" },
    });
  });

  it("doesn't count an entry's own matching asset and name as shared", () => {
    const [conviction] = markAmbiguous([
      perk("Conviction", "Conviction", "x/T_UI_iconPerks_Conviction"),
    ]);
    expect(conviction?.shared).toEqual({ asset: false, name: false });
  });

  it("reports a miss", () => {
    expect(resolveIcon(perk("Nope", "Nope", "x/iconPerks_nope"), index, noOverrides).status).toBe(
      "missing",
    );
  });
});

describe("buildIconReport", () => {
  const request = (kind: IconRequest["kind"], id: string): IconRequest => ({
    kind,
    id,
    name: id,
    asset: null,
  });

  it("counts per kind and lists missing icons, required kinds first", () => {
    const missingAddon = request("addons", "Rope");
    const missingPerk = request("perks", "Nope");
    const report = buildIconReport({
      requests: [request("perks", "Ok"), missingPerk, missingAddon, request("items", "Kit")],
      missing: [
        { request: missingAddon, status: "missing" },
        { request: missingPerk, status: "missing" },
      ],
      failed: [],
      kept: [],
      downloads: 2,
      written: 2,
    });
    expect(report).toContain("| Perks | 1 of 2 (required: fix before release) |");
    expect(report).toContain("| Add-ons | 0 of 1 |");
    expect(report).toContain("| Items | 1 of 1 |");
    expect(report.indexOf("`Nope`")).toBeLessThan(report.indexOf("`Rope`"));
    expect(report).toContain("overrides/images.json");
    expect(report).not.toContain("earlier runs");
  });

  it("counts the icons that only earlier runs still have", () => {
    const requests = ["A", "B", "C"].map((id) => request("addons", id));
    const kept = [...requests.slice(0, 2), request("perks", "P")];
    const report = buildIconReport({
      requests,
      missing: [],
      failed: [],
      kept,
      downloads: 0,
      written: 3,
    });
    expect(report).toContain("| Add-ons | 3 of 3 |");
    expect(report).toContain("## Only from earlier runs");
    expect(report).toContain("Perks 1, Add-ons 2");
  });
});

describe("exitCode", () => {
  const some = (kind: IconRequest["kind"], count: number): IconRequest[] =>
    Array.from({ length: count }, (_, i) => ({ kind, id: `${i}`, name: `${i}`, asset: null }));
  const all = [...some("perks", 327), ...some("addons", 963), ...some("items", 40)];

  it("is 0 with every icon found", () => {
    expect(exitCode(all, [], [])).toBe(0);
  });

  it("is 1 when a new killer's or an event's icons are still missing", () => {
    const gaps = [...some("perks", 3), ...some("addons", 20), ...some("items", 7)];
    expect(exitCode(all, gaps, [])).toBe(1);
  });

  it("is 1 when icons are only there from earlier runs, however many", () => {
    expect(exitCode(all, [], some("addons", 928))).toBe(1);
  });

  it("is 3, too much to publish, when many of any kind are missing", () => {
    expect(exitCode(all, some("addons", 928), [])).toBe(3);
    expect(exitCode(all, some("addons", 97), [])).toBe(3);
    expect(exitCode(all, some("addons", 96), [])).toBe(1);
    expect(exitCode(all, some("items", 11), [])).toBe(3);
    expect(exitCode(all, some("items", 10), [])).toBe(1);
  });
});
