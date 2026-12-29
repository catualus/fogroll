<script lang="ts">
  import type { RoleChoice } from "@fogroll/engine";
  import type { Helper } from "../helper.svelte.ts";
  import BansPanel from "../BansPanel.svelte";
  import LoadoutHero from "../LoadoutHero.svelte";
  import RecentResults from "../RecentResults.svelte";
  import ResultEntry from "../ResultEntry.svelte";
  import ShrineCard from "../ShrineCard.svelte";
  import StreakTally from "../StreakTally.svelte";
  import type { Page } from "../Rail.svelte";
  import VotePanel from "../VotePanel.svelte";
  import WelcomeGuide from "../WelcomeGuide.svelte";
  import WhatsNew from "../WhatsNew.svelte";

  let { helper, ongo }: { helper: Helper; ongo: (page: Page) => void } = $props();

  const MODE_NAME = { classic: "Classic", randomizer: "Randomizer", ironman: "Ironman" } as const;
  // Ironman's run ends when the lives run out, which with no lives is the first loss.
  const MODE_HINT = $derived({
    classic: "One character and build until you roll again.",
    randomizer: "A new character and build after every result.",
    ironman: `Win once with ${helper.ironmanOf}. Run out of lives and it starts over.`,
  });
  const ROLES: { value: RoleChoice; label: string }[] = [
    { value: "any", label: "Either" },
    { value: "survivor", label: "Survivor" },
    { value: "killer", label: "Killer" },
  ];
  const ironman = $derived(helper.streak.mode === "ironman");
</script>

<div class="space-y-5">
  <header class="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
    <div>
      <h1 class="font-display text-4xl leading-none font-bold">{MODE_NAME[helper.streak.mode]}</h1>
      <p class="mt-1.5 text-quiet">{MODE_HINT[helper.streak.mode]}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <fieldset
        class="flex rounded-lg border border-rule bg-sunk/60 p-1 disabled:opacity-50"
        disabled={ironman}
      >
        <legend class="sr-only">Play as</legend>
        {#each ROLES as role (role.value)}
          {const selected = $derived(helper.streak.role === role.value)}
          <label
            class={[
              "cursor-pointer rounded-md px-3 py-1 font-display text-base font-medium transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent max-[22rem]:px-1.5",
              selected ? "bg-lifted text-ink" : "text-quiet hover:text-ink",
            ]}
          >
            <input
              type="radio"
              name="role"
              class="sr-only"
              checked={selected}
              onchange={() => helper.setRole(role.value)}
            />
            {role.label}
          </label>
        {/each}
      </fieldset>
      <button
        type="button"
        class="rounded-lg border border-accent/70 px-4 py-1.5 font-display text-lg font-semibold text-accent transition-[color,background-color,transform] duration-150 ease-out hover:bg-accent/10 active:scale-[0.97] disabled:opacity-50"
        disabled={!helper.data}
        onclick={() => helper.roller.reroll()}
      >
        {ironman ? "Another killer" : "New loadout"}
      </button>
    </div>
  </header>

  {#if !helper.welcomed}
    <WelcomeGuide {helper} {ongo} />
  {:else if helper.news.changes.length > 0}
    <WhatsNew news={helper.news} />
  {/if}

  {#if helper.roller.problem && helper.shown}
    <p class="rounded-md border-l-4 border-accent bg-raised px-4 py-3">{helper.roller.problem}</p>
  {/if}

  <!-- Two columns when there's room: the loadout with the result entry under it, and the streak,
       last matches and shrine beside both, so neither column is stretched to the other's height.
       In one column the result entry comes last, as before. -->
  <div class="@container">
    <div
      class="grid grid-cols-1 gap-4 @3xl:grid-cols-[minmax(0,1fr)_15rem] @3xl:grid-rows-[auto_1fr]"
    >
      <div class="space-y-4">
        <LoadoutHero {helper} />
        {#if helper.twitch.available && helper.twitch.login}
          <VotePanel {helper} />
        {/if}
      </div>
      <div class="flex flex-col gap-5 @3xl:col-start-2 @3xl:row-span-2 @3xl:row-start-1">
        <StreakTally {helper} />
        <RecentResults {helper} onall={() => ongo("history")} />
        <ShrineCard {helper} />
      </div>
      <div class="self-start @3xl:col-start-1 @3xl:row-start-2">
        <ResultEntry {helper} {ongo} />
        <div class="mt-4"><BansPanel {helper} /></div>
      </div>
    </div>
  </div>
</div>
