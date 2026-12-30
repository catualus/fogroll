<script lang="ts">
  import { openShrine, PERK_SLOTS, rollablePerks } from "@fogroll/engine";
  import type { Role } from "@fogroll/schema";
  import { focusOn } from "@fogroll/theme/focus.ts";
  import { widestWord } from "@fogroll/theme/names.ts";
  import { onMount, tick } from "svelte";
  import { afterNavigate } from "$app/navigation";
  import { keepAddress } from "#lib/address.svelte.ts";
  import OtherSide from "#lib/components/OtherSide.svelte";
  import PerkOwner from "#lib/components/PerkOwner.svelte";
  import ShrinePanel from "#lib/components/ShrinePanel.svelte";
  import Tabs from "#lib/components/Tabs.svelte";
  import TryAgain from "#lib/components/TryAgain.svelte";
  import { iconUrl, language, shrine, type SiteData } from "#lib/data.svelte.ts";
  import {
    categoryLabel,
    filterPerks,
    perkCard,
    perkCategories,
    perkEntries,
    type PerkEntry,
    type PerkShow,
  } from "#lib/perks.ts";
  import { Retry } from "#lib/retry.svelte.ts";
  import { asTyped } from "#lib/search.ts";
  import { session } from "#lib/session.ts";

  const { settings } = session;
  let data = $state.raw<SiteData | null>(null);
  let side = $state<string>("survivor");
  let query = $state("");
  let show = $state<PerkShow>("all");
  let category = $state("");
  /** Asking before unbanning everything on this side. */
  let confirmClear = $state(false);
  /** Read out to screen readers after a ban or unban. */
  let announcement = $state("");
  /** The perk a link pointed at, highlighted once. */
  let target = $state<string | null>(null);
  /** Perks in this week's shrine, once the page knows it's still open. */
  let inShrine = $state.raw<ReadonlySet<string>>(new Set());

  const role = $derived<Role>(side === "killer" ? "killer" : "survivor");
  const sides = $derived(
    data
      ? {
          survivor: perkEntries(data.index.snapshot, "survivor", data.english),
          killer: perkEntries(data.index.snapshot, "killer", data.english),
        }
      : null,
  );
  const entries = $derived(sides?.[role] ?? []);
  const categories = $derived(perkCategories(entries));
  const shown = $derived(
    filterPerks(entries, {
      query,
      show,
      category,
      owned: settings.owned,
      banned: settings.banned,
    }),
  );
  const other = $derived<Role>(role === "killer" ? "survivor" : "killer");
  /** What the same search finds on the other side; a type is only ever one side's. */
  const elsewhere = $derived(
    sides && query.trim()
      ? filterPerks(sides[other], {
          query,
          show,
          category: "",
          owned: settings.owned,
          banned: settings.banned,
        }).length
      : 0,
  );
  const bannedHere = $derived(entries.filter((e) => settings.banned.has(e.perk.id)));
  const rollable = $derived(data && rollablePerks(data.index, settings.rollSettings, role));
  /** Which perks those are, where it isn't simply any that's left. */
  const rollableOnes = $derived(
    settings.challenge === "adept"
      ? " (each character’s own, for the Adept challenge)"
      : settings.challenge === "general"
        ? " (the general ones only, for your challenge)"
        : settings.perkPool === "owned"
          ? " (your characters’ perks and the general ones)"
          : "",
  );
  const filtered = $derived(query.trim() !== "" || show !== "all" || category !== "");
  /** Where the linked perk stands in the list. */
  const targetAt = $derived(target ? shown.findIndex((e) => e.perk.id === target) : -1);
  /**
   * So many cards before and after it are drawn before the page scrolls there. One that's drawn
   * later takes another height than was kept for it, and Safari doesn't make up for that.
   */
  const NEARBY = 20;

  const tabs = $derived([
    {
      id: "survivor",
      label: "Survivor perks",
      count: sides ? String(sides.survivor.length) : undefined,
    },
    { id: "killer", label: "Killer perks", count: sides ? String(sides.killer.length) : undefined },
  ]);

  const showOptions: { value: PerkShow; label: string }[] = [
    { value: "all", label: "All" },
    { value: "equip", label: "Ones I can equip" },
    { value: "banned", label: "Banned" },
  ];

  /** What led here, once SvelteKit has done its own scrolling for it: to the top, for a link. */
  const arrival = new Promise<string>((resolve) => afterNavigate(({ type }) => resolve(type)));

  const loading = new Retry((loaded) => {
    const focused = document.activeElement;
    data = loaded;
    showSide(side);
    void tick().then(() => {
      // The button to try again is gone, with its words.
      if (focused?.isConnected === false) focusOn(document.getElementById("perks-tab-" + side));
    });
    void arrival.then((type) => {
      // Back leads to where the list was left, not to the perk once more.
      if (type === "popstate") linkedList = list;
      else showLinkedPerk();
    });
  });

  /** Shows a side, without a type of perk that side doesn't have. */
  function showSide(to: string) {
    side = to;
    if (data && category && !categories.includes(category)) category = "";
  }

  onMount(() => {
    const leave = session.use();
    const params = new URLSearchParams(location.search);
    if (params.get("side") === "killer") side = "killer";
    query = params.get("q") ?? "";
    const shownParam = params.get("show");
    if (showOptions.some((o) => o.value === shownParam)) show = shownParam as PerkShow;
    // Checked against the side's categories once the perks are in.
    category = params.get("category") ?? "";
    urlReady = true;
    const open = openShrine(shrine, Date.now());
    if (open) inShrine = new Set(open.perks.map((p) => p.id));
    loading.start();
    return () => {
      loading.stop();
      leave();
    };
  });

  /** Set once the address has been read, so it isn't written over with the defaults first. */
  let urlReady = $state(false);

  /** The side, search and filters, as the address has them. */
  const list = $derived.by(() => {
    const params = new URLSearchParams();
    if (side === "killer") params.set("side", "killer");
    if (query.trim()) params.set("q", query.trim());
    if (show !== "all") params.set("show", show);
    if (category) params.set("category", category);
    return params.toString();
  });
  /** The list that the perk link at the end of the address opened; null until it has. */
  let linkedList = $state<string | null>(null);
  /** For `linkedList`, once another perk was opened: no list reads like this. */
  const NO_LIST = "none";

  // They stay in the address, so a filtered list can be shared or bookmarked, and Back after "Roll
  // a loadout with it" comes back to the same list. A perk's link goes once the list is another
  // one: whoever opened the address then would get that perk instead of the list.
  $effect(() => {
    if (!urlReady) return;
    const link = linkedList === null || linkedList === list ? location.hash : "";
    keepAddress(`${location.pathname}${list && `?${list}`}${link}`);
  });

  /** A link to /perks/#perk-<id> opens that perk's side and scrolls to it. */
  function showLinkedPerk() {
    if (!data || !location.hash.startsWith("#perk-")) return;
    void showPerk(decodeURIComponent(location.hash.slice(1)).replace(/^perk-/, ""));
    linkedList = list;
  }

  /** The same for a perk of the shrine above the list, which the address doesn't name. */
  function showShrinePerk(id: string) {
    void showPerk(id);
    linkedList = NO_LIST;
  }

  /** Opens a perk's side, clears filters that would hide it, and scrolls to it. */
  async function showPerk(id: string) {
    const perk = data?.index.snapshot.perks[id];
    if (!perk) return;
    if (!shown.some((e) => e.perk.id === id) || side !== perk.role) resetFilters();
    side = perk.role;
    target = null;
    await tick();
    target = perk.id;
    await tick();
    const element = document.getElementById(perkCard(perk.id));
    if (!element) return;
    // A card taller than the window (large text, a zoomed page) starts at its name.
    const goThere = () =>
      element.scrollIntoView({ block: element.offsetHeight < innerHeight ? "center" : "start" });
    goThere();
    focusOn(element.querySelector<HTMLElement>("[data-ban]"), { preventScroll: true });
    // On a first visit the site's fonts can come after that, and the cards above change their
    // height. Safari doesn't make up for it: once more, unless the page was scrolled meanwhile.
    const at = scrollY;
    await document.fonts.ready;
    if (scrollY === at) goThere();
  }

  async function toggleBan(entry: PerkEntry) {
    const banned = !settings.banned.has(entry.perk.id);
    // Unbanning while only banned perks show takes this card away: focus moves on to the next
    // one (or the one before) rather than falling back to the top of the page.
    const at = shown.indexOf(entry);
    settings.setBanned([entry.perk.id], banned);
    announcement = banned
      ? `${entry.perk.name} banned. It won’t be rolled.`
      : `${entry.perk.name} can be rolled again.`;
    if (!banned && show === "banned") {
      await tick();
      const next = shown[Math.min(at, shown.length - 1)];
      focusOn(
        next
          ? document
              .getElementById(perkCard(next.perk.id))
              ?.querySelector<HTMLElement>("[data-ban]")
          : document.getElementById("perks-tab-" + side),
      );
    }
  }

  function clearBans() {
    const count = bannedHere.length;
    settings.setBanned(
      bannedHere.map((e) => e.perk.id),
      false,
    );
    confirmClear = false;
    announcement = `Unbanned ${count} ${role} perk${count === 1 ? "" : "s"}.`;
    if (show === "banned") show = "all";
  }

  function resetFilters() {
    query = "";
    show = "all";
    category = "";
  }

  const pressable =
    "transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97]";
  const quietButton = [
    "rounded-md px-3 py-1.5 font-display text-lg text-quiet hover:bg-raised hover:text-ink",
    pressable,
  ];
