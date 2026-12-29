import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Asking,
  NO_ANSWER,
  NO_HELPER,
  NO_RELAY,
  QUICK_MS,
  ReplayGuard,
  type ActionMessage,
  type SendResult,
  type StateMessage,
} from "../src/index.ts";

const MINUTE = 60_000;
/** The PC's clock is this far ahead of the phone's. */
const SKEW = 7 * MINUTE;

/** What a phone shows: whether it's waiting, and what it says. */
let waiting: string | null;
let said: string;
/** Every request that reached the relay, and what the relay says to the next ones. */
let sent: ActionMessage[];
let result: SendResult;
let asking: Asking;

/** A state message, answering `id` or nothing. */
const state = (id: string | null, text = "Win recorded. Streak 1.") =>
  ({ type: "state", reply: id === null ? null : { id, text } }) as StateMessage;
const last = () => sent.at(-1)!;

beforeEach(() => {
  vi.useFakeTimers();
  waiting = null;
  said = "";
  sent = [];
  result = "sent";
  asking = new Asking({
    send: async (message) => {
      sent.push(message);
      return result;
    },
    clock: () => Date.now() + SKEW,
    onChange: (action, text) => {
      waiting = action;
      said = text;
    },
  });
});
afterEach(() => {
  asking.close();
  vi.useRealTimers();
});

