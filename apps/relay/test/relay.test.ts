import {
  deriveKeys,
  deriveSyncKeys,
  newActionId,
  newSecret,
  newSyncCode,
  parseAction,
  parseState,
  RelayLink,
  seal,
  Syncer,
  type Peers,
} from "@fogroll/remote";
import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRelay, LIMITS } from "../relay.mjs";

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

describe("sync storage", () => {
  const SLOT = "fedcba9876543210fedcba9876543210";
  let dir: string;
  let store: ReturnType<typeof createRelay>;
  let at: string;

  async function start(limits: Partial<typeof LIMITS> = {}) {
    await store?.close();
    store = createRelay({ syncDir: dir, limits });
    await store.ready;
    const address = (await store.listen(0)) as AddressInfo;
    at = `http://127.0.0.1:${address.port}/relay/sync`;
  }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "fogroll-sync-"));
    await start();
  });
  afterEach(async () => {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  });

  const save = (rev: number | string, body = BLOB, slot = SLOT) =>
    fetch(`${at}/${slot}?rev=${rev}`, { method: "POST", body });

  it("is off without a folder", async () => {
    expect((await fetch(`${base}/sync/${SLOT}`)).status).toBe(404);
  });

  it("stores a copy, hands it back, and counts revisions", async () => {
    expect((await fetch(`${at}/${SLOT}`)).status).toBe(404);
    const first = await save(0);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ rev: 1 });
    expect(await (await save(1, "B".repeat(60))).json()).toEqual({ rev: 2 });
    expect(await (await fetch(`${at}/${SLOT}`)).json()).toEqual({ rev: 2, data: "B".repeat(60) });
  });

  it("refuses a save over a revision someone else replaced", async () => {
    await save(0);
    await save(1);
    const stale = await save(1, "C".repeat(60));
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ rev: 2 });
    expect((await save(0)).status).toBe(409);
    expect(await (await fetch(`${at}/${SLOT}`)).json()).toEqual({ rev: 2, data: BLOB });
  });

  it("lets only one of two saves at once win", async () => {
    await save(0);
    const codes = (await Promise.all([save(1, "D".repeat(60)), save(1, "E".repeat(60))])).map(
      (r) => r.status,
    );
    expect(codes.sort()).toEqual([200, 409]);
  });

  it("refuses what isn't a sealed copy, or is too large", async () => {
    expect((await save(0, "<script>")).status).toBe(400);
    expect((await save("x")).status).toBe(400);
    expect((await save(-1)).status).toBe(400);
    expect((await fetch(`${at}/${SLOT}`, { method: "POST", body: BLOB })).status).toBe(400);
    expect((await save(0, "A".repeat(70_000))).status).toBe(413);
    expect((await fetch(`${at}/not-a-slot`)).status).toBe(404);
    expect((await fetch(`${at}/${SLOT}`, { method: "PUT", body: BLOB })).status).toBe(405);
    expect(await readdir(dir)).toEqual([]);
  });

  it("forgets a copy when asked", async () => {
    await save(0);
    expect((await fetch(`${at}/${SLOT}/delete`, { method: "POST" })).status).toBe(204);
    expect((await fetch(`${at}/${SLOT}`)).status).toBe(404);
    expect(store.stats().slots).toBe(0);
    expect((await save(0)).status).toBe(200);
  });

  it("slows down a slot saved too often", async () => {
    await start({ syncBurst: 3, syncEveryMs: 60_000 });
    const codes = [];
    for (let rev = 0; rev < 5; rev++) codes.push((await save(rev)).status);
    expect(codes).toEqual([200, 200, 200, 429, 429]);
  });

  it("caps new slots from one address, and in all", async () => {
    await start({ newSlotsPerHour: 2 });
    const slot = (i: number) => SLOT.slice(0, 31) + i;
    expect((await save(0, BLOB, slot(1))).status).toBe(200);
    expect((await save(0, BLOB, slot(2))).status).toBe(200);
    expect((await save(0, BLOB, slot(3))).status).toBe(429);
    // Saving over an existing slot isn't a new one.
    expect((await save(1, BLOB, slot(1))).status).toBe(200);

    await start({ slots: 2 });
    expect((await save(0, BLOB, slot(4))).status).toBe(507);
  });

  it("deletes copies nobody has used for the keep time, and keeps used ones", async () => {
    await save(0);
    await save(0, BLOB, SLOT.slice(0, 31) + "1");
    const old = new Date(Date.now() - 200 * 24 * 60 * 60 * 1000);
    await utimes(join(dir, `${SLOT}.json`), old, old);
    await writeFile(join(dir, `${SLOT}.abc.tmp`), "half-written");
    await start();
    expect(await readdir(dir)).toEqual([`${SLOT.slice(0, 31)}1.json`]);
    expect(store.stats().slots).toBe(1);
  });

  it("keeps the copy on disk exactly as sent, and nothing about who sent it", async () => {
    await fetch(`${at}/${SLOT}?rev=0`, {
      method: "POST",
      body: BLOB,
      headers: { "X-Real-IP": "203.0.113.9" },
    });
    const saved = await readFile(join(dir, `${SLOT}.json`), "utf8");
    expect(JSON.parse(saved)).toEqual({ rev: 1, data: BLOB });
    expect(saved).not.toContain("203.0.113.9");
  });

  it("carries a streak between two devices, and the relay keeps only a sealed copy", async () => {
    const code = newSyncCode();
    const relayUrl = at.replace(/\/sync$/, "");
    const side = (data: string) => {
      const d = {
        data,
        side: {
          name: "streak" as const,
          read: () => d.data,
          empty: (v: string) => v === "",
          apply: (v: string) => (d.data = v),
          merge: () => null,
        },
      };
      return d;
    };
    const one = side("the streak: 12 wins");
    const two = side("");
    const syncer = (d: ReturnType<typeof side>) =>
      new Syncer({
        relay: relayUrl,
        sides: [{ ...d.side, knows: () => true }],
        load: async () => null,
        save: () => {},
        changed: () => {},
        everyMs: 3_600_000,
      });
    const a = syncer(one);
    const b = syncer(two);
    await a.join(code).then((why) => expect(why).toMatch(/Nothing is synced/));
    await a.create();
    expect(await b.join(a.code!)).toBeNull();
    expect(two.data).toBe("the streak: 12 wins");

    const [file] = await readdir(dir);
    const kept = await readFile(join(dir, file!), "utf8");
    expect(file).toBe(`${(await deriveSyncKeys(a.code!)).slot}.json`);
    expect(kept).not.toContain("streak");
    expect(kept).not.toContain(a.code!.replaceAll("-", ""));
    a.stop();
    b.stop();
  });
});
