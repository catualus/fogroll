<script lang="ts">
  import { judge, MAX_HOOKS, type MatchDetails, type Result } from "@fogroll/streak";
  import { untrack } from "svelte";
  import type { HotkeyAction } from "./bridge.ts";
  import type { Helper } from "./helper.svelte.ts";
  import { countKeysLabel, shownKeys, withShift } from "./keys.ts";
  import { ruleLabel } from "./labels.ts";
  import type { Page } from "./Rail.svelte";
  import ScoreboardOffer from "./ScoreboardOffer.svelte";

  let { helper, ongo }: { helper: Helper; ongo: (page: Page) => void } = $props();

  const results = $derived(helper.results);

  const pressable =
    "transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] disabled:opacity-50";
  const big = `flex min-w-[min(9rem,100%)] flex-col items-start rounded-lg px-5 py-2.5 text-left ${pressable}`;
  const count = `rounded-lg py-2.5 font-display text-2xl font-semibold ${pressable}`;
  const quiet = `rounded-md px-3 py-1.5 font-display text-base font-medium text-quiet hover:bg-lifted hover:text-ink ${pressable}`;
  /** How a result button looks, by what the rules would make of it. */
  const LOOK: Record<Result, string> = {
    win: "bg-accent text-on-accent hover:bg-accent-hover",
    loss: "border border-stain/70 bg-stain/15 text-ink hover:bg-stain/30",
    draw: "border border-rule bg-lifted text-ink hover:border-quiet",
    void: "border border-rule text-ink",
  };

  const rules = $derived(helper.streak.rules);
  const side = $derived(helper.side);
  const lives = $derived(rules?.lives ?? 0);
  const preview = (details: MatchDetails): Result => judge(rules, details) ?? "loss";
  const COUNTS = [0, 1, 2, 3, 4];

  const hotkeyFor = (action: HotkeyAction) => helper.hotkeys.find((h) => h.action === action);
  /** The keys bound to an action, as shown on its button; null when it's turned off. */
  const keysFor = (action: HotkeyAction) => shownKeys(hotkeyFor(action));
  const countKeys = $derived(countKeysLabel(helper.hotkeys));

  /** How many messages there had been when this page opened: those were for the other pages. */
  const earlier = untrack(() => helper.announced);
</script>

