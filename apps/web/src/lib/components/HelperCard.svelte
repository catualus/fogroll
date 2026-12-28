<script lang="ts">
  import OverlayCard from "@fogroll/overlay/OverlayCard.svelte";
  import { BLOODLIGHT, FIRELIGHT, MOONLIGHT } from "@fogroll/scene";
  import FogScene from "@fogroll/scene/FogScene.svelte";
  import { onDestroy, onMount, untrack } from "svelte";
  import { CardDemo, type Build } from "#lib/card-demo.svelte.ts";
  import { motion } from "#lib/motion.svelte.ts";

  let { builds }: { builds: readonly Build[] } = $props();

  const demo = new CardDemo(untrack(() => builds));
  const view = $derived(demo.view);
  const killer = $derived(view.character?.role === "killer");

  // The next loadout's pictures are fetched ahead, so Roll shows them at once.
  function fetchNext() {
    const { character, perks = [] } = demo.next ?? {};
    for (const src of [character?.portrait, ...perks.map((perk) => perk.icon)]) {
      if (src) new Image().src = src;
    }
  }
  onMount(fetchNext);
  onDestroy(() => demo.stop());

  const hotkeys = [
    { label: "Win", keys: "Ctrl+Alt+W", look: "text-win", press: () => demo.enter("win") },
    { label: "Loss", keys: "Ctrl+Alt+L", look: "text-stain-text", press: () => demo.enter("loss") },
    { label: "Undo", keys: "Ctrl+Alt+Z", look: "text-ink", press: () => demo.undo() },
    {
      label: "Roll",
      keys: "Ctrl+Alt+R",
      look: "text-ink",
      press: () => {
        demo.roll();
        fetchNext();
      },
    },
  ];
</script>

<!--
  Two parts for the page's grid. First the top right corner of a screen with the card in it, where
  the helper puts it to begin with. A night in our own woods stands in for the game, lit as the
  roller lights each side: a campfire for survivors, the red stain for killers.
-->
<div class="@container lg:col-start-2 lg:row-span-2 lg:row-start-1">
  <!-- Never in the way of a click: the screen's faded edge lies over the last hotkey. -->
  <div
    class="drawn pointer-events-none relative h-(--tall) [--tall:16rem] sm:[--tall:24rem] lg:h-full"
    aria-hidden="true"
  >
    <div class="screen absolute inset-0 overflow-hidden lg:-left-16">
      <FogScene
        class="size-full"
        seed={23}
        horizon={0.56}
        near="left"
        lights={[
          killer
            ? { x: 0.4, y: 0.72, reach: 0.4, color: BLOODLIGHT, kind: "pulse", strength: 1.3 }
            : { x: 0.4, y: 0.72, reach: 0.32, color: FIRELIGHT, kind: "flame", strength: 1.1 },
          { x: 0.7, y: -0.1, reach: 1, color: MOONLIGHT, strength: 0.9 },
        ]}
        embers={killer || motion.lite ? 0 : 40}
        exposure={1.5}
        fps={30}
        maxScale={motion.lite ? 1 : 1.5}
        still={!motion.on}
      />
    </div>
    <div
      class="absolute top-5 right-5 origin-top-right scale-75 @xs:top-6 @xs:right-6 @xs:scale-85 @sm:top-7 @sm:right-7 @sm:scale-none"
    >
      <OverlayCard {view} animate={motion.on} />
    </div>
  </div>
  <p class="sr-only">
    The card in the corner of the screen. Streak {view.current}, best {view.best}.
    {#if view.character}
      {view.character.name} with {view.perks.map((perk) => perk.name).join(", ")}. To win: {view.rule}.
    {/if}
  </p>
</div>

<!-- Then its hotkeys, as buttons. -->
<div class="lg:col-start-1 lg:row-start-2 lg:self-end">
  <p class="leading-relaxed text-quiet">Try the card. Each of these does what its hotkey does:</p>
  <div
    class="mt-3 grid grid-cols-2 gap-2 max-[15rem]:grid-cols-1 sm:grid-cols-4"
    role="group"
    aria-label="Hotkeys to try"
  >
    {#each hotkeys as { label, keys, look, press } (label)}
      <button
        type="button"
        class="flex flex-col items-start rounded-lg border border-rule bg-raised/70 px-3.5 py-2.5 text-left transition-[background-color,border-color,transform] duration-150 ease-out hover:border-quiet hover:bg-lifted active:scale-[0.97]"
        onclick={press}
      >
        <span class={["font-display text-2xl leading-none font-bold", look]}>{label}</span>
        <kbd class="mt-1 font-display text-sm font-medium tracking-wide text-quiet">{keys}</kbd>
      </button>
    {/each}
  </div>
  <p class="sr-only" role="status">{view.notice?.text}</p>
</div>

<style>
  .screen {
    border: 0.6rem solid #04070a;
    /* A mask leaves a faint line along its box's very edge: nothing is drawn there at the faded ones. */
    border-bottom: 2px solid transparent;
    border-left: 2px solid transparent;
    border-top-right-radius: 1.4rem;
    mask-image:
      linear-gradient(to right, transparent, #000 38%),
      linear-gradient(to bottom, #000 70%, transparent);
    /* `add` is for the lower mask, with none under it to intersect: Safari 15 would show nothing. */
    mask-composite: intersect, add;
  }
</style>
