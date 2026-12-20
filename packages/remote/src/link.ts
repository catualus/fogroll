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
  onMessage: (message: unknown) => void;
  onChange?: (status: LinkStatus, peers: Peers) => void;
  /** For tests and other runtimes; the browser's own by default. */
  EventSource?: typeof EventSource;
  fetch?: typeof fetch;
}

export class RelayLink {
  status: LinkStatus = "connecting";
  peers: Peers = { helper: false, phones: 0 };
  readonly #options: LinkOptions;
  readonly #keys: Keys;
  #source: EventSource | null = null;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #delay = 2000;
  #closed = false;

  private constructor(options: LinkOptions, keys: Keys) {
    this.#options = options;
    this.#keys = keys;
  }

  static async connect(options: LinkOptions): Promise<RelayLink> {
    const link = new RelayLink(options, await deriveKeys(options.secret));
    link.#open();
    return link;
  }

  get #incoming(): Direction {
    return this.#options.role === "helper" ? "to-helper" : "to-phones";
  }

  #open() {
    const { relay, role } = this.#options;
    const Source = this.#options.EventSource ?? EventSource;
    const source = new Source(`${relay}/${this.#keys.room}/events?as=${role}`);
    this.#source = source;
    this.#set("connecting");
    source.onopen = () => {
      this.#delay = 2000;
      this.#set("open");
    };
    source.onmessage = (event) => {
      void open(this.#keys.key, this.#incoming, String(event.data)).then((message) => {
        if (message !== undefined && !this.#closed) this.#options.onMessage(message);
      });
    };
    source.addEventListener("peers", (event) => {
      try {
        const peers = JSON.parse(String((event as MessageEvent).data)) as Partial<Peers>;
        this.peers = { helper: peers.helper === true, phones: Number(peers.phones) || 0 };
        this.#set(this.status);
      } catch {
        // Not ours to worry about: the next one will do.
      }
    });
    source.onerror = () => {
      // The browser tries again by itself after a dropped connection; after a refusal (the relay
      // full, or down for an update) it gives up, so try again later, waiting longer each time.
      if (source.readyState === 2 && !this.#closed) {
        this.peers = { helper: false, phones: 0 };
        this.#set("closed");
        this.#retry = setTimeout(() => this.#open(), this.#delay);
        this.#delay = Math.min(this.#delay * 2, 60_000);
      } else if (source.readyState === 0) {
        this.#set("connecting");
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
        // text/plain keeps it a simple request: no CORS preflight from the helper's window.
        { method: "POST", headers: { "Content-Type": "text/plain" }, body },
      );
      if (response.status === 409) return "no-helper";
      return response.ok ? "sent" : "failed";
    } catch {
      return "failed";
    }
  }

  close() {
    this.#closed = true;
    clearTimeout(this.#retry);
    this.#source?.close();
    this.#source = null;
  }
}
