import { initialState, PRESETS, record, summarize, type Rules } from "@fogroll/streak";
import type { Role } from "@fogroll/schema";
import { describe, expect, it } from "vitest";
import type { Helper } from "./helper.svelte.ts";
import { askFor } from "./labels.ts";
import { lookUp } from "./loadout.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";
import { DATA } from "./test-data.ts";
import { overlayView, phonePad } from "./view.ts";

const COMMUNITY = PRESETS.find((p) => p.id === "community")!.rules;
const TEAM = PRESETS.find((p) => p.id === "team")!.rules;
const HOOKS: Rules = { ...COMMUNITY, killer: { ...COMMUNITY.killer, minHooks: 10 }, lives: 2 };

/** As much of the helper as the views use, playing `side` under `rules` with one win so far. */
function playing(side: Role | null, rules: Rules, hooks = 0) {
  const loadout = side && `c=${side === "killer" ? "k0" : "s0"}&p=kg0.kg1`;
  const streak = record({ ...initialState(), rules, loadout }, { side, judged: "win" }, 1)!;
  return {
    ask: askFor(rules, side),
    data: DATA,
    gatesMatter: false,
    hatchMatters: false,
    hooksNeeded: side === "killer" ? (rules.killer.minHooks ?? 0) : 0,
    ironman: null,
    language: { shown: "de" },
    overlay: { settings: DEFAULT_SETTINGS.overlay, notice: null },
    results: { hooks, last: null },
    shown: lookUp(DATA, loadout),
    side,
    streak,
    summary: summarize(streak),
    twitch: { login: null },
    vote: { on: false, said: "" },
  } as unknown as Helper;
}

describe("what the overlay draws", () => {
  it("is the streak, its rule, the loadout and where the card goes", () => {
    expect(overlayView(playing("killer", COMMUNITY))).toMatchObject({
      current: 1,
      best: 1,
      mode: "classic",
      rule: "3K or more",
      character: { name: "Character k0", role: "killer", portrait: null },
      perks: [
        { name: "Perk kg0", icon: null },
        { name: "Perk kg1", icon: null },
      ],
      lang: "de",
      recent: ["win"],
      corner: "top-right",
    });
    const bare = overlayView(playing(null, COMMUNITY));
    expect(bare).toMatchObject({ character: null, perks: [], rule: "Your call" });
  });

  it("has lives and hooks only where the rules have them", () => {
    expect(overlayView(playing("killer", COMMUNITY))).toMatchObject({ lives: null, hooks: null });
    expect(overlayView(playing("killer", HOOKS, 4))).toMatchObject({
      lives: { left: 2, max: 2 },
      hooks: { count: 4, need: 10 },
    });
    expect(overlayView(playing("survivor", HOOKS, 4)).hooks).toBeNull();
  });
});

describe("the phone's result buttons", () => {
  it("say what each count would come to, hooks counted so far included", () => {
    const counts = (side: Role | null, rules: Rules, hooks = 0) =>
      phonePad(playing(side, rules, hooks)).counts;
    expect(counts("killer", COMMUNITY)).toEqual(["loss", "loss", "loss", "win", "win"]);
    expect(counts("killer", HOOKS, 9)).toEqual(["loss", "loss", "loss", "loss", "loss"]);
    expect(counts("killer", HOOKS, 10)).toEqual(["loss", "loss", "loss", "win", "win"]);
    expect(counts("survivor", TEAM)).toEqual(["loss", "loss", "win", "win", "win"]);
    expect(counts(null, COMMUNITY)).toEqual(["loss", "loss", "loss", "loss", "loss"]);
  });

  it("have the hook count, and whether the overlay is on", () => {
    expect(phonePad(playing("killer", HOOKS, 4))).toMatchObject({
      ask: "kills",
      hooks: { count: 4, need: 10 },
      overlay: true,
    });
    expect(phonePad(playing("survivor", TEAM))).toMatchObject({ ask: "escapes", hooks: null });
  });

  it("have the chat's vote once someone is signed in to Twitch", () => {
    const helper = playing("killer", COMMUNITY);
    expect(phonePad(helper)).not.toHaveProperty("vote");
    helper.twitch.login = "someone";
    expect(phonePad(helper).vote).toEqual({ on: false, said: "" });
    helper.vote.said = "Your chat votes.";
    expect(phonePad(helper).vote!.said).toBe("Your chat votes.");
    // When it's Twitch that signed them out, the reason still reaches the phone.
    helper.twitch.login = null;
    expect(phonePad(helper).vote!.said).toBe("Your chat votes.");
  });
});