{#snippet hotkey(keys: string | null)}
  {#if keys}
    <kbd class="font-display text-sm font-medium tracking-wide opacity-75">{keys}</kbd>
  {/if}
{/snippet}

<section aria-labelledby="result-title" class="rounded-xl border border-rule bg-raised/60 p-5">
  <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
    <h2 id="result-title" class="font-display text-2xl font-semibold">After the match</h2>
    <p class="font-display text-base text-quiet">To win: {ruleLabel(rules, side)}</p>
  </div>

  {#if helper.hooksNeeded}
    {const need = $derived(helper.hooksNeeded)}
    <div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
      <span id="hooks-l" class="text-sm text-quiet">Hooks this match</span>
      <div class="flex items-center gap-1.5" role="group" aria-labelledby="hooks-l">
        <button
          type="button"
          class={`size-10 rounded-md border border-rule font-display text-2xl leading-none hover:border-quiet hover:bg-lifted ${pressable}`}
          disabled={results.hooks === 0}
          onclick={() => results.countHook(-1)}
        >
          <span aria-hidden="true">−</span><span class="sr-only">Take a hook off</span>
        </button>
        <span
          class={[
            "min-w-20 text-center font-display text-3xl font-bold tabular-nums",
            results.hooks >= need ? "text-win" : "text-ink",
          ]}
        >
          {results.hooks}<span class="text-xl font-medium text-quiet">{` of ${need}`}</span>
        </span>
        <button
          type="button"
          class={`size-10 rounded-md border border-rule font-display text-2xl leading-none hover:border-quiet hover:bg-lifted ${pressable}`}
          disabled={results.hooks >= MAX_HOOKS}
          onclick={() => results.countHook(1)}
        >
          <span aria-hidden="true">+</span><span class="sr-only">Count a hook</span>
        </button>
      </div>
      {#if keysFor("hook") || keysFor("hook-minus")}
        {const add = $derived(hotkeyFor("hook"))}
        {const off = $derived(hotkeyFor("hook-minus"))}
        <span class="text-sm text-quiet">
          In game:
          {#if shownKeys(add)}
            <span class="font-display">{shownKeys(add)}</span> to count one{off?.keys ? "," : "."}
          {/if}
          {#if add && off && withShift(off.keys, add.keys)}
            with Shift to take one off.
          {:else if shownKeys(off)}
            <span class="font-display">{shownKeys(off)}</span> to take one off.
          {/if}
        </span>
      {/if}
    </div>
  {/if}

  <ScoreboardOffer {helper} {ongo} />

  {#if helper.ask === "kills" || helper.ask === "escapes"}
    {const killer = $derived(helper.ask === "kills")}
    <div
      class="mt-3 grid grid-cols-[repeat(auto-fit,minmax(2.5rem,1fr))] gap-2"
      role="group"
      aria-label={killer ? "Kills" : "Survivors who escaped"}
    >
      {#each COUNTS as n (n)}
        <button
          type="button"
          class={[
            count,
            LOOK[
              preview(
                killer
                  ? { side: "killer", kills: n, hooks: results.hooks }
                  : { side: "survivor", escapes: n },
              )
            ],
          ]}
          onclick={() => results.enter({ count: n })}
        >
          {n}{#if killer}K{:else}<span class="sr-only">{" escaped"}</span>{/if}
        </button>
      {/each}
    </div>
    <p class="mt-2 text-sm text-quiet">
      {killer ? "How many you killed." : "How many survivors escaped, you included."}
      {#if countKeys}In game: <span class="font-display">{countKeys}</span>.{/if}
    </p>
  {:else}
    <div class="mt-3 flex flex-wrap gap-2.5">
      <button
        type="button"
        class={[big, LOOK.win]}
        onclick={() => results.enter({ outcome: "win" })}
      >
        <span class="font-display text-2xl leading-none font-bold">
          {helper.ask === "call" ? "Win" : "I escaped"}
        </span>
        {@render hotkey(keysFor("win"))}
      </button>
      <button
        type="button"
        class={[big, LOOK.loss]}
        onclick={() => results.enter({ outcome: "loss" })}
      >
        <span class="font-display text-2xl leading-none font-bold">
          {helper.ask === "call" ? "Loss" : "I died"}
        </span>
        {@render hotkey(keysFor("loss"))}
      </button>
    </div>
    {#if helper.ask === "either"}
      <div class="mt-3 flex flex-wrap items-center gap-2" role="group" aria-labelledby="team-l">
        <span id="team-l" class="mr-1 text-sm text-quiet">Or, if you died, how many escaped:</span>
        {#each COUNTS as n (n)}
          <button
            type="button"
            class={[
              "min-w-11 rounded-md border border-rule py-1 font-display text-lg hover:border-quiet hover:bg-lifted",
              pressable,
            ]}
            onclick={() => results.enter({ count: n })}
          >
            {n}
          </button>
        {/each}
      </div>
    {/if}
  {/if}

  <div class="mt-4 flex flex-wrap items-center gap-1 border-t border-rule/70 pt-3">
    {#if helper.hatchMatters}
      <button type="button" class={quiet} onclick={() => results.toggleHatch()}>
        Hatch on last result
      </button>
    {/if}
    {#if helper.gatesMatter}
      <button type="button" class={quiet} onclick={() => results.toggleGates()}>
        Gates opened on last result
      </button>
    {/if}
    <!-- Records this match as one that doesn't count; it doesn't change the last result. -->
    <button
      type="button"
      class={quiet}
      title="A disconnect or crash: counts as neither a win nor a loss"
      onclick={() => results.voidMatch()}
    >
      Void this match<span class="sr-only">: it counts as neither a win nor a loss</span>
    </button>
    <button type="button" class={quiet} onclick={() => results.undo()}>Undo</button>
    <button
      type="button"
      class={[quiet, "ml-auto hover:text-stain-text"]}
      disabled={helper.summary.current === 0 && helper.summary.livesLeft === lives}
      onclick={() => results.endStreak()}
    >
      End streak
    </button>
  </div>
  <!-- The same text is read out by the live region in Main.svelte. -->
  <p class="mt-1 min-h-5 text-sm text-quiet" aria-hidden="true">
    {helper.announced === earlier ? "" : helper.announcement}
  </p>
</section>
