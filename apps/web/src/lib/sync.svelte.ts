/**
 * Sync for the website: owned characters, perk pool and filters, and the roll history, kept in
 * step with the helper and other browsers through one sync code (packages/remote/src/sync.ts).
 * The website carries the helper's streak along without using it, so it never has a conflict to
 * ask about: changes to settings and histories are combined, and a setting changed on both sides
 * keeps this browser's.
 */
import {
  isDefaultPrefs,
  mergePrefs,
  parsePrefs,
  readsPrefs,
  serializePrefs,
} from "@fogroll/engine";
import {
  parseSyncCode,
  parseSyncSaved,
  Syncer,
  syncLink,
  type Conflict,
  type SectionName,
  type SlotStore,
  type SyncSide,
  type SyncStatus,
} from "@fogroll/remote";
import { mergeHistories, parseHistory, readsHistory, serializeHistory } from "./history.ts";
import type { RollHistory } from "./history.svelte.ts";
import type { Settings } from "./settings.svelte.ts";

export const SYNC_KEY = "fogroll:sync";

export class SiteSync {
  code = $state<string | null>(null);
  status = $state.raw<SyncStatus>({ state: "off" });
  conflicts = $state.raw<Conflict[]>([]);
  /** Sections a newer version of the site or helper saved, not synced until this page updates. */
  outdated = $state.raw<readonly SectionName[]>([]);
  /**
   * The code of a sync link this page was opened with, waiting on the person: joining replaces
   * their settings, and anyone can send a link.
   */
  offered = $state<string | null>(null);
  /** Why a sync link couldn't be used, if it couldn't. */
  linkError = $state<string | null>(null);
  readonly #syncer: Syncer;
  /** What the browser wouldn't save, with its storage blocked: syncing lasts for this visit then. */
  #unsaved: string | null = null;

  /** `open` is for tests: where the synced copies are, instead of the relay. */
  constructor(settings: Settings, history: RollHistory, open?: () => SlotStore) {
    const prefs: SyncSide = {
      name: "settings",
      read: () => serializePrefs(settings.prefs),
      empty: (text) => isDefaultPrefs(parsePrefs(text)),
      knows: readsPrefs,
      apply: (text) => settings.applyPrefs(parsePrefs(text)),
      // Joining takes the synced roster; afterwards the changes of both count, and the browser in
      // front of you wins where they changed the same.
      merge: (local, remote, first, past) => {
        if (first) return remote.data;
        if (past === null) return local;
        return serializePrefs(
          mergePrefs(parsePrefs(past), parsePrefs(local), parsePrefs(remote.data)),
        );
      },
      remembers: true,
      stored: () => settings.stored,
    };
    const rolls: SyncSide = {
      name: "rolls",
      read: () => serializeHistory(history.entries),
      empty: (text) => parseHistory(text).length === 0,
      knows: readsHistory,
      apply: (text) => history.replace(parseHistory(text)),
      merge: (local, remote, _first, past) =>
        serializeHistory(
          mergeHistories(parseHistory(local), parseHistory(remote.data), parseHistory(past)),
        ),
      remembers: true,
      stored: () => history.stored,
    };
    this.#syncer = new Syncer({
      // Also made while the pages are built, where there's no address yet and nothing syncs.
      relay: `${globalThis.location?.origin ?? ""}/relay`,
      sides: [prefs, rolls],
      load: async () => this.#read(),
      save: (text) => this.#write(text),
      stillSaved: (code) => code === this.#savedCode(),
      changed: () => {
        this.code = this.#syncer.code;
        this.status = this.#syncer.status;
        this.conflicts = this.#syncer.conflicts;
        this.outdated = this.#syncer.outdated;
      },
      awake: () => document.visibilityState === "visible",
      ...(open && { open }),
    });
    settings.onSaved = () => this.#syncer.soon();
    history.onSaved = () => this.#syncer.soon();
  }

  /** The link that opens the website asking to join this code. */
  get link(): string | null {
    return this.code ? syncLink(location.origin, this.code) : null;
  }

  /**
   * Reads the code in the page's link (#sync=…), if it has one, to ask about it. The code is taken
   * out of the address bar straight away, so it isn't shared on.
   */
  readLink() {
    if (!location.hash.startsWith("#sync=")) return;
    const code = parseSyncCode(location.hash);
    window.history.replaceState(window.history.state, "", location.pathname + location.search);
    this.linkError = code
      ? null
      : "That sync link is incomplete. Copy it again from your other device.";
    this.offered = code === this.#savedCode() ? null : code;
  }

  /** Joins the link's code; returns what's wrong, if it can't. */
  async acceptLink(): Promise<string | null> {
    if (!this.offered) return null;
    const error = await this.#syncer.join(this.offered);
    if (!error) this.offered = null;
    return error;
  }

  refuseLink() {
    this.offered = null;
  }

  /** Starts syncing with the saved code, if there is one: known at once, while its keys are made. */
  start() {
    this.code = this.#savedCode();
    return this.#syncer.start();
  }
  stop = () => this.#syncer.stop();
  /** Takes up a code, or its end, saved by another tab. */
  reload = () => this.#syncer.reload();
  create = () => this.#syncer.create();
  join = (input: string) => this.#syncer.join(input);
  leave = () => this.#syncer.leave();
  forget = () => this.#syncer.forget();
  now = () => this.#syncer.sync();

  #savedCode(): string | null {
    return parseSyncSaved(this.#read())?.code ?? null;
  }

  #read(): string | null {
    if (this.#unsaved !== null) return this.#unsaved;
    try {
      return localStorage.getItem(SYNC_KEY);
    } catch {
      return null;
    }
  }

  #write(text: string | null) {
    this.#unsaved = null;
    try {
      if (text === null) localStorage.removeItem(SYNC_KEY);
      else localStorage.setItem(SYNC_KEY, text);
    } catch {
      this.#unsaved = text;
    }
  }
}
