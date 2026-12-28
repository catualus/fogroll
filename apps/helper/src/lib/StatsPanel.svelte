<script lang="ts">
  import type { Mode } from "@fogroll/streak";
  import { stats, winRate, type Tally } from "@fogroll/streak/stats";
  import { iconUrl } from "./data.ts";
  import type { Helper } from "./helper.svelte.ts";

  let { helper }: { helper: Helper } = $props();

  const MODES: { value: Mode | "all"; label: string }[] = [
    { value: "all", label: "All modes" },
    { value: "classic", label: "Classic" },
    { value: "randomizer", label: "Randomizer" },
    { value: "ironman", label: "Ironman" },
  ];
  /** How many characters show before "Show all". */
  const FEW = 8;

  let mode = $state<Mode | "all">("all");
  let showAll = $state(false);

  const s = $derived(
    stats(helper.streak, {
      mode: mode === "all" ? undefined : mode,
      roleOf: (id) => helper.data?.index.snapshot.characters[id]?.role ?? null,
      older: helper.file.older,
    }),
  );
  const listed = $derived(showAll ? s.characters : s.characters.slice(0, FEW));

  const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });
  const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
  const since = new Intl.DateTimeFormat(undefined, { dateStyle: "long" });
  const rate = (t: Tally) => {
    const r = winRate(t);
    return r === null ? "–" : percent.format(r);
  };
  const record = (t: Tally) => `${t.wins}–${t.losses}${t.draws ? `–${t.draws}` : ""}`;
  const name = (id: string) => helper.data?.index.snapshot.characters[id]?.name ?? "Unknown";
  const portrait = (id: string) => iconUrl(helper.data?.icons.characters[id]);

  const option =
    "cursor-pointer rounded-md border px-3 py-1 text-center font-display text-lg transition-[color,background-color,border-color] duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent";
  const on = (selected: boolean) =>
    selected ? "border-accent bg-raised text-ink" : "border-rule text-quiet hover:text-ink";
</script>

