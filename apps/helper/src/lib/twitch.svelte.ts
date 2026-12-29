/**
 * The streamer's Twitch channel, whose chat can vote (vote.svelte.ts): signing in and out. The
 * Rust side does it and keeps what Twitch gives for it (twitch.rs); here is only who's signed in.
 */
import {
  openPage,
  twitchCheck,
  twitchConfirmed,
  twitchSignIn,
  twitchSignOut,
  twitchStatus,
  type TwitchStatus,
} from "./bridge.ts";
import type { Helper } from "./helper.svelte.ts";

/** How often Twitch wants to be asked whether the helper is still let in (ms). */
export const TWITCH_CHECK = 60 * 60 * 1000;

const SIGNED_OUT =
  "Twitch no longer lets Fogroll read your chat. Sign in again on the Overlay page.";

type Uses = Pick<Helper, "tell" | "vote">;

export class Twitch {
  readonly #helper: Uses;
  /** Whether this helper can sign in at all. If not, nothing of chat votes shows. */
  available = $state(false);
  /** The channel that's signed in. */
  login = $state<string | null>(null);
  /** The code to confirm on Twitch's page, while a sign-in waits for that. */
  code = $state<string | null>(null);
  /** A sign-in is under way. */
  busy = $state(false);
  /** What went wrong with signing in or out. */
  problem = $state<string | null>(null);
  /** Goes up with each sign-in or -out, so that what comes of an earlier one is left alone. */
  #attempt = 0;

  constructor(helper: Uses) {
    this.#helper = helper;
  }

  /** Who was signed in last time, and then whether Twitch still agrees. */
  async start() {
    this.#take(await twitchStatus());
    void this.check();
  }

  /** Asks Twitch whether it still lets the helper in. If not, the Rust side forgets the sign-in. */
  async check() {
    if (!this.login) return;
    const attempt = this.#attempt;
    const status = await twitchCheck();
    if (attempt !== this.#attempt) return;
    this.#take(status);
    if (!this.login) this.#helper.tell(SIGNED_OUT);
  }

  #take({ available, login }: TwitchStatus) {
    this.available = available;
    this.login = login;
  }

  /** Opens Twitch's page in the browser, and waits until the streamer has confirmed there. */
  async signIn() {
    const attempt = ++this.#attempt;
    const over = () => attempt !== this.#attempt;
    this.busy = true;
    this.problem = null;
    try {
      const code = await twitchSignIn();
      if (over()) return;
      this.code = code;
      void this.openPage();
      const status = await twitchConfirmed();
      if (over()) return;
      this.#take(status);
      if (this.login) this.#helper.tell(`Signed in to Twitch as ${this.login}.`);
    } catch (why) {
      if (!over()) this.problem = String(why);
    } finally {
      if (!over()) this.#rest();
    }
  }

  /** Twitch's page for the sign-in that waits. */
  async openPage() {
    await openPage("twitch").catch((why) => (this.problem = String(why)));
  }

  /** Signs out, or calls off a sign-in that waits. */
  async signOut() {
    const was = this.login;
    const attempt = ++this.#attempt;
    this.#rest();
    this.problem = null;
    this.login = null;
    this.#helper.vote.drop();
    try {
      await twitchSignOut();
      if (was) this.#helper.tell("Signed out of Twitch.");
    } catch (why) {
      // Still signed in then, for another try.
      const status = await twitchStatus();
      if (attempt !== this.#attempt) return;
      this.#take(status);
      this.problem = String(why);
    }
  }

  #rest() {
    this.busy = false;
    this.code = null;
  }
}
