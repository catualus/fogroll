<script lang="ts">
  import type { Character, Perk } from "@fogroll/schema";
  import { widestWord } from "@fogroll/theme/names.ts";
  import { language } from "#lib/data.svelte.ts";
  import type { Phase } from "#lib/reveal.svelte.ts";
  import PerkOwner from "./PerkOwner.svelte";
  import SlotControls from "./SlotControls.svelte";

  interface Props {
    perk: Perk;
    /** Its place in the loadout, from 0. */
    slot: number;
    icon: string | null;
    /** While the slot spins, its icon isn't asked for yet. */
    iconWaits: boolean;
    /** Whose perk it is; null for a general perk. */
    owner: Character | null;
    locked: boolean;
    /** Adept's perks come with the character: nothing to lock, re-roll or ban. */
    fixed: boolean;
    /** Whether its effect is shown. */
    open: boolean;
    /** Bans wait until the settings are loaded and a spin has landed. */
    canDrop: boolean;
    phase: Phase;
    /** The perk whirling through the tile while the slot spins. */
    face: string | null;
    /** How the perk comes in, and how long it waits. */
    entrance: string;
    delay: string;
    onToggleEffect: () => void;
    onToggleLock: () => void;
    onReroll: () => void;
    onDrop: (how: "ban" | "skip") => void;
  }

  let {
    perk,
    slot,
    icon,
    iconWaits,
    owner,
    locked,
    fixed,
    open,
    canDrop,
    phase,
    face,
    entrance,
    delay,
    onToggleEffect,
    onToggleLock,
    onReroll,
    onDrop,
  }: Props = $props();

  /**
   * Where the name's last two letters start: the phone's little arrow stays on one line with them,
   * and so with their word, unless that's too long for a line or in a script without spaces.
   */
  const cut = $derived(perk.name.search(/[^ ]{1,2}$/u));
  const whirling = $derived(phase === "spinning" && face !== null);
  /** An icon in the tile. All of them share its middle. */
  const art = "relative size-11 [grid-area:1/1] sm:size-15 @2xl:size-18";
</script>

