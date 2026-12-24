<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { decodeLoadout, type Slot } from "@fogroll/engine";
  import SlotMenu, { type SlotMenuItem } from "@fogroll/theme/SlotMenu.svelte";
  import { iconUrl } from "./data.ts";
  import type { Helper } from "./helper.svelte.ts";

  let { helper }: { helper: Helper } = $props();

  const shown = $derived(helper.shown);
  const icons = $derived(helper.data?.icons);
  const killer = $derived(shown?.character.role === "killer");
  const portrait = $derived(shown ? iconUrl(icons?.characters[shown.character.id]) : null);
  /** Adept's perks come with the character: there's nothing to re-roll them to. */
  const adept = $derived.by(() => {
    const code = helper.streak.loadout;
    return code !== null && decodeLoadout(code)?.challenge?.kind === "adept";
  });
  let menu: SlotMenu | undefined = $state();
  let stage: HTMLElement | undefined = $state();

  /** Whether a slot has a menu. */
  const opens = (slot: Slot) =>
    helper.roller.canChange(slot) && !(adept && typeof slot === "number");

  /** The slot an event happened in, and what's in it, from the `data-slot` marks. */
  function slotAt(target: EventTarget | null) {
    if (!(target instanceof Element) || !shown) return null;
    const box = target.closest<HTMLElement>("[data-slot]");
    const raw = box?.dataset.slot;
    if (!box || raw === undefined) return null;
    const slot: Slot = /^\d+$/.test(raw) ? Number(raw) : (raw as Slot);
    if (!opens(slot)) return null;
    let thing: { id: string; name: string } | null = null;
    let kind = "slot";
    if (slot === "character") {
      thing = shown.character;
      kind = shown.character.role;
    } else if (typeof slot === "number") {
      const perk = shown.perks[shown.perkSlots.indexOf(slot)];
      thing = perk ?? null;
      kind = "perk";
    } else {
      const extra = shown.extras.find((e) => e.slot === slot);
      thing = extra?.id ? { id: extra.id, name: extra.name } : null;
      kind = extra?.label.toLowerCase() ?? "slot";
    }
    return { slot, box, thing, kind };
  }

  /**
   * Changes a slot, then puts the keyboard back on it: a new loadout is drawn from scratch. It goes
   * to the first slot when nothing else fitted in this one, which leaves it out.
   */
  async function change(slot: Slot, how: () => void) {
    how();
    await tick();
    const button = (which: string) => stage?.querySelector<HTMLElement>(`button${which}`);
    (button(`[data-slot="${slot}"]`) ?? button("[data-slot]"))?.focus({ preventScroll: true });
  }

  function openMenu(event: MouseEvent) {
    const hit = slotAt(event.target);
    // Right-clicking selected text gets the usual menu, to copy it.
    if (!hit || (event.type === "contextmenu" && window.getSelection()?.toString())) return;
    event.preventDefault();
    const { slot, box, thing, kind } = hit;
    const items: SlotMenuItem[] = [
      {
        label: `Re-roll this ${kind}`,
        hint: "Keeps the rest",
        action: () => void change(slot, () => helper.roller.rerollSlot(slot)),
      },
    ];
    if (thing) {
      const drop = (how: "skip" | "ban") => () =>
        void change(slot, () => helper.roller.dropFrom(slot, thing.id, thing.name, how));
      items.push(
        {
          label: "Skip for now",
          hint: "Not rolled again until you close the helper",
          action: drop("skip"),
        },
        {
          label: "Ban",
          hint: "Never rolled again. Middle-click bans too",
          danger: true,
          action: drop("ban"),
        },
      );
    }
    // At the pointer, or under the slot when a key opened it (then the point is 0, 0).
    const rect = box.getBoundingClientRect();
    const pointed = event.clientX !== 0 || event.clientY !== 0;
    void menu?.show(
      thing?.name ?? "No item",
      items,
      pointed ? event.clientX : rect.left,
      pointed ? event.clientY : rect.bottom + 4,
    );
  }

  function middleClick(event: MouseEvent) {
    if (event.button !== 1) return;
    const hit = slotAt(event.target);
    if (!hit?.thing) return;
    event.preventDefault();
    helper.roller.dropFrom(hit.slot, hit.thing.id, hit.thing.name, "ban");
  }
