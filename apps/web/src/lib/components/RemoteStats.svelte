<script lang="ts">
  import type { RemoteCharacter, RemoteStats } from "@fogroll/remote";

  interface Props {
    stats: RemoteStats;
    /** The language of the characters' names. */
    lang: string | undefined;
  }

  let { stats, lang }: Props = $props();

  /** Characters the table shows before "Show all". */
  const FEW = 8;
  let showAll = $state(false);

  const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });
  const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
  const pct = (rate: number | null) => (rate === null ? "–" : percent.format(rate));
  const average = (c: RemoteCharacter) =>
    c.kills !== null
      ? `, ${decimal.format(c.kills)} kills a match`
      : c.escaped !== null
        ? `, escaped ${pct(c.escaped)}`
        : "";
</script>

<section aria-labelledby="stats">
  <h2 id="stats" class="font-display text-2xl leading-tight font-semibold">Stats</h2>
  <dl
    class="mt-3 grid grid-cols-3 divide-x divide-rule/60 rounded-xl border border-rule bg-raised/60 font-display"
  >
    <div class="px-3 py-2">
      <dt class="text-sm text-quiet">Played</dt>
      <dd class="text-2xl font-semibold tabular-nums">{stats.matches}</dd>
    </div>
    <div class="px-3 py-2">
      <dt class="text-sm text-quiet">Win rate</dt>
      <dd class="text-2xl font-semibold tabular-nums">{pct(stats.winRate)}</dd>
    </div>
    <div class="px-3 py-2">
      <dt class="text-sm text-quiet">Best streak</dt>
      <dd class="text-2xl font-semibold text-gold tabular-nums">{stats.best}</dd>
    </div>
  </dl>
  <ul class="mt-3 space-y-1 text-quiet">
    {#if stats.current}
      <li>
        <span class="font-display text-ink" {lang}>{stats.current.name}:</span>
        {stats.current.matches} played, {pct(stats.current.winRate)} won{average(stats.current)}
      </li>
    {/if}
    {#if stats.killer}
      <li>
        <span class="font-display text-ink">As killer:</span>
        {pct(stats.killer.winRate)} won{stats.killer.kills === null
          ? ""
          : `, ${decimal.format(stats.killer.kills)} kills a match`}
      </li>
    {/if}
    {#if stats.survivor}
      <li>
        <span class="font-display text-ink">As survivor:</span>
        {pct(stats.survivor.winRate)} won{stats.survivor.escaped === null
          ? ""
          : `, escaped ${pct(stats.survivor.escaped)}`}
      </li>
    {/if}
  </ul>

  {#if stats.characters.length}
    <!-- Scrolls sideways by itself should large text make it wider than the phone. -->
    <div class="mt-4 overflow-x-auto rounded-xl border border-rule bg-raised/60">
      <table class="w-full border-separate border-spacing-0">
        <caption class="sr-only">Each character played, most played first</caption>
        <thead class="text-left text-sm text-quiet">
          <tr>
            <th scope="col" class="w-full py-2 pl-3 font-normal">Character</th>
            <th scope="col" class="px-1.5 py-2 text-right font-normal">Played</th>
            <th scope="col" class="px-1.5 py-2 text-right font-normal whitespace-nowrap">
              <abbr title="Wins, losses and draws" class="no-underline">W–L</abbr>
            </th>
            <th scope="col" class="py-2 pr-3 pl-1.5 text-right font-normal">Won</th>
          </tr>
        </thead>
        <tbody>
          {#each showAll ? stats.characters : stats.characters.slice(0, FEW) as c, i (i)}
            <tr class="[&>*]:border-t [&>*]:border-rule/60">
              <th
                scope="row"
                class="py-2 pl-3 text-left font-display text-base leading-tight font-medium"
                {lang}
              >
                {c.name}
              </th>
              <td class="px-1.5 text-right font-display tabular-nums">{c.matches}</td>
              <td class="px-1.5 text-right font-display whitespace-nowrap text-quiet tabular-nums">
                {c.wins}–{c.losses}{c.draws ? `–${c.draws}` : ""}
              </td>
              <td class="pr-3 pl-1.5 text-right font-display tabular-nums">{pct(c.winRate)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if stats.characters.length > FEW}
      <button
        type="button"
        class="mt-2 min-h-12 w-full rounded-lg border border-rule bg-raised/70 px-3 font-display text-lg font-medium text-ink transition-transform duration-150 ease-out active:scale-[0.97]"
        aria-expanded={showAll}
        onclick={() => (showAll = !showAll)}
      >
        {showAll ? "Show fewer" : `Show all ${stats.characters.length} characters`}
      </button>
    {/if}
    {#if stats.more > 0 && showAll}
      <p class="mt-2 text-sm text-quiet">
        And {stats.more} more; the helper's History page lists them all.
      </p>
    {/if}
  {/if}
  <p class="mt-3 text-sm text-quiet">Across all modes. Win rate leaves out draws and voids.</p>
</section>
