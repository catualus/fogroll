import {
  deriveKeys,
  newActionId,
  newSecret,
  parseAction,
  parseState,
  RelayLink,
  seal,
  type Peers,
} from "@fogroll/remote";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRelay } from "../relay.mjs";

let relay: ReturnType<typeof createRelay>;
let base: string;

beforeEach(async () => {
  relay = createRelay({ limits: { burst: 5, perSecond: 1, perRoom: 3 } });
  const address = (await relay.listen(0)) as AddressInfo;
  base = `http://127.0.0.1:${address.port}/relay`;
});
afterEach(() => relay.close());

/** Reads an event stream into parsed events, as a browser's EventSource would. */
function stream(url: string) {
  const controller = new AbortController();
  const events: { event: string; data: string }[] = [];
  let wake: () => void = () => {};
  const done = fetch(url, { signal: controller.signal }).then(async (response) => {
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      buffer += value;
      let end: number;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const lines = block.split("\n");
        const data = lines.filter((l) => l.startsWith("data: ")).map((l) => l.slice(6));
        if (data.length === 0) continue;
        const event = lines.find((l) => l.startsWith("event: "))?.slice(7) ?? "message";
        events.push({ event, data: data.join("\n") });
        wake();
      }
    }
  });
  done.catch(() => {});
  return {
    events,
    /** Waits until an event matches. */
    async until(test: (e: { event: string; data: string }) => boolean) {
      const deadline = Date.now() + 2000;
      while (!events.some(test)) {
        if (Date.now() > deadline) throw new Error(`timed out; got ${JSON.stringify(events)}`);
        await new Promise<void>((resolve) => {
          wake = resolve;
          setTimeout(resolve, 50);
        });
      }
      return events.find(test)!;
    },
    close: () => controller.abort(),
  };
}

const ROOM = "0123456789abcdef0123456789abcdef";
const BLOB = "A".repeat(60);
const post = (room: string, to: string, body: string) =>
  fetch(`${base}/${room}?to=${to}`, { method: "POST", body });

