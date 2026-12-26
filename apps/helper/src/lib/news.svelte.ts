/**
 * What's new since the version the player had before, shown once after an update until they put it
 * away. It's from CHANGELOG.md, which the build carries, so it needs no connection. What an update
 * on offer would bring, the update says itself (UpdateNotice.svelte).
 */
import changelog from "../../CHANGELOG.md?raw";
import { changesBetween } from "./changelog.ts";
import type { Helper } from "./helper.svelte.ts";

export class News {
  readonly #helper: Pick<Helper, "welcomed" | "saveSettings">;
  /** This helper's own version; null until the start has asked. */
  version = $state<string | null>(null);
  /** The last version whose news was put away; null when that was before there was any. */
  seen = $state<string | null>(null);
  readonly changes = $derived(
    this.version === null ? [] : changesBetween(changelog, this.seen, this.version),
  );

  constructor(helper: Pick<Helper, "welcomed" | "saveSettings">) {
    this.#helper = helper;
  }

  /** At the start, with what the settings say. */
  open(version: string, seen: string | null) {
    this.version = version;
    this.seen = seen;
    // Someone new has nothing to catch up on.
    if (seen === null && !this.#helper.welcomed) this.putAway();
  }

  putAway() {
    this.seen = this.version;
    this.#helper.saveSettings();
  }
}
