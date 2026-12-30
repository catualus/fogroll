import type { Snapshot } from "@fogroll/schema";
import { describe, expect, it } from "vitest";
import {
  asOwned,
  createIndex,
  generalOwners,
  perkPoolFor,
  type RollSettings,
} from "../src/index.ts";
import { makeSnapshot } from "./fixture.ts";

/** The made-up data, with two characters who aren't sold anymore: s0 and k0. */
function soldOut(): Snapshot {
  const snapshot = makeSnapshot();
  for (const owner of ["s0", "k0"]) {
    for (const id of snapshot.characters[owner]!.perkIds) {
      snapshot.perks[id]!.generalName = `General ${id}`;
    }
  }
  return snapshot;
}

describe("the perks of characters no longer sold", () => {
  it("are general ones, under their other names, only for those without the character", () => {
    const snapshot = soldOut();
    const before = structuredClone(snapshot);
    const general = generalOwners(snapshot, ["k0", "s1"]);
    expect(general).toBe("s0");
    const { perks, characters } = asOwned(snapshot, general);
    expect(perks["sps0_0"]).toEqual({
      ...before.perks["sps0_0"],
      name: "General sps0_0",
      ownerId: null,
    });
    // The other's stay as they are, as does whoever is owned or not of those still sold.
    expect(perks["kpk0_0"]).toEqual(before.perks["kpk0_0"]);
    expect(perks["sps2_0"]).toEqual(before.perks["sps2_0"]);
    expect(characters).toBe(snapshot.characters);
    expect(snapshot).toEqual(before);
  });

  it("are as they were for a player with everyone, and with data that has no such perks", () => {
    const snapshot = soldOut();
    expect(generalOwners(snapshot, null)).toBe("");
    expect(asOwned(snapshot, "")).toBe(snapshot);
    expect(generalOwners(makeSnapshot(), [])).toBe("");
  });

  it("changes nothing for characters who were always sold", () => {
    const snapshot = soldOut();
    expect(generalOwners(snapshot, ["s1"])).toBe("k0 s0");
    expect(generalOwners(snapshot, ["s1", "s2", "k1"])).toBe("k0 s0");
  });

  it("are rolled for a player who only wants perks they can equip", () => {
    const snapshot = soldOut();
    const owned = new Set(["s1"]);
    const settings: RollSettings = {
      role: "survivor",
      ownedCharacterIds: owned,
      perkPool: "owned",
    };
    const pool = (data: Snapshot) =>
      perkPoolFor(createIndex(data), settings, "survivor").map((p) => p.id);
    expect(pool(snapshot)).not.toContain("sps0_0");
    const now = pool(asOwned(snapshot, generalOwners(snapshot, owned)));
    expect(now).toEqual(expect.arrayContaining(["sps0_0", "sps0_1", "sps0_2", "sps1_0"]));
    expect(now).not.toContain("sps2_0");
  });
});