describe("relay", () => {
  it("answers its health check and refuses anything else", async () => {
    expect(await (await fetch(`${base}/health`)).text()).toBe("ok");
    expect((await fetch(`${base}/nope/events?as=phone`)).status).toBe(404);
    expect((await fetch(`${base}/${ROOM.toUpperCase()}/events?as=phone`)).status).toBe(404);
    expect((await fetch(`${base}/${ROOM}/events?as=admin`)).status).toBe(400);
    expect((await fetch(`${base}/${ROOM}/events`, { method: "POST" })).status).toBe(405);
  });

  it("lets any origin call it, for the helper's window", async () => {
    const response = await fetch(`${base}/health`);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("passes the helper's state to phones, and keeps it for phones that join later", async () => {
    const helper = stream(`${base}/${ROOM}/events?as=helper`);
    await helper.until((e) => e.event === "peers");
    const early = stream(`${base}/${ROOM}/events?as=phone`);
    await helper.until((e) => e.event === "peers" && JSON.parse(e.data).phones === 1);

    const sent = await post(ROOM, "phones", BLOB);
    expect(sent.status).toBe(202);
    expect(await sent.json()).toEqual({ helper: true, phones: 1 });
    await early.until((e) => e.data === BLOB);

    const late = stream(`${base}/${ROOM}/events?as=phone`);
    await late.until((e) => e.data === BLOB);
    // The helper doesn't get its own message back.
    expect(helper.events.some((e) => e.data === BLOB)).toBe(false);
    for (const s of [helper, early, late]) s.close();
  });

  it("says when the helper isn't there to take a phone's message", async () => {
    const phone = stream(`${base}/${ROOM}/events?as=phone`);
    await phone.until((e) => e.event === "peers");
    const response = await post(ROOM, "helper", BLOB);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ helper: false, phones: 1 });
    expect((await post("f".repeat(32), "helper", BLOB)).status).toBe(409);
    phone.close();
  });

  it("refuses bodies that aren't sealed messages, or are too large", async () => {
    const phone = stream(`${base}/${ROOM}/events?as=phone`);
    await phone.until((e) => e.event === "peers");
    expect((await post(ROOM, "phones", "<script>")).status).toBe(400);
    expect((await post(ROOM, "phones", "data: x\n\nevent: peers")).status).toBe(400);
    expect((await post(ROOM, "phones", "A".repeat(20_000))).status).toBe(413);
    expect((await post(ROOM, "everyone", BLOB)).status).toBe(400);
    phone.close();
  });

  it("slows down a room that sends too much", async () => {
    const phone = stream(`${base}/${ROOM}/events?as=phone`);
    await phone.until((e) => e.event === "peers");
    const codes = [];
    for (let i = 0; i < 8; i++) codes.push((await post(ROOM, "phones", BLOB)).status);
    expect(codes.slice(0, 5)).toEqual([202, 202, 202, 202, 202]);
    expect(codes).toContain(429);
    phone.close();
  });

  it("caps how many can join one room", async () => {
    const joined = [1, 2, 3].map(() => stream(`${base}/${ROOM}/events?as=phone`));
    await Promise.all(joined.map((s) => s.until((e) => e.event === "peers")));
    expect((await fetch(`${base}/${ROOM}/events?as=phone`)).status).toBe(429);
    for (const s of joined) s.close();
  });

  it("forgets who left", async () => {
    const phone = stream(`${base}/${ROOM}/events?as=phone`);
    await phone.until((e) => e.event === "peers");
    expect(relay.stats().connections).toBe(1);
    phone.close();
    const deadline = Date.now() + 2000;
    while (relay.stats().connections > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(relay.stats().connections).toBe(0);
  });
});

/** Enough of the browser's EventSource for RelayLink, over fetch. */
class FetchEventSource {
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  #peers: ((event: MessageEvent) => void)[] = [];
  #stream: ReturnType<typeof stream>;
  #seen = 0;
  #timer: ReturnType<typeof setInterval>;

  constructor(url: string) {
    this.#stream = stream(url);
    this.#timer = setInterval(() => {
      if (this.readyState === 0) {
        this.readyState = 1;
        this.onopen?.();
      }
      for (const e of this.#stream.events.slice(this.#seen)) {
        const event = new MessageEvent(e.event, { data: e.data });
        if (e.event === "peers") for (const f of this.#peers) f(event);
        else this.onmessage?.(event);
      }
      this.#seen = this.#stream.events.length;
    }, 10);
  }

  addEventListener(_type: "peers", listener: (event: MessageEvent) => void) {
    this.#peers.push(listener);
  }

  close() {
    this.readyState = 2;
    clearInterval(this.#timer);
    this.#stream.close();
  }
}

describe("helper and phone through the relay", () => {
  it("talk end to end, and the relay sees only sealed messages", async () => {
    const secret = newSecret();
    const got = { helper: [] as unknown[], phone: [] as unknown[] };
    let phonePeers: Peers = { helper: false, phones: 0 };
    const options = {
      relay: base,
      secret,
      EventSource: FetchEventSource as unknown as typeof EventSource,
    };
    const helper = await RelayLink.connect({
      ...options,
      role: "helper",
      onMessage: (m) => got.helper.push(m),
    });
    const phone = await RelayLink.connect({
      ...options,
      role: "phone",
      onMessage: (m) => got.phone.push(m),
      onChange: (_, peers) => (phonePeers = peers),
    });
    const wait = async (test: () => boolean) => {
      const deadline = Date.now() + 2000;
      while (!test()) {
        if (Date.now() > deadline) throw new Error("timed out");
        await new Promise((r) => setTimeout(r, 20));
      }
    };
    await wait(() => phonePeers.helper);

    const action = { type: "action", id: newActionId(), action: "win", at: Date.now() };
    expect(await phone.send(action)).toBe("sent");
    await wait(() => got.helper.length > 0);
    expect(parseAction(got.helper[0])).toEqual(action);

    const state = {
      type: "state",
      view: { perks: [], recent: ["win"], current: 1 },
      pad: { ask: "call", counts: [], hatch: false, overlay: true },
      reply: { id: action.id, text: "Win. Streak 1." },
    };
    expect(await helper.send(state)).toBe("sent");
    await wait(() => got.phone.length > 0);
    expect(parseState(got.phone[0])).toEqual(state);

    // A message sealed for the phones, sent to the helper as if from a phone, is dropped.
    const { room, key } = await deriveKeys(secret);
    const bounced = await seal(key, "to-phones", action);
    expect((await post(room, "helper", bounced)).status).toBe(202);
    // And one sealed with another secret.
    const stranger = await deriveKeys(newSecret());
    await post(room, "helper", await seal(stranger.key, "to-helper", action));
    await new Promise((r) => setTimeout(r, 150));
    expect(got.helper).toHaveLength(1);

    helper.close();
    phone.close();
  });
});
