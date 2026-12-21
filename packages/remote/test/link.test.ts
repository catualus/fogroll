import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newSecret, RelayLink, SILENCE_MS, type LinkStatus } from "../src/index.ts";

/** A browser's EventSource, driven by hand. */
class FakeSource {
  static made: FakeSource[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: unknown) => void) | null = null;
  onerror: (() => void) | null = null;
  readonly #listeners = new Map<string, (event: unknown) => void>();

  constructor() {
    FakeSource.made.push(this);
  }
  addEventListener(type: string, listener: (event: unknown) => void) {
    this.#listeners.set(type, listener);
  }
  say(type: string, data = "1") {
    this.#listeners.get(type)?.({ data });
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  refuse() {
    this.readyState = 2;
    this.onerror?.();
  }
  close() {
    this.readyState = 2;
  }
}

const PING_MS = 25_000;
let link: RelayLink;
let statuses: LinkStatus[];
const last = () => FakeSource.made.at(-1)!;

beforeEach(async () => {
  FakeSource.made = [];
  statuses = [];
  vi.useFakeTimers();
  link = await RelayLink.connect({
    relay: "http://relay",
    secret: newSecret(),
    role: "phone",
    onMessage: () => {},
    onChange: (status) => statuses.push(status),
    EventSource: FakeSource as unknown as typeof EventSource,
  });
  last().open();
});
afterEach(() => {
  link.close();
  vi.useRealTimers();
});

describe("a phone's connection", () => {
  it("stays while the relay pings, and is made again once it goes quiet", () => {
    const first = last();
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(PING_MS);
      first.say("ping");
    }
    expect(FakeSource.made).toHaveLength(1);

    vi.advanceTimersByTime(SILENCE_MS);
    expect(FakeSource.made).toHaveLength(2);
    expect(first.readyState).toBe(2);
    expect(statuses.at(-1)).toBe("connecting");
    last().open();
    expect(statuses.at(-1)).toBe("open");
  });

  it("isn't given up on with a relay that sends no pings", () => {
    last().say("peers", '{"helper":true,"phones":1}');
    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    link.check();
    expect(FakeSource.made).toHaveLength(1);
  });

  it("is checked by the clock after a sleep, when no timer has run", () => {
    last().say("ping");
    link.check();
    expect(FakeSource.made).toHaveLength(1);
    vi.setSystemTime(Date.now() + 10 * 60 * 1000);
    link.check();
    expect(FakeSource.made).toHaveLength(2);
  });

  it("doesn't sit out a long wait once it's looked at again", () => {
    for (let i = 0; i < 5; i++) {
      last().refuse();
      vi.advanceTimersByTime(60_000);
    }
    last().refuse();
    const made = FakeSource.made.length;
    link.check();
    expect(FakeSource.made).toHaveLength(made + 1);
    // The retry that was waiting doesn't open another.
    last().open();
    vi.advanceTimersByTime(120_000);
    expect(FakeSource.made).toHaveLength(made + 1);
  });

  it("stays closed once closed", () => {
    last().say("ping");
    link.close();
    vi.advanceTimersByTime(SILENCE_MS * 2);
    link.check();
    expect(FakeSource.made).toHaveLength(1);
  });
});
