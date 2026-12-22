<script lang="ts">
  import OverlayCard from "@fogroll/overlay/OverlayCard.svelte";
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
</script>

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
    <OverlayCard {view} />
  </div>
{/if}
