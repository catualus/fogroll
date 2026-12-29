/** Chat votes from start to end, with the chat stood in for. The perks are really rolled again. */
import { DEFAULT_PREFS, type RollPrefs } from "@fogroll/engine";
import { initialState, type StreakState } from "@fogroll/streak";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatOptions } from "./chat.ts";
import type { Helper } from "./helper.svelte.ts";
import { lookUp, samePerks } from "./loadout.ts";
import { Roller } from "./roller.svelte.ts";
import { DATA } from "./test-data.ts";
import { ChatVote } from "./vote.svelte.ts";

/** The chat a vote opened last. */
const chat = vi.hoisted(() => ({ open: null as ChatOptions | null, opened: 0 }));
vi.mock("./chat.ts", () => ({
  Chat: class {
    constructor(readonly options: ChatOptions) {
      chat.open = options;
      chat.opened++;
    }
    close() {
      if (chat.open === this.options) chat.open = null;
    }
  },
}));
vi.mock("./bridge.ts", () => ({ twitchListen: async () => {} }));

const PERKS = "c=k0&p=kg0.kg1.kg2.kg3";

/** As much of the helper as a vote and the roller use, with `loadout` on show. */
function streaming(loadout: string | null = PERKS) {
  const helper = {
    roller: null as unknown as Roller,
    announcement: "",
    data: DATA,
    overlay: {
      notice: null as { text: string; id: number } | null,
      flash: (text: string) => (helper.overlay.notice = { text, id: 1 }),
    },
    prefs: DEFAULT_PREFS as RollPrefs,
    saveSettings: vi.fn(),
    get shown() {
      return lookUp(DATA, helper.streak.loadout);
    },
    steam: { skipped: [] },
    streak: { ...initialState(), loadout } as StreakState,
    // As the helper has it: other perks end a vote.
    setStreak(next: StreakState) {
      const { loadout } = helper.streak;
      helper.streak = next;
      if (!samePerks(next.loadout, loadout)) vote.drop();
    },
    twitch: { available: true, login: "someone" as string | null, check: vi.fn() },
  };
  helper.roller = new Roller(helper as unknown as Helper);
  const vote = new ChatVote(helper as unknown as Helper);
  /** Starts a vote, up to the chat being there. */
  const begin = () => {
    vote.press();
    chat.open!.onReady();
  };
  return { helper, vote, begin };
}

const perks = (streak: StreakState) => new URLSearchParams(streak.loadout!).get("p")!.split(".");
const says = (...texts: string[]) =>
  texts.forEach((text, i) => chat.open!.onMessage(`voter ${i}`, text));

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  chat.open = null;
  chat.opened = 0;
});
afterEach(() => vi.useRealTimers());

