<script lang="ts">
  import type { RemoteView, Result } from "@fogroll/remote";
  import { widestRow, widestWord } from "@fogroll/theme/names.ts";
  import Portrait from "./Portrait.svelte";

  interface Props {
    view: RemoteView;
    /** Whether the helper can be asked for another loadout now. */
    ready: boolean;
    onReroll: () => void;
  }

  let { view, ready, onReroll }: Props = $props();

  const MODE_LABEL = { classic: "Streak", randomizer: "Randomizer", ironman: "Ironman" } as const;
  const NUMBER: Record<Result, string> = {
    win: "text-win",
    loss: "text-stain-text",
    draw: "text-ink",
    void: "text-ink",
  };
  const number = $derived(String(view.ironman ? view.ironman.beaten : view.current));
  const perkNames = $derived(view.perks.map(({ name }) => name));
</script>

<!--
  The streak, to be read from across the desk, beside the character in their side's light; then
  the loadout by name, to set up in the game. The number and the portrait take whatever height the
  rest leaves them, so the buttons below keep their place at the foot of the screen.
-->
<div
  class={[
    "flex flex-1 flex-col",
    view.character?.role === "killer" ? "light-killer" : "light-survivor",
  ]}
>
  <section
    aria-label="Your streak"
    class="hero relative min-h-27 flex-1"
    style:--digits={number.length}
  >
    <div class="bust absolute right-0 -bottom-5">
      <span class="glow absolute inset-x-[-25%] top-[10%] bottom-[-20%]"></span>
      <!-- Its width depends on the room there is: on most phones it's about this. -->
      <Portrait src={view.character?.portrait ?? null} sizes="15rem" class="relative size-full" />
    </div>
    <div class="relative flex h-full flex-col items-start justify-end font-display">
      <span class="text-lg leading-tight text-quiet">{MODE_LABEL[view.mode]}</span>
      {#key view.last?.id}
        <span
          class={[
            "number origin-left leading-[0.86] font-bold tracking-tight tabular-nums",
            view.last ? ["pop", NUMBER[view.last.result]] : "text-ink",
          ]}
        >
          {number}
        </span>
      {/key}
      <span class="flex items-center gap-3 text-lg leading-tight text-quiet">
        {view.ironman ? `of ${view.ironman.total}` : `Best ${view.best}`}
        {#if view.lives}
          <span
            class="flex gap-1.5"
            role="img"
            aria-label="{view.lives.left} of {view.lives.max} lives"
          >
            {#each { length: view.lives.max }, i (i)}
              <span
                class={[
                  "size-2.5 rotate-45",
                  i < view.lives.left ? "bg-accent" : "border border-quiet/60",
                ]}
              ></span>
            {/each}
          </span>
        {/if}
      </span>
    </div>
  </section>

  <section aria-label="Your loadout" class="@container relative mt-2">
    <h2
      class="font-display fit-3xl leading-none font-bold tracking-tight wrap-break-word break-keep"
      style:--widest={widestWord(view.character?.name ?? "", { whole: true })}
      lang={view.character ? view.lang : undefined}
      translate="no"
    >
      {view.character?.name ?? "No loadout yet"}
    </h2>
    <div class="flex flex-wrap items-center justify-between gap-x-3">
      <div class="min-w-28 flex-1 py-1 font-display text-base leading-tight">
        <p class="text-quiet">Win: {view.rule}</p>
        {#if view.challenge}
          <p class="text-accent"><span class="sr-only">Challenge:</span> {view.challenge}</p>
        {/if}
      </div>
      <button
        type="button"
        class="-mr-2 flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-2 font-display text-base font-medium text-ink transition-[transform,opacity] duration-200 ease-out active:scale-[0.97] disabled:opacity-45"
        disabled={!ready}
        onclick={onReroll}
      >
        <svg
          viewBox="0 0 24 24"
          class="size-4 text-quiet"
          fill="none"
          stroke="currentColor"
          stroke-width="2.2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M20 11a8 8 0 1 0-2.3 6.6M20 5v6h-6" />
        </svg>
        New loadout
      </button>
    </div>
    {#if view.perks.length}
      <ul
        class="names @container grid grid-cols-1 gap-x-3 gap-y-1 [--all:var(--one)] [--beside:3.25rem] [--least:0.8125rem] [--other:3.25rem] not-supports-[width:1cqw]:min-[20rem]:grid-cols-2 @min-[16rem]:grid-cols-[repeat(2,minmax(min-content,1fr))] @min-[16rem]:[--all:var(--two)] @min-[16rem]:[--other:7.25rem]"
        style:--one={widestRow(perkNames, 1)}
        style:--two={widestRow(perkNames, 2)}
        lang={view.lang}
        aria-label="Perks"
      >
        {#each view.perks as perk, i (i)}
          <li
            class="flex min-h-11 items-center gap-2"
            style:--widest={widestWord(perk.name)}
            translate="no"
          >
            <span class="relative grid size-11 shrink-0 place-items-center">
              <span class="perk-tile size-[1.85rem] rotate-45"></span>
              {#if perk.icon}<img src={perk.icon} alt="" class="relative size-11" />{/if}
            </span>
            <span
              class="name hyphens-from-13 min-w-0 font-display leading-[1.1] font-medium @min-[19rem]:hyphens-from-18"
            >
              {perk.name}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
</div>

<style>
  .hero {
    container-type: size;
  }
  /* As tall as the room allows, and never over half its width. */
  .number {
    font-size: clamp(4.5rem, min(66cqh, 100cqw / var(--digits)), 12rem);
  }
  /* As tall as the room too, standing on the name below; as wide as the number leaves it. */
  .bust {
    width: min(100cqh + 1.25rem, 94cqw - 13cqw * var(--digits));
    aspect-ratio: 1;
  }
  /* Very large text leaves room for the number alone. */
  @container (width < 11rem) {
    .bust {
      display: none;
    }
  }
  /* Safari before 16 knows no containers: the number at its smallest, which always fits, and the
     portrait by the hero's own height and width. */
  @supports not (width: 1cqh) {
    .number {
      font-size: 4.5rem;
    }
    .bust {
      width: auto;
      height: calc(100% + 1.25rem);
      max-width: calc(94% - 13% * var(--digits));
    }
  }
</style>
