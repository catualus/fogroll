<script lang="ts">
  import { wholeWidth } from "@fogroll/theme/names.ts";
  import Countdown from "./Countdown.svelte";
  import { shortCount, standings, type CardView } from "./view.ts";

  /**
   * `alone`: drawn as an OBS source of its own, whose size leaves no room for who's playing while
   * chat votes. `animate` is off for the preview in the helper's window.
   */
  let {
    view,
    alone = false,
    animate = true,
  }: { view: CardView; alone?: boolean; animate?: boolean } = $props();

  const vote = $derived(view.vote);
  const standing = $derived(vote ? standings(vote) : []);
  /** The number after the perks' own is for keeping them all. */
  const keep = $derived(view.perks.length);
  /** The perk that took the place of the one voted out. */
  const comes = $derived(vote?.out ? view.perks[vote.won ?? -1] : undefined);
</script>

<!-- What viewers type for an option, how many did, and how that compares with the most. -->
{#snippet number(option: number)}
  <span
    class={["text-lg leading-none font-bold", standing[option]?.leads ? "text-accent" : "text-ink"]}
  >
    {option + 1}
  </span>
{/snippet}
{#snippet votes(option: number)}
  <span
    class={[
      "text-[0.8125rem] leading-none tabular-nums",
      standing[option]?.leads ? "text-ink" : "text-quiet",
    ]}
  >
    {shortCount(standing[option]?.votes ?? 0)}
  </span>
{/snippet}
{#snippet bar(option: number)}
  <span class="block h-[3px] overflow-hidden rounded-full bg-rule">
    <span
      class={["block h-full rounded-full", standing[option]?.leads ? "bg-accent" : "bg-quiet"]}
      style:width="{100 * (standing[option]?.share ?? 0)}%"
    ></span>
  </span>
{/snippet}

<!-- A perk that goes or comes, with a long name set smaller, as the character's is below. -->
{#snippet named(what: string, name: string)}
  <span
    class="text-[length:clamp(0.7rem,10.2rem/(var(--whole)+2),0.875rem)] leading-none"
    style:--whole={wholeWidth(name)}
  >
    <span class={what === "In" ? "text-accent" : "text-quiet"}>{what}:</span>
    <span lang={view.lang}>{name}</span>
  </span>
{/snippet}

<!-- The question, and what came of it. -->
{#snippet asked()}
  <span class="fogroll-vote block truncate font-display text-sm leading-tight text-ink">
    {#if vote?.state === "open"}
      Chat, which perk goes?
      <span class="font-semibold text-accent"><Countdown ends={vote.ends} /></span>
    {:else if vote?.state === "closing"}
      Counting the last votes…
    {:else if vote?.out}
      {@render named("Out", vote.out)}
    {:else if vote?.won === keep}
      Chat keeps them all
    {:else if vote?.won === null}
      {vote.lost ? "Lost the connection to chat" : "Nobody voted"}
    {:else}
      No other perk to roll
    {/if}
  </span>
{/snippet}

<!--
  The loadout: who you're playing and the win rule, then the four perks. A long name is set smaller
  to stay whole on its line, which is as high for every name: the card keeps its size.

  While chat votes, the question takes the rule's place, and each perk has its number and votes
  under it. All of that together is just as high as the card may be, so the numbers of px count.
-->
<div
  class={[
    "fogroll-loadout flex min-w-0 flex-col justify-between",
    vote ? (alone ? "gap-0.5" : "gap-1.5") : "gap-2",
  ]}
>
  {#if view.character}
    {#if vote && alone}
      {@render asked()}
    {:else}
      <div class="flex min-w-0 items-center gap-2.5">
        <span
          class={[
            "relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-full border bg-raised",
            view.character.role === "killer" ? "border-stain/70" : "border-accent/70",
          ]}
        >
          {#if view.character.portrait}
            <img src={view.character.portrait} alt="" class="size-full object-cover" />
          {/if}
        </span>
        <span class="min-w-0">
          <span
            class="block truncate font-display text-[length:clamp(0.7rem,10.6rem/var(--whole),1.3rem)] leading-[1.625rem] font-semibold text-ink"
            style:--whole={wholeWidth(view.character.name)}
            lang={view.lang}
          >
            {view.character.name}
          </span>
          {#if vote}
            {@render asked()}
          {:else}
            <span class="block truncate font-display text-sm leading-tight text-quiet">
              Win: {view.rule}
            </span>
            <!-- Without it, a notice has room for its two lines. -->
            {#if view.challenge && !view.notice}
              <span class="block truncate font-display text-xs leading-tight text-accent">
                {view.challenge}
              </span>
            {/if}
          {/if}
        </span>
      </div>
    {/if}
    <div class="flex gap-1.5">
      {#each view.perks as perk, i (i)}
        <span>
          <span
            class={[
              "relative grid size-11 place-items-center",
              animate && comes && vote?.won === i && "pop",
            ]}
          >
            <span class="perk-tile size-[1.85rem] rotate-45"></span>
            {#if perk.icon}
              <img src={perk.icon} alt="" class="relative size-11" />
            {/if}
          </span>
          {#if vote}
            <span class="fogroll-vote block px-px font-display">
              <span class="mb-[3px] flex items-baseline justify-between">
                {@render number(i)}
                {@render votes(i)}
              </span>
              {@render bar(i)}
            </span>
          {/if}
        </span>
      {/each}
    </div>
    {#if vote && !view.notice}
      {#if comes}
        <span class="fogroll-vote block truncate font-display text-sm leading-4.5 text-ink">
          {@render named("In", comes.name)}
        </span>
      {:else}
        <!-- As wide as four perks. -->
        <span class="fogroll-vote flex h-4.5 w-[12.125rem] items-center gap-2 px-px font-display">
          {@render number(keep)}
          <span class="text-sm leading-none text-ink">Keep them all</span>
          <span class="flex-1">{@render bar(keep)}</span>
          {@render votes(keep)}
        </span>
      {/if}
    {/if}
  {:else}
    <span class="text-sm text-quiet italic">No loadout yet</span>
  {/if}
</div>
