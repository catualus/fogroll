<script lang="ts">
  import type { Character } from "@fogroll/schema";
  import { widestWord } from "@fogroll/theme/names.ts";
  import { language } from "#lib/data.svelte.ts";
  import type { Phase } from "#lib/reveal.svelte.ts";
  import Crows from "./Crows.svelte";
  import Embers from "./Embers.svelte";
  import Portrait from "./Portrait.svelte";
  import SlotControls from "./SlotControls.svelte";

  interface Props {
    character: Character;
    /** The chapter they came with. */
    chapter: string;
    portrait: string | null;
    locked: boolean;
    phase: Phase;
    /** The face the portrait shows while it spins. */
    face: string | null;
    /** Anything still spinning, which sets a killer's light racing. */
    spinning: boolean;
    /** Bumped on each spin, to send the crows up. */
    flight: number;
    onToggleLock: () => void;
    onReroll: () => void;
    /** Opens the slot's menu. */
    onMenu: (event: MouseEvent) => void;
  }

  let {
    character,
    chapter,
    portrait,
    locked,
    phase,
    face,
    spinning,
    flight,
    onToggleLock,
    onReroll,
    onMenu,
  }: Props = $props();

  /** How wide the portrait is, as its box's classes below have it (vh, as every browser knows it). */
  const SIZES =
    "(min-width: 80rem) clamp(12rem, 100vh - 20rem, 21rem), " +
    "(min-width: 64rem) clamp(12rem, 100vh - 20rem, 18rem), (min-width: 40rem) 11rem, 6.5rem";

  const killer = $derived(character.role === "killer");
  const whirling = $derived(phase === "spinning" && face !== null);
  /** An Asian name's parts, each with the dot behind it: a line may end after one, not within. */
  const parts = $derived(character.name.match(/[^・･·‧•]+[・･·‧•]*/gu) ?? []);
</script>

<!--
  The stage: the character in their side's light. On narrow screens they stand on the build's edge
  with their name beside them; from 1024 px they stand left of it, over their name, and stay in
  view while long effects are read.
-->
<section
  data-slot="character"
  aria-label="Character"
  class={[
    "relative flex items-end gap-3 max-[14rem]:flex-col max-[14rem]:items-stretch max-[14rem]:gap-0 sm:gap-6 lg:sticky lg:top-5 lg:z-10 lg:flex-col lg:items-stretch lg:gap-0 lg:self-start",
    killer ? "light-killer" : "light-survivor",
  ]}
>
  <!-- Wider than the stage from 1024 px, so the crows can cross the build. -->
  <div class="pointer-events-none absolute inset-y-0 left-0 w-full lg:w-[44rem]">
    <Crows {flight} />
  </div>
  {#key character.id}
    <div
      class={[
        "rise relative size-26 shrink-0 [--rise:-7rem] max-[22rem]:size-21 max-[18rem]:size-18 sm:size-44 sm:[--rise:-12rem] lg:mx-auto lg:size-[clamp(12rem,100svh-20rem,18rem)] lg:[--rise:-17rem] xl:size-[clamp(12rem,100svh-20rem,21rem)]",
        // Chrome before 108 has no svh.
        "not-supports-[height:1svh]:lg:size-[clamp(12rem,100vh-20rem,18rem)] not-supports-[height:1svh]:xl:size-[clamp(12rem,100vh-20rem,21rem)]",
      ]}
    >
      <!-- The side's light: a killer's beats (racing while the roll lands), a survivor's flickers. -->
      <span
        class={[
          "glow pointer-events-none absolute inset-x-[-25%] top-[10%] bottom-[-30%]",
          killer ? "heartbeat" : "flicker",
          killer && spinning && "racing",
        ]}
      ></span>
      <Embers />
      <span class={["relative block size-full", phase === "landed" && "slam"]}>
        {#if whirling}
          {#key face}
            <Portrait src={face} class="reel absolute inset-0" />
          {/key}
        {/if}
        <!-- Behind the whirling faces already, so it has come by the time it lands. -->
        <Portrait src={portrait} sizes={SIZES} class={["size-full", whirling && "invisible"]} />
        <span class="flash"></span>
      </span>
    </div>
  {/key}
  <div class="@container relative min-w-0 flex-1 pb-2 sm:pb-5 lg:-mt-10 lg:pb-0">
    <!-- Raised: the name's lines are closer than its letters' boxes are tall, so those reach up over
         the buttons and would take the clicks. -->
    <div class="relative z-1 flex items-center gap-1 max-sm:justify-between sm:gap-3">
      {#key character.role}
        <p
          class={["rise font-display text-lg", killer ? "text-stain-text" : "text-accent"]}
          style:--delay="60ms"
        >
          {killer ? "Killer" : "Survivor"}
        </p>
      {/key}
      <div
        class={[
          "-my-1.5 rounded-md border-2 transition-[border-color] duration-150",
          locked ? "border-accent" : "border-transparent",
        ]}
      >
        <SlotControls label="character" {locked} {onToggleLock} {onReroll} {onMenu} />
      </div>
    </div>
    {#key character.id}
      <div class="rise" style:--delay="60ms">
        <div class={["veil", phase === "spinning" && "veiled"]}>
          <h2
            class="font-display fit-4xl leading-[0.95] font-bold tracking-tight wrap-break-word break-keep text-ink sm:fit-7xl sm:leading-[0.92] lg:fit-6xl xl:fit-7xl"
            style:--widest={widestWord(character.name, { whole: true })}
            lang={language.shown}
            translate="no"
          >
            {#if parts.length === 1}
              {character.name}
            {:else}
              {#each parts as part, i (i)}<wbr /><span class="whitespace-nowrap">
                  {part}
                </span>{/each}
            {/if}
          </h2>
          <p
            class="mt-1 truncate text-sm text-quiet italic sm:mt-2 sm:text-lg"
            lang={character.dlcId === null ? undefined : language.shown}
            translate="no"
          >
            {chapter}
          </p>
        </div>
      </div>
    {/key}
  </div>
</section>
