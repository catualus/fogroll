<script lang="ts" module>
  import type { Slot } from "@fogroll/engine";
  import type { Rarity } from "@fogroll/schema";

  /** One of the item (or power), add-ons and offering. */
  export interface Extra {
    /** Null when it can't be locked or re-rolled: a killer's power, an empty add-on slot. */
    slot: Slot | null;
    /** For screen readers: "item", "add-on 2", ... */
    label: string;
    /** Changes when the content does, to replay the motion. */
    key: string;
    shape: "square" | "hexagon";
    name: string;
    detail: string;
    /** Null for an empty slot. */
    rarity: Rarity | null;
    icon: string | null;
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
</script>

<script lang="ts">
  import { widestWord } from "@fogroll/theme/names.ts";
  import { language } from "#lib/data.svelte.ts";
  import SlotControls from "./SlotControls.svelte";

  interface Props {
    extra: Extra;
    /** While it's veiled, its icon isn't asked for yet. */
    iconWaits: boolean;
    locked: boolean;
    /** Waiting in the fog while the perks spin. */
    veiled: boolean;
    /** How it comes in, and how long it waits: before that, or before it clears after a spin. */
    entrance: string;
    delay: string;
    clearDelay: string | null;
    onToggleLock: () => void;
    onReroll: () => void;
    /** Opens the slot's menu, which stands in for the buttons on phones and tablets. */
    onMenu: (event: MouseEvent) => void;
  }

  let {
    extra,
    iconWaits,
    locked,
    veiled,
    entrance,
    delay,
    clearDelay,
    onToggleLock,
    onReroll,
    onMenu,
  }: Props = $props();

  /** On phones there's room for some 13 letters: longer words get a hyphen, where browsers can. */
  const title =
    "font-display fit-base leading-[1.15] font-semibold wrap-break-word max-sm:hyphens-from-12 @2xl/build:fit-lg @2xl/build:leading-tight";
</script>

<li
  data-slot={extra.slot ?? undefined}
  class={[
    "relative grid min-h-12.5 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-1.5 rounded-lg px-1 py-1 transition-[box-shadow,background-color] duration-150 sm:gap-x-3 sm:px-3 sm:py-2.5 @2xl:gap-x-3.5 @2xl:px-4",
    locked
      ? "bg-accent/6 shadow-[inset_0_0_0_1.5px_var(--accent)]"
      : "shadow-[inset_0_0_0_1.5px_transparent]",
    extra.slot !== null && "max-sm:pr-4 pointer-coarse:pr-4",
  ]}
>
  {#key extra.key}
    <!--
      Squares for items and add-ons, a hexagon for the offering, as in the game; tinted by rarity.
      An empty slot is a dashed outline.
    -->
    <span
      class={[
        entrance,
        "veil relative grid size-10 shrink-0 place-items-center sm:size-12",
        veiled && "veiled",
      ]}
      style:--delay={delay}
      style:transition-delay={clearDelay}
      aria-hidden="true"
    >
      {#if extra.shape === "hexagon"}
        <svg viewBox="0 0 48 48" class="absolute inset-0 size-full" data-rarity={extra.rarity}>
          {#if extra.rarity === null}
            <polygon points={hexagon(21)} class="fill-none stroke-rule [stroke-dasharray:3_3]" />
          {:else}
            <!-- The bloodweb look in SVG: rarity glow, dark rim, lit inner edge. -->
            <defs>
              <radialGradient id="offering-tile" cx="50%" cy="42%" r="60%">
                <stop offset="0%" class="middle" />
                <stop offset="100%" class="edge" />
              </radialGradient>
            </defs>
            <polygon
              points={hexagon(21)}
              fill="url(#offering-tile)"
              stroke="black"
              stroke-opacity="0.75"
              stroke-width="3"
            />
            <polygon points={hexagon(21)} fill="none" stroke-width="1" class="rim" />
            <polygon
              points={hexagon(19.2)}
              fill="none"
              stroke="white"
              stroke-opacity="0.16"
              stroke-width="1"
            />
          {/if}
        </svg>
      {:else if extra.rarity === null}
        <span class="absolute size-9 rounded-[3px] border border-dashed border-rule sm:size-11"
        ></span>
      {:else}
        <span class="tile-frame size-9 rounded-[3px] sm:size-11" data-rarity={extra.rarity}></span>
      {/if}
      {#if extra.icon && !(veiled && iconWaits)}
        <img src={extra.icon} alt="" width="128" height="128" class="relative size-full" />
      {/if}
    </span>
    <div
      class={[entrance, "veil @container min-w-0", veiled && "veiled"]}
      style:--delay={delay}
      style:transition-delay={clearDelay}
    >
      {#if extra.rarity === null}
        <p class={[title, "text-quiet"]}>{extra.name}</p>
      {:else}
        <h3
          class={[title, "text-ink"]}
          style:--widest={widestWord(extra.name)}
          lang={language.shown}
          translate="no"
        >
          {extra.name}
        </h3>
      {/if}
      <p class="text-sm text-quiet italic max-sm:sr-only">{extra.detail}</p>
    </div>
  {/key}
  {#if extra.slot !== null}
    <div class="hidden sm:pointer-fine:block">
      <SlotControls label={`${extra.label}, ${extra.name}`} {locked} {onToggleLock} {onReroll} />
    </div>
    <!-- Two of these stand side by side, with no room for a third button on a phone or tablet,
         where there's no right-click for the menu: a tap anywhere on one opens it. -->
    <button
      type="button"
      class="absolute inset-0 rounded-lg -outline-offset-2 active:bg-ink/5 sm:pointer-fine:hidden"
      aria-haspopup="menu"
      aria-label={`${extra.label.replace(/^./, (c) => c.toUpperCase())}, ${extra.name}${locked ? ", locked" : ""}: options`}
      onclick={onMenu}
    >
      <svg
        viewBox="0 0 20 20"
        class={["absolute top-1/2 right-0 size-4.5 -translate-y-1/2", locked && "text-accent"]}
        aria-hidden="true"
      >
        {#if locked}
          <g fill="currentColor" stroke="currentColor" stroke-width="1.7">
            <rect x="4.5" y="9" width="11" height="8" rx="1.5" />
            <path d="M7 9V6.5a3 3 0 0 1 6 0V9" fill="none" stroke-linecap="round" />
          </g>
        {:else}
          <g fill="var(--quiet)">
            <circle cx="10" cy="4.5" r="1.5" />
            <circle cx="10" cy="10" r="1.5" />
            <circle cx="10" cy="15.5" r="1.5" />
          </g>
        {/if}
      </svg>
    </button>
  {/if}
</li>

<style>
  /* The offering's tile, in the same colours as the theme's .tile-frame. */
  .middle {
    stop-color: color-mix(in oklab, var(--rarity) 78%, #0b0e10);
  }
  .edge {
    stop-color: color-mix(in oklab, var(--rarity) 30%, #07090a);
  }
  .rim {
    stroke: color-mix(in oklab, var(--rarity) 55%, #9aa9af);
  }
  /* Without color-mix(): nearly the same, as the dark sheet behind it shows through. */
  @supports not (color: color-mix(in lab, red, red)) {
    .middle {
      stop-color: var(--rarity);
      stop-opacity: 0.78;
    }
    .edge {
      stop-color: var(--rarity);
      stop-opacity: 0.3;
    }
    .rim {
      stroke: var(--rarity);
    }
  }
</style>
