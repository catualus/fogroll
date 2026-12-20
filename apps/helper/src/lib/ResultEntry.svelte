<script lang="ts">
  import { judge, type MatchDetails, type Result } from "@fogroll/streak";
  import { ruleLabel, type Helper } from "./helper.svelte.ts";

  let { helper }: { helper: Helper } = $props();

  const pressable =
    "transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] disabled:opacity-50";
  const big = `min-w-24 rounded-md px-4 py-2 font-display text-xl font-semibold ${pressable}`;
  const count = `rounded-md py-2 font-display text-xl font-semibold ${pressable}`;
  const quietButton = `rounded-md border border-rule px-3 py-1.5 font-display text-lg text-ink hover:border-quiet hover:bg-lifted ${pressable}`;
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
  /** Whether the hatch can change a result under these rules. */
  const hatchMatters = $derived(
    !!rules &&
      ((side === "killer" && rules.killer.hatch === "kill") ||
        (side === "survivor" && rules.survivor.need !== "team" && !rules.survivor.hatchCounts)),
  );
  const COUNTS = [0, 1, 2, 3, 4];
</script>

<section aria-labelledby="streak-title">
  <h2 id="streak-title" class="sr-only">Streak</h2>
  <div class="flex flex-wrap items-end gap-x-8 gap-y-3">
    <div>
      {#if helper.ironman}
        <p class="font-display text-lg text-quiet">Killers won with</p>
        <p class="font-display text-8xl leading-[0.85] font-bold tabular-nums">
          {helper.ironman.beaten}<span class="text-4xl text-quiet"> of {helper.ironman.total}</span>
        </p>
      {:else}
        <p class="font-display text-lg text-quiet">Current streak</p>
        <p class="font-display text-8xl leading-[0.85] font-bold tabular-nums">
          {helper.summary.current}
        </p>
      {/if}
    </div>
    <dl class="grid grid-cols-[auto_auto] gap-x-3 pb-1 font-display text-lg">
      <dt class="text-quiet">Best</dt>
      <dd class="tabular-nums">{helper.summary.best}</dd>
      <dt class="text-quiet">Wins</dt>
      <dd class="tabular-nums">{helper.summary.wins}</dd>
      <dt class="text-quiet">Losses</dt>
      <dd class="tabular-nums">{helper.summary.losses}</dd>
      {#if helper.summary.draws > 0}
        <dt class="text-quiet">Draws</dt>
        <dd class="tabular-nums">{helper.summary.draws}</dd>
      {/if}
      {#if lives > 0}
        <dt class="text-quiet">Lives</dt>
        <dd class="tabular-nums">{helper.summary.livesLeft} of {lives}</dd>
      {/if}
    </dl>
  </div>
  {#if helper.ironman}
    <div
      class="mt-3 h-1.5 overflow-hidden rounded-full bg-lifted"
      role="progressbar"
      aria-label="Ironman progress"
      aria-valuemin={0}
      aria-valuemax={helper.ironman.total}
      aria-valuenow={helper.ironman.beaten}
    >
      <div
        class="h-full bg-accent transition-[width] duration-300 ease-out"
        style:width="{helper.ironman.total
          ? (helper.ironman.beaten / helper.ironman.total) * 100
          : 0}%"
      ></div>
    </div>
    {#if helper.ironman.complete}
      <p class="mt-2 font-display text-lg text-win">Ironman complete: you won with every killer.</p>
    {/if}
  {/if}

  <div class="mt-5 rounded-lg border border-rule bg-raised p-4">
    <p class="font-display text-lg">
      After a match
      <span class="text-quiet">· to win: {ruleLabel(rules, side)}</span>
    </p>

    {#if helper.ask === "kills"}
      <div class="mt-2 grid grid-cols-5 gap-2" role="group" aria-label="Kills">
        {#each COUNTS as n (n)}
          <button
            type="button"
            class={[count, LOOK[preview({ side: "killer", kills: n })]]}
            onclick={() => helper.enter({ count: n })}
          >
            {n}K
          </button>
        {/each}
      </div>
    {:else if helper.ask === "escapes"}
      <div class="mt-2 grid grid-cols-5 gap-2" role="group" aria-label="Survivors who escaped">
        {#each COUNTS as n (n)}
          <button
            type="button"
            class={[count, LOOK[preview({ side: "survivor", escapes: n })]]}
            onclick={() => helper.enter({ count: n })}
          >
            {n}<span class="sr-only"> escaped</span>
          </button>
        {/each}
      </div>
      <p class="mt-1 text-sm text-quiet">How many survivors escaped, you included.</p>
    {:else}
      <div class="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          class={[big, LOOK.win]}
          onclick={() => helper.enter({ outcome: "win" })}
        >
          {helper.ask === "call" ? "Win" : "I escaped"}
        </button>
        <button
          type="button"
          class={[big, LOOK.loss]}
          onclick={() => helper.enter({ outcome: "loss" })}
        >
          {helper.ask === "call" ? "Loss" : "I died"}
        </button>
      </div>
      {#if helper.ask === "either"}
        <div class="mt-3 flex flex-wrap items-center gap-2" role="group" aria-labelledby="team-l">
          <span id="team-l" class="mr-1 text-sm text-quiet">
            Or, if you died, how many escaped:
          </span>
          {#each COUNTS as n (n)}
            <button
              type="button"
              class={[quietButton, "min-w-11"]}
              onclick={() => helper.enter({ count: n })}
            >
              {n}
            </button>
          {/each}
        </div>
      {/if}
    {/if}

    <div class="mt-4 flex flex-wrap gap-2 border-t border-rule pt-3">
      {#if hatchMatters}
        <button type="button" class={quietButton} onclick={() => helper.toggleHatch()}>
          Hatch on last result
        </button>
      {/if}
      <button type="button" class={quietButton} onclick={() => helper.voidMatch()}>Void</button>
      <button type="button" class={quietButton} onclick={() => helper.undo()}>Undo</button>
      <button
        type="button"
        class={quietButton}
        disabled={helper.summary.current === 0 && helper.summary.livesLeft === lives}
        onclick={() => helper.endStreak()}
      >
        End streak
      </button>
    </div>
    <!-- The same text is read out by the live region in Main.svelte. -->
    <p class="mt-2 min-h-5 text-sm text-quiet" aria-hidden="true">{helper.announcement}</p>
  </div>
</section>
