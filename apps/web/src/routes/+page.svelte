<script lang="ts">
  import { isLoadoutLink } from "@fogroll/engine";
  import type { Role } from "@fogroll/schema";
  import { FIRELIGHT, MOONLIGHT } from "@fogroll/scene";
  import FogScene from "@fogroll/scene/FogScene.svelte";
  import { focusOn } from "@fogroll/theme/focus.ts";
  import { goto } from "$app/navigation";
  import { onDestroy, onMount, tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { keepAddress } from "#lib/address.svelte.ts";
  import { motion } from "#lib/motion.svelte.ts";
  import CharacterGrid from "#lib/components/CharacterGrid.svelte";
  import Embers from "#lib/components/Embers.svelte";
  import Portrait from "#lib/components/Portrait.svelte";
  import ShrinePanel from "#lib/components/ShrinePanel.svelte";
  import Tabs from "#lib/components/Tabs.svelte";
  import TryAgain from "#lib/components/TryAgain.svelte";
  import { iconUrl, shrine, type SiteData } from "#lib/data.svelte.ts";
  import { Retry } from "#lib/retry.svelte.ts";
  import { matches, roster, type RosterEntry } from "#lib/roster.ts";
  import { asTyped } from "#lib/search.ts";

  let data = $state.raw<SiteData | null>(null);
  let side = $state<string>("survivor");
  let query = $state("");

  const loading = new Retry(async (loaded) => {
    const focused = document.activeElement;
    data = loaded;
    await tick();
    // The button to try again is gone, with its words.
    if (focused?.isConnected === false) focusOn(document.getElementById(`roster-tab-${side}`));
  });

  onMount(() => {
    // Share links made before the roller had its own page pointed here.
    if (isLoadoutLink(location.search)) {
      void goto(`/roll/${location.search}`, { replace: true });
      return;
    }
    // A sync link to the front page: the roller is where syncing starts.
    if (location.hash.startsWith("#sync=")) {
      void goto(`/roll/${location.hash}`, { replace: true });
      return;
    }
    const params = new URLSearchParams(location.search);
    if (params.get("side") === "killer") side = "killer";
    query = params.get("q") ?? "";
    addressRead = true;
    loading.start();
  });
  onDestroy(() => loading.stop());

  /** Set once the address has been read, so it isn't written over with the defaults first. */
  let addressRead = $state(false);

  // The roster's side and search stay in the address, as on the perk page, so Back from a
  // character's build comes back to the same list.
  $effect(() => {
    if (!addressRead) return;
    const params = new URLSearchParams();
    if (side === "killer") params.set("side", "killer");
    if (query.trim()) params.set("q", query.trim());
    const search = params.toString();
    keepAddress(`${location.pathname}${search && `?${search}`}${location.hash}`);
  });

  const sides = $derived(
    data
      ? {
          survivor: roster(data.index.snapshot, "survivor", data.english),
          killer: roster(data.index.snapshot, "killer", data.english),
        }
      : null,
  );

  /** The newest five with art, for each door's fan: the latest arrivals, front and centre. */
  function fanOf(entries: RosterEntry[]): RosterEntry[] {
    const withArt = entries.filter((e) => data?.icons.characters[e.character.id]);
    const newest = withArt.slice(-5).reverse();
    // Centre the newest: 3, 1, 0, 2, 4.
    return [newest[3], newest[1], newest[0], newest[2], newest[4]].filter(
      (e): e is RosterEntry => e !== undefined,
    );
  }

  const doors: { role: Role; title: string; action: string; blurb: string }[] = [
    {
      role: "survivor",
      title: "Survivor",
      action: "Roll a survivor",
      blurb: "A survivor, four perks, an item with add-ons, and an offering.",
    },
    {
      role: "killer",
      title: "Killer",
      action: "Roll a killer",
      blurb: "A killer, four perks, two add-ons for their power, and an offering.",
    },
  ];

  const points = [
    {
      title: "Only what you own",
      text: "Mark the characters you have, and rolls stay inside your collection, perks included if you like.",
    },
    {
      title: "Keep what you like",
      text: "Lock a perk, the killer or the offering, re-roll one slot, or choose the character yourself.",
    },
    {
      title: "Share the build",
      text: "Send your duo the link, drop it in chat for the stream, or post a picture of the build on Discord.",
    },
    {
      title: "Play a streak",
      text: "The desktop helper counts your wins and shows the streak over the game, with hotkeys, OBS sources and phone control.",
      href: "/helper/",
      action: "Get the helper",
    },
  ];

  const tabs = $derived([
    {
      id: "survivor",
      label: "Survivors",
      count: sides ? String(sides.survivor.length) : undefined,
    },
    { id: "killer", label: "Killers", count: sides ? String(sides.killer.length) : undefined },
  ]);
  const role = $derived<Role>(side === "killer" ? "killer" : "survivor");
  const other = $derived<Role>(role === "killer" ? "survivor" : "killer");
  const found = $derived({
    here: sides?.[role].filter((e) => matches(e, query)) ?? [],
    there: sides?.[other].filter((e) => matches(e, query)).length ?? 0,
  });

  // The hero's campfire burns off to the right of the headline on wide screens; on narrow ones,
  // where the headline runs the full width, it's smaller and sits lower, clear of the text, and
  // only the right-hand tree stands near, so the left one's branches don't cross the words.
  const wide = new MediaQuery("min-width: 768px");
  const fire = $derived(
    wide.current
      ? { x: 0.78, y: 0.36, reach: 0.34, strength: 1 }
      : { x: 0.8, y: 0.43, reach: 0.2, strength: 0.75 },
  );
</script>

<svelte:head>
  <!-- With the short name too, which many people search for. -->
  <title>Fogroll: Dead by Daylight (DBD) loadout randomizer</title>
  <meta
    name="description"
    content="One tap rolls a survivor or killer for Dead by Daylight with four perks, gear and an offering, from the characters you own. Free, unofficial and fan-made."
  />
  <meta property="og:title" content="Fogroll: Dead by Daylight loadout randomizer" />
  <meta
    property="og:description"
    content="Roll a survivor or killer with four perks, an item or power, add-ons and an offering. Free, unofficial and fan-made."
  />
</svelte:head>

<!-- The hero: a headline over woods at night, a campfire burning in the fog between the trees,
     then two doors into the fog, one lit by each side's light. -->
<section class="relative isolate">
  <div class="hero-scene absolute inset-x-0 top-0 -z-10 h-[min(100%,60rem)]">
    <FogScene
      class="size-full"
      seed={11}
      horizon={0.38}
      near={wide.current ? "both" : "right"}
      lights={[
        { ...fire, color: FIRELIGHT, kind: "flame" },
        { x: 0.45, y: -0.1, reach: 0.75, color: MOONLIGHT, strength: 0.3 },
      ]}
      embers={motion.lite ? 0 : 70}
      fps={30}
      maxScale={motion.lite ? 1 : 1.5}
      still={!motion.on}
    />
  </div>
  <div class="mx-auto max-w-6xl px-5 pt-14 pb-10 sm:px-8 sm:pt-20">
    <h1
      class="max-w-[14ch] font-display text-6xl leading-[0.9] font-bold tracking-tight text-ink sm:text-8xl"
    >
      Let the fog choose your build.
    </h1>
    <p class="mt-5 max-w-[52ch] text-lg leading-relaxed text-quiet sm:text-xl">
      A Dead by Daylight loadout randomizer. One tap rolls a character, four perks, gear and an
      offering, from the characters you own.
    </p>

    <ul class="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2">
      {#each doors as door (door.role)}
        {const fan = $derived(sides ? fanOf(sides[door.role]) : [])}
        <li>
          <a
            href="/roll/?role={door.role}"
            class={[
              "group relative flex h-full flex-col overflow-hidden rounded-xl border border-rule bg-raised/60 transition-[border-color,transform] duration-200 ease-out hover:border-quiet active:scale-[0.99]",
              door.role === "killer" ? "light-killer" : "light-survivor",
            ]}
          >
            <!-- The fan of portraits, rising out of the side's light. -->
            <span class="relative block h-52 sm:h-64" aria-hidden="true">
              <!-- The survivors' campfire flickers; the killers' light beats like a heart. -->
              <span
                class="absolute inset-x-[10%] top-[15%] bottom-[-45%] opacity-70 transition-opacity duration-300 group-hover:opacity-100"
              >
                <span
                  class={[
                    "glow absolute inset-0",
                    door.role === "killer" ? "heartbeat" : "flicker",
                  ]}
                ></span>
              </span>
              {#if door.role === "survivor"}
                <Embers count={9} />
              {/if}
              <span class="absolute inset-x-0 bottom-0 flex items-end justify-center">
                {#each fan as entry, i (entry.character.id)}
                  {const centre = $derived(i === 2)}
                  <Portrait
                    src={iconUrl(data?.icons.characters[entry.character.id])}
                    class={[
                      "-mx-6 shrink-0 transition-transform duration-300 ease-out sm:-mx-8",
                      centre
                        ? "z-10 size-44 sm:size-56"
                        : i === 1 || i === 3
                          ? "z-[5] size-36 sm:size-44"
                          : "size-28 sm:size-36",
                      i < 2
                        ? "group-hover:-translate-x-1.5"
                        : i > 2
                          ? "group-hover:translate-x-1.5"
                          : "group-hover:-translate-y-1",
                      !centre && "brightness-75",
                    ]}
                  />
                {/each}
              </span>
              <span
                class="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-raised to-transparent"
              ></span>
            </span>
            <span class="relative flex flex-1 flex-col gap-1 border-t border-rule px-5 pt-4 pb-5">
              <span class="flex flex-wrap items-baseline justify-between gap-x-3">
                <span class="font-display text-3xl font-bold text-ink">{door.action}</span>
                {#if sides}
                  <span class="text-sm text-quiet tabular-nums">
                    {sides[door.role].length}
                    {door.role === "killer" ? "killers" : "survivors"}
                  </span>
                {/if}
              </span>
              <span class="text-quiet">{door.blurb}</span>
              <span
                class={[
                  "mt-3 inline-flex w-fit items-center rounded-md px-4 py-1.5 font-display text-lg font-semibold transition-colors",
                  door.role === "killer"
                    ? "border border-stain/70 bg-stain/15 text-ink group-hover:bg-stain/30"
                    : "bg-accent text-on-accent group-hover:bg-accent-hover",
                ]}
                aria-hidden="true"
              >
                Roll
              </span>
            </span>
          </a>
        </li>
      {/each}
    </ul>
    <p class="mt-4 text-quiet">
      Can’t decide? <a
        href="/roll/?role=any"
        class="text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent"
      >
        Let the fog pick the side too
      </a>.
    </p>
  </div>
</section>

<section aria-label="What it does" class="mx-auto max-w-6xl px-5 py-10 sm:px-8">
  <ul class="grid gap-x-10 gap-y-6 border-y border-rule py-8 md:grid-cols-2 lg:grid-cols-4">
    {#each points as point (point.title)}
      <li>
        <h2 class="font-display text-2xl font-semibold text-ink">{point.title}</h2>
        <p class="mt-1 leading-relaxed text-quiet">
          {point.text}
          {#if "href" in point}
            <a
              href={point.href}
              class="text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent"
            >
              {point.action}
            </a>
          {/if}
        </p>
      </li>
    {/each}
  </ul>
</section>

{#if shrine}
  <div class="mx-auto max-w-6xl px-5 pb-8 sm:px-8">
    <ShrinePanel {shrine} {data} />
  </div>
{/if}

<section
  id="roster"
  aria-labelledby="roster-title"
  class="mx-auto max-w-6xl scroll-mt-6 px-5 pt-6 sm:px-8"
>
  <div class="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
    <div>
      <h2 id="roster-title" class="font-display text-5xl font-bold tracking-tight text-ink">
        The roster
      </h2>
      <p class="mt-1 text-quiet">Every survivor and killer. Choose one to roll a build for them.</p>
    </div>
    <label class="w-full sm:w-72">
      <span class="sr-only">Find a character</span>
      <input
        type="search"
        {...asTyped}
        bind:value={query}
        placeholder="Find by name or chapter"
        class="w-full rounded-md border border-rule bg-raised px-3 py-2 text-ink placeholder:text-quiet focus:border-quiet"
      />
    </label>
  </div>

  <div class="mt-5">
    <Tabs {tabs} bind:selected={side} prefix="roster" label="Side" />
  </div>
  <div role="tabpanel" id="roster-panel-{side}" aria-labelledby="roster-tab-{side}" class="mt-5">
    {#if data}
      <CharacterGrid
        entries={found.here}
        icons={data.icons}
        mode={{
          kind: "link",
          href: (e) => `/roll/?character=${encodeURIComponent(e.character.id)}`,
        }}
        empty="{found.there ? `No ${role}` : 'No one'} matches that name or chapter."
        elsewhere={{
          count: found.there,
          what: other,
          tab: `roster-tab-${other}`,
          onShow: () => (side = other),
        }}
      />
    {:else}
      <div class="py-8">
        <TryAgain
          retry={loading}
          lost="The roster didn’t load."
          later="the roster comes by itself"
        />
        {#if !loading.trouble}
          <p class="text-quiet italic">Gathering the roster…</p>
        {/if}
      </div>
    {/if}
  </div>
</section>

<style>
  /* The scene fades in under the header and out into the page below the doors. */
  .hero-scene {
    mask-image: linear-gradient(to bottom, transparent, #000 5rem, #000 60%, transparent);
  }
</style>
