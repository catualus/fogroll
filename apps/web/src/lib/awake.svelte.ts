/**
 * Keeps the screen on while a page is in use: a phone lying beside the keyboard would turn its own
 * off long before the match ends. The browser lets go of it whenever the page is out of sight, so
 * the page calls keep() again each time something happens there, and it lasts from then.
 *
 * Safari allows it only right after a touch (https://bugs.webkit.org/show_bug.cgi?id=255363), and
 * a phone saving its battery may not allow it at all. `refused` says which, for the page to tell.
 */
export class Awake {
  /** Whether the screen is being kept on now. */
  held = $state(false);
  /** Why it isn't. untouched: a touch may be all it takes; denied: a touch didn't help. */
  refused = $state<"untouched" | "denied" | null>(null);
  #lock: WakeLockSentinel | null = null;
  #wanted = false;
  #asking = false;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** Whether this browser can: Safari from 16.4, Firefox from 126, Chrome for years. */
  static get able(): boolean {
    return "wakeLock" in navigator;
  }

  /** Keeps the screen on for this long from now. */
  keep(ms: number) {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.drop(), ms);
    this.#wanted = true;
    void this.#ask();
  }

  /** Lets the screen turn off by itself again. */
  drop() {
    clearTimeout(this.#timer);
    this.#wanted = false;
    this.refused = null;
    const lock = this.#lock;
    this.#gone();
    void lock?.release();
  }

  async #ask() {
    if (this.#lock || this.#asking || document.visibilityState !== "visible") return;
    this.#asking = true;
    // As the browser sees it: a scroll, say, isn't a touch that counts.
    const touched = navigator.userActivation?.isActive ?? false;
    try {
      const lock = await navigator.wakeLock.request("screen");
      if (!this.#wanted) {
        void lock.release();
        return;
      }
      this.#lock = lock;
      this.held = true;
      this.refused = null;
      // The page went out of sight, or the phone began to save its battery.
      lock.addEventListener("release", () => {
        if (this.#lock === lock) this.#gone();
      });
    } catch {
      if (this.#wanted) this.refused = touched ? "denied" : (this.refused ?? "untouched");
    } finally {
      this.#asking = false;
    }
  }

  #gone() {
    this.#lock = null;
    this.held = false;
  }
}
