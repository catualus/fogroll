<script lang="ts">
  import type { Role, Snapshot } from "@fogroll/schema";
  import { showPanel, unring } from "@fogroll/theme/focus.ts";
  import type { Icons } from "../data.svelte.ts";
  import { matches, roster } from "../roster.ts";
  import { asTyped } from "../search.ts";
  import CharacterGrid from "./CharacterGrid.svelte";
  import Tabs from "./Tabs.svelte";

  interface Props {
    snapshot: Snapshot;
    /** The same with the English names, for the search. */
    english: Snapshot;
    icons: Icons;
    /** The character on screen now, marked in the grid. */
    current: string | null;
    /** Choose this character and roll the rest. */
    onPick: (characterId: string) => void;
    /** Let the randomizer choose again. */
    onRandom: () => void;
  }

  let { snapshot, english, icons, current, onPick, onRandom }: Props = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let side = $state<string>("survivor");
  let query = $state("");

  export function open(role?: Role) {
    if (role) side = role;
    query = "";
    showPanel(dialog);
  }

  const sides = $derived({
    survivor: roster(snapshot, "survivor", english),
    killer: roster(snapshot, "killer", english),
  });
  const tabs = $derived([
    { id: "survivor", label: "Survivors", count: String(sides.survivor.length) },
    { id: "killer", label: "Killers", count: String(sides.killer.length) },
  ]);
  const role = $derived<Role>(side === "killer" ? "killer" : "survivor");
  const other = $derived<Role>(role === "killer" ? "survivor" : "killer");
  const found = $derived({
    here: sides[role].filter((e) => matches(e, query)),
    there: sides[other].filter((e) => matches(e, query)).length,
  });
</script>

<!-- A click on the dimmed backdrop (the dialog itself, outside its content) closes it. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={dialog}
  onclose={unring}
  onclick={(event) => {
    if (event.target === dialog) dialog?.close();
  }}
  class="panel m-0 ml-auto h-dvh max-h-dvh w-[min(44rem,100vw)] max-w-none border-l border-rule bg-paper p-0 text-ink"
  aria-labelledby="picker-title"
>
  <div class="flex h-full flex-col">
    <div class="panel-head flex items-center justify-between gap-4 px-(--side) pt-5 pb-1">
      <h2
        id="picker-title"
        class="min-w-0 font-display text-3xl font-semibold max-[15rem]:text-2xl max-[15rem]:leading-none"
      >
        Choose a character
      </h2>
      <button
        type="button"
        class="shrink-0 rounded-md border border-rule px-4 py-1 font-display text-lg text-ink transition-[border-color,transform] duration-150 ease-out hover:border-quiet active:scale-[0.97] max-[15rem]:px-3"
        onclick={() => dialog?.close()}
      >
        Close
      </button>
    </div>
    <p class="px-(--side) pb-3 text-sm text-quiet">
      The perks, item, add-ons and offering are rolled for them. Any character, owned or not.
    </p>

    <div class="px-(--side)">
      <Tabs {tabs} bind:selected={side} prefix="picker" label="Side" />
    </div>

    <div
      class="panel-list flex-1 overflow-y-auto overscroll-contain px-(--side) py-5"
      role="tabpanel"
      id="picker-panel-{side}"
      aria-labelledby="picker-tab-{side}"
    >
      <div class="flex flex-wrap items-center gap-2">
        <label class="min-w-0 flex-[1_1_9rem]">
          <span class="sr-only">Find a {side}</span>
          <input
            type="search"
            {...asTyped}
            bind:value={query}
            placeholder="Find a {side}"
            class="w-full rounded-md border border-rule bg-raised px-3 py-1.5 text-ink placeholder:text-quiet focus:border-quiet"
          />
        </label>
        <button
          type="button"
          class="rounded-md border border-rule px-3 py-1.5 font-display text-base text-quiet transition-colors hover:border-quiet hover:text-ink"
          onclick={() => {
            dialog?.close();
            onRandom();
          }}
        >
          Surprise me
        </button>
      </div>
      <div class="mt-4">
        <CharacterGrid
          entries={found.here}
          {icons}
          empty="{found.there ? `No ${role}` : 'No one'} matches."
          elsewhere={{
            count: found.there,
            what: other,
            tab: `picker-tab-${other}`,
            onShow: () => (side = other),
          }}
          mode={{
            kind: "pick",
            current,
            onPick: (e) => {
              dialog?.close();
              onPick(e.character.id);
            },
          }}
        />
      </div>
    </div>
  </div>
</dialog>