<section aria-labelledby="stats-title" class="space-y-4">
  <div class="flex flex-wrap items-end justify-between gap-3">
    <h2 id="stats-title" class="font-display text-2xl font-semibold">Stats</h2>
    <fieldset>
      <legend class="sr-only">Mode</legend>
      <div class="flex flex-wrap gap-1.5">
        {#each MODES as m (m.value)}
          <label class={[option, on(mode === m.value)]}>
            <input
              type="radio"
              name="stats-mode"
              class="sr-only"
              checked={mode === m.value}
              onchange={() => (mode = m.value)}
            />
            {m.label}
          </label>
        {/each}
      </div>
    </fieldset>
  </div>

  {#if s.all.matches === 0}
    <p class="rounded-xl border border-dashed border-rule px-5 py-6 text-center text-quiet">
      {#if mode === "all"}
        No matches yet.
      {:else}
        No {MODES.find((m) => m.value === mode)!.label} matches yet.
      {/if}
      {#if s.unrecorded > 0}
        {s.unrecorded}
        {s.unrecorded === 1 ? "match was" : "matches were"} recorded before Fogroll kept the mode, so
        {s.unrecorded === 1 ? "it shows" : "they show"} under All modes only.
      {/if}
    </p>
  {:else}
    <dl class="grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-2.5 font-display">
      <div class="rounded-lg border border-rule bg-raised/60 px-4 py-3">
        <dt class="text-sm text-quiet">Played</dt>
        <dd class="text-3xl font-semibold tabular-nums">{s.all.matches}</dd>
      </div>
      <div class="rounded-lg border border-rule bg-raised/60 px-4 py-3">
        <dt class="text-sm text-quiet">Win rate</dt>
        <dd class="text-3xl font-semibold tabular-nums">{rate(s.all)}</dd>
      </div>
      <div class="rounded-lg border border-rule bg-raised/60 px-4 py-3">
        <dt class="text-sm text-quiet">Best streak</dt>
        <dd class="text-3xl font-semibold text-gold tabular-nums">{s.best}</dd>
      </div>
    </dl>

    <dl class="grid gap-2.5 sm:grid-cols-2">
      {#if s.killer.matches > 0}
        <div class="rounded-lg border border-rule bg-raised/60 px-4 py-3">
          <dt class="font-display text-lg font-medium">As killer</dt>
          <dd class="text-quiet">
            <span class="font-display text-xl text-ink tabular-nums">{rate(s.killer)}</span> won,
            {record(s.killer)}{#if s.killer.kills !== null}; {decimal.format(s.killer.kills)} kills a
              match{/if}
          </dd>
        </div>
      {/if}
      {#if s.survivor.matches > 0}
        <div class="rounded-lg border border-rule bg-raised/60 px-4 py-3">
          <dt class="font-display text-lg font-medium">As survivor</dt>
          <dd class="text-quiet">
            <span class="font-display text-xl text-ink tabular-nums">{rate(s.survivor)}</span>
            won, {record(s.survivor)}{#if s.survivor.escaped !== null}; escaped {percent.format(
                s.survivor.escaped,
              )}{/if}
          </dd>
        </div>
      {/if}
    </dl>

    {#if s.characters.length > 0}
      <!-- Where there's no room for it all, the count goes (W–L tells nearly the same), then the
           portraits. What's still too wide, as with Windows' larger text, scrolls in its box. -->
      <div class="@container overflow-x-auto rounded-xl border border-rule bg-raised/60">
        <table class="w-full border-separate border-spacing-0">
          <caption class="sr-only">Each character played, most played first</caption>
          <thead class="text-left text-sm whitespace-nowrap text-quiet">
            <tr>
              <th scope="col" class="py-2 pl-4 font-normal">Character</th>
              <th scope="col" class="py-2 pl-3 text-right font-normal @max-[30rem]:hidden">
                Played
              </th>
              <th scope="col" class="py-2 pl-3 text-right font-normal">
                <abbr title="Wins, losses and draws" class="no-underline">W–L</abbr>
              </th>
              <th scope="col" class="py-2 pl-4 text-right font-normal">Win rate</th>
              <th scope="col" class="py-2 pr-4 pl-4 text-right font-normal">Average</th>
            </tr>
          </thead>
          <tbody>
            {#each listed as c (c.id)}
              {const src = $derived(portrait(c.id))}
              <tr
                class="[&>td]:border-t [&>td]:border-rule/60 [&>td]:whitespace-nowrap [&>th]:border-t [&>th]:border-rule/60"
              >
                <th scope="row" class="py-1.5 pl-4 text-left font-normal">
                  <span class="flex items-center gap-3">
                    <span
                      class="grid size-9 shrink-0 place-items-end overflow-hidden rounded-full border border-rule bg-sunk @max-sm:hidden"
                      aria-hidden="true"
                    >
                      {#if src}<img
                          {src}
                          alt=""
                          width="36"
                          height="36"
                          loading="lazy"
                          decoding="async"
                          class="size-full object-cover object-top"
                        />{/if}
                    </span>
                    <span
                      class="font-display text-lg leading-tight font-medium"
                      lang={helper.language.shown}
                      translate="no"
                    >
                      {name(c.id)}
                    </span>
                  </span>
                </th>
                <td class="pl-3 text-right font-display text-lg tabular-nums @max-[30rem]:hidden">
                  {c.matches}
                </td>
                <td class="pl-3 text-right font-display text-lg text-quiet tabular-nums">
                  {record(c)}
                </td>
                <td class="pl-4 text-right font-display text-lg tabular-nums">{rate(c)}</td>
                <td class="pr-4 pl-4 text-right text-quiet tabular-nums">
                  {#if c.kills !== null}
                    {decimal.format(c.kills)} kills
                  {:else if c.escaped !== null}
                    {percent.format(c.escaped)} escaped
                  {:else}
                    –
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if s.characters.length > FEW}
        <button
          type="button"
          class="rounded-md border border-rule px-4 py-1.5 font-display text-lg transition-[background-color,transform] duration-150 ease-out hover:bg-lifted active:scale-[0.97]"
          aria-expanded={showAll}
          onclick={() => (showAll = !showAll)}
        >
          {showAll ? "Show fewer" : `Show all ${s.characters.length} characters`}
        </button>
      {/if}
    {/if}

    <p class="text-sm text-quiet">
      Win rate leaves out draws and voids.
      {#if s.from !== null}Counting from {since.format(s.from)}{s.trimmed
          ? ", the oldest match kept on this PC"
          : ""}.{/if}
      {#if mode !== "all" && s.unrecorded > 0}
        {s.unrecorded}
        {s.unrecorded === 1 ? "older match doesn't" : "older matches don't"} know their mode and only
        count under All modes.
      {/if}
    </p>
  {/if}
</section>
