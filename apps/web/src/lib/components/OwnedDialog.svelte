<script lang="ts">
  import type { ExtraFilters, PerkPool } from "@fogroll/engine";
  import type { Character, Snapshot } from "@fogroll/schema";
  import type { Settings } from "../settings.svelte.ts";

  interface Props {
    snapshot: Snapshot;
    settings: Settings;
    onClose: () => void;
  }

  let { snapshot, settings, onClose }: Props = $props();

  let dialog: HTMLDialogElement | undefined = $state();

  export function open() {
    dialog?.showModal();
  }

  interface Group {
    id: string;
    name: string;
    characters: Character[];
  }

  const allIds = $derived(Object.keys(snapshot.characters));

  /** Characters grouped by DLC: base game first, then by release date. */
  const groups = $derived.by(() => {
    const byDlc = new Map<string, Character[]>();
    for (const character of Object.values(snapshot.characters)) {
      const key = character.dlcId ?? "";
      byDlc.set(key, [...(byDlc.get(key) ?? []), character]);
    }
    const result: (Group & { order: string })[] = [];
    for (const [key, characters] of byDlc) {
      const dlc = key ? snapshot.dlc[key] : undefined;
      characters.sort((a, b) =>
        a.role === b.role ? a.name.localeCompare(b.name) : a.role === "survivor" ? -1 : 1,
      );
      result.push({
        id: key || "base",
        name: key ? (dlc?.name ?? key) : "Base game",
        characters,
        order: key ? (dlc?.releasedAt ?? "9999") : "0000",
      });
    }
    return result.sort((a, b) => a.order.localeCompare(b.order) || a.name.localeCompare(b.name));
  });

  const counts = $derived.by(() => {
    const all = Object.values(snapshot.characters);
    const count = (role: string) => {
      const ofRole = all.filter((c) => c.role === role);
      return { owned: ofRole.filter((c) => settings.isOwned(c.id)).length, total: ofRole.length };
    };
    return { survivor: count("survivor"), killer: count("killer") };
  });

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
  ];

  const textButton =
    "rounded px-1.5 py-0.5 font-display text-base text-quiet underline decoration-rule underline-offset-2 transition-colors hover:text-ink";
</script>

<dialog
  bind:this={dialog}
  onclose={onClose}
  class="sheet m-auto max-h-[85dvh] w-[min(44rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-rule bg-paper p-0 text-ink shadow-2xl"
  aria-labelledby="settings-title"
>
  <div class="flex max-h-[85dvh] flex-col">
    <div class="flex items-center justify-between border-b border-rule px-6 py-4">
      <h2 id="settings-title" class="font-display text-2xl font-semibold">Settings</h2>
      <button
        type="button"
        class="rounded-md bg-ink px-4 py-1 font-display text-lg text-paper transition-transform duration-150 ease-out active:scale-[0.97]"
        onclick={() => dialog?.close()}
      >
        Done
      </button>
    </div>

    <div class="space-y-8 overflow-y-auto overscroll-contain px-6 py-6">
      <fieldset>
        <legend class="font-display text-xl font-semibold">Perks to roll</legend>
        <div class="mt-3 grid gap-2 sm:grid-cols-2">
          {#each pools as pool (pool.value)}
            {const selected = $derived(settings.perkPool === pool.value)}
            <label
              class={[
                "cursor-pointer rounded-md border-2 px-4 py-3 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                selected ? "border-ink bg-raised" : "border-rule hover:border-quiet",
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
              <span id="pool-{pool.value}-hint" class="block text-sm text-quiet">{pool.hint}</span>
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
                class="size-4 translate-y-0.5 accent-[var(--accent)]"
                checked={settings.filters[option.key]}
                aria-labelledby="filter-{option.key}"
                aria-describedby="filter-{option.key}-hint"
                onchange={(event) => settings.setFilter(option.key, event.currentTarget.checked)}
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

      <section aria-labelledby="owned-title">
        <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 id="owned-title" class="font-display text-xl font-semibold">Characters you own</h3>
          <div class="flex items-baseline gap-2">
            <span class="text-sm text-quiet tabular-nums">
              {counts.survivor.owned} of {counts.survivor.total} survivors,
              {counts.killer.owned} of {counts.killer.total} killers
            </span>
            <button
              type="button"
              class={textButton}
              onclick={() => settings.setOwned(allIds, true, allIds)}
            >
              Select all
            </button>
            <button
              type="button"
              class={textButton}
              onclick={() => settings.setOwned(allIds, false, allIds)}
            >
              Clear
            </button>
          </div>
        </div>
        <p class="mt-1 text-sm text-quiet">
          The randomizer only picks characters you own. Tick a chapter to select all of it.
        </p>

        <div class="mt-4">
          {#each groups as group (group.id)}
            {const ids = $derived(group.characters.map((c) => c.id))}
            {const ownedCount = $derived(ids.filter((id) => settings.isOwned(id)).length)}
            <fieldset class="border-t border-rule py-3">
              <legend class="contents">
                <label
                  class="flex cursor-pointer items-center gap-2.5 font-display text-lg font-semibold"
                >
                  <input
                    type="checkbox"
                    class="size-4 accent-[var(--accent)]"
                    checked={ownedCount === ids.length}
                    {@attach setIndeterminate(ownedCount > 0 && ownedCount < ids.length)}
                    onchange={(event) =>
                      settings.setOwned(ids, event.currentTarget.checked, allIds)}
                  />
                  <span translate="no">{group.name}</span>
                </label>
              </legend>
              <div class="mt-1.5 grid gap-x-6 pl-6.5 sm:grid-cols-2">
                {#each group.characters as character (character.id)}
                  <label class="flex cursor-pointer items-baseline gap-2.5 py-1">
                    <input
                      type="checkbox"
                      class="size-4 translate-y-0.5 accent-[var(--accent)]"
                      checked={settings.isOwned(character.id)}
                      onchange={(event) =>
                        settings.setOwned([character.id], event.currentTarget.checked, allIds)}
                    />
                    <span translate="no">{character.name}</span>
                    <span class="text-sm text-quiet italic">{character.role}</span>
                  </label>
                {/each}
              </div>
            </fieldset>
          {/each}
        </div>
      </section>
    </div>
  </div>
</dialog>
