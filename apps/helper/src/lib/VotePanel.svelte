<script lang="ts">
  import Countdown from "@fogroll/overlay/Countdown.svelte";
  import { shortCount, standings } from "@fogroll/overlay/view.ts";
  import { tick } from "svelte";
  import { iconUrl } from "./data.ts";
  import type { Helper } from "./helper.svelte.ts";
  import { formatKeys } from "./keys.ts";

  let { helper }: { helper: Helper } = $props();

  const vote = $derived(helper.vote);
  /** The vote while votes come in; what came of it is in words. */
  const running = $derived(vote.on ? vote.now : null);
  const perks = $derived(helper.shown?.perks ?? []);
  const icons = $derived(helper.data?.icons);
  const keys = $derived(helper.hotkeys.find((hotkey) => hotkey.action === "vote")?.keys);

  /** Starts a vote and ends it: the same button, so the keyboard stays on it. */
  let main = $state<HTMLButtonElement>();
  let off = $state<HTMLButtonElement>();

  // The button to call a vote off goes with it, also when it ends by itself.
  $effect.pre(() => {
    if (!vote.on && off && document.activeElement === off) void tick().then(() => main?.focus());
  });

  const button =
    "rounded-md border border-rule px-3 py-1.5 font-display text-base font-medium text-ink transition-[background-color,border-color,transform] duration-150 ease-out hover:border-quiet hover:bg-lifted active:scale-[0.97] aria-disabled:opacity-50";
</script>

<!--
  Chat votes, for whoever is signed in to Twitch: starts one, shows how it stands, and says what came
  of it. As high with a vote on as without, so the result buttons below it stay where they are.
-->
<section aria-labelledby="vote-title" class="rounded-xl border border-rule bg-raised/60 px-5 py-4">
  <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
    <div class="flex flex-wrap items-baseline gap-x-3 font-display">
      <h2 id="vote-title" class="text-2xl font-semibold">Chat vote</h2>
      {#if running?.state === "open"}
        <span class="text-2xl font-semibold text-accent"><Countdown ends={running.ends} /></span>
      {:else if running}
        <span class="text-lg text-quiet">Last votes…</span>
      {/if}
      {#if vote.lost}
        <span class="text-lg text-stain-text">Reconnecting…</span>
      {/if}
    </div>
    <div class="flex flex-wrap gap-2">
      {#if vote.on}
        <button bind:this={off} type="button" class={button} onclick={() => vote.callOff()}>
          Call it off
        </button>
      {/if}
      <!-- Not yet while the chat is still being connected: a second click would call it off. -->
      <button
        bind:this={main}
        type="button"
        class={button}
        aria-disabled={vote.starting}
        onclick={() => vote.starting || vote.press()}
      >
        {vote.on ? "End it now" : "Let chat vote"}
      </button>
    </div>
  </div>

  <div class="mt-2 min-h-10">
    {#if running}
      <ol
        class="grid min-h-10 grid-cols-[repeat(auto-fit,minmax(4.75rem,1fr))] items-center gap-x-3 gap-y-2 font-display"
      >
        {#each standings(running) as { votes, share, leads }, i (i)}
          {const perk = $derived(perks[i])}
          <li class="flex items-center gap-2">
            {#if perk}
              <span class="relative grid size-9 shrink-0 place-items-center" aria-hidden="true">
                <span class="perk-tile size-[1.45rem] rotate-45"></span>
                {#if iconUrl(icons?.perks[perk.id])}
                  <img src={iconUrl(icons?.perks[perk.id])} alt="" class="relative size-9" />
                {/if}
              </span>
            {:else}
              <span class="w-8 shrink-0 text-base leading-none" aria-hidden="true">Keep all</span>
            {/if}
            <span class="min-w-0 flex-1">
              <span class="flex items-baseline justify-between gap-1">
                <span
                  class={["text-xl leading-none font-bold", leads ? "text-accent" : "text-ink"]}
                >
                  {i + 1}
                </span>
                <span class="sr-only" lang={perk ? helper.language.shown : undefined}>
                  {vote.options[i]}
                </span>
                <span class={["leading-none tabular-nums", leads ? "text-ink" : "text-quiet"]}>
                  {shortCount(votes)}<span class="sr-only">{votes === 1 ? " vote" : " votes"}</span>
                </span>
              </span>
              <span
                class="mt-1 block h-1 overflow-hidden rounded-full bg-lifted"
                aria-hidden="true"
              >
                <!-- It jumps, on the card too: gliding, it would hardly ever stand still in a busy
                     chat, and be drawn at every frame while someone plays. -->
                <span
                  class={[
                    "block h-full origin-left rounded-full",
                    leads ? "bg-accent" : "bg-quiet",
                  ]}
                  style:transform="scaleX({share})"
                ></span>
              </span>
            </span>
          </li>
        {/each}
      </ol>
    {:else if vote.said}
      <p class="max-w-prose text-sm">{vote.said}</p>
    {:else}
      <p class="max-w-prose text-sm text-quiet">
        Viewers type a perk's number in your chat, and the one with the most votes is rolled again.
        {#if keys}In game: <span class="font-display leading-none">{formatKeys(keys)}</span>.{/if}
      </p>
    {/if}
  </div>
</section>
