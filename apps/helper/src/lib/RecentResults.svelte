<script lang="ts">
  import type { MatchEntry, Result } from "@fogroll/streak";
  import { detailLabel, type Helper } from "./helper.svelte.ts";

  let { helper, onall }: { helper: Helper; onall: () => void } = $props();

  const LOOK: Record<Result, string> = {
    win: "bg-win/15 text-win border-win/40",
    loss: "bg-stain/15 text-stain-text border-stain/40",
    draw: "bg-lifted text-ink border-rule",
    void: "border-dashed border-rule text-quiet",
  };
  const WORD: Record<Result, string> = { win: "Win", loss: "Loss", draw: "Draw", void: "Void" };
  const SHORT: Record<Result, string> = { win: "W", loss: "L", draw: "D", void: "V" };
  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

  /** A few characters under the letter: kills, or how many got out. */
  function short(match: MatchEntry): string {
    const d = match.details;
    if (match.result === "void" || d.judged) return "";
    if (d.kills !== undefined) return `${d.kills}K`;
    if (d.escapes !== undefined) return `${d.escapes} out`;
    if (d.escaped !== undefined) return d.escaped ? "Out" : "Died";
    return "";
  }
</script>

<!-- The last ten results, newest first: what each played match came to, at a glance. -->
<section aria-labelledby="recent-title">
  <div class="flex items-baseline justify-between gap-3">
    <h2 id="recent-title" class="font-display text-xl font-semibold">Last matches</h2>
    {#if helper.recent.length > 0}
      <button
        type="button"
        class="font-display text-base text-quiet underline-offset-4 hover:text-ink hover:underline"
        onclick={onall}
      >
        Full history
      </button>
    {/if}
  </div>
  {#if helper.recent.length === 0}
    <p class="mt-2 text-sm text-quiet">
      Nothing yet. Enter each result after the match, here or with the hotkeys in game.
    </p>
  {:else}
    <ol class="mt-2 flex flex-wrap gap-1.5">
      {#each helper.recent as match, i (match.at)}
        {@const detail = match.result === "void" ? "" : detailLabel(match)}
        <li
          class={[
            "grid h-12 min-w-12 place-items-center rounded-md border px-2 font-display leading-none",
            LOOK[match.result],
            i === 0 && "fog-clear",
          ]}
          title="{WORD[match.result]}{detail ? `, ${detail}` : ''}: {helper.characterName(
            match.loadout,
          )}, {time.format(match.at)}"
        >
          <span class="text-xl font-bold" aria-hidden="true">{SHORT[match.result]}</span>
          {#if short(match)}
            <span class="text-xs" aria-hidden="true">{short(match)}</span>
          {/if}
          <span class="sr-only">
            {WORD[match.result]}{detail ? `, ${detail}` : ""} as {helper.characterName(
              match.loadout,
            )} at {time.format(match.at)}
          </span>
        </li>
      {/each}
    </ol>
  {/if}
</section>
