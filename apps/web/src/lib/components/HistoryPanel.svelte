<script lang="ts">
  import { challengeLabel, decodeLoadout } from "@fogroll/engine";
  import type { Snapshot } from "@fogroll/schema";
  import { iconUrl, type Icons } from "../data.ts";
  import { ago, HISTORY_LIMIT, type HistoryEntry } from "../history.ts";
  import ConfirmButton from "./ConfirmButton.svelte";
  import Portrait from "./Portrait.svelte";

  interface Props {
    snapshot: Snapshot;
    icons: Icons;
    /** Newest first. */
    entries: readonly HistoryEntry[];
    /** The link code of the loadout on screen now. */
    current: string | null;
    /** Bring this loadout back. */
    onRestore: (code: string) => void;
    onClear: () => void;
  }

  let { snapshot, icons, entries, current, onRestore, onClear }: Props = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let closeButton: HTMLButtonElement | undefined = $state();
  /** "How long ago" is worked out when the panel opens. */
  let now = $state(Date.now());

  export function open() {
    now = Date.now();
    dialog?.showModal();
  }

  /** The entries the current game data can still show: a character that's gone is left out. */
  const rows = $derived(
    entries.flatMap((entry) => {
      const locks = decodeLoadout(entry.code);
      const character = locks?.characterId ? snapshot.characters[locks.characterId] : undefined;
      if (!locks || !character) return [];
      const perks = (locks.perkIds ?? []).flatMap((id) => {
        const perk = id ? snapshot.perks[id] : undefined;
        return perk ? [perk] : [];
      });
      // A count says nothing the perks shown don't.
      const challenge =
        locks.challenge && locks.challenge.kind !== "fewer"
          ? challengeLabel(locks.challenge)
          : null;
      return [{ entry, character, perks, challenge }];
    }),
  );
</script>

<!-- A click on the dimmed backdrop (the dialog itself, outside its content) closes it. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={dialog}
  onclick={(event) => {
    if (event.target === dialog) dialog?.close();
  }}
  class="panel m-0 ml-auto h-dvh max-h-dvh w-[min(32rem,100vw)] max-w-none border-l border-rule bg-paper p-0 text-ink"
  aria-labelledby="history-title"
>
  <div class="flex h-full flex-col">
    <div class="flex items-start justify-between gap-4 px-6 pt-5 pb-3">
      <div>
        <h2 id="history-title" class="font-display text-3xl font-semibold">History</h2>
        <p class="text-sm text-quiet">
          Your last {HISTORY_LIMIT} loadouts, kept on this device. Pick one to bring it back.
        </p>
      </div>
      <button
        type="button"
        class="shrink-0 rounded-md border border-rule px-4 py-1 font-display text-lg text-ink transition-[border-color,transform] duration-150 ease-out hover:border-quiet active:scale-[0.97]"
        bind:this={closeButton}
        onclick={() => dialog?.close()}
      >
        Close
      </button>
    </div>

    <div class="flex-1 overflow-y-auto overscroll-contain px-6 pt-2 pb-6">
      {#if rows.length === 0}
        <p class="py-8 text-quiet italic">Nothing yet. Every loadout you roll shows up here.</p>
      {:else}
        <ol class="space-y-2">
          {#each rows as { entry, character, perks, challenge } (entry.code)}
            {const isCurrent = $derived(entry.code === current)}
            {#snippet body()}
              <Portrait
                src={iconUrl(icons.characters[character.id])}
                class={[
                  "size-14 shrink-0 overflow-hidden rounded-md border border-rule",
                  character.role === "killer" ? "light-killer" : "light-survivor",
                ]}
                fade={false}
                loading="lazy"
              />
              <span class="min-w-0 flex-1">
                <span class="flex items-baseline justify-between gap-3">
                  <span
                    class="truncate font-display text-xl leading-tight font-semibold text-ink"
                    translate="no"
                  >
                    {character.name}
                  </span>
                  <span class="shrink-0 text-sm text-quiet">
                    {isCurrent ? "On screen" : ago(entry.at, now)}
                  </span>
                </span>
                <span class="mt-1 flex items-center gap-1" aria-hidden="true">
                  {#if perks.length === 0}
                    <span class="grid h-8 items-center text-sm text-quiet italic">No perks</span>
                  {/if}
                  {#each perks as perk (perk.id)}
                    <span class="relative grid size-8 place-items-center">
                      <span class="tile-frame size-[1.4rem] rotate-45" data-rarity="veryrare"
                      ></span>
                      <img
                        src={iconUrl(icons.perks[perk.id])}
                        alt=""
                        width="128"
                        height="128"
                        loading="lazy"
                        class="relative size-8"
                      />
                    </span>
                  {/each}
                  {#if challenge}
                    <span class="ml-1 truncate text-sm text-quiet">{challenge}</span>
                  {/if}
                </span>
                <span class="sr-only">
                  {character.role === "killer" ? "Killer" : "Survivor"}, with {perks.length > 0
                    ? perks.map((p) => p.name).join(", ")
                    : "no perks"}.{challenge ? ` ${challenge}.` : ""}
                </span>
              </span>
            {/snippet}
            <li>
              {#if isCurrent}
                <div
                  class="flex items-center gap-3 rounded-lg border border-accent bg-raised p-2.5"
                  aria-current="true"
                >
                  {@render body()}
                </div>
              {:else}
                <button
                  type="button"
                  class="flex w-full items-center gap-3 rounded-lg border border-rule bg-raised p-2.5 text-left transition-[border-color,background-color,transform] duration-150 ease-out hover:border-quiet hover:bg-lifted active:scale-[0.99]"
                  onclick={() => {
                    dialog?.close();
                    onRestore(entry.code);
                  }}
                >
                  {@render body()}
                </button>
              {/if}
            </li>
          {/each}
        </ol>
        <ConfirmButton
          label="Clear history"
          ask="Clear all {entries.length}?"
          class="mt-5 rounded px-1.5 py-1.5 font-display text-base text-quiet underline decoration-rule underline-offset-2 transition-colors hover:text-ink"
          onconfirm={() => {
            onClear();
            // This button goes with the list; keep focus inside the panel.
            closeButton?.focus();
          }}
        />
      {/if}
    </div>
  </div>
</dialog>
