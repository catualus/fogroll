<script lang="ts">
  import {
    ADDON_SLOTS,
    addonSlot,
    decodeLoadout,
    describeRollError,
    encodeLoadout,
    lockLoadout,
    newSeed,
    NO_ITEM,
    PERK_SLOTS,
    rerollSlot,
    roll,
    type EngineIndex,
    type Loadout,
    type RoleChoice,
    type RollResult,
    type Slot,
  } from "@fogroll/engine";
  import type { Rarity } from "@fogroll/schema";
  import { goto } from "$app/navigation";
  import { onMount, tick } from "svelte";
  import OwnedDialog from "#lib/components/OwnedDialog.svelte";
  import SlotControls from "#lib/components/SlotControls.svelte";
  import { iconUrl, loadData, type Icons } from "#lib/data.ts";
  import { itemTypeLabel, rarityLabel } from "#lib/labels.ts";
  import { Settings } from "#lib/settings.svelte.ts";

  type Data =
    | { status: "loading" }
    | { status: "ready"; index: EngineIndex; icons: Icons }
    | { status: "failed"; message: string };

  /** One cell of the item, add-ons and offering row. */
  interface Extra {
    /** Null when it can't be locked or re-rolled: a killer's power, an empty add-on slot. */
    slot: Slot | null;
    /** For screen readers: "item", "add-on 2", ... */
    label: string;
    /** Changes when the content does, to replay the fog-clear. */
    key: string;
    shape: "square" | "hexagon";
    name: string;
    detail: string;
    /** Null for an empty slot. */
    rarity: Rarity | null;
    icon: string | null;
  }

  const ALL_SLOTS: readonly Slot[] = [
    "character",
    ...Array.from({ length: PERK_SLOTS }, (_, i) => i),
    "item",
    ...Array.from({ length: ADDON_SLOTS }, (_, i) => addonSlot(i)),
    "offering",
  ];

  const settings = new Settings();
  let data = $state.raw<Data>({ status: "loading" });
  let loadout = $state.raw<Loadout | null>(null);
  let problem = $state<string | null>(null);
  let notice = $state<string | null>(null);
  /** The slots the person locked. Replaced, never mutated. */
  let pinned = $state.raw<ReadonlySet<Slot>>(new Set());
  let copied = $state(false);
  let settingsDialog: OwnedDialog | undefined = $state();

  const index = $derived(data.status === "ready" ? data.index : null);
  const icons = $derived(data.status === "ready" ? data.icons : null);
  const character = $derived(
    index && loadout ? index.snapshot.characters[loadout.characterId] : undefined,
  );
  const perks = $derived(
    index && loadout
      ? loadout.perkIds.flatMap((id, slot) => {
          const perk = index.snapshot.perks[id];
          return perk ? [{ perk, slot }] : [];
        })
      : [],
  );

  const extras = $derived.by((): Extra[] => {
    if (!index || !loadout || !character) return [];
    const { snapshot } = index;
    const cells: Extra[] = [];
    let noAddons: string;
    if (loadout.role === "killer") {
      const power = character.powerId ? snapshot.powers[character.powerId] : undefined;
      cells.push({
        slot: null,
        label: "power",
        key: power?.id ?? "power",
        shape: "square",
        name: power?.name ?? "Power",
        detail: `${character.name}’s power`,
        rarity: "none",
        icon: iconUrl(power && icons?.powers[power.id]),
      });
      noAddons = "No add-ons fit this power";
    } else {
      const item = loadout.itemId ? snapshot.items[loadout.itemId] : undefined;
      cells.push(
        item
          ? {
              slot: "item",
              label: "item",
              key: item.id,
              shape: "square",
              name: item.name,
              detail: rarityLabel(item.rarity, itemTypeLabel(item.itemType)),
              rarity: item.rarity,
              icon: iconUrl(icons?.items[item.id]),
            }
          : {
              slot: "item",
              label: "item",
              key: NO_ITEM,
              shape: "square",
              name: "No item",
              detail: "Going in empty-handed",
              rarity: null,
              icon: null,
            },
      );
      noAddons = item
        ? `${itemTypeLabel(item.itemType).replace(/^./, (c) => c.toUpperCase())}s take no add-ons`
        : "No item to put one on";
    }
    const anyAddon = loadout.addonIds.some((id) => id !== null);
    loadout.addonIds.forEach((id, i) => {
      const addon = id ? snapshot.addons[id] : undefined;
      cells.push(
        addon
          ? {
              slot: addonSlot(i),
              label: `add-on ${i + 1}`,
              key: addon.id,
              shape: "square",
              name: addon.name,
              detail: rarityLabel(addon.rarity, "add-on"),
              rarity: addon.rarity,
              icon: iconUrl(icons?.addons[addon.id]),
            }
          : {
              slot: null,
              label: `add-on ${i + 1}`,
              key: `none-${i}`,
              shape: "square",
              name: "No add-on",
              detail: anyAddon ? "No other add-on fits" : noAddons,
              rarity: null,
              icon: null,
            },
      );
    });
    const offering = loadout.offeringId ? snapshot.offerings[loadout.offeringId] : undefined;
    cells.push(
      offering
        ? {
            slot: "offering",
            label: "offering",
            key: offering.id,
            shape: "hexagon",
            name: offering.name,
            detail: rarityLabel(offering.rarity, "offering"),
            rarity: offering.rarity,
            icon: iconUrl(icons?.offerings[offering.id]),
          }
        : {
            slot: null,
            label: "offering",
            key: "none",
            shape: "hexagon",
            name: "No offering",
            detail: "None fit your settings",
            rarity: null,
            icon: null,
          },
    );
    return cells;
  });

  const anyLocked = $derived(pinned.size > 0);
  /** Read out after each roll, since the new loadout otherwise changes silently. */
  /** The slot the last single re-roll changed, so only that is read out; null after a full roll. */
  let rerolled = $state<Slot | null>(null);
  const announcement = $derived.by(() => {
    if (!character || perks.length === 0) return "";
    // Re-rolling the character or item can change other slots too, so those read it all.
    if (typeof rerolled === "number") {
      const perk = perks.find(({ slot }) => slot === rerolled)?.perk;
      if (perk) return `Perk ${rerolled + 1}: ${perk.name}.`;
    } else if (rerolled !== null && rerolled !== "character" && rerolled !== "item") {
      const extra = extras.find((e) => e.slot === rerolled);
      if (extra) return `${extra.label.replace(/^./, (c) => c.toUpperCase())}: ${extra.name}.`;
    }
    const kept = extras.filter((e) => e.rarity !== null).map((e) => e.name);
    return (
      `${character.name}, with ${perks.map(({ perk }) => perk.name).join(", ")}.` +
      (kept.length > 0 ? ` ${kept.join(", ")}.` : "")
    );
  });
  let rollButton: HTMLButtonElement | undefined = $state();
  /** Non-uniform stagger, so the perks clear one after another without feeling mechanical. */
  const STAGGER_MS = [0, 40, 70, 95];
  const EXTRA_STAGGER_MS = [110, 125, 138, 148];

  onMount(() => {
    settings.load();
    loadData().then(
      (loaded) => {
        data = { status: "ready", ...loaded };
        // A shared link opens its loadout; otherwise start with a fresh roll.
        const linked = decodeLoadout(location.search);
        if (linked) {
          apply(roll(loaded.index, settings.rollSettings, newSeed(), linked), new Set(), true);
        } else {
          rollAll();
        }
      },
      (error: unknown) => {
        data = {
          status: "failed",
          message:
            error instanceof Error
              ? `${error.message} Reload the page to try again.`
              : "Couldn't load game data. Reload the page to try again.",
        };
      },
    );
  });

  /**
   * Shows a roll's result. `kept` holds the ids the person locked: if the engine had to drop one,
   * say so (dropping a slot that was only kept, like an offering the new killer can't burn, is
   * expected). A link reports every dropped id: the game no longer has it.
   */
  function apply(result: RollResult, kept: ReadonlySet<string>, fromLink = false) {
    if (!result.ok) {
      problem = describeRollError(result.error);
      return;
    }
    problem = null;
    loadout = result.loadout;
    copied = false;
    const dropped = fromLink
      ? result.ignoredLocks
      : result.ignoredLocks.filter((id) => kept.has(id));
    notice =
      dropped.length === 0
        ? null
        : fromLink
          ? "Parts of this link aren’t in the game anymore, so those slots were rolled fresh."
          : "Some locked slots no longer fit your settings, so they were rolled again.";
    // The address bar always holds this loadout's link, without adding history entries.
    void goto(`?${encodeLoadout(result.loadout)}`, { shallow: true, replace: true });
  }

  /** The ids in the slots the person locked. */
  function pinnedIds(): Set<string> {
    if (!loadout) return new Set();
    const locks = lockLoadout(loadout, new Set(ALL_SLOTS.filter((s) => !pinned.has(s))));
    const ids = [
      locks.characterId,
      ...(locks.perkIds ?? []),
      locks.itemId,
      ...(locks.addonIds ?? []),
      locks.offeringId,
    ];
    return new Set(ids.filter((id): id is string => typeof id === "string"));
  }

  function rollAll() {
    if (!index) return;
    rerolled = null;
    const free = new Set(ALL_SLOTS.filter((s) => !pinned.has(s)));
    const locks = loadout ? lockLoadout(loadout, free) : {};
    apply(roll(index, settings.rollSettings, newSeed(), locks), pinnedIds());
  }

  function valueIn(l: Loadout, slot: Slot): string | null {
    if (slot === "character") return l.characterId;
    if (slot === "item") return l.itemId ?? NO_ITEM;
    if (slot === "offering") return l.offeringId;
    if (typeof slot === "number") return l.perkIds[slot] ?? null;
    return l.addonIds[Number(slot.slice("addon-".length))] ?? null;
  }

  function rerollOne(slot: Slot | null) {
    if (!index || !loadout || slot === null) return;
    const before = loadout;
    rerolled = slot;
    apply(rerollSlot(index, settings.rollSettings, before, slot, newSeed(), pinned), pinnedIds());
    // Say why a re-roll changed nothing, rather than leave the button looking broken.
    if (loadout !== before && valueIn(loadout, slot) === valueIn(before, slot)) {
      const addonPinned = [...pinned].some((s) => typeof s === "string" && s.startsWith("addon-"));
      notice =
        slot === "character" && before.role === "killer" && addonPinned
          ? "The locked add-ons belong to this killer’s power. Unlock them to change killer."
          : "Nothing else fits this slot with your settings.";
    }
  }

  function togglePin(slot: Slot | null) {
    if (slot === null) return;
    const next = new Set(pinned);
    if (!next.delete(slot)) next.add(slot);
    pinned = next;
  }

  const COPY_FAILED = "Couldn’t copy the link. Copy it from your browser’s address bar instead.";

  let copiedTimer: ReturnType<typeof setTimeout> | undefined;

  async function copyLink() {
    if (!loadout) return;
    const link = `${location.origin}${location.pathname}?${encodeLoadout(loadout)}`;
    try {
      await navigator.clipboard.writeText(link);
      // Off, then on once the DOM has caught up, so a second copy is read out again.
      copied = false;
      await tick();
      copied = true;
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => (copied = false), 2500);
      if (notice === COPY_FAILED) notice = null;
    } catch {
      notice = COPY_FAILED;
    }
  }

  function chooseRole(role: RoleChoice) {
    settings.setRole(role);
    // Locks pin the role, so switching to the other side starts from a clean slate.
    if (loadout && role !== "any" && role !== loadout.role) unlockAll();
    rollAll();
  }

  function unlockAll() {
    pinned = new Set();
  }

  /** Points of a flat-topped hexagon centred in a 48×48 box. */
  function hexagon(radius: number): string {
    return Array.from({ length: 6 }, (_, i) => {
      const angle = (Math.PI / 3) * i;
      const x = 24 + radius * Math.cos(angle);
      const y = 24 + radius * Math.sin(angle);
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    }).join(" ");
  }

  function ownerLabel(ownerId: string | null): string {
    if (ownerId === null) return "General perk";
    const owner = index?.snapshot.characters[ownerId];
    return owner ? `${owner.name}’s perk` : "Unique perk";
  }

  function originLabel(role: string, dlcId: string | null): string {
    const who = role === "killer" ? "Killer" : "Survivor";
    if (dlcId === null || !index) return `${who} from the base game`;
    const dlc = index.snapshot.dlc[dlcId]?.name;
    return dlc ? `${who} from ${dlc}` : `${who} from a DLC`;
  }

  const roles: { value: RoleChoice; label: string }[] = [
    { value: "any", label: "Either side" },
    { value: "survivor", label: "Survivor" },
    { value: "killer", label: "Killer" },
  ];

  const pressable =
    "transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97]";