</script>

<SlotMenu bind:this={menu} />

<!-- One slot's look: a button that opens its menu, or just the look when it can't change. -->
{#snippet part(slot: Slot | null | undefined, look: string, inside: Snippet)}
  {#if slot !== null && slot !== undefined && opens(slot)}
    <button
      type="button"
      class={["-m-1 rounded-lg p-1 transition-colors duration-150 hover:bg-lifted/70", look]}
      aria-haspopup="menu"
      data-slot={slot}
    >
      {@render inside()}
    </button>
  {:else}
    <span class={["-m-1 p-1", look]}>{@render inside()}</span>
  {/if}
{/snippet}

<!--
  The stage: the character stands in their light (the lantern, or the killer's red stain) and fades
  into the fog at their feet; the perks sit beside them as the game draws them. A new loadout
  replays the reveal; a result doesn't, so entering results stays instant.
-->
<!-- Clicks are taken here, as the portrait opens the character's menu too. The keyboard uses the
     slots' buttons, which open the same menu; it can ban as well, as a middle-click does. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<section
  bind:this={stage}
  aria-labelledby={shown ? "loadout-name" : undefined}
  aria-label={shown ? undefined : "Loadout"}
  class="@container relative isolate overflow-hidden rounded-xl border border-rule bg-raised/60"
  onclick={openMenu}
  oncontextmenu={openMenu}
  onauxclick={middleClick}
  onmousedown={(event) => {
    // Middle-click on a slot bans it: keep the window from starting to scroll.
    if (event.button === 1 && slotAt(event.target)) event.preventDefault();
  }}
>
  {#if shown}
    {#key helper.streak.loadout}
      <div class="grid @lg:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
        <div
          class={["relative h-56 @lg:h-auto @lg:min-h-64", opens("character") && "cursor-pointer"]}
          aria-hidden="true"
          data-slot="character"
        >
          <div
            class={[
              "glow absolute inset-x-[-15%] top-[2%] bottom-[-10%]",
              killer ? "light-killer heartbeat" : "light-survivor flicker",
            ]}
          ></div>
          {#if portrait}
            <!-- The bust fills the stage's height; its square edges are cut by the column. -->
            <div
              class="absolute inset-0 overflow-hidden [mask-image:linear-gradient(to_right,black_75%,transparent)]"
            >
              <img
                src={portrait}
                alt=""
                class="rise fade-feet absolute [--feet:62%] bottom-0 left-1/2 h-[104%] w-auto max-w-none -translate-x-1/2 object-contain object-bottom"
              />
            </div>
          {:else}
            <svg
              viewBox="0 0 64 64"
              class="rise absolute inset-x-0 bottom-0 mx-auto h-4/5 text-rule"
              fill="currentColor"
            >
              <circle cx="32" cy="25" r="12" />
              <path d="M8 64c0-15 10.7-24 24-24s24 9 24 24z" />
            </svg>
          {/if}
          <!-- The fog bank the portrait stands in, thickest at the floor. Beside the words it thins out
               towards them, as it would end in a straight edge there. -->
          <div
            class="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-raised to-transparent @lg:[mask-image:linear-gradient(to_right,black_40%,transparent)]"
          ></div>
        </div>

        <div class="relative min-w-0 px-5 pt-3 pb-5 @lg:pt-5 @lg:pl-1">
          <p
            class={[
              "rise font-display text-lg font-semibold",
              killer ? "text-stain-text" : "text-accent",
            ]}
          >
            {killer ? "Killer" : "Survivor"}
          </p>
          <h2
            id="loadout-name"
            class="rise font-display text-[2.6rem] leading-[0.95] font-bold tracking-tight @2xl:text-5xl"
            style:--delay="40ms"
            translate="no"
          >
            {#snippet name()}{shown.character.name}{/snippet}
            {@render part("character", "inline-block max-w-[calc(100%+0.5rem)] text-left", name)}
          </h2>

          {#if shown.challenge}
            <p class="rise mt-2 font-display text-base text-quiet" style:--delay="50ms">
              <span class="sr-only">Challenge:</span>
              {shown.challenge}
            </p>
          {/if}

          <ul class="mt-5 grid grid-cols-2 gap-x-2 gap-y-4 @sm:grid-cols-4" aria-label="Perks">
            {#if shown.perks.length === 0}
              <li class="sr-only">No perks</li>
            {/if}
            {#each shown.perks as perk, i (perk.id)}
              {#snippet inside()}
                <span class="relative grid size-16 place-items-center" aria-hidden="true">
                  <span class="tile-frame size-[2.65rem] rotate-45" data-rarity="veryrare"></span>
                  {#if iconUrl(icons?.perks[perk.id])}
                    <img src={iconUrl(icons?.perks[perk.id])} alt="" class="relative size-16" />
                  {/if}
                </span>
                <!-- The whole name, however many lines: "Scourge Hook:" alone says too little. A word
                     wider than the slot ("Troubleshooter") sticks out evenly on both sides. -->
                <span
                  class="mt-1 block min-w-min font-display text-[0.95rem] leading-tight font-medium"
                  translate="no"
                >
                  {perk.name}
                </span>
              {/snippet}
              <li class="turn-up min-w-0" style:--delay="{60 + i * 40}ms">
                {@render part(
                  shown.perkSlots[i],
                  "flex w-[calc(100%+0.5rem)] flex-col items-center text-center",
                  inside,
                )}
              </li>
            {/each}
            <!-- Slots a challenge left empty: a dim, bare frame. -->
            {#each { length: Math.max(0, 4 - shown.perks.length) }, i (i)}
              <li class="flex min-w-0 flex-col items-center text-center" aria-hidden="true">
                <span class="relative grid size-16 place-items-center">
                  <span class="tile-frame size-[2.65rem] rotate-45 opacity-35" data-rarity="none"
                  ></span>
                </span>
                <span class="mt-1 font-display text-[0.95rem] leading-tight text-quiet">Empty</span>
              </li>
            {/each}
          </ul>

          {#if shown.extras.length > 0}
            <ul
              class="mt-5 grid grid-cols-1 gap-x-4 gap-y-2.5 border-t border-rule/70 pt-4 @xs:grid-cols-2"
            >
              {#each shown.extras as extra, i (i)}
                {#snippet inside()}
                  <span
                    class="relative grid size-10 shrink-0 place-items-center"
                    data-rarity={extra.rarity}
                    aria-hidden="true"
                  >
                    {#if extra.icon}
                      <span class="tile-frame inset-0 rounded-[3px]"></span>
                      <img src={extra.icon} alt="" class="relative size-10" />
                    {:else}
                      <span class="size-9 rounded border border-dashed border-rule"></span>
                    {/if}
                  </span>
                  <span class="min-w-0 leading-tight">
                    <span class="block font-display text-sm text-quiet">{extra.label}</span>
                    <span
                      class="block font-display text-base leading-tight font-medium wrap-break-word"
                      translate="no"
                    >
                      {extra.name}
                    </span>
                  </span>
                {/snippet}
                <li class="fog-clear min-w-0" style:--delay="200ms">
                  {@render part(
                    extra.slot,
                    "flex w-[calc(100%+0.5rem)] items-center gap-2.5 text-left",
                    inside,
                  )}
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      </div>
    {/key}
  {:else}
    <div class="grid min-h-72 place-items-center p-6 text-center">
      {#if helper.roller.problem}
        <p class="max-w-md">{helper.roller.problem}</p>
      {:else if helper.dataError}
        <p class="max-w-md text-quiet">No game data yet, so nothing to roll.</p>
      {:else}
        <p class="text-quiet italic">Loading the game data…</p>
      {/if}
    </div>
  {/if}
</section>
