/**
 * A connection to the relay (apps/relay), for the helper or a phone: sealed messages come in as
 * Server-Sent Events and go out as POSTs. Both are plain HTTPS, which every phone browser and the
 * helper's window can do, and which pass through Cloudflare and nginx as they are.
 */
import { deriveKeys, open, seal, type Direction, type Keys } from "./crypto.ts";

export type Role = "helper" | "phone";
/** Who else is in the room, as the relay counts them. */
export interface Peers {
  helper: boolean;
  phones: number;
}
/** connecting: not through yet, or trying again; open: connected; closed: given up for now. */
export type LinkStatus = "connecting" | "open" | "closed";
/** sent; no-helper: the helper isn't connected; failed: the relay couldn't be reached or refused. */
export type SendResult = "sent" | "no-helper" | "failed";

export interface LinkOptions {
  /** The relay's address, e.g. https://fogroll.catualus.dev/relay */
  relay: string;
  secret: string;
  role: Role;
  /**
   * `kept`: it's the helper's last state, which the relay keeps and gives a phone that joins. It
   * can be hours old.
   */
  onMessage: (message: unknown, kept: boolean) => void;
  onChange?: (status: LinkStatus, peers: Peers) => void;
  /** For tests and other runtimes; the browser's own by default. */
  EventSource?: typeof EventSource;
  fetch?: typeof fetch;
}

/**
 * A connection this long without a word is taken for dead: a phone that changed network or slept
 * hears nothing about it. The relay sends a ping every 25 seconds, so two in a row were missed.
 */
export const SILENCE_MS = 60_000;

/**
 * How long connecting may take. On a network that swallows everything a browser waits for minutes,
 * and one that changed meanwhile isn't noticed.
 */
export const CONNECT_MS = 30_000;

/**
 * How long sending may take. A request stuck on a bad network is dropped then, so it can't still
 * arrive long after whoever sent it gave up on it.
 */
const SEND_MS = 8_000;

export class RelayLink {
  status: LinkStatus = "connecting";
  peers: Peers = { helper: false, phones: 0 };
  readonly #options: LinkOptions;
  readonly #keys: Keys;
  #source: EventSource | null = null;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #delay = 2000;
  #closed = false;
  /** Whether this connection was told who's there: what comes before that is what the relay kept. */
  #met = false;
  /** The messages being opened, one after another: they're passed on in the order they came. */
  #opening: Promise<void> = Promise.resolve();
  /**
   * When anything last came in, or connecting began, by the clock: timers stand still while a
   * phone sleeps.
   */
  #heard = 0;
  #watch: ReturnType<typeof setTimeout> | undefined;

  private constructor(options: LinkOptions, keys: Keys) {
    this.#options = options;
    this.#keys = keys;
  }

  static async connect(options: LinkOptions): Promise<RelayLink> {
    const link = new RelayLink(options, await deriveKeys(options.secret));
    link.#open();
    if (typeof window !== "undefined") {
      window.addEventListener("online", link.#online);
      window.addEventListener("pageshow", link.#awake);
      document.addEventListener("visibilitychange", link.#awake);
    }
    return link;
  }

  /** Back on a network: whatever was open belonged to the last one. */
  readonly #online = () => this.#reopen();
  /** Looked at again: don't sit out the wait for a retry, or for a silence to be noticed. */
  readonly #awake = () => {
    if (document.visibilityState === "visible") this.check();
  };

  /** Connects again if the relay gave up on this, has gone quiet, or can't be got through to. */
  check() {
    const silent = Date.now() - this.#heard >= this.#patience;
    if (this.status === "closed" || silent) this.#reopen();
  }

  get #patience(): number {
    return this.status === "open" ? SILENCE_MS : CONNECT_MS;
  }

  #hear() {
    this.#heard = Date.now();
    clearTimeout(this.#watch);
    this.#watch = setTimeout(() => this.#reopen(), this.#patience);
  }

  #reopen() {
    if (this.#closed) return;
    clearTimeout(this.#retry);
    this.#source?.close();
    this.#open();
  }

  get #incoming(): Direction {
    return this.#options.role === "helper" ? "to-helper" : "to-phones";
  }

  #open() {
    const { relay, role } = this.#options;
    const Source = this.#options.EventSource ?? EventSource;
    const source = new Source(`${relay}/${this.#keys.room}/events?as=${role}`);
    this.#source = source;
    this.#met = false;
    this.#set("connecting");
    this.#hear();
    source.onopen = () => {
      this.#delay = 2000;
      this.#set("open");
      this.#hear();
    };
    source.addEventListener("ping", () => this.#hear());
    source.onmessage = (event) => {
      this.#hear();
      const kept = !this.#met;
      const pass = async () => {
        const message = await open(this.#keys.key, this.#incoming, String(event.data));
        if (message !== undefined && !this.#closed) this.#options.onMessage(message, kept);
      };
      this.#opening = this.#opening.then(pass, pass);
    };
    source.addEventListener("peers", (event) => {
      this.#hear();
      this.#met = true;
      try {
        const peers = JSON.parse(String((event as MessageEvent).data)) as Partial<Peers>;
        this.peers = { helper: peers.helper === true, phones: Number(peers.phones) || 0 };
        this.#set(this.status);
      } catch {
        // Not ours to worry about: the next one will do.
      }
    });
    source.onerror = () => {
      this.#met = false;
      // The browser tries again by itself after a dropped connection; after a refusal (the relay
      // full, or down for an update) it gives up, so try again later, waiting longer each time.
      if (source.readyState === 2 && !this.#closed) {
        clearTimeout(this.#watch);
        this.peers = { helper: false, phones: 0 };
        this.#set("closed");
        this.#retry = setTimeout(() => this.#open(), this.#delay);
        this.#delay = Math.min(this.#delay * 2, 60_000);
      } else if (source.readyState === 0) {
        this.#set("connecting");
        this.#hear();
      }
    };
  }

  #set(status: LinkStatus) {
    this.status = status;
    this.#options.onChange?.(status, this.peers);
  }

  /** Seals the message and sends it the other way: from the helper to its phones, or back. */
  async send(message: unknown): Promise<SendResult> {
    const { relay, role } = this.#options;
    const direction: Direction = role === "helper" ? "to-phones" : "to-helper";
    const body = await seal(this.#keys.key, direction, message);
    const to = role === "helper" ? "phones" : "helper";
    try {
      const response = await (this.#options.fetch ?? fetch)(
        `${relay}/${this.#keys.room}?to=${to}`,
        {
          method: "POST",
          // text/plain keeps it a simple request: no CORS preflight from the helper's window.
          headers: { "Content-Type": "text/plain" },
          body,
          // Missing in Safari before 16, as on iPhones that stay on iOS 15.
          signal: AbortSignal.timeout?.(SEND_MS),
        },
      );
      if (response.status === 409) return "no-helper";
      return response.ok ? "sent" : "failed";
    } catch {
      return "failed";
    }
  }

  close() {
    this.#closed = true;
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.#online);
      window.removeEventListener("pageshow", this.#awake);
      document.removeEventListener("visibilitychange", this.#awake);
    }
    clearTimeout(this.#watch);
    clearTimeout(this.#retry);
    this.#source?.close();
    this.#source = null;
  }
}
