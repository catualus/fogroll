<script lang="ts">
  import type { Result } from "@fogroll/streak";
  import type { OverlayView } from "../view.ts";

  /** `animate` is off for the preview in the main window. */
  let { view, animate = true }: { view: OverlayView; animate?: boolean } = $props();

  const MODE_LABEL = { classic: "Streak", randomizer: "Randomizer", ironman: "Ironman" } as const;
  const NUMBER: Record<Result, string> = {
    win: "text-win",
    loss: "text-stain-text",
    draw: "text-ink",
    void: "text-ink",
  };
</script>

<!-- The streak: the number big, the best (or Ironman's total) under it, then any lives left. -->
<div class="fogroll-streak flex flex-col items-center justify-center">
  <span class="font-display text-base leading-none text-quiet">{MODE_LABEL[view.mode]}</span>
  {#key view.last?.id}
    <span
      class={[
        "font-display text-[4.25rem] leading-[0.95] font-bold tabular-nums",
        animate && view.last && "pop",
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
          class={["size-2 rotate-45", i < view.lives.left ? "bg-accent" : "border border-quiet/60"]}
        ></span>
      {/each}
    </span>
  {/if}
  {#if view.hooks}
    <span
      class={[
        "mt-1.5 font-display text-sm leading-none tabular-nums",
        view.hooks.count >= view.hooks.need ? "text-win" : "text-quiet",
      ]}
    >
      Hooks {view.hooks.count}/{view.hooks.need}
    </span>
  {/if}
</div>
