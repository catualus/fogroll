<script lang="ts">
  import { openShrine, shrineEntries, shrineTimeLeft } from "@fogroll/engine";
  import type { Shrine } from "@fogroll/schema";
  import { iconUrl, language, type SiteData } from "../data.svelte.ts";
  import { perkAnchor } from "../perks.ts";

  interface Props {
    shrine: Shrine;
    /** Null while the game data loads: the panel keeps its space with empty tiles. */
    data: SiteData | null;
    /** Called instead of following a perk's link, e.g. on the perk page itself. */
    onPick?: (perkId: string) => void;
  }

  let { shrine, data, onPick }: Props = $props();

  /** Null until the page runs in the browser; the build only knows the shrine was open then. */
  let now = $state<number | null>(null);
  $effect(() => {
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 60_000);
    return () => clearInterval(timer);
  });

  const open = $derived(now === null || openShrine(shrine, now) !== null);
  const entries = $derived(data ? shrineEntries(data.index.snapshot, shrine) : null);
  const shards = new Intl.NumberFormat("en");
  const closes = $derived(
    now === null
      ? ""
      : new Date(shrine.end).toLocaleString(undefined, {
          weekday: "long",
          hour: "numeric",
          minute: "2-digit",
        }),
  );
</script>

{#if open}
  <section
    aria-labelledby="shrine-title"
    class="shrine rounded-xl border border-rule p-5 max-[15rem]:p-3 sm:p-6"
  >
    <div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <h2 id="shrine-title" class="font-display text-3xl font-semibold text-ink">
        Shrine of Secrets
      </h2>
      <p class="min-h-6 text-quiet">
        {#if now !== null}
          Changes in <time datetime={shrine.end} title={closes}>{shrineTimeLeft(shrine, now)}</time>
        {/if}
      </p>
    </div>
    <p class="mt-1 text-sm text-quiet">
      This week’s perks for Iridescent Shards, for any character to learn.
    </p>

    <ul class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {#each shrine.perks as slot, i (slot.id)}
        {const entry = $derived(entries?.find((e) => e.perk.id === slot.id))}
        <li class="@container min-h-[5.5rem]">
          {#if entry}
            {const icon = $derived(iconUrl(data?.icons.perks[entry.perk.id]))}
            <!-- With large text or a zoomed page there's no room beside the picture: the words go
                 under it. -->
            <a
              href="/perks/?side={entry.perk.role}#{perkAnchor(entry.perk.id)}"
              class="group flex h-full items-center gap-3 rounded-lg border border-transparent bg-raised/70 p-2.5 pr-3 transition-[border-color,transform] duration-150 ease-out hover:border-rule active:scale-[0.98] @max-[12.5rem]:flex-col @max-[12.5rem]:items-start @max-[12.5rem]:gap-1"
              onclick={(event) => {
                // With a key held it's for a new tab or window.
                if (!onPick || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
                  return;
                }
                event.preventDefault();
                onPick(entry.perk.id);
              }}
            >
              <span class="relative grid size-16 shrink-0 place-items-center" aria-hidden="true">
                <span class="tile-frame size-[2.9rem] rotate-45" data-rarity="veryrare"></span>
                {#if icon}
                  <img
                    src={icon}
                    alt=""
                    width="128"
                    height="128"
                    decoding="async"
                    class="relative size-16"
                  />
                {/if}
              </span>
              <span class="max-w-full min-w-0 wrap-break-word">
                <span
                  class="block font-display text-xl leading-tight font-semibold text-ink group-hover:underline group-hover:decoration-accent group-hover:underline-offset-2"
                  lang={language.shown}
                  translate="no"
                >
                  {entry.perk.name}
                </span>
                <span
                  class="block text-sm leading-snug text-quiet"
                  lang={entry.owner ? language.shown : undefined}
                  translate="no"
                >
                  {entry.owner ? entry.owner.name : "General perk"}
                </span>
                <span class="block text-sm text-ink">
                  {entry.perk.role === "killer" ? "Killer" : "Survivor"}, {shards.format(
                    entry.shards,
                  )} shards
                </span>
              </span>
            </a>
          {:else if !entries}
            <span
              class="block h-full rounded-lg bg-raised/50"
              style:opacity={1 - i * 0.15}
              aria-hidden="true"
            ></span>
          {/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  /* A faint violet glow from the top, after the shrine's own light in the game. */
  .shrine {
    background:
      radial-gradient(
        ellipse 70% 120% at 50% -30%,
        color-mix(in oklab, #7d3fb8 16%, transparent),
        transparent 70%
      ),
      var(--paper);
  }
</style>
