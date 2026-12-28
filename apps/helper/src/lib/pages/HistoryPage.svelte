<script lang="ts">
  import { decodeLoadout } from "@fogroll/engine";
  import { LOG_LIMIT, recentMatches, type MatchEntry, type Result } from "@fogroll/streak";
  import SlotMenu, { type SlotMenuItem } from "@fogroll/theme/SlotMenu.svelte";
  import DailyCopies from "../DailyCopies.svelte";
  import { iconUrl } from "../data.ts";
  import type { Helper } from "../helper.svelte.ts";
  import { detailLabel, RESULT_WORD } from "../labels.ts";
  import StatsPanel from "../StatsPanel.svelte";
  import SteamPanel from "../SteamPanel.svelte";

  let { helper }: { helper: Helper } = $props();

  /** How many matches show at first, and how many more each time. */
  const PAGE = LOG_LIMIT;
  let most = $state(PAGE);
  /** Every match kept, newest first: the streak's own, then older ones. */
  const all = $derived([
    ...recentMatches(helper.streak, LOG_LIMIT),
    ...helper.file.older.filter((entry) => entry.kind === "match").toReversed(),
  ]);
  const matches = $derived(all.slice(0, most));
  const hidden = $derived(all.length - matches.length);
  /** Older matches are already folded into the streak's numbers, so they can't be changed. */
  const fixable = (match: MatchEntry) => match.at >= (helper.streak.log[0]?.at ?? 0);
  const STRIPE: Record<Result, string> = {
    win: "bg-win",
    loss: "bg-stain",
    draw: "bg-quiet",
    void: "bg-rule",
  };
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
  const datedDay = new Intl.DateTimeFormat(undefined, { dateStyle: "full" });
  const thisYear = new Date().getFullYear();
  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

  /** Matches grouped by the day they were played, newest day first. */
  const days = $derived.by(() => {
    const groups: { label: string; items: typeof matches }[] = [];
    for (const match of matches) {
      const named = new Date(match.at).getFullYear() === thisYear ? day : datedDay;
      const label = named.format(match.at);
      const last = groups.at(-1);
      if (last?.label === label) last.items.push(match);
      else groups.push({ label, items: [match] });
    }
    return groups;
  });

  let menu: SlotMenu | undefined = $state();

  /** A match's menu: count it as another result, or take it out. */
  function openFix(match: MatchEntry, x: number, y: number) {
    const others = (["win", "loss", "draw", "void"] as const).filter((r) => r !== match.result);
    const items: SlotMenuItem[] = others.map((result) => ({
      label: result === "void" ? "Void it" : `Count it as a ${RESULT_WORD[result].toLowerCase()}`,
      hint: result === "void" ? "It won’t count either way" : undefined,
      action: () => helper.results.fix(match.at, result),
    }));
    items.push({
      label: "Remove it",
      hint: "For a match entered twice or by mistake",
      danger: true,
      action: () => helper.results.fix(match.at, null),
    });
    const name = helper.characterName(match.loadout) || "No loadout";
    void menu?.show(`${RESULT_WORD[match.result]}, ${name}, ${time.format(match.at)}`, items, x, y);
  }

  function portrait(code: string | null): string | null {
    const id = code ? decodeLoadout(code)?.characterId : null;
    return id ? iconUrl(helper.data?.icons.characters[id]) : null;
  }
</script>

<SlotMenu bind:this={menu} />

<!-- Wide: the stats on the left, the matches beside them. -->
<div class="@container space-y-8">
  <header>
    <h1 class="font-display text-4xl leading-none font-bold">History and stats</h1>
    <p class="mt-1.5 text-quiet">How your matches have gone, and every result, newest first.</p>
  </header>

  <div class="grid grid-cols-1 gap-8 @4xl:grid-cols-2 @4xl:items-start @4xl:gap-10">
    <div class="space-y-8">
      <StatsPanel {helper} />
      <SteamPanel {helper} />
      <DailyCopies {helper} />
    </div>

    <div class="space-y-8">
      <div>
        <h2 class="font-display text-2xl font-semibold">Matches</h2>
        {#if matches.length > 0}
          <p class="mt-1 text-sm text-quiet">
            Entered one wrong? Use Fix, or right-click it, to count it as another result or take it
            out. The streak and stats are counted again.{#if helper.file.older.length > 0}
              {" "}Only the newest {LOG_LIMIT} can be fixed.{/if}
          </p>
        {/if}
        {#if helper.results.fixedFrom}
          <p class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-quiet">
            <span role="status">{helper.announcement}</span>
            <button
              type="button"
              class="rounded-md border border-rule px-2 py-0.5 font-display text-sm text-quiet transition-colors hover:border-quiet hover:text-ink"
              onclick={() => helper.results.undoFix()}
            >
              Undo<span class="sr-only"> that change</span>
            </button>
          </p>
        {/if}
      </div>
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
                {const src = $derived(portrait(match.loadout))}
                {const name = $derived(helper.characterName(match.loadout))}
                {const detail = $derived(match.result === "void" ? "" : detailLabel(match))}
                <li
                  class="relative flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-rule/60 py-2 pr-2 pl-5 [contain-intrinsic-size:auto_57px] [content-visibility:auto] first:border-t-0"
                  oncontextmenu={(event) => {
                    if (window.getSelection()?.toString() || !fixable(match)) return;
                    event.preventDefault();
                    openFix(match, event.clientX, event.clientY);
                  }}
                >
                  <span
                    class={["absolute inset-y-0 left-0 w-1", STRIPE[match.result]]}
                    aria-hidden="true"
                  ></span>
                  <!-- Gives its room to the name where that's short, as with Windows' larger text. -->
                  <span
                    class="grid size-10 shrink-0 place-items-end overflow-hidden rounded-full border border-rule bg-sunk @max-md:hidden"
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
                    {RESULT_WORD[match.result]}
                  </span>
                  <span class="min-w-0 grow basis-30">
                    <span
                      class="block font-display text-lg leading-snug font-medium wrap-break-word"
                      lang={name ? helper.language.shown : undefined}
                      translate="no"
                    >
                      {name || "No loadout"}
                    </span>
                    {#if detail}
                      <span class="block text-sm text-quiet">{detail}</span>
                    {/if}
                  </span>
                  <span class="ml-auto flex items-center gap-3">
                    <time
                      class="font-display text-base text-quiet tabular-nums"
                      datetime={new Date(match.at).toISOString()}
                    >
                      {time.format(match.at)}
                    </time>
                    {#if fixable(match)}
                      <button
                        type="button"
                        class="rounded-md px-2 py-1 font-display text-base text-quiet transition-colors hover:bg-lifted hover:text-ink"
                        aria-haspopup="menu"
                        onclick={(event) => {
                          const r = event.currentTarget.getBoundingClientRect();
                          openFix(match, r.left, r.bottom + 4);
                        }}
                      >
                        Fix<span class="sr-only">
                          {` ${RESULT_WORD[match.result]}, ${name || "no loadout"}, ${time.format(match.at)}`}
                        </span>
                      </button>
                    {/if}
                  </span>
                </li>
              {/each}
            </ol>
          </section>
        {/each}
        {#if hidden > 0}
          <button
            type="button"
            class="rounded-md border border-rule px-4 py-1.5 font-display text-lg transition-[background-color,transform] duration-150 ease-out hover:bg-lifted active:scale-[0.97]"
            onclick={() => (most += PAGE)}
          >
            Show {Math.min(hidden, PAGE)} older {hidden === 1 ? "match" : "matches"}
          </button>
        {/if}
      {/if}
    </div>
  </div>
</div>
