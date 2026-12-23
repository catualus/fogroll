<script lang="ts">
  import type { Helper } from "./helper.svelte.ts";

  let { helper }: { helper: Helper } = $props();

  const summary = $derived(helper.summary);
  const lives = $derived(helper.streak.rules?.lives ?? 0);
  /** A streak past the old best: drawn in gold, as a reached goal is in the game. */
  const record = $derived(
    !helper.ironman && summary.current > 0 && summary.current >= summary.best,
  );
  const bar = $derived.by(() => {
    if (helper.ironman) {
      const { beaten, total } = helper.ironman;
      return { value: beaten, max: total, label: "Killers won with" };
    }
    return {
      value: Math.min(summary.current, summary.best),
      max: Math.max(summary.best, 1),
      label: "Toward your best",
    };
  });
</script>

<section
  aria-labelledby="tally-title"
  class={[
    "flex flex-col rounded-xl border p-5",
    record ? "border-gold/60 bg-gold/[0.06]" : "border-rule bg-raised/60",
  ]}
>
  <h2 id="tally-title" class="font-display text-lg font-medium text-quiet">
    {helper.ironman ? "Ironman" : "Current streak"}
  </h2>
  <p
    class={[
      "font-display text-[6.5rem] leading-[0.82] font-bold tracking-tight tabular-nums",
      record ? "text-gold" : "text-ink",
    ]}
  >
    {helper.ironman ? helper.ironman.beaten : summary.current}{#if helper.ironman}<span
        class="ml-1 text-4xl font-semibold text-quiet"
      >
        / {helper.ironman.total}
      </span>{/if}
  </p>
  {#if record}
    <p class="mt-1 font-display text-lg font-semibold text-gold">Your best yet</p>
  {:else if helper.ironman?.complete}
    <p class="mt-1 font-display text-lg font-semibold text-gold">Every killer won with</p>
  {:else}
    <p class="mt-1 font-display text-lg text-quiet">
      {helper.ironman ? "killers won with" : `Best ${summary.best}`}
    </p>
  {/if}

  <div
    class="mt-3 mb-4 h-1.5 shrink-0 overflow-hidden rounded-full bg-lifted"
    role="progressbar"
    aria-label={bar.label}
    aria-valuemin={0}
    aria-valuemax={bar.max}
    aria-valuenow={bar.value}
  >
    <div
      class={[
        "h-full origin-left rounded-full transition-transform duration-200 ease-out",
        record || helper.ironman?.complete ? "bg-gold" : "bg-accent",
      ]}
      style:transform="scaleX({bar.value / bar.max})"
    ></div>
  </div>

  {#if lives > 0}
    <p class="mb-4 flex items-center gap-2 font-display text-base text-quiet">
      Lives
      <span class="flex gap-1.5" aria-hidden="true">
        {#each { length: lives }, i (i)}
          <span
            class={[
              "size-2.5 rotate-45",
              i < summary.livesLeft ? "bg-accent" : "border border-quiet/60",
            ]}
          ></span>
        {/each}
      </span>
      <span class="sr-only">{summary.livesLeft} of {lives} left</span>
    </p>
  {/if}

  <dl
    class="mt-auto grid grid-cols-[repeat(auto-fit,minmax(3.5rem,1fr))] gap-2 border-t border-rule/70 pt-3 font-display"
  >
    <div>
      <dt class="text-sm text-quiet">Wins</dt>
      <dd class="text-2xl font-semibold text-win tabular-nums">{summary.wins}</dd>
    </div>
    <div>
      <dt class="text-sm text-quiet">Losses</dt>
      <dd class="text-2xl font-semibold text-stain-text tabular-nums">{summary.losses}</dd>
    </div>
    {#if summary.draws > 0}
      <div>
        <dt class="text-sm text-quiet">Draws</dt>
        <dd class="text-2xl font-semibold tabular-nums">{summary.draws}</dd>
      </div>
    {/if}
  </dl>
</section>
