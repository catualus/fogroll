<script lang="ts">
  import type { Result } from "@fogroll/streak";
  import type { OverlayView } from "../view.ts";

  let { view }: { view: OverlayView } = $props();

  const LETTER: Record<Result, string> = { win: "W", loss: "L", draw: "D", void: "V" };
  const CHIP: Record<Result, string> = {
    win: "bg-win/25 text-win",
    loss: "bg-stain/25 text-stain-text",
    draw: "bg-lifted text-quiet",
    void: "border border-rule text-quiet",
  };
</script>

<!-- The last few results, newest first. -->
<div class="fogroll-results flex h-5 items-center gap-1">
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