describe("a chat vote", () => {
  it("opens once the chat is there, for as long as it's set to", () => {
    const { helper, vote } = streaming();
    vote.press();
    expect(vote).toMatchObject({ starting: true, on: true, now: null });
    expect(helper.overlay.notice!.text).toBe("Connecting to your Twitch chat…");
    vi.advanceTimersByTime(700);
    chat.open!.onReady();
    expect(vote).toMatchObject({ starting: false, on: true });
    expect(vote.now).toEqual({
      state: "open",
      counts: [0, 0, 0, 0, 0],
      ends: Date.now() + 45_000,
      won: null,
      out: null,
    });
    expect(vote.options).toEqual(["Perk kg0", "Perk kg1", "Perk kg2", "Perk kg3", "Keep them all"]);
    expect(helper.overlay.notice).toBeNull();
    expect(helper.announcement).toBe("Your chat has 45 seconds to vote a perk out.");
    expect(vote.said).toBe(helper.announcement);
  });

  it("shows how it stands, twice a second at most", () => {
    const { vote, begin } = streaming();
    begin();
    const seen = new Set<unknown>();
    for (let voter = 0; voter < 300; voter++) {
      chat.open!.onMessage(`voter ${voter}`, String((voter % 3) + 1));
      vi.advanceTimersByTime(10);
      seen.add(vote.now);
    }
    expect(vote.now!.counts).toEqual([100, 100, 100, 0, 0]);
    // As it was at first, and after each half of the three seconds.
    expect(seen.size).toBeLessThanOrEqual(7);
  });

  it("rolls the perk again that has the most votes, and says so", () => {
    const { helper, vote, begin } = streaming();
    begin();
    says("2", "2", "3", "5", "hello");
    vi.advanceTimersByTime(45_000);
    // Those who saw the end a few seconds late are still counted.
    expect(vote.now!.state).toBe("closing");
    chat.open!.onMessage("late", "2");
    vi.advanceTimersByTime(5_000);

    const [first, second, third, fourth] = perks(helper.streak);
    expect([first, third, fourth]).toEqual(["kg0", "kg2", "kg3"]);
    expect(second).not.toBe("kg1");
    expect(vote.now).toMatchObject({ state: "over", counts: [0, 3, 1, 0, 1], won: 1 });
    expect(vote.now!.out).toBe("Perk kg1");
    expect(helper.announcement).toBe(
      `Your chat voted out Perk kg1, with 3 of 5 votes. Now it's Perk ${second}.`,
    );
    expect(vote.on).toBe(false);
    expect(chat.open).toBeNull();

    // The card forgets it, and the window and phones have it a little longer.
    vi.advanceTimersByTime(8_000);
    expect(vote.now).toBeNull();
    expect(vote.said).toBe(helper.announcement);
    vi.advanceTimersByTime(52_000);
    expect(vote.said).toBe("");
  });

  it("numbers the perks on show, with fewer than four too", () => {
    // One the data doesn't have isn't shown.
    const { helper, vote, begin } = streaming("c=k0&p=kg0.gone.kg2.kg3");
    begin();
    expect(vote.options).toEqual(["Perk kg0", "Perk kg2", "Perk kg3", "Keep them all"]);
    says("2");
    vote.finish();
    const [first, , third, fourth] = perks(helper.streak);
    expect([first, fourth]).toEqual(["kg0", "kg3"]);
    expect(third).not.toBe("kg2");

    const challenge = streaming("c=k0&p=kg0.kg1..&x=fewer.2");
    challenge.helper.prefs = { ...DEFAULT_PREFS, challenge: "fewer" };
    challenge.begin();
    says("2");
    challenge.vote.finish();
    expect(perks(challenge.helper.streak)).toEqual([
      "kg0",
      expect.not.stringMatching(/^(kg1)?$/),
      "",
      "",
    ]);
  });

  it("leaves everything as it is when that wins, or nobody voted", () => {
    const { helper, vote, begin } = streaming();
    begin();
    says("5", "5", "1");
    vote.press();
    expect(vote.now).toMatchObject({ state: "over", won: 4, out: null });
    expect(helper.announcement).toBe("Your chat keeps all perks, with 2 of 3 votes.");

    vi.advanceTimersByTime(2_000);
    begin();
    vi.advanceTimersByTime(50_000);
    expect(vote.now).toMatchObject({ state: "over", won: null, out: null });
    expect(helper.announcement).toBe("Nobody voted, so all perks stay.");
    expect(helper.streak.loadout).toBe(PERKS);
  });

  it("says it when nothing else can be rolled for that perk", () => {
    const { helper, vote, begin } = streaming();
    const others = Object.keys(DATA.index.snapshot.perks).filter((id) => !PERKS.includes(id));
    helper.prefs = { ...DEFAULT_PREFS, banned: others };
    begin();
    says("1");
    vote.finish();
    expect(vote.now).toMatchObject({ state: "over", won: 0, out: null });
    expect(helper.announcement).toBe(
      "Your chat voted out Perk kg0, with 1 of 1 vote. Nothing else can be rolled there, so it stays.",
    );
  });

  it("can be ended early or called off", () => {
    const { helper, vote, begin } = streaming();
    begin();
    says("1");
    vote.callOff();
    expect(vote).toMatchObject({ on: false, now: null });
    expect(helper.streak.loadout).toBe(PERKS);
    expect(helper.overlay.notice!.text).toBe("The vote is off, so all perks stay.");

    // The button that starts it ends it too, while it's still connecting as well.
    begin();
    says("1");
    vote.press();
    expect(vote.now!.state).toBe("over");
    expect(perks(helper.streak)[0]).not.toBe("kg0");
    vi.advanceTimersByTime(2_000);
    vote.press();
    expect(vote.starting).toBe(true);
    vote.press();
    expect(vote).toMatchObject({ on: false, now: null });
    expect(chat.open).toBeNull();
    vi.advanceTimersByTime(120_000);
    expect(vote.now).toBeNull();
  });

  it("changes that one perk only, whatever challenge the website has now", () => {
    // Chosen there and synced, with the loadout from before still on show.
    const adept = streaming();
    adept.helper.prefs = { ...DEFAULT_PREFS, challenge: "adept" };
    adept.begin();
    says("4");
    adept.vote.finish();
    const [first, second, third, fourth] = perks(adept.helper.streak);
    expect([first, second, third]).toEqual(["kg0", "kg1", "kg2"]);
    expect(fourth).not.toMatch(/^(kg3)?$/);
    expect(adept.helper.shown!.challenge).toBeNull();

    const fewer = streaming("c=k0&p=kg0.kg1..&x=fewer.2");
    fewer.begin();
    says("2");
    fewer.vote.finish();
    expect(perks(fewer.helper.streak)).toEqual([
      "kg0",
      expect.not.stringMatching(/^(kg1)?$/),
      "",
      "",
    ]);
    expect(fewer.vote.now!.counts).toHaveLength(3);
  });

  it("isn't begun by a press that was meant to end one", () => {
    const { vote, begin } = streaming();
    for (const end of [() => vote.press(), () => vi.advanceTimersByTime(50_000)]) {
      begin();
      says("1");
      end();
      const outcome = vote.now;
      expect(outcome!.state).toBe("over");
      vi.advanceTimersByTime(300);
      vote.press();
      expect(vote).toMatchObject({ on: false, now: outcome });
      vi.advanceTimersByTime(2_000);
      vote.press("end");
      expect(vote).toMatchObject({ on: false, now: outcome });
    }
    // A phone that hasn't heard yet that there's one.
    begin();
    vote.press("start");
    expect(vote.now!.state).toBe("open");
    vote.press("end");
    expect(vote.now!.state).toBe("over");
    vi.advanceTimersByTime(2_000);
    vote.press("start");
    expect(vote.starting).toBe(true);
  });

  it("goes on while something else of the loadout changes", () => {
    const { helper, vote, begin } = streaming();
    helper.roller.reroll();
    const before = helper.streak.loadout!;
    begin();
    says("1", "1");
    vi.advanceTimersByTime(500);
    helper.roller.rerollSlot("offering");
    expect(helper.streak.loadout).not.toBe(before);
    expect(vote.now).toMatchObject({ state: "open", counts: [2, 0, 0, 0, 0] });
    vote.finish();
    const [first, ...others] = perks(helper.streak);
    const [old, ...same] = new URLSearchParams(before).get("p")!.split(".");
    expect(first).not.toBe(old);
    expect(others).toEqual(same);
  });

  it("says when the chat was lost, not that nobody voted", () => {
    const { helper, vote, begin } = streaming();
    begin();
    chat.open!.onLost();
    vote.finish();
    expect(vote.now).toMatchObject({ state: "over", won: null, lost: true });
    expect(helper.announcement).toMatch(/^The connection to your Twitch chat was lost/);

    vi.advanceTimersByTime(2_000);
    begin();
    says("5");
    chat.open!.onLost();
    vote.finish();
    expect(helper.announcement).toMatch(/^Your chat keeps all perks.+votes may be missing\.$/);
  });

  it("is dropped when there's another loadout", () => {
    const { helper, vote, begin } = streaming();
    for (const state of ["open", "over"]) {
      begin();
      if (state === "over") vote.finish();
      expect(vote.now!.state).toBe(state);
      helper.roller.reroll();
      expect(vote).toMatchObject({ now: null, said: "" });
      expect(helper.announcement).toMatch(/^New loadout/);
    }
    // Left alone by what an ended vote would have done next.
    const { loadout } = helper.streak;
    vi.advanceTimersByTime(120_000);
    expect(helper.streak.loadout).toBe(loadout);
  });

  it("goes on when the chat is lost and found, and shows that", () => {
    const { vote, begin } = streaming();
    begin();
    says("1");
    vi.advanceTimersByTime(10_000);
    chat.open!.onLost();
    expect(vote.lost).toBe(true);
    const { ends } = vote.now!;
    vi.advanceTimersByTime(2_000);
    chat.open!.onReady();
    expect(vote).toMatchObject({ lost: false, now: { state: "open", ends } });
    expect(vote.now!.counts[0]).toBe(1);
  });

  it("ends with the reason when there's no chat to be had", () => {
    const { helper, vote } = streaming();
    vote.press();
    chat.open!.onEnd("Couldn't connect.");
    expect(vote).toMatchObject({ on: false, starting: false, now: null });
    expect(helper.announcement).toBe("Couldn't connect.");
    expect(helper.overlay.notice!.text).toBe("Couldn't connect.");
    // It may be the access that's gone, which Twitch is asked at once.
    expect(helper.twitch.check).toHaveBeenCalledOnce();
  });

  it.each([
    ["nobody is signed in", PERKS, null, /^Sign in to Twitch/],
    ["there's no loadout", null, "someone", /no loadout/],
    ["it has no perks", "c=k0&p=&x=fewer.0", "someone", /no perks/],
    ["they're an Adept's own", "c=k0&p=kpk0_0.kpk0_1.kpk0_2&x=adept", "someone", /^Adept's perks/],
  ])("isn't started when %s", (_, loadout, login, why) => {
    const { helper, vote } = streaming(loadout);
    helper.twitch.login = login;
    vote.press();
    expect(vote.on).toBe(false);
    expect(chat.opened).toBe(0);
    expect(helper.announcement).toMatch(why);
    expect(helper.overlay.notice!.text).toBe(helper.announcement);
  });

  it("does nothing at all where there's no signing in", () => {
    const { helper, vote } = streaming();
    helper.twitch = { ...helper.twitch, available: false, login: null };
    vote.press();
    expect(helper.announcement).toBe("");
  });

  it("can be longer, which is kept", () => {
    const { helper, vote, begin } = streaming();
    vote.setSeconds(90);
    expect(helper.saveSettings).toHaveBeenCalledOnce();
    begin();
    expect(vote.now!.ends).toBe(Date.now() + 90_000);
    // Phones are told that it's on for all that time.
    vi.advanceTimersByTime(94_000);
    expect(vote.said).toBe("Your chat has 90 seconds to vote a perk out.");
  });
});
