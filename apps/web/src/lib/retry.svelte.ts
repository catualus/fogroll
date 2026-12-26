/** How long the site may take to answer, before it counts as out of reach. */
const PATIENCE = 10_000;
/** How long until it's asked again. */
const PAUSE = 3000;
/** How long a try shows at least, so that a press is seen to have done something. */
const MOMENT = 500;

/**
 * Loads a page again that didn't load. While a page stays open, its browser remembers which scripts
 * it couldn't get, and every link that needs one of them fails until a whole page is loaded. That's
 * done only once the site answers: without a connection it would end on the browser's own error
 * page, which the site added to a phone's home screen has no button to leave.
 */
export class Retry {
  /** Whether it's trying for someone who's waiting for it. */
  trying = $state(false);
  /** Whether the site was out of reach the last time. */
  unreachable = $state(false);
  #turn = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** Loads the page again as soon as the site answers, which may be a while from now. */
  start() {
    this.trying = true;
    void this.#try();
  }

  /** The browser has a connection again: tries now, if it's waiting to. */
  hurry() {
    if (this.unreachable) void this.#try();
  }

  /**
   * Another page is on its way, so this one is no longer wanted. It goes on looking as if it's
   * trying: the page on its way may well be this one, loaded again.
   */
  stop() {
    clearTimeout(this.#timer);
    this.#turn++;
  }

  async #try() {
    clearTimeout(this.#timer);
    const turn = ++this.#turn;
    const shown = this.unreachable && new Promise((resolve) => setTimeout(resolve, MOMENT));
    const [answers] = await Promise.all([siteAnswers(), shown]);
    if (turn !== this.#turn) return;
    if (answers) {
      location.reload();
      return;
    }
    this.trying = false;
    this.unreachable = true;
    this.#timer = setTimeout(() => void this.#try(), PAUSE);
  }
}

/** Whether this page can be had now, from the site itself rather than the browser's cache. */
async function siteAnswers(): Promise<boolean> {
  try {
    const { status } = await fetch(location.href, {
      method: "HEAD",
      cache: "no-store",
      signal: AbortSignal.timeout(PATIENCE),
    });
    // Any other answer is for the visitor to see, as Cloudflare's check whether they're human is.
    return status < 500;
  } catch {
    return false;
  }
}