</script>

<h1 class="sr-only">Dead by Daylight loadout randomizer</h1>

<div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
  <fieldset class="flex gap-1 font-display text-lg" disabled={!settings.ready}>
    <legend class="sr-only">Play as</legend>
    {#each roles as option (option.value)}
      {const selected = $derived(settings.ready && settings.role === option.value)}
      <label
        class={[
          "cursor-pointer rounded-md px-3 py-1 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
          pressable,
          selected ? "bg-ink text-paper" : "text-quiet hover:bg-raised hover:text-ink",
        ]}
      >
        <input
          type="radio"
          name="role"
          class="sr-only"
          value={option.value}
          checked={selected}
          onchange={() => chooseRole(option.value)}
        />
        {option.label}
      </label>
    {/each}
  </fieldset>

  <div class="flex items-center gap-2 font-display text-lg">
    {#if anyLocked}
      <button
        type="button"
        class={["rounded-md px-3 py-1.5 text-quiet hover:bg-raised hover:text-ink", pressable]}
        onclick={() => {
          unlockAll();
          // This button disappears once nothing is locked; keep focus somewhere useful.
          rollButton?.focus();
        }}
      >
        Unlock all
      </button>
    {/if}
    <button
      type="button"
      class={[
        "min-w-[6.5rem] rounded-md px-3 py-1.5 text-quiet hover:bg-raised hover:text-ink disabled:opacity-50",
        pressable,
      ]}
      disabled={!loadout}
      onclick={copyLink}
    >
      {copied ? "Link copied" : "Copy link"}
    </button>
    <button
      type="button"
      class={[
        "rounded-md border border-rule px-3.5 py-1.5 text-ink hover:border-quiet hover:bg-raised disabled:opacity-50",
        pressable,
      ]}
      disabled={!index}
      onclick={() => settingsDialog?.open()}
    >
      Settings
    </button>
    <!-- On phones this becomes a bar pinned to the bottom of the screen, always in thumb reach. -->
    <div
      class="max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-10 max-sm:border-t max-sm:border-rule max-sm:bg-paper/95 max-sm:px-5 max-sm:pt-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:backdrop-blur-sm"
    >
      <button
        type="button"
        class={[
          "min-w-36 rounded-md bg-accent px-5 py-1.5 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50 max-sm:w-full max-sm:py-3",
          pressable,
        ]}
        disabled={!index}
        bind:this={rollButton}
        onclick={rollAll}
      >
        {anyLocked ? "Roll the rest" : "Roll"}
      </button>
    </div>
  </div>
</div>

<p class="sr-only" aria-live="polite">{announcement}</p>
<p class="sr-only" aria-live="polite">{copied ? "Link copied." : ""}</p>

<div aria-live="polite" class="mt-6 max-w-[70ch] space-y-2 empty:hidden">
  {#if data.status === "failed"}
    <p class="border-l-4 border-accent bg-raised px-4 py-3">{data.message}</p>
  {/if}
  {#if problem}
    <p class="border-l-4 border-accent bg-raised px-4 py-3">{problem}</p>
  {/if}
  {#if notice}
    <p class="border-l-4 border-rule bg-raised px-4 py-3 text-quiet">{notice}</p>
  {/if}
</div>

{#if data.status === "loading"}
  <p class="mt-16 text-quiet italic">Loading game data…</p>
{:else if loadout && character}
  <section
    aria-label="Character"
    class={[
      // The lock bar hangs in the page gutter, so the name lines up with the perk rules below.
      "mt-10 -ml-5 flex items-start gap-5 border-l-4 py-1 pl-4 transition-[border-color] duration-150 sm:-ml-6 sm:pl-5",
      pinned.has("character") ? "border-accent" : "border-transparent",
    ]}
  >
    {#key character.id}
      {const portrait = $derived(iconUrl(icons?.characters[character.id]))}
      <div class="fog-clear flex min-w-0 flex-1 items-center gap-4 sm:gap-6">
        <!--
          The portraits are busts on transparency that fade out at the bottom, so they stand
          straight on the page, rising out of the fog. Licensed characters (and any gap) get a
          generic silhouette, never their art.
        -->
        <span class="grid size-24 shrink-0 place-items-end sm:size-40" aria-hidden="true">
          {#if portrait}
            <img src={portrait} alt="" width="320" height="320" class="size-full" />
          {:else}
            <svg
              viewBox="0 0 64 64"
              class="size-4/5 justify-self-center text-rule"
              fill="currentColor"
            >
              <circle cx="32" cy="25" r="12" />
              <path d="M8 64c0-15 10.7-24 24-24s24 9 24 24z" />
            </svg>
          {/if}
        </span>
        <div class="min-w-0">
          <h2
            class="font-display text-5xl leading-[0.95] font-semibold tracking-tight text-ink sm:text-7xl"
            translate="no"
          >
            {character.name}
          </h2>
          <p class="mt-2 text-lg text-quiet italic">
            {originLabel(character.role, character.dlcId)}
          </p>
        </div>
      </div>
    {/key}
    <SlotControls
      label="character"
      locked={pinned.has("character")}
      onToggleLock={() => togglePin("character")}
      onReroll={() => rerollOne("character")}
    />
  </section>

  <ul class="mt-10 grid gap-x-10 md:grid-cols-2" aria-label="Perks">
    <!--
      Keyed by slot, with only the perk's content re-created when it changes: the slot buttons
      stay in place, so keyboard focus survives a re-roll.
    -->
    {#each perks as { perk, slot } (slot)}
      {const locked = $derived(pinned.has(slot))}
      {const delay = $derived(`${STAGGER_MS[slot] ?? 0}ms`)}
      {const icon = $derived(iconUrl(icons?.perks[perk.id]))}
      <li
        class="grid grid-cols-[auto_minmax(0,1fr)_auto] content-start items-start gap-x-4 border-t border-rule py-5"
      >
        {#key perk.id}
          <!--
            The perk slot: a dark diamond tile, like the game's, with the perk's line art on top
            (the art is pale and transparent, so it needs the tile). A lock adds a red ring.
          -->
          <span
            class="fog-clear relative row-span-2 grid size-12 place-items-center sm:size-16"
            style:--delay={delay}
            aria-hidden="true"
          >
            <span
              class={[
                "absolute size-[2.15rem] rotate-45 border border-tile-rim bg-tile outline-2 outline-offset-[3px] transition-[outline-color] duration-150 sm:size-[2.85rem]",
                locked ? "outline-accent" : "outline-transparent",
              ]}
            ></span>
            {#if icon}
              <img src={icon} alt="" width="128" height="128" class="relative size-12 sm:size-16" />
            {/if}
          </span>
          <div class="fog-clear min-w-0" style:--delay={delay}>
            <h3 class="font-display text-2xl leading-tight font-semibold text-ink" translate="no">
              {perk.name}
            </h3>
            <p class="text-quiet italic">{ownerLabel(perk.ownerId)}</p>
          </div>
        {/key}
        <SlotControls
          label={`perk ${slot + 1}, ${perk.name}`}
          {locked}
          onToggleLock={() => togglePin(slot)}
          onReroll={() => rerollOne(slot)}
        />
        {#key perk.id}
          <!-- Sanitized at build time to b, em, br, ul and li with no attributes. -->
          <div
            class="fog-clear perk-text col-span-2 col-start-2 mt-3 max-w-[60ch] leading-relaxed text-quiet"
            style:--delay={delay}
          >
            {@html perk.descriptionHtml}
          </div>
        {/key}
      </li>
    {/each}
  </ul>

  <ul
    class="mt-8 grid gap-x-10 md:grid-cols-2"
    aria-label={loadout.role === "killer"
      ? "Power, add-ons and offering"
      : "Item, add-ons and offering"}
  >
    <!-- Keyed by position, like the perks, so focus survives a re-roll. -->
    {#each extras as extra, i (i)}
      {const locked = $derived(extra.slot !== null && pinned.has(extra.slot))}
      {const delay = $derived(`${EXTRA_STAGGER_MS[i] ?? 0}ms`)}
      <li
        class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 border-t border-rule py-4"
      >
        {#key extra.key}
          <!--
            Squares for items and add-ons, a hexagon for the offering, as in the game; tinted by
            rarity. An empty slot is a dashed outline. A lock adds a red ring.
          -->
          <span
            class="fog-clear relative grid size-12 shrink-0 place-items-center"
            style:--delay={delay}
            aria-hidden="true"
          >
            {#if extra.shape === "hexagon"}
              <svg viewBox="0 0 48 48" class="absolute inset-0 size-12">
                <polygon
                  points={hexagon(23)}
                  class={[
                    "fill-none stroke-2 transition-[stroke] duration-150",
                    locked ? "stroke-accent" : "stroke-transparent",
                  ]}
                />
                <polygon
                  points={hexagon(18.5)}
                  data-rarity={extra.rarity}
                  class={extra.rarity === null
                    ? "fill-none stroke-rule [stroke-dasharray:3_3]"
                    : "rarity-tile stroke-tile-rim"}
                />
              </svg>
            {:else}
              <span
                data-rarity={extra.rarity}
                class={[
                  "absolute size-10 rounded-[3px] border outline-2 outline-offset-[3px] transition-[outline-color] duration-150",
                  extra.rarity === null
                    ? "border-dashed border-rule"
                    : "rarity-tile border-tile-rim",
                  locked ? "outline-accent" : "outline-transparent",
                ]}
              ></span>
            {/if}
            {#if extra.icon}
              <img src={extra.icon} alt="" width="128" height="128" class="relative size-11" />
            {/if}
          </span>
          <div class="fog-clear min-w-0" style:--delay={delay}>
            {#if extra.rarity === null}
              <p class="font-display text-xl leading-tight font-semibold text-quiet">
                {extra.name}
              </p>
            {:else}
              <h3 class="font-display text-xl leading-tight font-semibold text-ink" translate="no">
                {extra.name}
              </h3>
            {/if}
            <p class="text-sm text-quiet italic">{extra.detail}</p>
          </div>
        {/key}
        {#if extra.slot !== null}
          <SlotControls
            label={`${extra.label}, ${extra.name}`}
            {locked}
            onToggleLock={() => togglePin(extra.slot)}
            onReroll={() => rerollOne(extra.slot)}
          />
        {/if}
      </li>
    {/each}
  </ul>
{/if}

{#if index}
  <OwnedDialog
    bind:this={settingsDialog}
    snapshot={index.snapshot}
    {settings}
    onClose={() => {
      if (!loadout) rollAll();
    }}
  />
{/if}
