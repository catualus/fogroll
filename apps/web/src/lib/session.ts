/**
 * What the pages share: settings, roll history and sync. There's one of each for the whole visit, so
 * going from page to page keeps what was skipped for now, and each follows what other tabs change.
 */
import type { SlotStore } from "@fogroll/remote";
import { Forgetful } from "./forgetful.svelte.ts";
import { HISTORY_KEY, RollHistory } from "./history.svelte.ts";
import { owned, savedOwned, SETTINGS_KEY } from "./owned.svelte.ts";
import { Settings } from "./settings.svelte.ts";
import { SiteSync, SYNC_KEY } from "./sync.svelte.ts";

export class Session {
  readonly settings = new Settings();
  readonly history = new RollHistory();
  readonly sync: SiteSync;
  readonly forgetful: Forgetful;
  /** Pages using it now: two for a moment, while one takes over from another. */
  #pages = 0;

  /** `open` is for tests, as for SiteSync. */
  constructor(open?: () => SlotStore) {
    this.sync = new SiteSync(this.settings, this.history, open);
    this.forgetful = new Forgetful(this.settings, this.sync);
  }

  /** Reads what's saved and keeps in step with it while a page is open. For a page's onMount. */
  use(): () => void {
    this.settings.load();
    this.history.load();
    this.forgetful.load();
    this.sync.readLink();
    if (this.#pages++ === 0) {
      window.addEventListener("storage", this.#stored);
      window.addEventListener("hashchange", this.#linked);
      document.addEventListener("visibilitychange", this.#wake);
      void this.sync.start();
    }
    return () => {
      if (--this.#pages > 0) return;
      window.removeEventListener("storage", this.#stored);
      window.removeEventListener("hashchange", this.#linked);
      document.removeEventListener("visibilitychange", this.#wake);
      this.sync.stop();
    };
  }

  /** Another tab saved something (or cleared everything: no key). */
  #stored = ({ key }: StorageEvent) => {
    if (key === SETTINGS_KEY || key === null) this.settings.load();
    if (key === HISTORY_KEY || key === null) this.history.load();
    if (key === SYNC_KEY || key === null) void this.sync.reload();
  };

  #linked = () => this.sync.readLink();

  /** Back in front: a browser may have put this tab to sleep, so it can have missed changes. */
  #wake = async () => {
    if (document.visibilityState !== "visible") return;
    this.settings.load();
    this.history.load();
    await this.sync.reload();
    if (this.sync.code) await this.sync.now();
  };
}

export const session = new Session();
// This code can come before a page that uses it, for a link that's about to be followed.
owned.read = () => (session.settings.ready ? session.settings.owned : savedOwned());
