<script lang="ts">
  import {
    describeRollError,
    newSeed,
    PERK_SLOTS,
    rerollSlot,
    roll,
    type EngineIndex,
    type Loadout,
    type RoleChoice,
    type RollResult,
    type Slot,
  } from "@fogroll/engine";
  import { onMount } from "svelte";
  import OwnedDialog from "#lib/components/OwnedDialog.svelte";
  import SlotControls from "#lib/components/SlotControls.svelte";
  import { iconUrl, loadData, type Icons } from "#lib/data.ts";
  import { Settings } from "#lib/settings.svelte.ts";

  type Data =
    | { status: "loading" }
    | { status: "ready"; index: EngineIndex; icons: Icons }
    | { status: "failed"; message: string };

  const settings = new Settings();
  let data = $state.raw<Data>({ status: "loading" });
  let loadout = $state.raw<Loadout | null>(null);
  let problem = $state<string | null>(null);
  let notice = $state<string | null>(null);
  let characterLocked = $state(false);
  let perksLocked = $state(Array.from({ length: PERK_SLOTS }, () => false));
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
  const anyLocked = $derived(characterLocked || perksLocked.some(Boolean));
  /** Read out after each roll, since the new loadout otherwise changes silently. */
  const announcement = $derived(
    character && perks.length > 0
      ? `${character.name}, with ${perks.map(({ perk }) => perk.name).join(", ")}.`
      : "",
  );
  let rollButton: HTMLButtonElement | undefined = $state();
  /** Non-uniform stagger, so the perks clear one after another without feeling mechanical. */
  const STAGGER_MS = [0, 40, 70, 95];

  onMount(() => {
    settings.load();
    loadData().then(
      (loaded) => {
        data = { status: "ready", ...loaded };
        rollAll();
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

  function apply(result: RollResult) {
    if (!result.ok) {
      problem = describeRollError(result.error);
      return;
    }
    problem = null;
    loadout = result.loadout;
    notice =
      result.ignoredLocks.length > 0
        ? "Some locked slots no longer fit your settings, so they were rolled again."
        : null;
  }

  function rollAll() {
    if (!index) return;
    const locks = loadout
      ? {
          characterId: characterLocked ? loadout.characterId : null,
          perkIds: loadout.perkIds.map((id, slot) => (perksLocked[slot] ? id : null)),
        }
      : {};
    apply(roll(index, settings.rollSettings, newSeed(), locks));
  }

  function rerollOne(slot: Slot) {
    if (!index || !loadout) return;
    apply(rerollSlot(index, settings.rollSettings, loadout, slot, newSeed()));
  }

  function chooseRole(role: RoleChoice) {
    settings.setRole(role);
    // Locks pin the role, so switching to the other side starts from a clean slate.
    if (loadout && role !== "any" && role !== loadout.role) unlockAll();
    rollAll();
  }

  function unlockAll() {
    characterLocked = false;
    perksLocked = perksLocked.map(() => false);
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
      characterLocked ? "border-accent" : "border-transparent",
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
      locked={characterLocked}
      onToggleLock={() => (characterLocked = !characterLocked)}
      onReroll={() => rerollOne("character")}
    />
  </section>

  <ul class="mt-10 grid gap-x-10 md:grid-cols-2" aria-label="Perks">
    <!--
      Keyed by slot, with only the perk's content re-created when it changes: the slot buttons
      stay in place, so keyboard focus survives a re-roll.
    -->
    {#each perks as { perk, slot } (slot)}
      {const locked = $derived(perksLocked[slot] ?? false)}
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
          onToggleLock={() => (perksLocked[slot] = !perksLocked[slot])}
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
