import type { Snapshot } from "@fogroll/schema";
import { describe, expect, it } from "vitest";
import { checkIntegrity, countEntries } from "../src/integrity.ts";
import { IssueLog } from "../src/issues.ts";
import { normalize } from "../src/normalize.ts";
import { FIXED_NOW, KILLER_ID, makeOverrides, makeRaw } from "./fixture.ts";

function goodSnapshot(): Snapshot {
  return structuredClone(normalize(makeRaw(), makeOverrides(), FIXED_NOW).snapshot);
}

function check(snapshot: Snapshot, previous: Snapshot | null = null) {
  const log = new IssueLog();
  checkIntegrity(snapshot, previous && countEntries(previous), log);
  return log;
}

const errorCodes = (log: IssueLog) => log.errors.map((i) => i.code);

describe("checkIntegrity", () => {
  it("passes a consistent snapshot", () => {
    expect(check(goodSnapshot()).errors).toEqual([]);
  });

  it("fails a character without exactly three unique perks", () => {
    const snapshot = goodSnapshot();
    snapshot.characters["0"]!.perkIds = ["Sprint", "Sprint", "Hide"];
    expect(errorCodes(check(snapshot))).toContain("character.perk-count");
  });

  it("fails a character whose perk doesn't exist", () => {
    const snapshot = goodSnapshot();
    snapshot.characters["0"]!.perkIds = ["Sprint", "Hide", "Gone"];
    expect(errorCodes(check(snapshot))).toContain("character.missing-perk");
  });

  it("fails a perk listed by a character it doesn't belong to", () => {
    const snapshot = goodSnapshot();
    snapshot.perks["Mend"]!.ownerId = "1";
    const codes = errorCodes(check(snapshot));
    expect(codes).toContain("character.perk-owner");
    expect(codes).toContain("perk.not-listed");
  });

  it("fails a killer without a power", () => {
    const snapshot = goodSnapshot();
    delete snapshot.powers["Item_Slasher_Snare"];
    expect(errorCodes(check(snapshot))).toContain("killer.missing-power");
  });

  it("fails when a role has too few perks for a loadout", () => {
    const snapshot = goodSnapshot();
    delete snapshot.perks["Gloom"];
    expect(errorCodes(check(snapshot))).toContain("pool.perks");
  });

  it("fails a snapshot that doesn't match the schema", () => {
    const snapshot = goodSnapshot();
    (snapshot.characters[KILLER_ID] as { role: string }).role = "spectator";
    expect(errorCodes(check(snapshot))).toContain("schema.invalid");
  });

  it("fails when a collection shrinks by more than 5%", () => {
    const previous = goodSnapshot();
    for (let i = 0; i < 40; i++) {
      previous.maps[`Extra_${i}`] = {
        id: `Extra_${i}`,
        name: "Extra",
        realm: null,
        dlcId: null,
        iconAsset: null,
      };
    }
    expect(errorCodes(check(goodSnapshot(), previous))).toContain("count.drop");
  });

  it("allows a small shrink", () => {
    const previous = goodSnapshot();
    const next = goodSnapshot();
    for (let i = 0; i < 40; i++) {
      const map = { id: `Extra_${i}`, name: "Extra", realm: null, dlcId: null, iconAsset: null };
      previous.maps[map.id] = map;
      if (i > 0) next.maps[map.id] = map;
    }
    expect(errorCodes(check(next, previous))).not.toContain("count.drop");
  });

  it("warns about disabled entries it doesn't know", () => {
    const snapshot = goodSnapshot();
    snapshot.disabled.push({ id: "Nope", type: "perk" });
    const log = check(snapshot);
    expect(log.errors).toEqual([]);
    expect(log.warnings.map((w) => w.code)).toContain("disabled.unknown");
  });
});
