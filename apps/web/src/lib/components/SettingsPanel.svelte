<script lang="ts">
  import { REPEAT_WINDOW, type Challenge, type ExtraFilters, type PerkPool } from "@fogroll/engine";
  import type { Role, Snapshot } from "@fogroll/schema";
  import { focusOn, showPanel, unring } from "@fogroll/theme/focus.ts";
  import { iconUrl, language, type Icons } from "../data.svelte.ts";
  import { tick } from "svelte";
  import { chapters, matches, roster } from "../roster.ts";
  import { asTyped } from "../search.ts";
  import type { Settings } from "../settings.svelte.ts";
  import { ownedFromSteam, STEAM_OWNED_URL, steamOwnedApps, steamOwnership } from "../steam.ts";
  import type { SiteSync } from "../sync.svelte.ts";
  import CharacterGrid from "./CharacterGrid.svelte";
  import ConfirmButton from "./ConfirmButton.svelte";
  import Portrait from "./Portrait.svelte";
  import SyncPanel from "./SyncPanel.svelte";
  import Tabs from "./Tabs.svelte";

  interface Props {
    snapshot: Snapshot;
    /** The same with the English names, for the searches. */
    english: Snapshot;
    icons: Icons;
    settings: Settings;
    sync: SiteSync;
    /** Whether this browser deletes what it saves after a while (see forgetful.svelte.ts). */
    forgets: boolean;
    onClose: () => void;
  }

  let { snapshot, english, icons, settings, sync, forgets, onClose }: Props = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let tab = $state("rolling");
  let query = $state("");

  export function open(at?: "rolling" | "sync" | "banned" | Role) {
    if (at) tab = at;
    // Already open: a sync link pasted while it was.
    if (dialog?.open) return;
    query = "";
    showPanel(dialog);
  }

  /** Banned or skipped ids, grouped by kind and named, for the Bans tab. */
  function grouped(ids: ReadonlySet<string>) {
    const kinds = [
      { title: "Characters", record: snapshot.characters },
      { title: "Perks", record: snapshot.perks },
      { title: "Items", record: snapshot.items },
      { title: "Add-ons", record: snapshot.addons },
      { title: "Offerings", record: snapshot.offerings },
    ] as const;
    const groups = kinds.map((kind) => ({
      title: kind.title as string,
      entries: [...ids]
        .flatMap((id) => {
          const found = (kind.record as Record<string, { name: string } | undefined>)[id];
          return found ? [{ id, name: found.name }] : [];
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    }));
    // Ids no longer in the game still count as banned; they're listed so they can go.
    const known = new Set(groups.flatMap((g) => g.entries.map((e) => e.id)));
    const gone = [...ids].filter((id) => !known.has(id)).map((id) => ({ id, name: id }));
    if (gone.length > 0) groups.push({ title: "No longer in the game", entries: gone });
    return groups.filter((g) => g.entries.length > 0);
  }
  const bannedGroups = $derived(grouped(settings.banned));
  const skippedGroups = $derived(grouped(settings.avoided));

  const allIds = $derived(Object.keys(snapshot.characters));
  const sides = $derived({
    survivor: roster(snapshot, "survivor", english),
    killer: roster(snapshot, "killer", english),
  });
  const chapterList = $derived(chapters(snapshot));

  function ownedOf(role: Role) {
    const all = sides[role];
    return { owned: all.filter((e) => settings.isOwned(e.character.id)).length, total: all.length };
  }
  const counts = $derived({ survivor: ownedOf("survivor"), killer: ownedOf("killer") });

  const tabs = $derived([
    { id: "rolling", label: "Rolling" },
    {
      id: "survivor",
      label: "Survivors",
      count: `${counts.survivor.owned}/${counts.survivor.total}`,
    },
    { id: "killer", label: "Killers", count: `${counts.killer.owned}/${counts.killer.total}` },
    { id: "chapters", label: "Chapters" },
    { id: "banned", label: "Bans", count: String(settings.banned.size + settings.avoided.size) },
    { id: "sync", label: "Sync" },
  ]);

  /** What the last "Own all" or "Own none" changed, and on which tab, to offer an undo. */
  let marked = $state.raw<{ tab: string; ids: string[]; owned: boolean } | null>(null);
  let undone = $state(false);

  /** Marks many characters at once, remembering the ones that changed. */
  function markMany(ids: readonly string[], owned: boolean) {
    const changed = ids.filter((id) => settings.isOwned(id) !== owned);
    undone = false;
    marked = changed.length > 0 ? { tab, ids: changed, owned } : null;
    if (marked) settings.setOwned(changed, owned, allIds);
  }

  function undoMany() {
    if (!marked) return;
    settings.setOwned(marked.ids, !marked.owned, allIds);
    undone = true;
  }

  function setIndeterminate(value: boolean) {
    return (node: HTMLInputElement) => {
      node.indeterminate = value;
    };
  }

  const pools: { value: PerkPool; label: string; hint: string }[] = [
    { value: "all", label: "Every perk", hint: "Any perk in the game, owned or not." },
    {
      value: "owned",
      label: "Only perks you can equip",
      hint: "Perks of the characters you own, plus the general perks.",
    },
  ];

  const challenges: { value: Challenge; label: string; hint: string }[] = [
    { value: "none", label: "No challenge", hint: "Four perks, any mix." },
    {
      value: "themed",
      label: "Themed build",
      hint: "All four perks from one category, like Tracking or Concealment.",
    },
    {
      value: "adept",
      label: "Adept",
      hint: "Only the character's own three perks, as for their Adept achievement.",
    },
    {
      value: "general",
      label: "General perks only",
      hint: "Only the perks every character starts with.",
    },
    { value: "fewer", label: "Fewer perks", hint: "Somewhere from no perks to three." },
  ];

  const filterOptions: { key: keyof ExtraFilters; label: string; hint: string }[] = [
    {
      key: "bloodwebOnly",
      label: "Only bloodweb items",
      hint: "Leave out event items you can't normally get.",
    },
    {
      key: "allowNoItem",
      label: "Sometimes no item",
      hint: "Survivors can roll going in empty-handed, about as often as any one item.",
    },
    {
      key: "skipRetired",
      label: "Skip retired offerings",
      hint: "Leave out offerings that are no longer in the game.",
    },
    {
      key: "skipEvents",
      label: "Skip event offerings",
      hint: "Leave out anniversary cakes and others that only come with an event. Untick it if you have some left.",
    },
  ];

  // Filling in owned chapters from a paste of Steam's owned-apps page (see steam.ts).
  let steamOpen = $state(false);
  let steamText = $state("");
  /** What the last fill-in did, until the box is opened again. */
  let steamDone = $state("");
  let steamToggle: HTMLButtonElement | undefined = $state();
  const steamApps = $derived(steamText.trim() ? steamOwnedApps(steamText) : undefined);
  const steamResult = $derived(
    steamApps && steamApps.size > 0 ? steamOwnership(snapshot, chapterList, steamApps) : null,
  );
  const chaptersWord = (n: number) => `${n} ${n === 1 ? "chapter" : "chapters"}`;

  /** Also untick chapters Steam sells but doesn't list (off: they may be bought in the game). */
  let steamUntick = $state(false);
  /** Who was owned before the last fill-in, for Undo. */
  let steamBefore = $state.raw<string[] | null>(null);

  function toggleSteam() {
    steamOpen = !steamOpen;
    steamText = "";
    steamUntick = false;
    steamDone = "";
    steamBefore = null;
  }

  function applySteam() {
    if (!steamResult) return;
    steamBefore = allIds.filter((id) => settings.isOwned(id));
    const ids = ownedFromSteam(chapterList, steamResult, (id) => settings.isOwned(id), {
      untickMissing: steamUntick,
    });
    settings.setOwnedExactly(ids, allIds);
    steamDone = `Done: you own the base game and ${chaptersWord(steamResult.owned.length)} from Steam.`;
    steamText = "";
    steamOpen = false;
    // The button that was pressed is gone; put focus back where the box opened.
    void tick().then(() => focusOn(steamToggle));
  }

  function undoSteam() {
    if (!steamBefore) return;
    settings.setOwnedExactly(steamBefore, allIds);
    steamBefore = null;
    steamDone = "Undone: your characters are as they were before.";
    void tick().then(() => focusOn(steamToggle));
  }

  const smallButton =
    "rounded-md border border-rule px-2.5 py-1 font-display text-base text-quiet transition-colors hover:border-quiet hover:text-ink";
</script>

{#snippet undoMarked()}
  <div role="status">
    {#if marked?.tab === tab}
      <p class="mt-2 flex flex-wrap items-center gap-x-3 text-sm">
        {#if undone}
          Undone: they’re as they were before.
        {:else}
          Marked {marked.ids.length}
          {marked.ids.length === 1 ? "character" : "characters"} as
          {marked.owned ? "owned" : "not owned"}.
          <button type="button" class="text-accent underline underline-offset-2" onclick={undoMany}>
            Undo
          </button>
        {/if}
      </p>
    {/if}
  </div>
{/snippet}

{#snippet idGroups(
  groups: { title: string; entries: { id: string; name: string }[] }[],
  undo: string,
  onUndo: (id: string) => void,
)}
  {#if groups.length === 0}
    <p class="mt-3 text-quiet italic">Nothing here.</p>
  {/if}
  {#each groups as group (group.title)}
    <h4 class="mt-4 font-display text-lg text-quiet">{group.title}</h4>
    <ul class="mt-1 divide-y divide-rule rounded-md border border-rule">
      {#each group.entries as entry (entry.id)}
        <li class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1.5">
          <span
            class="min-w-0 flex-[1_1_8rem] wrap-break-word"
            lang={language.shown}
            translate="no"
          >
            {entry.name}
          </span>
          <button type="button" class={smallButton} onclick={() => onUndo(entry.id)}>
            {undo}<span class="sr-only">{` ${entry.name}`}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/each}
{/snippet}

<!-- A click on the dimmed backdrop (the dialog itself, outside its content) closes it. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={dialog}
  onclose={() => {
    unring();
    onClose();
  }}
  onclick={(event) => {
    if (event.target === dialog) dialog?.close();
  }}
  class="panel m-0 ml-auto h-dvh max-h-dvh w-[min(44rem,100vw)] max-w-none border-l border-rule bg-paper p-0 text-ink"
  aria-labelledby="settings-title"
>
  <div class="flex h-full flex-col">
    <div class="panel-head flex items-center justify-between gap-4 px-(--side) pt-5 pb-3">
      <h2 id="settings-title" class="font-display text-3xl font-semibold max-[15rem]:text-2xl">
        Settings
      </h2>
      <button
        type="button"
        class="shrink-0 rounded-md bg-ink px-4 py-1 font-display text-lg text-paper transition-transform duration-150 ease-out active:scale-[0.97] max-[15rem]:px-3"
        onclick={() => dialog?.close()}
      >
        Done
      </button>
    </div>

    <div class="px-(--side)">
      <Tabs {tabs} bind:selected={tab} prefix="settings" label="Settings sections" />
    </div>

    <div class="panel-list flex-1 overflow-y-auto overscroll-contain px-(--side) py-6">
      {#if tab === "rolling"}
        <div
          role="tabpanel"
          id="settings-panel-rolling"
          aria-labelledby="settings-tab-rolling"
          class="space-y-8"
        >
          <fieldset>
            <legend class="font-display text-xl font-semibold">Perks to roll</legend>
            <div class="mt-3 grid gap-2 sm:grid-cols-2">
              {#each pools as pool (pool.value)}
                {const selected = $derived(settings.perkPool === pool.value)}
                <label
                  class={[
                    "cursor-pointer rounded-md border-2 px-4 py-3 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                    selected ? "border-accent bg-raised" : "border-rule hover:border-quiet",
                  ]}
                >
                  <input
                    type="radio"
                    name="perk-pool"
                    class="sr-only"
                    value={pool.value}
                    checked={selected}
                    aria-labelledby="pool-{pool.value}"
                    aria-describedby="pool-{pool.value}-hint"
                    onchange={() => settings.setPerkPool(pool.value)}
                  />
                  <span id="pool-{pool.value}" class="block font-display text-lg font-semibold">
                    {pool.label}
                  </span>
                  <span id="pool-{pool.value}-hint" class="block text-sm text-quiet">
                    {pool.hint}
                  </span>
                </label>
              {/each}
            </div>
            <p class="mt-3 text-sm text-quiet">
              <span class="hidden sm:pointer-fine:inline">
                Right-click anything rolled to ban it or skip it for now; middle-click bans it.
              </span>
              <span class="sm:pointer-fine:hidden">
                Tap anything rolled, or the character’s menu, to ban it or skip it for now.
              </span>
              <button
                type="button"
                class="rounded text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent"
                onclick={() => (tab = "banned")}
              >
                {settings.banned.size === 0 ? "Nothing banned yet" : "See your bans"}
              </button>
            </p>
          </fieldset>

          <label class="flex cursor-pointer items-baseline gap-2.5">
            <input
              type="checkbox"
              class="size-4 shrink-0 translate-y-0.5 accent-[var(--accent)]"
              checked={settings.noRepeats}
              aria-labelledby="no-repeats"
              aria-describedby="no-repeats-hint"
              onchange={(event) => settings.setNoRepeats(event.currentTarget.checked)}
            />
            <span>
              <span id="no-repeats" class="font-display text-xl font-semibold">No repeats</span>
              <span id="no-repeats-hint" class="block text-sm text-quiet">
                Leave out the characters and perks of your last {REPEAT_WINDOW} rolls, while there’s enough
                else to roll.
              </span>
            </span>
          </label>

          <fieldset>
            <legend class="font-display text-xl font-semibold">Challenge</legend>
            <p class="mt-1 text-sm text-quiet">
              Changes how the perks are rolled, here and in the desktop helper.
            </p>
            <div class="mt-3 grid gap-2 sm:grid-cols-2">
              {#each challenges as challenge (challenge.value)}
                {const selected = $derived(settings.challenge === challenge.value)}
                <label
                  class={[
                    "cursor-pointer rounded-md border-2 px-4 py-3 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                    selected ? "border-accent bg-raised" : "border-rule hover:border-quiet",
                  ]}
                >
                  <input
                    type="radio"
                    name="challenge"
                    class="sr-only"
                    value={challenge.value}
                    checked={selected}
                    aria-labelledby="challenge-{challenge.value}"
                    aria-describedby="challenge-{challenge.value}-hint"
                    onchange={() => settings.setChallenge(challenge.value)}
                  />
                  <span
                    id="challenge-{challenge.value}"
                    class="block font-display text-lg font-semibold"
                  >
                    {challenge.label}
                  </span>
                  <span id="challenge-{challenge.value}-hint" class="block text-sm text-quiet">
                    {challenge.hint}
                  </span>
                </label>
              {/each}
            </div>
          </fieldset>

          <fieldset>
            <legend class="font-display text-xl font-semibold">Items and offerings</legend>
            <div class="mt-2 space-y-1">
              {#each filterOptions as option (option.key)}
                <label class="flex cursor-pointer items-baseline gap-2.5 py-1">
                  <input
                    type="checkbox"
                    class="size-4 shrink-0 translate-y-0.5 accent-[var(--accent)]"
                    checked={settings.filters[option.key]}
                    aria-labelledby="filter-{option.key}"
                    aria-describedby="filter-{option.key}-hint"
                    onchange={(event) =>
                      settings.setFilter(option.key, event.currentTarget.checked)}
                  />
                  <span>
                    <span id="filter-{option.key}" class="font-display text-lg font-semibold">
                      {option.label}
                    </span>
                    <span id="filter-{option.key}-hint" class="block text-sm text-quiet">
                      {option.hint}
                    </span>
                  </span>
                </label>
              {/each}
            </div>
          </fieldset>

          <section aria-labelledby="owned-summary-title">
            <h3 id="owned-summary-title" class="font-display text-xl font-semibold">
              Characters you own
            </h3>
            <p class="mt-1 text-sm text-quiet">
              The randomizer only picks characters you own: {counts.survivor.owned} of
              {counts.survivor.total} survivors and {counts.killer.owned} of {counts.killer.total} killers.
              Change them in the Survivors, Killers or Chapters tab.
            </p>
          </section>
        </div>
      {:else if tab === "survivor" || tab === "killer"}
        {const role = $derived(tab)}
        {const shown = $derived(sides[role].filter((e) => matches(e, query)))}
        {const ids = $derived(shown.map((e) => e.character.id))}
        {const searching = $derived(shown.length < sides[role].length)}
        {const other = $derived<Role>(role === "killer" ? "survivor" : "killer")}
        {const there = $derived(sides[other].filter((e) => matches(e, query)).length)}
        <div role="tabpanel" id="settings-panel-{role}" aria-labelledby="settings-tab-{role}">
          <p class="text-sm text-quiet">
            Tap a portrait to mark it owned or not. The randomizer only picks characters you own.
          </p>
          <div class="mt-3 flex flex-wrap items-center gap-2">
            <label class="min-w-0 flex-[1_1_9rem]">
              <span class="sr-only">Find a {role}</span>
              <input
                type="search"
                {...asTyped}
                bind:value={query}
                placeholder="Find a {role}"
                class="w-full rounded-md border border-rule bg-raised px-3 py-1.5 text-ink placeholder:text-quiet focus:border-quiet"
              />
            </label>
            <button
              type="button"
              class={[smallButton, "disabled:opacity-50"]}
              disabled={shown.length === 0}
              onclick={() => markMany(ids, true)}
            >
              {searching && shown.length > 0 ? `Own these ${shown.length}` : "Own all"}
            </button>
            {#if !searching || shown.length > 0}
              <ConfirmButton
                label={searching ? "Own none of these" : "Own none"}
                ask={searching ? `Unmark these ${shown.length}?` : `Unmark every ${role}?`}
                class={smallButton}
                onconfirm={() => markMany(ids, false)}
              />
            {/if}
          </div>
          {@render undoMarked()}
          <div class="mt-4">
            <CharacterGrid
              entries={shown}
              {icons}
              empty="{there ? `No ${role}` : 'No one'} matches."
              elsewhere={{
                count: there,
                what: other,
                tab: `settings-tab-${other}`,
                onShow: () => (tab = other),
              }}
              mode={{
                kind: "toggle",
                pressed: (e) => settings.isOwned(e.character.id),
                onToggle: (e) =>
                  settings.setOwned([e.character.id], !settings.isOwned(e.character.id), allIds),
              }}
            />
          </div>
        </div>
      {:else if tab === "banned"}
        <div
          role="tabpanel"
          id="settings-panel-banned"
          aria-labelledby="settings-tab-banned"
          class="space-y-8"
        >
          <section aria-labelledby="bans-title">
            <h3 id="bans-title" class="font-display text-xl font-semibold">Banned</h3>
            <p class="mt-1 text-sm text-quiet">
              Never rolled, here or in the desktop helper, unless you lock it yourself. Only an
              Adept build still takes all three of its character’s perks, banned or not.
              <span class="hidden sm:pointer-fine:inline">
                Right-click anything rolled to ban it, or middle-click it.
              </span>
              <span class="sm:pointer-fine:hidden">
                Tap anything rolled, or the character’s menu, to ban it.
              </span>
              <a
                href="/perks/"
                class="text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent"
              >
                Ban perks by name on the Perks page
              </a>
            </p>
            {@render idGroups(bannedGroups, "Unban", (id) => settings.setBanned([id], false))}
          </section>
          <section aria-labelledby="skipped-title">
            <h3 id="skipped-title" class="font-display text-xl font-semibold">Skipped for now</h3>
            <p class="mt-1 text-sm text-quiet">
              Left out while there’s anything else to roll, until you close this tab.
            </p>
            {@render idGroups(skippedGroups, "Stop skipping", (id) =>
              settings.setAvoided(id, false),
            )}
          </section>
        </div>
      {:else if tab === "sync"}
        <div role="tabpanel" id="settings-panel-sync" aria-labelledby="settings-tab-sync">
          <SyncPanel {sync} {forgets} />
        </div>
      {:else}
        <div role="tabpanel" id="settings-panel-chapters" aria-labelledby="settings-tab-chapters">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p class="text-sm text-quiet">Tick a chapter to own everyone in it.</p>
            <div class="flex gap-2">
              <button type="button" class={smallButton} onclick={() => markMany(allIds, true)}>
                Own all
              </button>
              <ConfirmButton
                label="Own none"
                ask="Unmark everyone?"
                class={smallButton}
                onconfirm={() => markMany(allIds, false)}
              />
            </div>
          </div>
          {@render undoMarked()}

          <section aria-labelledby="steam-title" class="mt-4 rounded-lg border border-rule p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 id="steam-title" class="font-display text-xl font-semibold">On Steam?</h3>
              <button
                bind:this={steamToggle}
                type="button"
                class={smallButton}
                aria-expanded={steamOpen}
                aria-controls={steamOpen ? "steam-fill" : undefined}
                onclick={toggleSteam}
              >
                {steamOpen ? "Close" : "Fill in from Steam"}
              </button>
            </div>
            {#if !steamOpen}
              <p class="mt-1 text-sm text-quiet">
                Tick every chapter you bought on Steam in one go, from a page Steam already has for
                you. On Epic or the Microsoft Store, tick your chapters below by hand.
              </p>
            {/if}
            <div class={["flex flex-wrap items-center gap-x-3", steamDone && "mt-1"]}>
              <p class="text-sm text-ink" role="status">{steamDone}</p>
              {#if steamBefore}
                <button
                  type="button"
                  class="text-sm text-accent underline underline-offset-2"
                  onclick={undoSteam}
                >
                  Undo
                </button>
              {/if}
            </div>
            {#if steamOpen}
              <div id="steam-fill">
                <ol class="mt-2 list-decimal space-y-1 pl-5 text-sm">
                  <li>
                    Open
                    <a
                      href={STEAM_OWNED_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="text-accent underline underline-offset-2"
                    >
                      Steam's list of what you own
                    </a>
                    in this browser, signed in to the Steam store. It's a page of plain text. (Firefox
                    shows it as a tree: choose Raw Data first.)
                  </li>
                  <li>Select all of it and copy it (Ctrl+A, then Ctrl+C).</li>
                  <li>Paste it below.</li>
                </ol>
                <label for="steam-paste" class="mt-3 block text-sm text-quiet">
                  Steam's list
                </label>
                <textarea
                  id="steam-paste"
                  bind:value={steamText}
                  rows="3"
                  spellcheck="false"
                  autocomplete="off"
                  aria-describedby="steam-privacy"
                  class="mt-1 block w-full resize-y rounded-md border border-rule bg-raised px-3 py-2 font-mono text-xs text-ink pointer-coarse:text-base"
                ></textarea>
                <p id="steam-privacy" class="mt-1 text-xs text-quiet">
                  Only the game and DLC numbers in it are read; the rest, your wishlist included, is
                  ignored. It isn't kept or sent anywhere.
                </p>

                {#if steamApps === null}
                  <p class="mt-3 text-sm text-stain-text" role="alert">
                    That isn't Steam's list. Copy the whole page from the link above.
                  </p>
                {:else if steamApps && !steamResult}
                  <p class="mt-3 text-sm text-stain-text" role="alert">
                    Steam's list is empty, which means the page didn't know who you are. Sign in to
                    the Steam store in this browser, then open the link again.
                  </p>
                {:else if steamResult}
                  {const r = $derived(steamResult)}
                  <div class="mt-3 rounded-md bg-raised px-3 py-2.5 text-sm" role="status">
                    <p class="font-display text-lg text-ink">
                      Steam lists {r.owned.length} of {r.owned.length + r.missing.length} chapters as
                      yours.
                    </p>
                    <p class="mt-1 text-quiet">
                      Using it ticks the base game and those chapters.
                      {#if steamUntick}
                        It unticks the other {chaptersWord(r.missing.length)}, characters bought in
                        the game with shards or Auric Cells included.
                      {:else}
                        Everyone you've ticked already stays ticked, as characters bought in the
                        game with shards or Auric Cells aren't on Steam's list.
                      {/if}
                      {#if r.unknown.length}
                        Steam doesn't sell {r.unknown.map((c) => c.name).join(" or ")}, so {r
                          .unknown.length === 1
                          ? "it stays"
                          : "they stay"} as before.
                      {/if}
                    </p>
                    {#if r.missing.length}
                      <label class="mt-2 flex cursor-pointer items-center gap-2 text-ink">
                        <input type="checkbox" bind:checked={steamUntick} class="size-4 shrink-0" />
                        Also untick the {chaptersWord(r.missing.length)} Steam doesn't list
                      </label>
                    {/if}
                    {#if !r.ownsGame}
                      <p class="mt-1 text-quiet">
                        Dead by Daylight itself isn't on this Steam account, so this may be someone
                        else's list.
                      </p>
                    {/if}
                    <button
                      type="button"
                      class="mt-3 rounded-md bg-accent px-4 py-1.5 font-display text-lg font-semibold text-on-accent transition-transform duration-150 ease-out hover:bg-accent-hover active:scale-[0.97]"
                      onclick={applySteam}
                    >
                      Use Steam's list
                    </button>
                  </div>
                {/if}
              </div>
            {/if}
          </section>

          <ul class="mt-3">
            {#each chapterList as chapter (chapter.id)}
              {const ids = $derived(chapter.characters.map((c) => c.id))}
              {const ownedCount = $derived(ids.filter((id) => settings.isOwned(id)).length)}
              <li class="border-t border-rule py-2.5">
                <label class="flex cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    class="size-4 shrink-0 accent-[var(--accent)]"
                    checked={ownedCount === ids.length}
                    {@attach setIndeterminate(ownedCount > 0 && ownedCount < ids.length)}
                    onchange={(event) =>
                      settings.setOwned(ids, event.currentTarget.checked, allIds)}
                  />
                  <!-- The name goes under the portraits where they leave it no room, as the base
                       game's dozen do on a phone. -->
                  <span class="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                    <span class="flex flex-wrap gap-y-1 -space-x-2">
                      {#each chapter.characters as character (character.id)}
                        <Portrait
                          src={iconUrl(icons.characters[character.id])}
                          class={[
                            "size-10 overflow-hidden rounded-full border border-rule bg-raised",
                            !settings.isOwned(character.id) && "opacity-40 grayscale",
                          ]}
                          fade={false}
                          loading="lazy"
                        />
                      {/each}
                    </span>
                    <span class="min-w-0 flex-[1_1_9rem]">
                      <span
                        class="block font-display text-lg leading-tight font-semibold"
                        lang={chapter.id === "base" ? undefined : language.shown}
                        translate="no"
                      >
                        {chapter.name}
                      </span>
                      <span class="block text-sm text-quiet" lang={language.shown} translate="no">
                        {chapter.characters.map((c) => c.name).join(", ")}
                      </span>
                    </span>
                  </span>
                </label>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    </div>
  </div>
</dialog>
