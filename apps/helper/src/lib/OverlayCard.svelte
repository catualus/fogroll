<script lang="ts">
  import LoadoutPiece from "./overlay/LoadoutPiece.svelte";
  import ResultsPiece from "./overlay/ResultsPiece.svelte";
  import StreakPiece from "./overlay/StreakPiece.svelte";
  import type { OverlayView } from "./view.ts";

  /** What to draw; `animate` is off for the preview in the main window. */
  let { view, animate = true }: { view: OverlayView; animate?: boolean } = $props();
</script>

<!--
  The in-game card, as small as what it holds and at most 360 x 176 at size 100% (the overlay
  window's size; the window keeps it in its corner). Drawn in the overlay window, which is
  click-through and never focused, so nothing here is interactive: it's read at a glance
  mid-match. The OBS browser source draws the same card, and its pieces on their own.
-->
<div class="w-max origin-top-left p-1" style:zoom={view.scale} style:opacity={view.opacity}>
  <div
    class="fogroll-card fogroll-panel flex max-w-[352px] gap-3 rounded-xl border border-rule bg-paper p-3 shadow-[0_8px_30px_rgb(0_0_0/0.5)]"
  >
    <div class="flex min-w-[4.25rem] shrink-0 border-r border-rule/70 pr-3 [&>*]:flex-1">
      <StreakPiece {view} {animate} />
    </div>
    <div class="flex max-w-[14rem] min-w-0 flex-col justify-center gap-2">
      <LoadoutPiece {view} />
      <!-- Before the first result there's nothing to show, so no room is kept for it. -->
      {#if view.recent.length > 0}
        <ResultsPiece {view} />
      {/if}
    </div>
  </div>
</div>
