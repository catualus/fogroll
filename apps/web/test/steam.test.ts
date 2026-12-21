import type { Snapshot } from "@fogroll/schema";
import { describe, expect, it } from "vitest";
import { chapters } from "../src/lib/roster.ts";
import { ownedFromSteam, steamOwnedApps, steamOwnership } from "../src/lib/steam.ts";

const character = (id: string, role: string, dlcId: string | null) => ({
  id,
  name: id,
  role,
  dlcId,
});

// Only the fields these read.
const snapshot = {
  characters: {
    dwight: character("dwight", "survivor", null),
    trapper: character("trapper", "killer", null),
    myers: character("myers", "killer", "halloween"),
    laurie: character("laurie", "survivor", "halloween"),
    ghost: character("ghost", "killer", "scream"),
    rin: character("rin", "survivor", "comeback"),
    yun: character("yun", "survivor", "comeback-2"),
  },
  dlc: {
    halloween: { id: "halloween", name: "Halloween", steamAppId: 530920, releasedAt: "2016-10-18" },
    scream: { id: "scream", name: "Ghost Face", steamAppId: 1067870, releasedAt: "2019-06-18" },
    comeback: { id: "comeback", name: "Comeback", steamAppId: null, releasedAt: "2019-03-19" },
    "comeback-2": { id: "comeback-2", name: "Later", steamAppId: null, releasedAt: "2024-01-01" },
  },
} as unknown as Snapshot;

const list = chapters(snapshot);
const page = (apps: number[]) =>
  `{"rgWishlist":[1,2],"rgOwnedPackages":[99],"rgOwnedApps":[${apps.join(",")}],"rgIgnoredApps":{}}`;

describe("steamOwnedApps", () => {
  it("reads the owned app ids from a pasted page, and nothing else", () => {
    expect(steamOwnedApps(page([381210, 530920]))).toEqual(new Set([381210, 530920]));
    expect(steamOwnedApps(`junk ${page([7])}\n`)).toEqual(new Set([7]));
    expect(steamOwnedApps(page([]))).toEqual(new Set());
  });

  it("reads a copy of a browser's JSON viewer, one app per line", () => {
    const viewer = [
      "rgWishlist\t[]",
      "rgOwnedPackages\t[…]",
      "rgOwnedApps\t",
      "0\t381210",
      "1:\t530920",
      "2: 7",
      "rgFollowedApps\t",
      "0\t999",
    ].join("\n");
    expect(steamOwnedApps(viewer)).toEqual(new Set([381210, 530920, 7]));
    expect(steamOwnedApps("rgOwnedApps\t[]\nrgFollowedApps\t[]")).toEqual(new Set());
    expect(steamOwnedApps("rgOwnedApps\nnothing here")).toBeNull();
  });

  it("refuses text that isn't Steam's page", () => {
    expect(steamOwnedApps("")).toBeNull();
    expect(steamOwnedApps("381210, 530920")).toBeNull();
    expect(steamOwnedApps('{"rgOwnedApps": "no"}')).toBeNull();
  });
});

describe("steamOwnership", () => {
  it("sorts chapters into owned, missing and unknown, leaving the base game out", () => {
    const result = steamOwnership(snapshot, list, new Set([381210, 530920]));
    expect(result.ownsGame).toBe(true);
    expect(result.owned.map((c) => c.id)).toEqual(["halloween"]);
    expect(result.missing.map((c) => c.id)).toEqual(["scream"]);
    expect(result.unknown.map((c) => c.id)).toEqual(["comeback", "comeback-2"]);
    expect(steamOwnership(snapshot, list, new Set()).ownsGame).toBe(false);
  });
});

describe("ownedFromSteam", () => {
  it("owns the base game and Steam's chapters, and keeps everyone owned before", () => {
    const result = steamOwnership(snapshot, list, new Set([530920]));
    const before = new Set(["ghost", "rin"]);
    // Ghost Face isn't on Steam's list, but may have been bought in the game: kept.
    expect(ownedFromSteam(list, result, (id) => before.has(id)).sort()).toEqual(
      ["dwight", "ghost", "laurie", "myers", "rin", "trapper"].sort(),
    );
  });

  it("unticks chapters Steam sells but doesn't list, only when asked", () => {
    const result = steamOwnership(snapshot, list, new Set([530920]));
    const before = new Set(["ghost", "rin"]);
    const owned = ownedFromSteam(list, result, (id) => before.has(id), { untickMissing: true });
    expect(owned.sort()).toEqual(["dwight", "laurie", "myers", "rin", "trapper"].sort());
  });
});