describe("asking the helper", () => {
  it("waits for the answer to what was asked, and asks once when it comes", async () => {
    asking.ask("win");
    expect(waiting).toBe("win");
    // Another button isn't taken meanwhile.
    asking.ask("loss");
    expect(sent).toHaveLength(1);
    expect(last()).toMatchObject({ type: "action", action: "win", at: Date.now() + SKEW });
    asking.heard(state("someone else's"));
    expect(waiting).toBe("win");
    asking.heard(state(last().id));
    expect(waiting).toBeNull();
    expect(said).toBe("Win recorded. Streak 1.");
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sent).toHaveLength(1);
    // The next match is another request.
    asking.ask("win");
    expect(sent[1]!.id).not.toBe(sent[0]!.id);
  });

  it("asks again under the same id, so the helper does it once", async () => {
    const guard = new ReplayGuard();
    asking.ask("win");
    await vi.advanceTimersByTimeAsync(6_000);
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((m) => m.id)).size).toBe(1);
    // Each is stamped when it's sent, so none is refused as too old.
    expect(last().at).toBeGreaterThan(sent[0]!.at);
    expect(sent.map((m) => guard.accept(m, m.at))).toEqual([true, false, false]);
    asking.heard(state(last().id));
    expect(said).toBe("Win recorded. Streak 1.");
  });

  it("gives up, and the same button then asks for the same thing", async () => {
    asking.ask("win");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(sent).toHaveLength(3);
    expect(waiting).toBeNull();
    expect(said).toBe(NO_ANSWER);
    asking.ask("win");
    expect(last().id).toBe(sent[0]!.id);
    // Answered at last, as the helper did it the first time.
    asking.heard(state(last().id));
    expect(said).toBe("Win recorded. Streak 1.");
  });

  it("shows an answer that comes after giving up", async () => {
    asking.ask("win");
    await vi.advanceTimersByTimeAsync(20_000);
    asking.heard(state(sent[0]!.id));
    expect(said).toBe("Win recorded. Streak 1.");
    asking.ask("win");
    expect(last().id).not.toBe(sent[0]!.id);
  });

  it("asks for something new once the phone has seen how things stand", async () => {
    asking.ask("hook");
    await vi.advanceTimersByTimeAsync(20_000);
    asking.heard(state(null));
    asking.ask("hook");
    expect(last().id).not.toBe(sent[0]!.id);
  });

  it("asks for something new with another button, or minutes later", async () => {
    asking.ask("win");
    await vi.advanceTimersByTimeAsync(20_000);
    asking.ask("undo");
    expect(last()).toMatchObject({ action: "undo" });
    expect(last().id).not.toBe(sent[0]!.id);
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    const id = last().id;
    asking.ask("undo");
    expect(last().id).not.toBe(id);
  });

  it("counts each quick press of + and −, one after another", async () => {
    asking.ask("hook");
    await vi.advanceTimersByTimeAsync(120);
    asking.ask("hook");
    asking.ask("hook-minus");
    expect(sent).toHaveLength(1);
    asking.heard(state(last().id));
    expect(sent.map((m) => m.action)).toEqual(["hook", "hook"]);
    expect(waiting).toBe("hook");
    // More while the second is on its way comes after what waits already.
    asking.ask("hook");
    asking.heard(state(last().id));
    asking.heard(state(last().id));
    expect(sent.map((m) => m.action)).toEqual(["hook", "hook", "hook-minus", "hook"]);
    expect(new Set(sent.map((m) => m.id)).size).toBe(4);
    asking.heard(state(last().id));
    expect(waiting).toBeNull();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sent).toHaveLength(4);
  });

  it("takes nothing more once it says it's still sending, and drops the rest after no answer", async () => {
    asking.ask("hook");
    asking.ask("hook");
    await vi.advanceTimersByTimeAsync(QUICK_MS);
    asking.ask("hook");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(said).toBe(NO_ANSWER);
    const tries = sent.length;
    // The late answer is for the one press the helper may have heard.
    asking.heard(state(last().id));
    expect(sent).toHaveLength(tries);
    // A result is never taken twice.
    asking.ask("win");
    asking.ask("win");
    asking.heard(state(last().id));
    expect(waiting).toBeNull();
    expect(sent.filter((m) => m.action === "win")).toHaveLength(1);
  });

  it("goes by what the relay kept only when the answer is in it", async () => {
    asking.ask("win");
    await vi.advanceTimersByTimeAsync(20_000);
    // From before the press, for all the phone knows: pressing again is the same request.
    expect(asking.heard(state(null), true)).toBe(false);
    asking.ask("win");
    expect(last().id).toBe(sent[0]!.id);
    expect(asking.heard(state(last().id), true)).toBe(true);
    expect(said).toBe("Win recorded. Streak 1.");
  });

  it("says whether a vote is to start or to end, which are two requests", async () => {
    asking.ask("vote", "start");
    expect(last()).toMatchObject({ action: "vote", vote: "start" });
    await vi.advanceTimersByTimeAsync(20_000);
    asking.ask("vote", "start");
    expect(last().id).toBe(sent[0]!.id);
    await vi.advanceTimersByTimeAsync(20_000);
    asking.ask("vote", "end");
    expect(last()).toMatchObject({ action: "vote", vote: "end" });
    expect(last().id).not.toBe(sent[0]!.id);
  });

  it("doesn't ask again after a long sleep: the helper may have forgotten it did it", async () => {
    asking.ask("win");
    // Timers stand still while a phone sleeps.
    vi.setSystemTime(Date.now() + 30 * MINUTE);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toHaveLength(1);
    expect(waiting).toBeNull();
    expect(said).toBe(NO_ANSWER);
  });

  it("says when the helper isn't there, at once", async () => {
    result = "no-helper";
    asking.ask("win");
    await vi.advanceTimersByTimeAsync(0);
    expect(waiting).toBeNull();
    expect(said).toBe(NO_HELPER);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sent).toHaveLength(1);
  });

  it("tries again when the relay can't be reached, then says so", async () => {
    result = "failed";
    asking.ask("win");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(sent).toHaveLength(2);
    expect(waiting).toBe("win");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(sent).toHaveLength(3);
    expect(said).toBe(NO_RELAY);
    // One that got through may have been done, so that's what it says.
    asking.ask("loss");
    result = "sent";
    await vi.advanceTimersByTimeAsync(3_000);
    result = "failed";
    await vi.advanceTimersByTimeAsync(20_000);
    expect(said).toBe(NO_ANSWER);
  });

  it("stops when the page goes away", async () => {
    asking.ask("win");
    asking.close();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(sent).toHaveLength(1);
  });
});
