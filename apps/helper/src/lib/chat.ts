/**
 * What's written in the streamer's Twitch chat, while a vote is on. Twitch sends it through a
 * WebSocket that anyone may open; the Rust side, which has the sign-in, asks Twitch to send this
 * channel's messages there (twitch.rs). Nothing is ever sent from here: Twitch would hang up.
 *
 * A connection that gets lost is made again at once. What's written in between doesn't come.
 */

const ADDRESS = "wss://eventsub.wss.twitch.tv/ws";
/** How long a new connection may take until Twitch welcomes it. */
const WELCOME_MS = 10_000;
/** Twitch says how long it's silent at most; the way here can add a little. */
const SLACK_MS = 3_000;
/** The waits before trying to connect again, the last one from then on. */
const AGAIN_MS = [0, 1_000, 2_000, 4_000];

export const UNREACHABLE =
  "Couldn't connect to your Twitch chat. Check the connection and try again.";
export const TAKEN_BACK = "Twitch stopped sending your chat's messages, so the vote is off.";

export interface ChatOptions {
  /** Has the messages sent to the connection with this ID (bridge.ts). */
  listen: (session: string) => Promise<void>;
  /** The messages come from now on. Again after each time the connection was lost. */
  onReady: () => void;
  /** The connection was lost, and is being made again. */
  onLost: () => void;
  onMessage: (voter: string, text: string) => void;
  /** No more messages will come, and why. */
  onEnd: (why: string) => void;
}

/** What Twitch sends, as far as it's used here. */
interface Frame {
  metadata: { message_type: string };
  payload: {
    session?: { id: string; keepalive_timeout_seconds: number | null; reconnect_url: string };
    event?: {
      chatter_user_id: string;
      broadcaster_user_id: string;
      /** Where it was written, when that's another channel that shares its chat with this one. */
      source_broadcaster_user_id: string | null;
      message: { text: string };
    };
  };
}

interface Line {
  socket: WebSocket;
  /** The session's ID, which it keeps when it moves to another connection. */
  session: string | null;
  /** How long it may be silent (ms). */
  patience: number;
  silence: ReturnType<typeof setTimeout> | undefined;
}

export class Chat {
  readonly #options: ChatOptions;
  /** The connection the messages come through. */
  #line: Line | null = null;
  /** The one that takes over from it, when Twitch wants to close it for reasons of its own. */
  #next: Line | null = null;
  /** The messages have come at least once. */
  #ready = false;
  /** Tries to connect again since they last did. */
  #tries = 0;
  #again: ReturnType<typeof setTimeout> | undefined;

  constructor(options: ChatOptions) {
    this.#options = options;
    this.#line = this.#open(ADDRESS);
  }

  /** Hangs up, without a word. */
  close() {
    clearTimeout(this.#again);
    for (const line of [this.#line, this.#next]) if (line) this.#drop(line);
    this.#line = this.#next = null;
  }

  #open(address: string): Line {
    const socket = new WebSocket(address);
    const line: Line = { socket, session: null, patience: WELCOME_MS, silence: undefined };
    socket.onmessage = ({ data }) => this.#hear(line, data);
    socket.onclose = () => this.#lose(line);
    this.#expect(line);
    return line;
  }

  /** Gives a connection up when nothing comes through it for too long. */
  #expect(line: Line) {
    clearTimeout(line.silence);
    line.silence = setTimeout(() => this.#lose(line), line.patience);
  }

  #drop({ socket, silence }: Line) {
    clearTimeout(silence);
    socket.onmessage = socket.onclose = null;
    socket.close();
  }

  #hear(line: Line, data: unknown) {
    this.#expect(line);
    const { metadata, payload } = JSON.parse(String(data)) as Frame;
    const { session, event } = payload;
    switch (metadata.message_type) {
      case "session_welcome":
        line.patience = (session?.keepalive_timeout_seconds ?? 10) * 1000 + SLACK_MS;
        this.#expect(line);
        if (line === this.#next) {
          // Everything asked for has moved along with it.
          if (this.#line) this.#drop(this.#line);
          this.#line = line;
          this.#next = null;
        } else if (session) {
          line.session = session.id;
          void this.#listen(session.id);
        }
        return;
      case "session_reconnect":
        if (session && !this.#next) {
          this.#next = this.#open(session.reconnect_url);
          this.#next.session = line.session;
        }
        return;
      case "revocation":
        return this.#end(TAKEN_BACK);
      case "notification": {
        if (!event) return;
        const { source_broadcaster_user_id: source, broadcaster_user_id: here } = event;
        // Those who watch another stream don't see this one's card.
        if (source && source !== here) return;
        this.#options.onMessage(event.chatter_user_id, event.message.text);
      }
    }
  }

  async #listen(session: string) {
    const why = await this.#options.listen(session).then(
      () => null,
      (why: unknown) => (typeof why === "string" ? why : UNREACHABLE),
    );
    // Hung up meanwhile, or lost, when another session is on its way.
    const line = this.#line;
    if (line?.session !== session) return;
    if (why !== null) {
      if (this.#ready) this.#lose(line);
      else this.#end(why);
      return;
    }
    this.#ready = true;
    this.#tries = 0;
    this.#options.onReady();
  }

  #lose(line: Line) {
    this.#drop(line);
    if (line === this.#line) this.#line = null;
    if (line === this.#next) this.#next = null;
    if (this.#line || this.#next) return;
    if (!this.#ready) return this.#end(UNREACHABLE);
    const wait = AGAIN_MS[Math.min(this.#tries++, AGAIN_MS.length - 1)];
    this.#again = setTimeout(() => (this.#line = this.#open(ADDRESS)), wait);
    this.#options.onLost();
  }

  #end(why: string) {
    this.close();
    this.#options.onEnd(why);
  }
}
