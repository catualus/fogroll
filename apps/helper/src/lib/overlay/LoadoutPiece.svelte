<script lang="ts">
  import type { OverlayView } from "../view.ts";

  let { view }: { view: OverlayView } = $props();
</script>

<!-- The loadout: who you're playing and the win rule, then the four perks. -->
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
          class="block truncate font-display text-[1.3rem] leading-tight font-semibold text-ink"
        >
          {view.character.name}
        </span>
        <span class="block truncate font-display text-sm leading-tight text-quiet">
          Win: {view.rule}
        </span>
        {#if view.challenge}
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
