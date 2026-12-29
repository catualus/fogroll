<script lang="ts">
  import LoadoutPiece from "@fogroll/overlay/LoadoutPiece.svelte";
  import OverlayCard from "@fogroll/overlay/OverlayCard.svelte";
  import ResultsPiece from "@fogroll/overlay/ResultsPiece.svelte";
  import StreakPiece from "@fogroll/overlay/StreakPiece.svelte";
  import { onMount } from "svelte";
  import type { OverlayView } from "./lib/bridge.ts";
  import { STREAM_PIECES, type StreamPiece } from "./lib/stream.ts";

  // The address is /obs/<token>/<piece>, served by the helper (src-tauri/src/stream.rs).
  const [, , token = "", name = ""] = location.pathname.split("/");
  const piece = STREAM_PIECES.find((p) => p.id === name) as StreamPiece | undefined;

  let sent = $state.raw<OverlayView | null>(null);
  /** Hotkey notices are for the player, not the stream. */
  const view = $derived(sent && { ...sent, opacity: 1, scale: 1, notice: null });
  let width = $state(0);
  let height = $state(0);
  /** Drawn to fill the browser source: its width and height in OBS set the size. */
  const zoom = $derived(piece ? Math.min(width / piece.width, height / piece.height) : 1);

  onMount(() => {
    const events = new EventSource(`/obs/${token}/events`);
    events.onmessage = (event) => (sent = JSON.parse(event.data) as OverlayView);
    // Closed for good (not just reconnecting): the address was replaced, so show nothing.
    events.onerror = () => {
      if (events.readyState === EventSource.CLOSED) sent = null;
    };
    return () => events.close();
  });
</script>

<svelte:window bind:innerWidth={width} bind:innerHeight={height} />

<!--
  Fixed layouts, scaled as a whole, so a source looks the same at any size. Before the first game,
  the results piece has nothing to show, so it draws nothing rather than an empty box.
-->
{#if view && piece && !(piece.id === "results" && view.recent.length === 0)}
  <div class="origin-top-left" style:zoom aria-hidden="true">
    {#if piece.id === "card"}
      <OverlayCard {view} />
    {:else}
      <div class="p-1">
        <div
          class={[
            "fogroll-panel flex rounded-xl border border-rule bg-paper shadow-[0_0_0_1px_rgb(0_0_0/0.55),0_1px_3px_rgb(0_0_0/0.4)] [&>*]:flex-1",
            piece.id === "results" ? "px-2 py-[7px]" : "p-3",
          ]}
          style:width="{piece.width - 8}px"
          style:height="{piece.height - 8}px"
        >
          {#if piece.id === "streak"}
            <StreakPiece {view} />
          {:else if piece.id === "loadout"}
            <LoadoutPiece {view} alone />
          {:else}
            <ResultsPiece {view} />
          {/if}
        </div>
      </div>
    {/if}
  </div>
{/if}
