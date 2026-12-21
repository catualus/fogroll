<script lang="ts">
  import { decodeLoadout } from "@fogroll/engine";
  import { recentMatches, type Result } from "@fogroll/streak";
  import { iconUrl } from "../data.ts";
  import { detailLabel, type Helper } from "../helper.svelte.ts";
  import StatsPanel from "../StatsPanel.svelte";

  let { helper }: { helper: Helper } = $props();

  const matches = $derived(recentMatches(helper.streak, 500));
  const STRIPE: Record<Result, string> = {
    win: "bg-win",
    loss: "bg-stain",
    draw: "bg-quiet",
    void: "bg-rule",
  };
  const WORD: Record<Result, string> = { win: "Win", loss: "Loss", draw: "Draw", void: "Void" };
  const WORD_LOOK: Record<Result, string> = {
    win: "text-win",
    loss: "text-stain-text",
    draw: "text-ink",
    void: "text-quiet",
  };
  const day = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

  /** Matches grouped by the day they were played, newest day first. */
  const days = $derived.by(() => {
    const groups: { label: string; items: typeof matches }[] = [];
    for (const match of matches) {
      const label = day.format(match.at);
      const last = groups.at(-1);
      if (last?.label === label) last.items.push(match);
      else groups.push({ label, items: [match] });
    }
    return groups;
  });

  function portrait(code: string | null): string | null {
    const id = code ? decodeLoadout(code)?.characterId : null;
    return id ? iconUrl(helper.data?.icons.characters[id]) : null;
  }
</script>

<!-- Wide: the stats on the left, the matches beside them. -->
<div class="@container space-y-8">
  <header>
    <h1 class="font-display text-4xl leading-none font-bold">History and stats</h1>
    <p class="mt-1.5 text-quiet">How your matches have gone, and every result, newest first.</p>
  </header>

  <div class="grid gap-8 @4xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @4xl:items-start @4xl:gap-10">
    <StatsPanel {helper} />

    <div class="space-y-8">
      <h2 class="font-display text-2xl font-semibold">Matches</h2>
      {#if matches.length === 0}
        <p class="rounded-xl border border-dashed border-rule px-5 py-10 text-center text-quiet">
          No matches yet. Results you enter, here or with the hotkeys in game, show up here.
        </p>
      {:else}
        {#each days as group (group.label)}
          <section aria-labelledby="day-{group.items[0]!.at}" class="-mt-4">
            <h3 id="day-{group.items[0]!.at}" class="font-display text-lg font-medium text-quiet">
              {group.label}
            </h3>
            <ol class="mt-2 overflow-hidden rounded-xl border border-rule bg-raised/60">
              {#each group.items as match (match.at)}
                {@const src = portrait(match.loadout)}
                {@const detail = match.result === "void" ? "" : detailLabel(match)}
                <li
                  class="relative flex items-center gap-3 border-t border-rule/60 py-2 pr-4 pl-5 [contain-intrinsic-size:auto_57px] [content-visibility:auto] first:border-t-0"
                >
                  <span
                    class={["absolute inset-y-0 left-0 w-1", STRIPE[match.result]]}
                    aria-hidden="true"
                  ></span>
                  <span
                    class="grid size-10 shrink-0 place-items-end overflow-hidden rounded-full border border-rule bg-sunk"
                    aria-hidden="true"
                  >
                    {#if src}<img
                        {src}
                        alt=""
                        width="40"
                        height="40"
                        loading="lazy"
                        decoding="async"
                        class="size-full object-cover object-top"
                      />{/if}
                  </span>
                  <span class={["w-12 font-display text-lg font-bold", WORD_LOOK[match.result]]}>
                    {WORD[match.result]}
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="block truncate font-display text-lg font-medium" translate="no">
                      {helper.characterName(match.loadout) || "No loadout"}
                    </span>
                    {#if detail}
                      <span class="block truncate text-sm text-quiet">{detail}</span>
                    {/if}
                  </span>
                  <time
                    class="font-display text-base text-quiet tabular-nums"
                    datetime={new Date(match.at).toISOString()}
                  >
                    {time.format(match.at)}
                  </time>
                </li>
              {/each}
            </ol>
          </section>
        {/each}
      {/if}
    </div>
  </div>
</div>