{#snippet arrow(look: string)}
  <svg
    viewBox="0 0 12 12"
    class={["size-3 transition-transform duration-150", open && "rotate-90", look]}
    fill="currentColor"
    aria-hidden="true"
  >
    <path d="M4 2.5 8.5 6 4 9.5z" />
  </svg>
{/snippet}

<!--
  One perk. On a phone it's a row: the tile and the name (a tap on either shows the effect), then
  re-roll and lock. On wider screens there's room for the actions to stand under the name, and two
  perks share a line: level with each other by their middles, or by their tops (`data-reading`)
  while an effect makes one of them longer.
-->
<li
  data-slot={slot}
  class={[
    "flex flex-col justify-center rounded-lg transition-[box-shadow,background-color] duration-150 in-data-reading:justify-start",
    locked
      ? "bg-accent/6 shadow-[inset_0_0_0_1.5px_var(--accent)]"
      : "shadow-[inset_0_0_0_1.5px_transparent]",
  ]}
>
  <div
    class="relative grid min-h-13.5 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 px-2 sm:gap-x-3 sm:px-3 sm:py-3 @2xl:gap-x-4 @2xl:px-4 @2xl:py-3.5"
  >
    {#key perk.id}
      <!--
        The perk slot: a bevelled diamond in tier III purple, like the game's, with the perk's
        line art on top. While it spins, other perks whirl through it.
      -->
      <span
        class={[
          entrance,
          "relative grid size-12 place-items-center sm:row-span-2 sm:size-16 sm:in-data-reading:self-start @2xl:size-19",
        ]}
        style:--delay={delay}
        aria-hidden="true"
      >
        <span class={["relative grid size-full place-items-center", phase === "landed" && "slam"]}>
          <span class="tile-frame size-8 rotate-45 sm:size-11 @2xl:size-13" data-rarity="veryrare"
          ></span>
          {#if whirling}
            {#key face}
              <img src={face} alt="" width="128" height="128" class={["reel", art]} />
            {/key}
          {/if}
          {#if icon && !(whirling && iconWaits)}
            <!-- Behind the whirling ones already, so it has come by the time it lands. -->
            <img
              src={icon}
              alt=""
              width="128"
              height="128"
              class={[art, whirling && "invisible"]}
            />
          {/if}
          <span class="flash"></span>
        </span>
      </span>
      <div
        class={[
          entrance,
          "lines veil @container min-w-0 py-1 max-[18rem]:col-span-2 sm:col-span-2 sm:self-end sm:py-0",
          phase === "spinning" && "veiled",
        ]}
        style:--delay={delay}
      >
        <!-- 0.9 is the arrow, with the space before it. -->
        <h3
          class="font-display fit-xl leading-[1.375rem] font-semibold wrap-break-word text-ink max-sm:hyphens-from-14 sm:leading-tight @2xl/build:fit-2xl @2xl/build:leading-tight"
          style:--widest={widestWord(perk.name, { end: 0.9 })}
          lang={language.shown}
          translate="no"
        >
          {perk.name.slice(0, cut)}<span class="whitespace-nowrap max-[18rem]:whitespace-normal">
            {perk.name.slice(cut)}{@render arrow(
              "ml-1.5 inline-block align-baseline text-quiet sm:hidden",
            )}
          </span>
        </h3>
        <p class="text-sm text-quiet italic max-sm:leading-tight"><PerkOwner {owner} /></p>
      </div>
    {/key}

    <div
      class="flex items-center gap-2 font-display text-base max-sm:contents sm:col-start-2 sm:row-start-2 @2xl:gap-3"
    >
      <!-- On a phone this lies over the tile and the name, unseen. -->
      <button
        type="button"
        class={[
          "flex items-center gap-1 rounded text-quiet transition-colors hover:text-ink",
          "max-sm:absolute max-sm:inset-y-0 max-sm:left-0 max-sm:rounded-lg max-sm:-outline-offset-2 max-sm:active:bg-ink/5",
          fixed ? "max-sm:right-0" : "max-sm:right-22 max-[18rem]:right-0",
        ]}
        aria-expanded={open}
        aria-controls="effect-{slot}"
        onclick={onToggleEffect}
      >
        {@render arrow("max-sm:hidden")}
        <span class="max-sm:sr-only">Effect<span class="sr-only">{` of ${perk.name}`}</span></span>
      </button>
      {#if !fixed}
        <button
          type="button"
          class="rounded px-1 text-quiet transition-colors hover:text-stain-text disabled:opacity-50 max-sm:hidden"
          disabled={!canDrop}
          onclick={() => onDrop("ban")}
        >
          Ban<span class="sr-only">{` ${perk.name} and roll another`}</span>
        </button>
      {/if}
    </div>

    {#if !fixed}
      <!--
        Pulled in, so the buttons don't make their line taller than its words. With large text on a
        phone they go under the name, which needs the whole width.
      -->
      <div
        class="col-start-3 row-start-1 max-[18rem]:col-start-2 max-[18rem]:row-start-2 max-[18rem]:-ml-2 sm:row-start-2 sm:-my-1.5"
      >
        <SlotControls label={`perk ${slot + 1}, ${perk.name}`} {locked} {onToggleLock} {onReroll} />
      </div>
    {/if}
  </div>

  <div id="effect-{slot}" hidden={!open} class="px-3 pb-3.5 @2xl:px-4 @2xl:pb-4">
    <!-- Sanitized at build time to b, em, br, ul and li with no attributes. -->
    <div class="perk-text text-sm leading-relaxed text-quiet" lang={language.shown}>
      {@html perk.descriptionHtml}
    </div>
    {#if !fixed}
      <!-- What wider screens keep under the name, and a mouse finds in the right-click menu. -->
      <div class="mt-3 flex gap-2 font-display text-lg sm:pointer-fine:hidden">
        {#each [["ban", "Ban"], ["skip", "Skip for now"]] as const as [how, label] (how)}
          <button
            type="button"
            class={[
              "rounded-md border border-rule px-3.5 py-1.5 text-quiet transition-colors active:bg-lifted active:text-ink disabled:opacity-50",
              how === "ban" && "sm:hidden",
            ]}
            disabled={!canDrop}
            onclick={() => onDrop(how)}
          >
            {label}<span class="sr-only">{`: ${perk.name}`}</span>
          </button>
        {/each}
      </div>
    {/if}
  </div>
</li>

<style>
  /*
   * On a phone the name and whose perk it is share two lines, so all four perks fit under their
   * character. This box is as tall as a name of one line with its owner, or as a longer name alone:
   * the owner then stands below it, out of sight but for screen readers. (The name's lines are as
   * high in every size, so two of a smaller one fill the box as well.) Narrower than any phone (or
   * zoomed in), they take all the room they need. (Not `< 40rem`: beside the other limit that's
   * built as a "not" within an "and", which Safari 15 can't read.)
   */
  @media (22.4rem <= width <= 39.99rem) {
    .lines {
      min-height: 2.6rem;
      margin-block: 0.25rem;
      padding-block: 0;
      /* Not by `overflow`, which would take the feet of a last line's letters too. */
      clip-path: inset(0 0 -0.1rem);
    }
    .lines > p {
      --tall: 1.2rem;
      height: var(--tall);
      margin-bottom: calc(-1 * var(--tall));
      padding-top: 0.1rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }
  /* Chinese names have few spaces but often a colon: the line ends there, not anywhere. */
  h3:lang(zh) {
    word-break: keep-all;
  }
</style>
