<script lang="ts">
  /** `still`: for a page left open for hours on a phone, where moving fog would cost its battery. */
  let { still = false }: { still?: boolean } = $props();
</script>

<!--
  The fog every page sits in: two banks rolling slowly in opposite directions, the near one
  thicker toward the ground. Fixed above the body's background and below the page (which sits at
  z-index 1), never in the way of a click.
-->
<div aria-hidden="true" class="pointer-events-none fixed inset-0 z-0 overflow-hidden">
  {#each ["fog-far", "fog-near"] as bank (bank)}
    <div class={["fog-bank", bank]} style:animation={still ? "none" : undefined}></div>
  {/each}
</div>
