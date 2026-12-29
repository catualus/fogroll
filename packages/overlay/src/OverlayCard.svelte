<script lang="ts">
  import { fade } from "svelte/transition";
  import LoadoutPiece from "./LoadoutPiece.svelte";
  import ResultsPiece from "./ResultsPiece.svelte";
  import StreakPiece from "./StreakPiece.svelte";
  import type { CardView } from "./view.ts";

  /** What to draw; `animate` is off for the preview in the helper's window. */
  let { view, animate = true }: { view: CardView; animate?: boolean } = $props();
</script>

<!--
  The in-game card, as small as what it holds and at most 360 x 176 at size 100% (the overlay
  window's size; the window keeps it in its corner). Drawn in the overlay window, which is
  click-through and never focused, so nothing here is interactive: it's read at a glance
  mid-match. The OBS browser source draws the same card, and its pieces on their own; the
  website shows it on the page about the helper.

  Its panel (.fogroll-card in overlay.css) keeps its shadow inside the 4 px margin, and the
  opacity setting thins only the panel: the numbers and icons stay solid over a bright map.
-->
<div class="w-max origin-top-left p-1" style:zoom={view.scale}>
  <div
    class="fogroll-card fogroll-panel flex max-w-88 gap-3 rounded-xl border p-3"
    style:--solid="{Math.round(view.opacity * 100)}%"
  >
    <div class="flex min-w-[4.25rem] shrink-0 border-r border-rule/70 pr-3 [&>*]:flex-1">
      <StreakPiece {view} {animate} />
    </div>
    <div
      class={[
        "flex max-w-[14rem] min-w-0 flex-col justify-center",
        view.vote ? "gap-1.5" : "gap-2",
      ]}
    >
      <LoadoutPiece {view} {animate} />
      {#if view.notice}
        <!-- What a hotkey just did takes the results' place for a few seconds. While chat votes, there
             are none, and it takes the place of the vote's last line. -->
        {#key view.notice.id}
          <p
            class={[
              "fogroll-notice font-display text-sm leading-tight text-balance text-ink",
              view.vote ? "line-clamp-1" : "line-clamp-2",
            ]}
            in:fade={{ duration: animate ? 120 : 0 }}
          >
            {view.notice.text}
          </p>
        {/key}
      {:else if !view.vote && view.recent.length > 0}
        <!-- Before the first result there's nothing to show, so no room is kept for it. -->
        <ResultsPiece {view} />
      {/if}
    </div>
  </div>
</div>
