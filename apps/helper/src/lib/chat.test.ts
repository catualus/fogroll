import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Chat, TAKEN_BACK, UNREACHABLE } from "./chat.ts";

/** A connection to a Twitch that says only what a test has it say. */
class Socket {
  static made: Socket[] = [];
  static get last() {
    return Socket.made.at(-1)!;
  }
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  open = true;
  constructor(readonly address: string) {
    Socket.made.push(this);
  }
  close() {
    this.open = false;
  }
  /** Lost, from Twitch's end or on the way. */
  break() {
    this.open = false;
    this.onclose?.();
  }
  says(message_type: string, payload: object = {}) {
    this.onmessage?.({ data: JSON.stringify({ metadata: { message_type }, payload }) });
  }
  welcomes(id: string) {
    this.says("session_welcome", {
      session: { id, keepalive_timeout_seconds: 10, reconnect_url: null },
    });
  }
  brings(voter: string, text: string, source: string | null = null) {
    this.says("notification", {
      subscription: { type: "channel.chat.message" },
      event: {
        broadcaster_user_id: "42",
        source_broadcaster_user_id: source,
        chatter_user_id: voter,
        message: { text, fragments: [] },
      },
    });
  }
}

const ADDRESS = "wss://eventsub.wss.twitch.tv/ws";
/** What the vote hears, in order. */
let heard: string[];
/** What becomes of asking for the messages. */
let listen: (session: string) => Promise<void>;
let chat: Chat;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", Socket);
  Socket.made = [];
  heard = [];
  listen = async () => {};
  chat = new Chat({
    listen: (session) => {
      heard.push(`listen ${session}`);
      return listen(session);
    },
    onReady: () => heard.push("ready"),
    onLost: () => heard.push("lost"),
    onMessage: (voter, text) => heard.push(`${voter}: ${text}`),
    onEnd: (why) => heard.push(`end: ${why}`),
  });
});

afterEach(() => {
  chat.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const passing = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Up to the messages coming in. */
const begin = async () => {
  Socket.last.welcomes("one");
  await passing(0);
  heard = [];
};

describe("the chat", () => {
  it("is asked for once Twitch has welcomed the connection", async () => {
    expect(Socket.made.map((socket) => socket.address)).toEqual([ADDRESS]);
    expect(heard).toEqual([]);
    Socket.last.welcomes("one");
    expect(heard).toEqual(["listen one"]);
    await passing(0);
    Socket.last.says("session_keepalive");
    Socket.last.brings("7", "2");
    expect(heard).toEqual(["listen one", "ready", "7: 2"]);
  });

  it("leaves out what was written in another channel's chat", async () => {
    await begin();
    Socket.last.brings("7", "2", "42");
    Socket.last.brings("8", "3", "99");
    expect(heard).toEqual(["7: 2"]);
  });

  it.each([
    ["the connection fails", () => Socket.last.break()],
    ["Twitch says nothing", () => passing(10_000)],
    [
      "it's lost while the messages are asked for",
      () => {
        listen = () => new Promise(() => {});
        Socket.last.welcomes("one");
        heard = [];
        Socket.last.break();
      },
    ],
  ])("ends at once when %s at the start", async (_, happens) => {
    await happens();
    expect(heard).toEqual([`end: ${UNREACHABLE}`]);
    await passing(60_000);
    expect(Socket.made).toHaveLength(1);
    expect(Socket.last.open).toBe(false);
  });

  it("ends with Twitch's reason when the messages can't be had", async () => {
    listen = () => Promise.reject("Sign in again.");
    Socket.last.welcomes("one");
    await passing(0);
    expect(heard).toEqual(["listen one", "end: Sign in again."]);
    expect(Socket.last.open).toBe(false);
  });

  it("is connected again when it's lost", async () => {
    await begin();
    Socket.last.break();
    await passing(0);
    expect(Socket.made).toHaveLength(2);
    // The next try fails to connect, and the one after it to get the messages.
    Socket.last.break();
    await passing(999);
    expect(Socket.made).toHaveLength(2);
    await passing(1);
    expect(Socket.made).toHaveLength(3);
    listen = () => Promise.reject("Couldn't reach Twitch.");
    Socket.last.welcomes("three");
    await passing(2_000);
    expect(Socket.made).toHaveLength(4);
    listen = async () => {};
    Socket.last.welcomes("four");
    await passing(0);
    Socket.last.brings("7", "2");
    expect(heard).toEqual(["lost", "lost", "listen three", "lost", "listen four", "ready", "7: 2"]);
    expect(Socket.made.map((socket) => socket.open)).toEqual([false, false, false, true]);
  });

  it("counts as lost when Twitch is silent for longer than it said", async () => {
    await begin();
    for (let i = 0; i < 5; i++) {
      await passing(10_000);
      Socket.last.says("session_keepalive");
    }
    await passing(12_999);
    expect(Socket.made.map((socket) => socket.open)).toEqual([true]);
    await passing(2);
    expect(Socket.made.map((socket) => socket.open)).toEqual([false, true]);
  });

  it("moves to another server when Twitch says so, without a gap", async () => {
    await begin();
    const [old] = Socket.made;
    const address = "wss://cell-a.eventsub.wss.twitch.tv/ws?challenge=x&id=y";
    old!.says("session_reconnect", { session: { id: "one", reconnect_url: address } });
    expect(Socket.last.address).toBe(address);
    old!.brings("7", "1");
    Socket.last.welcomes("one");
    expect(old!.open).toBe(false);
    Socket.last.brings("7", "2");
    await passing(0);
    // What was asked for moves along, so nothing is asked for again.
    expect(heard).toEqual(["7: 1", "7: 2"]);
    expect(Socket.made).toHaveLength(2);
  });

  it("can be moved while the messages are asked for", async () => {
    let arrives = () => {};
    listen = () => new Promise((done) => (arrives = done));
    const [old] = Socket.made;
    old!.welcomes("one");
    old!.says("session_reconnect", { session: { id: "one", reconnect_url: `${ADDRESS}?id=y` } });
    Socket.last.welcomes("one");
    arrives();
    await passing(0);
    expect(heard).toEqual(["listen one", "ready"]);
  });

  it("starts afresh when that move fails", async () => {
    await begin();
    const [old] = Socket.made;
    const move = { session: { id: "one", reconnect_url: `${ADDRESS}?id=y` } };
    old!.says("session_reconnect", move);
    Socket.last.break();
    old!.brings("7", "1");
    old!.break();
    await passing(0);
    expect(Socket.made).toHaveLength(3);
    Socket.last.welcomes("three");
    await passing(0);
    expect(heard).toEqual(["7: 1", "lost", "listen three", "ready"]);
  });

  it("ends when the streamer takes the access back", async () => {
    await begin();
    Socket.last.says("revocation", { subscription: { status: "authorization_revoked" } });
    expect(heard).toEqual([`end: ${TAKEN_BACK}`]);
    await passing(60_000);
    expect(Socket.made.map((socket) => socket.open)).toEqual([false]);
  });

  it("is quiet once it's closed", async () => {
    await begin();
    const [socket] = Socket.made;
    chat.close();
    socket!.brings("7", "2");
    socket!.break();
    await passing(60_000);
    expect(heard).toEqual([]);
    expect(Socket.made).toHaveLength(1);
  });

  it("doesn't come back when it's closed while it's lost", async () => {
    await begin();
    Socket.last.break();
    chat.close();
    await passing(60_000);
    expect(Socket.made).toHaveLength(1);
  });
});
