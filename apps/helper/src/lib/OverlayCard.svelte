<script lang="ts">
  import LoadoutPiece from "./overlay/LoadoutPiece.svelte";
  import ResultsPiece from "./overlay/ResultsPiece.svelte";
  import StreakPiece from "./overlay/StreakPiece.svelte";
  import type { OverlayView } from "./view.ts";

  /** What to draw; `animate` is off for the preview in the main window. */
  let { view, animate = true }: { view: OverlayView; animate?: boolean } = $props();
</script>

<!--
  The in-game card, 360 x 176 at size 100%. Drawn in the overlay window, which is click-through and
  never focused, so nothing here is interactive: it's read at a glance mid-match. The OBS browser
  source draws the same card, and its pieces on their own.
-->
<div class="origin-top-left p-1" style:zoom={view.scale} style:opacity={view.opacity}>
  <div
    class="fogroll-card fogroll-panel grid h-[168px] w-[352px] grid-cols-[104px_1fr] gap-3 rounded-xl border border-rule bg-paper p-3 shadow-[0_8px_30px_rgb(0_0_0/0.5)]"
  >
    <div class="flex border-r border-rule/70 pr-3 [&>*]:flex-1">
      <StreakPiece {view} {animate} />
    </div>
    <div class="flex min-w-0 flex-col justify-between">
      <LoadoutPiece {view} />
      <ResultsPiece {view} />
    </div>
  </div>
</div>
