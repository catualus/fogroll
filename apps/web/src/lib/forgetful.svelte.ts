/**
 * Browsers that forget: WebKit, so Safari and nearly every browser on an iPhone or iPad. It deletes
 * what a site has saved, the sync code too, once it has been used on 30 days without a visit there;
 * on 7 before Safari 18, or after a link from a site it takes for a tracker. (So says its
 * ResourceLoadStatisticsStore.cpp; https://webkit.org/tracking-prevention/ still has 7 for all.)
 * Fogroll opened as an app, from the home screen or the Dock, is spared, but begins empty: an app
 * shares nothing with the browser.
 *
 * WebKit has begun to try doing without: https://bugs.webkit.org/show_bug.cgi?id=293793. Once
 * Safari does, this can go.
 */
import type { Settings } from "./settings.svelte.ts";
import type { SiteSync } from "./sync.svelte.ts";

const KEY = "fogroll:forgetful";

export class Forgetful {
  /** How the site is open, if its browser is one of them: in a tab, or as an app. */
  here = $state<"tab" | "app" | null>(null);
  #dismissed = $state(false);
  readonly #settings: Pick<Settings, "owned" | "banned">;
  readonly #sync: Pick<SiteSync, "code">;

  constructor(settings: Pick<Settings, "owned" | "banned">, sync: Pick<SiteSync, "code">) {
    this.#settings = settings;
    this.#sync = sync;
  }

  /** Looks which browser this is, and whether its note was dismissed. */
  load() {
    // Chrome has "Google Inc." here, and Firefox nothing.
    if (navigator.vendor !== "Apple Computer, Inc.") return;
    const fromHome = (navigator as Navigator & { standalone?: boolean }).standalone === true;
    this.here = fromHome || matchMedia("(display-mode: standalone)").matches ? "app" : "tab";
    try {
      this.#dismissed ||= localStorage.getItem(KEY) !== null;
    } catch {
      // Storage blocked: dismissed for this visit only.
    }
  }

  /**
   * What there is to say about it: how to "keep" what's been set up here or, in an app with nothing
   * yet, how to "bring" that over. Null once it's dismissed, or a sync code has it all.
   */
  get note(): "keep" | "bring" | null {
    if (this.here === null || this.#dismissed || this.#sync.code) return null;
    const something = this.#settings.owned !== null || this.#settings.banned.size > 0;
    if (this.here === "tab") return something ? "keep" : null;
    return something ? null : "bring";
  }

  dismiss() {
    this.#dismissed = true;
    try {
      localStorage.setItem(KEY, "dismissed");
    } catch {
      // Storage blocked, as above.
    }
  }
}