</script>

<!-- With the page open already, another perk's link changes only the end of the address. -->
<svelte:window onhashchange={showLinkedPerk} />

<svelte:head>
  <title>All Dead by Daylight perks and what they do · Fogroll</title>
  <meta
    name="description"
    content="Search every survivor and killer perk in Dead by Daylight by name, owner or effect, and ban the ones you never want rolled."
  />
  <meta property="og:title" content="Every Dead by Daylight perk, on Fogroll" />
  <meta
    property="og:description"
    content="Search every survivor and killer perk, read what it does, and ban the ones you never want rolled."
  />
</svelte:head>

<div class="mx-auto max-w-6xl px-5 pt-10 pb-16 sm:px-8">
  <div class="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
    <div>
      <h1 class="font-display text-5xl font-bold tracking-tight text-ink sm:text-6xl">Perks</h1>
      <p class="mt-2 max-w-[60ch] leading-relaxed text-quiet">
        Every perk in the game and what it does. Ban the ones you never want, and the roller and the
        desktop helper leave them out.
      </p>
    </div>
    <label class="w-full sm:w-80">
      <span class="sr-only">Find a perk</span>
      <input
        type="search"
        {...asTyped}
        bind:value={query}
        placeholder="Find by name, owner or effect"
        class="w-full rounded-md border border-rule bg-raised px-3 py-2 text-ink placeholder:text-quiet focus:border-quiet"
      />
    </label>
  </div>

  <!-- Not when the perks don't load: empty, it would only push what's said about that off a phone's
       screen. -->
  {#if shrine && (data || !loading.trouble)}
    <div class="mt-8">
      <ShrinePanel {shrine} {data} onPick={showShrinePerk} />
    </div>
  {/if}

  <div class="mt-6">
    <Tabs {tabs} bind:selected={() => side, showSide} prefix="perks" label="Side" />
  </div>

  <div role="tabpanel" id="perks-panel-{side}" aria-labelledby="perks-tab-{side}" class="mt-5">
    <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
      <fieldset class="flex flex-wrap gap-1 font-display text-lg">
        <legend class="sr-only">Show</legend>
        {#each showOptions as option (option.value)}
          {const selected = $derived(show === option.value)}
          <label
            class={[
              "cursor-pointer rounded-md px-3 py-1 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
              pressable,
              selected ? "bg-ink text-paper" : "text-quiet hover:bg-lifted hover:text-ink",
            ]}
          >
            <input
              type="radio"
              name="show"
              class="sr-only"
              value={option.value}
              checked={selected}
              onchange={() => (show = option.value)}
            />
            {option.label}
            {#if option.value === "banned" && bannedHere.length > 0}
              <span class="text-base tabular-nums opacity-80">{bannedHere.length}</span>
            {/if}
          </label>
        {/each}
      </fieldset>
      <label class="flex max-w-full items-center gap-2 text-quiet">
        Type
        <select
          bind:value={category}
          class="min-w-0 rounded-md border border-rule bg-raised px-2 py-1.5 text-ink focus:border-quiet"
        >
          <option value="">Any</option>
          {#each categories as name (name)}
            <option value={name}>{categoryLabel(name)}</option>
          {/each}
        </select>
      </label>
    </div>

    {#if sides}
      <div
        class="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-y border-rule py-3"
      >
        <p class="text-quiet tabular-nums">
          {#if settings.ready && rollable}
            {rollable.perks.length} of {entries.length}
            {role} perks can be rolled{rollableOnes}.
            {#if rollable.lacks}
              <span class="text-stain-text">
                {rollable.lacks === "theme"
                  ? `No type has ${PERK_SLOTS} left for a themed build`
                  : `That’s fewer than ${PERK_SLOTS}`}, so {role} rolls will fail. Unban some.
              </span>
            {/if}
          {/if}
        </p>
        {#if bannedHere.length > 0}
          {#if confirmClear}
            <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Unban all">
              <span class="text-ink">Unban all {bannedHere.length} {role} perks?</span>
              <button type="button" class={quietButton} onclick={clearBans}>Unban all</button>
              <button type="button" class={quietButton} onclick={() => (confirmClear = false)}>
                Keep them
              </button>
            </div>
          {:else}
            <button type="button" class={quietButton} onclick={() => (confirmClear = true)}>
              Unban all
            </button>
          {/if}
        {/if}
      </div>

      <h2 class="sr-only">{role === "killer" ? "Killer" : "Survivor"} perks</h2>
      {#if shown.length === 0}
        <div class="py-10 text-quiet">
          <p>
            {show === "banned" && !query && !category
              ? `No ${role} perks are banned.`
              : elsewhere
                ? `No ${role} perks match.`
                : "No perks match."}
          </p>
          <OtherSide
            count={elsewhere}
            what="{other} perk"
            tab="perks-tab-{other}"
            onShow={() => showSide(other)}
          />
          {#if filtered}
            <button
              type="button"
              class="mt-2 rounded text-left text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent"
              onclick={resetFilters}
            >
              Show all {role} perks
            </button>
          {/if}
        </div>
      {:else}
        <p class="sr-only" role="status">
          {filtered ? `${shown.length} perk${shown.length === 1 ? "" : "s"} shown.` : ""}
        </p>
        <!-- The list is the container, not each card: Firefox counts a card far off screen as empty
             when it is one itself (Mozilla bug 1979805). -->
        <ul class="@container/list mt-4 grid grid-cols-1 items-start gap-3 md:grid-cols-2">
          {#each shown as entry, i (entry.perk.id)}
            {const banned = $derived(settings.banned.has(entry.perk.id))}
            {const icon = $derived(iconUrl(data?.icons.perks[entry.perk.id]))}
            <li
              id={perkCard(entry.perk.id)}
              class={[
                "perk-card scroll-mt-24 rounded-lg border bg-raised p-4 transition-[border-color,opacity] duration-150",
                banned ? "border-stain/60" : "border-rule",
                target === entry.perk.id && "linked",
                targetAt >= 0 && Math.abs(i - targetAt) <= NEARBY && "near",
              ]}
            >
              <!-- With less room than a phone has (large text, a zoomed page), the name goes under
                   the picture and the button, on a row of its own. -->
              <div class="flex items-start gap-3 @max-[19rem]:flex-wrap @max-[19rem]:gap-x-2">
                <span
                  class={[
                    "relative grid size-16 shrink-0 place-items-center transition-[filter,opacity] duration-150",
                    banned && "opacity-50 grayscale",
                  ]}
                  aria-hidden="true"
                >
                  <span class="tile-frame size-[2.9rem] rotate-45" data-rarity="veryrare"></span>
                  {#if icon}
                    <img
                      src={icon}
                      alt=""
                      width="128"
                      height="128"
                      loading="lazy"
                      decoding="async"
                      class="relative size-16"
                    />
                  {/if}
                </span>
                <div
                  class="@container min-w-0 flex-1 @max-[19rem]:order-last @max-[19rem]:basis-full"
                >
                  <h3
                    class="font-display fit-2xl leading-tight font-semibold wrap-break-word text-ink @max-[19rem]/list:hyphens-from-10"
                    style:--widest={widestWord(entry.perk.name)}
                    lang={language.shown}
                    translate="no"
                  >
                    {entry.perk.name}
                  </h3>
                  <p class="text-sm text-quiet italic">
                    <PerkOwner owner={entry.owner} />{entry.perk.categories
                      .map((c) => `, ${categoryLabel(c).toLowerCase()}`)
                      .join("")}
                  </p>
                  {#if inShrine.has(entry.perk.id)}
                    <p class="mt-1 text-sm text-ink">In the Shrine of Secrets this week.</p>
                  {/if}
                  {#if banned || entry.disabled}
                    <p class="mt-1 text-sm">
                      {#if banned}<span class="text-stain-text">Banned: never rolled.</span>{/if}
                      {#if entry.disabled}
                        <span class="text-quiet">Turned off in the game for now.</span>
                      {/if}
                    </p>
                  {/if}
                </div>
                <button
                  type="button"
                  data-ban
                  disabled={!settings.ready}
                  class={[
                    "shrink-0 rounded-md border px-3 py-1 font-display text-base disabled:opacity-50 @max-[19rem]:ml-auto",
                    pressable,
                    banned
                      ? "border-stain/70 bg-stain/15 text-ink hover:bg-stain/30"
                      : "border-rule text-quiet hover:border-quiet hover:text-ink",
                  ]}
                  onclick={() => toggleBan(entry)}
                >
                  {banned ? "Unban" : "Ban"}<span class="sr-only">{` ${entry.perk.name}`}</span>
                </button>
              </div>
              <!-- Sanitized at build time to b, em, br, ul and li with no attributes. -->
              <div
                class="perk-text mt-3 text-sm leading-relaxed text-quiet @max-[19rem]/list:wrap-break-word @max-[19rem]/list:hyphens-from-10"
                lang={language.shown}
              >
                {@html entry.perk.descriptionHtml}
              </div>
              {#if !entry.disabled}
                <a
                  href="/roll/?perk={encodeURIComponent(entry.perk.id)}"
                  class="mt-3 inline-block font-display text-base text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent"
                >
                  Roll a loadout with it<span class="sr-only">{`: ${entry.perk.name}`}</span>
                </a>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    {:else}
      <div class="py-8">
        <TryAgain
          retry={loading}
          lost="The perks didn’t load."
          later="the perks come by themselves"
        />
        {#if !loading.trouble}
          <p class="text-quiet italic">Gathering the perks…</p>
        {/if}
      </div>
    {/if}
  </div>
</div>

<p class="sr-only" aria-live="polite">{announcement}</p>

<style>
  /* Long lists: let the browser skip laying out cards far off screen. */
  .perk-card {
    content-visibility: auto;
    contain-intrinsic-size: auto 14rem;
  }
  .near {
    content-visibility: visible;
  }
  /* The perk a link pointed at glows once. */
  .linked {
    animation: linked 1.6s ease-out 1;
  }
  @keyframes linked {
    from {
      border-color: var(--accent);
      box-shadow: 0 0 0 3px color-mix(in oklab, var(--accent) 35%, transparent);
    }
  }
  /* Calm motion, from the site's switch or the system's setting: the glow stays, still. */
  :global(:root[data-motion="off"]) .linked {
    animation: none;
    border-color: var(--accent);
  }
  @media (prefers-reduced-motion: reduce) {
    :global(:root:not([data-motion="on"])) .linked {
      animation: none;
      border-color: var(--accent);
    }
  }
</style>
