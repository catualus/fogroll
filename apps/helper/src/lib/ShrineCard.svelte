<script lang="ts">
  import { openShrine, shrineEntries, shrineTimeLeft } from "@fogroll/engine";
  import { iconUrl } from "./data.ts";
  import type { Helper } from "./helper.svelte.ts";

  let { helper }: { helper: Helper } = $props();

  const HOUR = 3_600_000;
  let now = $state(Date.now());
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 60_000);
    return () => clearInterval(timer);
  });

  const shrine = $derived(openShrine(helper.data?.meta.shrine, now));
  const entries = $derived(
    shrine && helper.data ? shrineEntries(helper.data.index.snapshot, shrine) : [],
  );
  const shards = new Intl.NumberFormat("en");

  // The site gets each week's shrine soon after it changes; a helper left open through the change
  // looks again once an hour until it has the new one.
  // The time of that last look is kept on the helper, not here, so coming back to the Run page
  // doesn't look again.
  $effect(() => {
    if (shrine || !helper.data || now - helper.shrineCheckedAt < HOUR) return;
    helper.shrineCheckedAt = now;
    void helper.reloadData();
  });
</script>

{#if shrine && entries.length > 0}
  <section aria-labelledby="shrine-title">
    <div class="flex items-baseline justify-between gap-3">
      <h2 id="shrine-title" class="font-display text-xl font-semibold">Shrine</h2>
      <span class="text-sm text-quiet">
        {shrineTimeLeft(shrine, now)} left
      </span>
    </div>
    <ul class="mt-2 space-y-1.5">
      {#each entries as entry (entry.perk.id)}
        {const icon = $derived(iconUrl(helper.data?.icons.perks[entry.perk.id]))}
        <li class="flex items-center gap-2.5">
          <span class="relative grid size-10 shrink-0 place-items-center" aria-hidden="true">
            <span class="tile-frame size-7 rotate-45" data-rarity="veryrare"></span>
            {#if icon}<img src={icon} alt="" class="relative size-10" />{/if}
          </span>
          <span class="min-w-0 leading-tight">
            <span
              class="block font-display text-base leading-tight font-semibold wrap-break-word"
              lang={helper.language.shown}
              translate="no"
            >
              {entry.perk.name}
            </span>
            <span class="block text-xs text-quiet">
              {#if entry.owner}
                <span lang={helper.language.shown} translate="no">{entry.owner.name}</span>,
              {:else}
                General perk,
              {/if}
              {shards.format(entry.shards)} shards
            </span>
          </span>
        </li>
      {/each}
    </ul>
  </section>
{/if}
