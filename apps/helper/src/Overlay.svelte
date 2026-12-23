<script lang="ts">
  import OverlayCard from "@fogroll/overlay/OverlayCard.svelte";
  import { onMount } from "svelte";
  import { askForView, onView } from "./lib/bridge.ts";
  import type { OverlayView } from "./lib/view.ts";

  let view = $state.raw<OverlayView | null>(null);

  let width = $state(0);
  let height = $state(0);
  /**
   * How much smaller to draw the card where the window has no room for it, so it's never cut off:
   * Windows' larger text makes the page bigger, and the window grows with it only so far (spot in
   * overlay.rs). The one point over is for sizes that didn't come out whole.
   */
  const fit = (scale: number) =>
    Math.min(1, (width + 1) / (360 * scale), (height + 1) / (176 * scale));

  onMount(() => {
    const stop = onView((next) => (view = next));
    // The main window may have sent its view before this page loaded; ask for it.
    void stop.then(() => askForView());
    return () => void stop.then((unlisten) => unlisten());
  });
</script>

<svelte:window bind:innerWidth={width} bind:innerHeight={height} />

<!-- The window is the card's largest size; a smaller card keeps to the window's screen corner. -->
{#if view}
  <div
    aria-hidden="true"
    class={[
      "flex h-screen w-screen",
      view.corner.endsWith("right") && "justify-end",
      view.corner.startsWith("bottom") && "items-end",
    ]}
  >
    <div style:zoom={fit(view.scale)}><OverlayCard {view} /></div>
  </div>
{/if}
