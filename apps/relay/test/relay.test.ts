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
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRelay, LIMITS, networkOf } from "../relay.mjs";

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
    // Nothing was said in it, so the room goes with its last listener.
    expect(relay.stats().rooms).toBe(0);
  });
});

describe("relay limits", () => {
  let small: ReturnType<typeof createRelay>;
  let at: string;

  async function start(limits: Partial<typeof LIMITS>) {
    small = createRelay({ limits });
    const address = (await small.listen(0)) as AddressInfo;
    at = `http://127.0.0.1:${address.port}/relay`;
  }
  afterEach(() => small.close());

  const room = (i: number) => i.toString(16).padStart(32, "0");
  const settled = async (test: () => boolean) => {
    for (let i = 0; i < 100 && !test(); i++) await new Promise((r) => setTimeout(r, 20));
    expect(test()).toBe(true);
  };
  /** Joins a room, leaves a state in it if given one, and goes. */
  async function visit(i: number, state?: string) {
    const before = small.stats().connections;
    const phone = stream(`${at}/${room(i)}/events?as=phone`);
    await phone.until((e) => e.event === "peers");
    if (state) {
      const sent = await fetch(`${at}/${room(i)}?to=phones`, { method: "POST", body: state });
      expect(sent.status).toBe(202);
    }
    phone.close();
    await settled(() => small.stats().connections === before);
  }
  const join = async (i: number) => {
    const controller = new AbortController();
    const response = await fetch(`${at}/${room(i)}/events?as=phone`, { signal: controller.signal });
    controller.abort();
    return response.status;
  };

  it("sends pings a page can hear", async () => {
    await start({ heartbeatMs: 30 });
    const phone = stream(`${at}/${ROOM}/events?as=phone`);
    await phone.until((e) => e.event === "ping");
    phone.close();
  });

  it("caps the rooms one address keeps, and gives them back in time", async () => {
    await start({ roomsPerAddress: 2, heartbeatMs: 30, keepMs: 400 });
    // Rooms nothing was said in don't count once they're empty.
    for (let i = 0; i < 5; i++) await visit(i);
    await visit(10, BLOB);
    await visit(11, BLOB);
    expect(await join(12)).toBe(429);
    // One of its own rooms is still open to it.
    expect(await join(10)).toBe(200);
    await settled(() => small.stats().rooms === 0);
    expect(small.stats().stateBytes).toBe(0);
    expect(await join(12)).toBe(200);
  });

  it("makes a place by forgetting the room that's been empty longest", async () => {
    await start({ rooms: 2 });
    await visit(1, BLOB);
    await visit(2, BLOB);
    await visit(3, BLOB);
    expect(small.stats().rooms).toBe(2);
    const early = stream(`${at}/${room(2)}/events?as=phone`);
    await early.until((e) => e.data === BLOB);
    const other = stream(`${at}/${room(3)}/events?as=phone`);
    await other.until((e) => e.data === BLOB);
    // Both in use: neither gives way.
    expect(await join(4)).toBe(503);
    early.close();
    other.close();
  });

  it("keeps states only up to a size, and still passes them on", async () => {
    await start({ stateBytes: 100 });
    await visit(1, BLOB);
    await visit(2, BLOB);
    expect(small.stats()).toMatchObject({ rooms: 1, stateBytes: 60 });
    const phone = stream(`${at}/${room(3)}/events?as=phone`);
    await phone.until((e) => e.event === "peers");
    await fetch(`${at}/${room(3)}?to=phones`, { method: "POST", body: "B".repeat(200) });
    await phone.until((e) => e.data === "B".repeat(200));
    expect(small.stats().stateBytes).toBe(0);
    phone.close();
  });

  it("counts an IPv6 network as one address", () => {
    const same = ["2001:db8:1:2::1", "2001:0DB8:1:2:ffff:1:2:3", "2001:db8:1:2:0:0:0:9%eth0"];
    expect(new Set(same.map(networkOf))).toEqual(new Set(["2001:db8:1:2::/64"]));
    expect(networkOf("2001:db8:1:3::1")).not.toBe(networkOf(same[0]!));
    expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(networkOf("::1")).toBe("0:0:0:0::/64");
    expect(networkOf("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(networkOf("203.0.113.9")).toBe("203.0.113.9");
  });
});

/** Enough of the browser's EventSource for RelayLink, over fetch. */
class FetchEventSource {
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  #listeners: { type: string; listener: (event: MessageEvent) => void }[] = [];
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
        if (e.event === "message") this.onmessage?.(event);
        for (const l of this.#listeners) if (l.type === e.event) l.listener(event);
      }
      this.#seen = this.#stream.events.length;
    }, 10);
  }

  addEventListener(type: string, listener: (event: MessageEvent) => void) {
    this.#listeners.push({ type, listener });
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

  it("sends a copy only to who hasn't got it", async () => {
    const print = (data: string) => createHash("sha256").update(data).digest("hex").slice(0, 32);
    const look = (have: string) => fetch(`${at}/${SLOT}?have=${have}`);
    expect((await look(print(BLOB))).status).toBe(404);
    await save(0);
    const same = await look(print(BLOB));
    expect(same.status).toBe(204);
    expect(await same.text()).toBe("");
    // Anything but the print of this very copy gets it.
    for (const have of ["", print(BLOB).slice(0, 8), print("another copy")]) {
      expect(await (await look(have)).json()).toEqual({ rev: 1, data: BLOB });
    }
    const next = "B".repeat(60);
    await save(1, next);
    expect(await (await look(print(BLOB))).json()).toEqual({ rev: 2, data: next });

    // Being told so counts as use, like being sent it.
    const old = new Date(Date.now() - 200 * 24 * 60 * 60 * 1000);
    await utimes(join(dir, `${SLOT}.json`), old, old);
    expect((await look(print(next))).status).toBe(204);
    await start();
    expect(store.stats().slots).toBe(1);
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

    // Another address, but everyone together has made as many as an hour allows.
    await start({ newSlotsPerHourInAll: 1 });
    const from = (address: string, i: number) =>
      fetch(`${at}/${slot(i)}?rev=0`, {
        method: "POST",
        body: BLOB,
        headers: { "X-Real-IP": address },
      });
    expect((await from("203.0.113.9", 4)).status).toBe(200);
    expect((await from("203.0.113.10", 5)).status).toBe(429);
  });

  it("stops before the disk is full, and lets the copies it has go on", async () => {
    const slot = (i: number) => SLOT.slice(0, 31) + i;
    await start({ syncBytes: 8192, syncBytesMost: 12288 });
    expect((await save(0, BLOB, slot(1))).status).toBe(200);
    expect((await save(0, BLOB, slot(2))).status).toBe(200);
    expect(store.stats()).toMatchObject({ slots: 2, syncBytes: 8192 });
    expect((await save(0, BLOB, slot(3))).status).toBe(507);
    // One may grow into the space kept for that, but no further.
    expect((await save(1, "A".repeat(5000), slot(1))).status).toBe(200);
    expect((await save(1, "A".repeat(5000), slot(2))).status).toBe(507);
    expect((await save(1, BLOB, slot(2))).status).toBe(200);
    // Counted the same after a restart, and given back by a delete.
    await start({ syncBytes: 8192, syncBytesMost: 12288 });
    expect(store.stats()).toMatchObject({ slots: 2, syncBytes: 12288 });
    await fetch(`${at}/${slot(1)}/delete`, { method: "POST" });
    expect(store.stats()).toMatchObject({ slots: 1, syncBytes: 4096 });
  });

  it("clears copies saved once and left, only when space runs short", async () => {
    const slot = (i: number) => SLOT.slice(0, 31) + i;
    for (const i of [1, 2, 3]) await save(0, BLOB, slot(i));
    await save(1, BLOB, slot(2));
    const old = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    for (const i of [1, 2]) await utimes(join(dir, `${slot(i)}.json`), old, old);
    await start();
    expect(store.stats().slots).toBe(3);
    // Short of space: 1 goes; 2 was saved more than once, and 3 was used lately.
    await start({ syncBytes: 8192 });
    expect(await readdir(dir)).toEqual([`${slot(2)}.json`, `${slot(3)}.json`]);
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

  /** A device with a streak, syncing through this relay as the helper and the website do. */
  function device(streak: string) {
    const has = { streak };
    const syncer = new Syncer({
      relay: at.replace(/\/sync$/, ""),
      sides: [
        {
          name: "streak",
          read: () => has.streak,
          empty: (v) => v === "",
          knows: () => true,
          apply: (v) => void (has.streak = v),
          merge: () => null,
        },
      ],
      load: async () => null,
      save: () => {},
      changed: () => {},
      everyMs: 3_600_000,
    });
    return { has, syncer };
  }

  it("gives a device the copy again only once another has changed it", async () => {
    const one = device("12 wins");
    const code = await one.syncer.create();
    const two = device("");
    await two.syncer.join(code);
    const answers: number[] = [];
    const real = globalThis.fetch;
    const watch = vi.spyOn(globalThis, "fetch").mockImplementation(async (...asked) => {
      const answer = await real(...asked);
      answers.push(answer.status);
      return answer;
    });
    // Nothing new, even just after saving or taking it.
    for (const { syncer } of [one, two, one, two]) await syncer.sync();
    expect(answers).toEqual([204, 204, 204, 204]);

    // A look and a save by the one that changed it, then two looks by the other.
    answers.length = 0;
    two.has.streak = "13 wins";
    await two.syncer.sync();
    await one.syncer.sync();
    await one.syncer.sync();
    expect(one.has.streak).toBe("13 wins");
    expect(answers).toEqual([204, 200, 200, 204]);

    // Deleted elsewhere: a device that has it puts its own back, rather than thinking it's there.
    answers.length = 0;
    await two.syncer.forget();
    await one.syncer.sync();
    await one.syncer.sync();
    expect(answers).toEqual([204, 404, 200, 204]);
    watch.mockRestore();
    one.syncer.stop();
    two.syncer.stop();
  });

  it("carries a streak between two devices, and the relay keeps only a sealed copy", async () => {
    const one = device("the streak: 12 wins");
    const two = device("");
    const [a, b] = [one.syncer, two.syncer];
    await a.join(newSyncCode()).then((why) => expect(why).toMatch(/Nothing is synced/));
    await a.create();
    expect(await b.join(a.code!)).toBeNull();
    expect(two.has.streak).toBe("the streak: 12 wins");

    const [file] = await readdir(dir);
    const kept = await readFile(join(dir, file!), "utf8");
    expect(file).toBe(`${(await deriveSyncKeys(a.code!)).slot}.json`);
    expect(kept).not.toContain("streak");
    expect(kept).not.toContain(a.code!.replaceAll("-", ""));
    a.stop();
    b.stop();
  });
});
