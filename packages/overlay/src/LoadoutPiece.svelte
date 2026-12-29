<script lang="ts">
  import { wholeWidth } from "@fogroll/theme/names.ts";
  import type { CardView } from "./view.ts";

  let { view }: { view: CardView } = $props();
</script>

<!--
  The loadout: who you're playing and the win rule, then the four perks. A long name is set smaller
  to stay whole on its line, which is as high for every name: the card keeps its size.
-->
<div class="fogroll-loadout flex min-w-0 flex-col justify-between gap-2">
  {#if view.character}
    <div class="flex min-w-0 items-center gap-2.5">
      <span
        class={[
          "relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-full border bg-raised",
          view.character.role === "killer" ? "border-stain/70" : "border-accent/70",
        ]}
      >
        {#if view.character.portrait}
          <img src={view.character.portrait} alt="" class="size-full object-cover" />
        {/if}
      </span>
      <span class="min-w-0">
        <span
          class="block truncate font-display text-[length:clamp(0.7rem,10.6rem/var(--whole),1.3rem)] leading-[1.625rem] font-semibold text-ink"
          style:--whole={wholeWidth(view.character.name)}
          lang={view.lang}
        >
          {view.character.name}
        </span>
        <span class="block truncate font-display text-sm leading-tight text-quiet">
          Win: {view.rule}
        </span>
        <!-- Without it, a notice has room for its two lines. -->
        {#if view.challenge && !view.notice}
          <span class="block truncate font-display text-xs leading-tight text-accent">
            {view.challenge}
          </span>
        {/if}
      </span>
    </div>
    <div class="flex gap-1.5">
      {#each view.perks as perk, i (i)}
        <span class="relative grid size-11 place-items-center">
          <span class="perk-tile size-[1.85rem] rotate-45"></span>
          {#if perk.icon}
            <img src={perk.icon} alt="" class="relative size-11" />
          {/if}
        </span>
      {/each}
    </div>
  {:else}
    <span class="text-sm text-quiet italic">No loadout yet</span>
  {/if}
</div>
