import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TwitchStatus } from "./bridge.ts";
import type { Helper } from "./helper.svelte.ts";

/** What the Rust side answers, each question settled by the test. */
const rust = vi.hoisted(() => ({
  status: { available: true, login: null } as TwitchStatus,
  checked: { available: true, login: null } as TwitchStatus,
  confirmed: null as null | { done: (status: TwitchStatus) => void; failed: (why: string) => void },
  code: async () => "ABCDEFGH",
  signOut: async () => {},
  opened: [] as string[],
}));
vi.mock("./bridge.ts", () => ({
  twitchStatus: async () => rust.status,
  twitchCheck: async () => rust.checked,
  twitchSignIn: () => rust.code(),
  twitchConfirmed: () =>
    new Promise((done, failed) => {
      rust.confirmed = { done, failed };
    }),
  twitchSignOut: () => rust.signOut(),
  openPage: async (page: string) => void rust.opened.push(page),
}));

const { Twitch } = await import("./twitch.svelte.ts");

const SOMEONE = { available: true, login: "someone" };
const NOBODY = { available: true, login: null };

function made() {
  const helper = { tell: vi.fn(), vote: { drop: vi.fn() } };
  return { helper, twitch: new Twitch(helper as unknown as Helper) };
}
/** Everything that's ready to go on does. */
const settled = () => new Promise((done) => setTimeout(done));

beforeEach(() => {
  rust.status = rust.checked = NOBODY;
  rust.confirmed = null;
  rust.code = async () => "ABCDEFGH";
  rust.signOut = async () => {};
  rust.opened = [];
});

describe("the Twitch account", () => {
  it("is whoever was signed in last time, if Twitch agrees", async () => {
    const { helper, twitch } = made();
    rust.status = rust.checked = SOMEONE;
    await twitch.start();
    await settled();
    expect(twitch).toMatchObject(SOMEONE);
    // Taken back on Twitch's site meanwhile.
    rust.checked = NOBODY;
    await twitch.check();
    expect(twitch.login).toBeNull();
    expect(helper.tell).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^Twitch no longer lets/),
    );
  });

  it("isn't asked about with nobody signed in", async () => {
    const { helper, twitch } = made();
    rust.status = { available: false, login: null };
    rust.checked = SOMEONE;
    await twitch.start();
    await settled();
    expect(twitch).toMatchObject({ available: false, login: null });
    expect(helper.tell).not.toHaveBeenCalled();
  });

  it("is signed in by a code confirmed on Twitch's page", async () => {
    const { helper, twitch } = made();
    const signing = twitch.signIn();
    expect(twitch.busy).toBe(true);
    await settled();
    expect(twitch.code).toBe("ABCDEFGH");
    expect(rust.opened).toEqual(["twitch"]);
    rust.confirmed!.done(SOMEONE);
    await signing;
    expect(twitch).toMatchObject({ login: "someone", busy: false, code: null, problem: null });
    expect(helper.tell).toHaveBeenCalledExactlyOnceWith("Signed in to Twitch as someone.");
  });

  it("says why signing in didn't work, until the next try", async () => {
    const { twitch } = made();
    rust.code = () => Promise.reject("Couldn't reach Twitch.");
    await twitch.signIn();
    expect(twitch).toMatchObject({ busy: false, problem: "Couldn't reach Twitch." });

    rust.code = async () => "ABCDEFGH";
    const signing = twitch.signIn();
    expect(twitch.problem).toBeNull();
    await settled();
    rust.confirmed!.failed("That code wasn't confirmed in time.");
    await signing;
    expect(twitch).toMatchObject({ busy: false, code: null });
    expect(twitch.problem).toBe("That code wasn't confirmed in time.");
  });

  it("leaves a sign-in alone once it's called off", async () => {
    const { helper, twitch } = made();
    const signing = twitch.signIn();
    await settled();
    await twitch.signOut();
    expect(twitch).toMatchObject({ busy: false, code: null, problem: null });
    // Another one waits by the time the first is over.
    const again = twitch.signIn();
    const { confirmed } = rust;
    await settled();
    confirmed!.done(SOMEONE);
    await signing;
    expect(twitch).toMatchObject({ login: null, busy: true, code: "ABCDEFGH" });
    rust.confirmed!.done(SOMEONE);
    await again;
    expect(twitch.login).toBe("someone");
    expect(helper.tell).toHaveBeenCalledOnce();
  });

  it("is signed out at once, with the vote that's on", async () => {
    const { helper, twitch } = made();
    rust.status = rust.checked = SOMEONE;
    await twitch.start();
    let done = () => {};
    rust.signOut = () => new Promise((resolve) => (done = resolve));
    const leaving = twitch.signOut();
    expect(twitch.login).toBeNull();
    expect(helper.vote.drop).toHaveBeenCalledOnce();
    // The check from the start answers only now, from before.
    await settled();
    expect(twitch.login).toBeNull();
    done();
    await leaving;
    expect(helper.tell).toHaveBeenCalledExactlyOnceWith("Signed out of Twitch.");
  });

  it("stays signed in when that couldn't be deleted, and says so", async () => {
    const { twitch } = made();
    rust.status = rust.checked = SOMEONE;
    await twitch.start();
    rust.signOut = () => Promise.reject("Couldn't delete it.");
    await twitch.signOut();
    expect(twitch).toMatchObject({ login: "someone", problem: "Couldn't delete it." });
    rust.signOut = async () => {};
    await twitch.signOut();
    expect(twitch).toMatchObject({ login: null, problem: null });
  });
});
