/**
 * A phone asking the helper to do something, and waiting to hear what came of it. On a phone's
 * network either can get lost: the request, or the answer to one that was done. Nobody can tell
 * which from here, so the same request is sent again under the same id. The helper does each id
 * once, and answers every time (apps/helper/src/lib/phone.svelte.ts).
 */
import type { SendResult } from "./link.ts";
import {
  newActionId,
  type ActionMessage,
  type RemoteAction,
  type StateMessage,
  type VoteWish,
} from "./messages.ts";

/** How long to wait for an answer before asking again, and how often to ask in all. */
const AGAIN_MS = 2_700;
const TRIES = 3;
/**
 * The same button pressed again this soon after no answer means the same request, not another.
 * Well inside the time the helper remembers what it did (ReplayGuard).
 */
const SAME_MS = 2 * 60 * 1000;

export const NO_ANSWER =
  "No answer from the helper. Check it's running, then try again if nothing changed above.";
export const NO_HELPER = "The helper isn't connected. Open Fogroll Helper on your PC.";
export const NO_RELAY = "Couldn't reach Fogroll. Check your connection and try again.";

export interface AskingOptions {
  /** Sends a request on its way, as RelayLink.send does. */
  send: (message: ActionMessage) => Promise<SendResult>;
  /** The time by the PC's clock: the helper refuses requests more than a few minutes off it. */
  clock: () => number;
  /** Called on every change: what's being waited for, if anything, and what to say. */
  onChange: (waiting: RemoteAction | null, said: string) => void;
}

interface Asked {
  id: string;
  action: RemoteAction;
  /** For "vote": whether to start one or end it. */
  vote?: VoteWish;
  /** When it was first asked. */
  since: number;
}

export class Asking {
  readonly #options: AskingOptions;
  /** The last request, until it's answered or can't matter any more. */
  #asked: Asked | null = null;
  #waiting = false;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: AskingOptions) {
    this.#options = options;
  }

  ask(action: RemoteAction, vote?: VoteWish) {
    if (this.#waiting) return;
    const last = this.#asked;
    const same = last?.action === action && last.vote === vote && Date.now() - last.since < SAME_MS;
    this.#asked = same ? last : { id: newActionId(), action, vote, since: Date.now() };
    this.#waiting = true;
    this.#options.onChange(action, "");
    this.#send(this.#asked, 1, NO_RELAY);
  }

  /** `failure`: what to say if nothing comes of it, given how the tries so far went. */
  #send(asked: Asked, attempt: number, failure: string) {
    // The phone may have slept since the last try. Too late to ask again then: the helper may
    // have forgotten it did this one, and would do it twice.
    if (attempt > TRIES || Date.now() - asked.since > 2 * SAME_MS) return this.#stop(failure);
    let outcome = failure;
    this.#timer = setTimeout(() => this.#send(asked, attempt + 1, outcome), AGAIN_MS);
    const { id, action, vote } = asked;
    void this.#options
      .send({ type: "action", id, action, ...(vote && { vote }), at: this.#options.clock() })
      .then((result) => {
        if (result === "sent") outcome = NO_ANSWER;
        else if (result === "no-helper" && this.#waiting && asked === this.#asked) {
          this.#stop(NO_HELPER);
        }
      });
  }

  /** Looks for the answer in what the helper sent. */
  heard({ reply }: StateMessage) {
    if (!this.#asked) return;
    if (reply?.id === this.#asked.id) {
      this.#asked = null;
      this.#stop(reply.text);
    } else if (!this.#waiting) {
      // Given up on, but the phone shows how things stand again: another press is a new request.
      this.#asked = null;
    }
  }

  #stop(said: string) {
    clearTimeout(this.#timer);
    this.#waiting = false;
    this.#options.onChange(null, said);
  }

  /** Stops asking, without a word: the page is going away. */
  close() {
    clearTimeout(this.#timer);
    this.#waiting = false;
    this.#asked = null;
  }
}
