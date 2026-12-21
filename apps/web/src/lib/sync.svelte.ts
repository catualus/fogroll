/**
 * Sync for the website: owned characters, perk pool and filters, and the roll history, kept in
 * step with the helper and other browsers through one sync code (packages/remote/src/sync.ts).
 * The website carries the helper's streak along without using it, so it never has a conflict to
 * ask about: settings changed on both sides keep this browser's, and histories are combined.
 */
import { isDefaultPrefs, parsePrefs, readsPrefs, serializePrefs } from "@fogroll/engine";
import {
  parseSyncCode,
  Syncer,
  syncLink,
  type Conflict,
  type SectionName,
  type SyncSide,
  type SyncStatus,
} from "@fogroll/remote";
import { mergeHistories, parseHistory, readsHistory, serializeHistory } from "./history.ts";
import type { RollHistory } from "./history.svelte.ts";
import type { Settings } from "./settings.svelte.ts";

const STORAGE_KEY = "fogroll:sync";

export class SiteSync {
  code = $state<string | null>(null);
  status = $state.raw<SyncStatus>({ state: "off" });
  conflicts = $state.raw<Conflict[]>([]);
  /** Sections a newer version of the site or helper saved, not synced until this page updates. */
  outdated = $state.raw<readonly SectionName[]>([]);
  /** Why a sync link couldn't be used, if it couldn't. */
  linkError = $state<string | null>(null);
  readonly #syncer: Syncer;

  constructor(settings: Settings, history: RollHistory) {
    const prefs: SyncSide = {
      name: "settings",
      read: () => serializePrefs(settings.prefs),
      empty: (text) => isDefaultPrefs(parsePrefs(text)),
      knows: readsPrefs,
      apply: (text) => settings.applyPrefs(parsePrefs(text)),
      // Joining takes the synced roster; afterwards, the browser in front of you wins.
      merge: (local, remote, first) => (first ? remote.data : local),
    };
    const rolls: SyncSide = {
      name: "rolls",
      read: () => serializeHistory(history.entries),
      empty: (text) => parseHistory(text).length === 0,
      knows: readsHistory,
      apply: (text) => history.replace(parseHistory(text)),
      merge: (local, remote) =>
        serializeHistory(mergeHistories(parseHistory(local), parseHistory(remote.data))),
    };
    this.#syncer = new Syncer({
      relay: `${location.origin}/relay`,
      sides: [prefs, rolls],
      load: async () => read(),
      save: (text) => write(text),
      changed: () => {
        this.code = this.#syncer.code;
        this.status = this.#syncer.status;
        this.conflicts = this.#syncer.conflicts;
        this.outdated = this.#syncer.outdated;
      },
      awake: () => document.visibilityState === "visible",
    });
    settings.onSaved = () => this.#syncer.soon();
    history.onSaved = () => this.#syncer.soon();
  }

  /** The link that opens the website syncing with this code. */
  get link(): string | null {
    return this.code ? syncLink(location.origin, this.code) : null;
  }

  /**
   * Starts syncing: with the code in the page's link (#sync=…), if it has one, else with the
   * saved code. The code is taken out of the address bar straight away, so it isn't shared on.
   */
  async start() {
    const fromLink = /^#sync=/.test(location.hash) ? location.hash : null;
    if (fromLink) {
      window.history.replaceState(window.history.state, "", location.pathname + location.search);
    }
    // Added before the first sync, so leaving the page during it (stop) removes it again.
    document.addEventListener("visibilitychange", this.#wake);
    await this.#syncer.start();
    const code = fromLink ? parseSyncCode(fromLink) : null;
    if (fromLink && code !== this.code) {
      this.linkError = code
        ? await this.#syncer.join(code)
        : "That sync link is incomplete. Copy it again from your other device.";
    }
  }

  stop() {
    this.#syncer.stop();
    document.removeEventListener("visibilitychange", this.#wake);
  }

  #wake = () => {
    if (document.visibilityState === "visible" && this.code) void this.#syncer.sync();
  };

  create = () => this.#syncer.create();
  join = (input: string) => this.#syncer.join(input);
  leave = () => this.#syncer.leave();
  forget = () => this.#syncer.forget();
  now = () => this.#syncer.sync();
}

function read(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function write(text: string | null) {
  try {
    if (text === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, text);
  } catch {
    // Storage blocked: syncing lasts for this visit only.
  }
}
