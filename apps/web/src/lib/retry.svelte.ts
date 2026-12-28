import { loadedData, siteData, type SiteData } from "./data.svelte.ts";
import { Refused, wholePage } from "./site.ts";

/** How long until it's tried again. */
const PAUSE = 3000;
/** How long a try shows at least, so that a press is seen to have done something. */
const MOMENT = 500;

/**
 * Gets what a page can't do without, and keeps at it when it doesn't come: by itself once the site
 * can be reached again, or when the visitor asks for it (TryAgain.svelte has the words and button).
 */
export class Retry {
  /** Whether it's trying for someone who's waiting for it. */
  trying = $state(false);
  /**
   * What was wrong the last time. "unreachable": the site gave no answer, so it's asked again and
   * again. "stuck": it did, but this page gets no further as it's open. Loading it whole helps, and
   * that's left to the visitor: a page doing it by itself might do it over and over.
   */
  trouble = $state<"unreachable" | "stuck" | null>(null);
  /** Shows the game data. Without it, what's missing is the page itself. */
  #show: ((site: SiteData) => void) | undefined;
  #turn = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #stopped = false;

  constructor(show?: (site: SiteData) => void) {
    this.#show = show;
    if (!show) this.trouble = "stuck";
  }

  /** Gets it as soon as the site answers, which may be a while from now. */
  start() {
    this.#stopped = false;
    this.trying = true;
    void this.#try();
  }

  /** The browser has a connection again: tries now, if it's waiting to. */
  hurry() {
    if (this.trouble === "unreachable" && !this.#stopped) void this.#try();
  }

  /**
   * Another page is on its way, so this is no longer wanted. It goes on looking as if it's trying:
   * the page on its way may well be this one, loaded again.
   */
  stop() {
    this.#stopped = true;
    clearTimeout(this.#timer);
    this.#turn++;
  }

  async #try() {
    clearTimeout(this.#timer);
    const turn = ++this.#turn;
    const seen =
      this.trouble === "unreachable" && new Promise((resolve) => setTimeout(resolve, MOMENT));
    const show = this.#show;
    let use: () => void;
    try {
      if (show) {
        // Data that's there already is shown before `start` returns: gone back to, a page is
        // scrolled to where it was left as soon as it's drawn, and has to be as tall as it was by
        // then. In Safari before 16 a single `await` more would come after that.
        const site = loadedData() ?? (await siteData());
        use = () => show(site);
      } else {
        use = await wholePage();
      }
    } catch (error) {
      await seen;
      if (turn !== this.#turn) return;
      this.trying = false;
      if (error instanceof Refused) {
        this.trouble = "stuck";
        this.#show = undefined;
      } else {
        this.trouble = "unreachable";
        this.#timer = setTimeout(() => void this.#try(), PAUSE);
      }
      return;
    }
    if (turn === this.#turn) use();
  }
}
