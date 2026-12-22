import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cardAtScoreboard, CardDemo, type Build } from "./card-demo.svelte.ts";

const build = (name: string, role: "killer" | "survivor"): Build => ({
  character: { name, role, portrait: `/icons/${name}.webp` },
  perks: ["A", "B", "C", "D"].map((perk) => ({ name: `${name} ${perk}`, icon: null })),
});
const BUILDS = [build("Killer", "killer"), build("Survivor", "survivor")];

describe("the card to try on the helper's page", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("starts part way through a streak", () => {
    const { view } = new CardDemo(BUILDS);
    expect(view).toMatchObject({ current: 4, best: 9, rule: "3K or more", last: null });
    expect(view.recent).toEqual(["win", "win", "win", "win", "loss", "win"]);
    expect(view.character?.name).toBe("Killer");
    expect(view.notice).toBeNull();
  });

  it("counts a win, a loss and an undo, and says so as the helper does", () => {
    const demo = new CardDemo(BUILDS);
    demo.enter("win");
    expect(demo.view).toMatchObject({ current: 5, best: 9, last: { result: "win" } });
    expect(demo.view.notice?.text).toBe("Win recorded. Streak 5.");

    demo.enter("loss");
    expect(demo.view).toMatchObject({ current: 0, best: 9, last: { result: "loss" } });
    expect(demo.view.notice?.text).toBe("Loss recorded. Streak 0.");

    demo.undo();
    expect(demo.view).toMatchObject({ current: 5, last: null });
    expect(demo.view.notice?.text).toBe("Took back the loss. Streak 5.");
  });

  it("has nothing left to undo once every match is taken back", () => {
    const demo = new CardDemo(BUILDS);
    for (let match = 0; match < 14; match++) demo.undo();
    expect(demo.view).toMatchObject({ current: 0, best: 0, recent: [] });
    expect(demo.view.notice?.text).toBe("Took back the win. Streak 0.");
    demo.undo();
    expect(demo.view.notice?.text).toBe("Nothing to undo.");
  });

  it("rolls through the loadouts and round again, each with its side's rule", () => {
    const demo = new CardDemo(BUILDS);
    expect(demo.next).toBe(BUILDS[1]);
    demo.roll();
    expect(demo.view.character?.name).toBe("Survivor");
    expect(demo.view.rule).toBe("You escape");
    expect(demo.view.notice?.text).toBe(
      "New loadout: Survivor, with Survivor A, Survivor B, Survivor C, Survivor D.",
    );
    demo.roll();
    expect(demo.view.character?.name).toBe("Killer");
    expect(demo.view.current).toBe(4);
  });

  it("goes back to the last results three seconds after the last press", () => {
    const demo = new CardDemo(BUILDS);
    demo.enter("win");
    vi.advanceTimersByTime(2000);
    demo.enter("win");
    vi.advanceTimersByTime(2000);
    expect(demo.view.notice?.text).toBe("Win recorded. Streak 6.");
    vi.advanceTimersByTime(1000);
    expect(demo.view.notice).toBeNull();
  });

  it("still counts in a checkout without game data, which has no loadouts", () => {
    const demo = new CardDemo([]);
    demo.roll();
    demo.enter("win");
    expect(demo.view).toMatchObject({ current: 5, character: null, perks: [] });
    expect(demo.next).toBeUndefined();
    expect(cardAtScoreboard(undefined, "3 kills?").notice?.text).toBe("3 kills?");
  });
});
