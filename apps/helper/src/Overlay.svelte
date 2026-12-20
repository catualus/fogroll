<script lang="ts">
  import type { Result } from "@fogroll/streak";
  import { onMount } from "svelte";
  import { askForView, onView } from "./lib/bridge.ts";
  import type { OverlayView } from "./lib/view.ts";

  let view = $state.raw<OverlayView | null>(null);

  onMount(() => {
    const stop = onView((next) => (view = next));
    // The main window may have sent its view before this page loaded; ask for it.
    void stop.then(() => askForView());
    return () => void stop.then((unlisten) => unlisten());
  });

  const MODE_LABEL = { classic: "Streak", randomizer: "Randomizer", ironman: "Ironman" } as const;
  const LETTER: Record<Result, string> = { win: "W", loss: "L", draw: "D", void: "V" };
  const CHIP: Record<Result, string> = {
    win: "bg-win/25 text-win",
    loss: "bg-stain/25 text-stain",
    draw: "bg-lifted text-quiet",
    void: "border border-rule text-quiet",
  };
  const NUMBER: Record<Result, string> = {
    win: "text-win",
    loss: "text-stain",
    draw: "text-ink",
    void: "text-ink",
  };
</script>

<!--
  The in-game card, 360 x 176 at size 100%. The window is click-through and never focused, so
  nothing here is interactive; it's read at a glance mid-match.
-->
{#if view}
  <div
    class="origin-top-left p-1"
    style:zoom={view.scale}
    style:opacity={view.opacity}
    aria-hidden="true"
  >
    <div
      class="grid h-[168px] w-[352px] grid-cols-[104px_1fr] gap-3 rounded-xl border border-rule bg-paper p-3 shadow-[0_8px_30px_rgb(0_0_0/0.5)]"
    >
      <div class="flex flex-col items-center justify-center border-r border-rule/70 pr-3">
        <span class="font-display text-base leading-none text-quiet">{MODE_LABEL[view.mode]}</span>
        {#key view.last?.id}
          <span
            class={[
              "font-display text-[4.25rem] leading-[0.95] font-bold tabular-nums",
              view.last && "pop",
              view.last ? NUMBER[view.last.result] : "text-ink",
            ]}
          >
            {view.ironman ? view.ironman.beaten : view.current}
          </span>
        {/key}
        <span class="font-display text-base leading-none text-quiet">
          {view.ironman ? `of ${view.ironman.total}` : `Best ${view.best}`}
        </span>
        {#if view.lives}
          <span class="mt-2 flex gap-1">
            {#each { length: view.lives.max }, i (i)}
              <span
                class={[
                  "size-2 rotate-45",
                  i < view.lives.left ? "bg-accent" : "border border-quiet/60",
                ]}
              ></span>
            {/each}
          </span>
        {/if}
      </div>

      <div class="flex min-w-0 flex-col justify-between">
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
        <div class="flex h-5 items-center gap-1">
          {#each view.recent as result, i (i)}
            <span
              class={[
                "grid size-5 place-items-center rounded-sm font-display text-xs font-bold",
                CHIP[result],
              ]}
            >
              {LETTER[result]}
            </span>
          {/each}
        </div>
      </div>
    </div>
  </div>
{/if}
