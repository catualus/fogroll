import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONNECT_MS,
  deriveKeys,
  newSecret,
  RelayLink,
  seal,
  SILENCE_MS,
  type LinkStatus,
} from "../src/index.ts";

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
  hear(data: string) {
    this.onmessage?.({ data });
  }
  refuse() {
    this.readyState = 2;
    this.onerror?.();
  }
  /** Lost, and tried again by the browser. */
  drop() {
    this.readyState = 0;
    this.onerror?.();
  }
  close() {
    this.readyState = 2;
  }
}

const PING_MS = 25_000;
let link: RelayLink;
let statuses: LinkStatus[];
let secret: string;
/** The number in each message that came, and whether it's one the relay kept. */
let heard: [number, boolean][];
const last = () => FakeSource.made.at(-1)!;

beforeEach(async () => {
  FakeSource.made = [];
  statuses = [];
  heard = [];
  secret = newSecret();
  vi.useFakeTimers();
  link = await RelayLink.connect({
    relay: "http://relay",
    secret,
    role: "phone",
    onMessage: (message, kept) => heard.push([(message as { n: number }).n, kept]),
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

  it("is made again when it dies before the first ping", () => {
    last().say("peers", '{"helper":true,"phones":1}');
    vi.advanceTimersByTime(SILENCE_MS - 1);
    expect(FakeSource.made).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSource.made).toHaveLength(2);
  });

  it("is tried afresh when it doesn't get through, for as long as it takes", () => {
    last().refuse();
    link.check();
    expect(FakeSource.made).toHaveLength(2);
    vi.advanceTimersByTime(CONNECT_MS - 1);
    expect(FakeSource.made).toHaveLength(2);
    vi.advanceTimersByTime(1 + CONNECT_MS);
    expect(FakeSource.made).toHaveLength(4);
    // Asleep meanwhile, so no timer ran: looking at the phone again is enough.
    vi.setSystemTime(Date.now() + CONNECT_MS);
    link.check();
    expect(FakeSource.made).toHaveLength(5);
    // Once through, it has the time of an open one.
    last().open();
    vi.advanceTimersByTime(SILENCE_MS - 1);
    expect(FakeSource.made).toHaveLength(5);
  });

  it("isn't given up on while the browser keeps trying by itself", () => {
    for (let i = 0; i < 20; i++) {
      last().drop();
      vi.advanceTimersByTime(3_000);
    }
    expect(FakeSource.made).toHaveLength(1);
    expect(statuses.at(-1)).toBe("connecting");
  });

  it("tells the state the relay kept from what the helper says now, in the order they came", async () => {
    const sealed = async (n: number) => seal((await deriveKeys(secret)).key, "to-phones", { n });
    const peers = '{"helper":true,"phones":1}';
    last().hear(await sealed(1));
    last().say("peers", peers);
    // The first takes far longer to open than the second.
    last().hear(
      await seal((await deriveKeys(secret)).key, "to-phones", {
        n: 2,
        much: "x".repeat(2_000_000),
      }),
    );
    last().hear(await sealed(3));
    await vi.waitFor(() => expect(heard).toHaveLength(3));
    expect(heard).toEqual([
      [1, true],
      [2, false],
      [3, false],
    ]);
    // The browser connected again by itself: the relay gives what it kept once more.
    last().drop();
    last().open();
    last().hear(await sealed(4));
    await vi.waitFor(() => expect(heard.at(-1)).toEqual([4, true]));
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
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(PING_MS);
      last().say("ping");
    }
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
