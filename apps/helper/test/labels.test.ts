import { PRESETS, type MatchEntry, type Rules } from "@fogroll/streak";
import { describe, expect, it } from "vitest";
import { detailLabel, missedBy, ruleLabel } from "../src/lib/labels.ts";

const COMMUNITY = PRESETS.find((p) => p.id === "community")!.rules;
const strict: Rules = {
  ...COMMUNITY,
  killer: { ...COMMUNITY.killer, minHooks: 10, noGates: true },
};

const match = (details: MatchEntry["details"]): MatchEntry => ({
  kind: "match",
  result: "win",
  details,
  lives: 0,
  at: 0,
  loadout: null,
});

describe("ruleLabel", () => {
  it("adds the hook and gate rules to the killer's", () => {
    expect(ruleLabel(COMMUNITY, "killer")).toBe("3K or more");
    expect(ruleLabel(strict, "killer")).toBe("3K or more, 10+ hooks, no gates");
    const all = { ...strict, killer: { minKills: 4, hatch: "escape" as const, minHooks: 12 } };
    expect(ruleLabel(all, "killer")).toBe("4K, all 12 hooks");
    expect(ruleLabel(strict, "survivor")).toBe("You escape");
  });

  it("says how many of the team must escape, and all of them for four", () => {
    const label = (need: "team" | "either", minEscapes: number) =>
      ruleLabel({ ...strict, survivor: { need, minEscapes, hatchCounts: true } }, "survivor");
    expect(label("team", 2)).toBe("2+ escape");
    expect(label("team", 4)).toBe("All 4 escape");
    expect(label("either", 2)).toBe("You escape or 2+ escape");
    expect(label("either", 4)).toBe("You escape or all 4 escape");
  });
});

describe("detailLabel", () => {
  it("lists the hooks and the gates after the kills", () => {
    expect(detailLabel(match({ side: "killer", kills: 3 }))).toBe("3K");
    expect(detailLabel(match({ side: "killer", kills: 4, hooks: 1 }))).toBe("4K, 1 hook");
    expect(
      detailLabel(match({ side: "killer", kills: 3, hatch: true, hooks: 9, gates: true })),
    ).toBe("3K, hatch, 9 hooks, gates");
  });

  it("says one of those who escaped took the hatch", () => {
    expect(detailLabel(match({ side: "survivor", escapes: 2, hatch: true }))).toBe(
      "2 escaped, hatch",
    );
  });
});

describe("missedBy", () => {
  it("says why enough kills were still a loss", () => {
    expect(missedBy(strict, { side: "killer", kills: 3, hooks: 7 })).toBe("7 of 10 hooks");
    expect(missedBy(strict, { side: "killer", kills: 4, hooks: 12, gates: true })).toBe(
      "the gates were opened",
    );
    expect(missedBy(strict, { side: "killer", kills: 3, hooks: 10 })).toBeNull();
  });

  it("says nothing when the kills fell short or the rules don't have these", () => {
    expect(missedBy(strict, { side: "killer", kills: 2, hooks: 3 })).toBeNull();
    expect(missedBy(COMMUNITY, { side: "killer", kills: 3, gates: true })).toBeNull();
    expect(missedBy(strict, { side: "survivor", escaped: false })).toBeNull();
    expect(missedBy(null, { side: "killer", kills: 4 })).toBeNull();
  });
});
