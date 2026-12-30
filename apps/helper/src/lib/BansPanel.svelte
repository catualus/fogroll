<script lang="ts">
  import { REPEAT_WINDOW } from "@fogroll/engine";
  import type { Helper } from "./helper.svelte.ts";

  let { helper }: { helper: Helper } = $props();

  const roller = $derived(helper.roller);

  /** Ids no longer in the game keep their id. */
  function nameOf(id: string): string {
    const snapshot = helper.data?.index.snapshot;
    return (
      snapshot?.characters[id]?.name ??
      snapshot?.perks[id]?.name ??
      snapshot?.items[id]?.name ??
      snapshot?.addons[id]?.name ??
      snapshot?.offerings[id]?.name ??
      id
    );
  }

  /**
   * Banned and skipped ids by name, banned first. Each one once: something skipped here can be
   * banned on the website.
   */
  const entries = $derived.by(() => {
    const list = (ids: string[], how: "Banned" | "Skipped") =>
      ids.map((id) => ({ id, name: nameOf(id), how })).sort((a, b) => a.name.localeCompare(b.name));
    const banned = new Set(helper.prefs.banned);
    const skipped = [...roller.avoided].filter((id) => !banned.has(id));
    return [...list([...banned], "Banned"), ...list(skipped, "Skipped")];
  });

  const quietButton =
    "rounded-md border border-rule px-2 py-0.5 font-display text-sm text-quiet transition-colors hover:border-quiet hover:text-ink";
</script>

<!-- What's left out of rolls, with the way back, and the one rolling setting the helper owns. -->
<section aria-labelledby="bans-title" class="rounded-lg border border-rule bg-raised/40 px-4 py-3">
  {#if roller.lastDrop}
    <div class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-rule/70 pb-3">
      <p class="text-quiet" role="status">
        <span class="text-ink" lang={helper.language.shown} translate="no">
          {nameOf(roller.lastDrop.id)}
        </span>
        {roller.lastDrop.how === "ban"
          ? "is banned and won’t be rolled again."
          : "is skipped until you close the helper."}
      </p>
      <button type="button" class={quietButton} onclick={() => roller.undoDrop()}>
        Undo<span class="sr-only"> {roller.lastDrop.how === "ban" ? "the ban" : "the skip"}</span>
      </button>
    </div>
  {/if}
  <details>
    <summary class="cursor-pointer font-display text-base text-quiet hover:text-ink">
      <span id="bans-title">Bans and skips</span>
      <span class="text-sm">
        · {entries.length === 0 ? "none" : entries.length}
      </span>
    </summary>
    <p class="mt-2 text-sm text-quiet">
      Click anything in your loadout to re-roll it, skip it for now or ban it. A middle-click bans
      it right away. Bans sync with the website when sync is on. An Adept build still takes all
      three of its character’s perks, banned or not.
    </p>
    {#if entries.length > 0}
      <ul class="mt-2 divide-y divide-rule/70">
        {#each entries as entry (entry.id)}
          <li class="flex items-center justify-between gap-3 py-1">
            <span class="min-w-0 leading-tight wrap-break-word">
              <span lang={helper.language.shown} translate="no">{entry.name}</span>
              <span class="text-sm text-quiet">{entry.how}</span>
            </span>
            <button type="button" class={quietButton} onclick={() => roller.unban(entry.id)}>
              {entry.how === "Banned" ? "Unban" : "Stop skipping"}<span class="sr-only">
                {` ${entry.name}`}
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    <label class="mt-3 flex cursor-pointer items-baseline gap-2.5">
      <input
        type="checkbox"
        class="size-4 shrink-0 translate-y-0.5 accent-[var(--accent)]"
        checked={helper.prefs.noRepeats}
        aria-describedby="no-repeats-hint"
        onchange={(event) => helper.setNoRepeats(event.currentTarget.checked)}
      />
      <span>
        <span class="font-display text-base">No repeats</span>
        <span id="no-repeats-hint" class="block text-sm text-quiet">
          Leave out the characters and perks of your last {REPEAT_WINDOW} loadouts, while there’s enough
          else.
        </span>
      </span>
    </label>
  </details>
</section>
