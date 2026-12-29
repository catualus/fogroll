<script lang="ts">
  /** When it has run out, in ms since 1970. */
  let { ends }: { ends: number } = $props();

  let now = $state(Date.now());
  /** Whole seconds, a started one included. */
  const left = $derived(Math.max(0, Math.ceil((ends - now) / 1000)));

  // Only as often as the text changes: whatever is drawn over the game costs it a little.
  $effect(() => {
    if (left === 0) return;
    const timer = setTimeout(() => (now = Date.now()), (ends - now) % 1000 || 1000);
    return () => clearTimeout(timer);
  });
</script>

<span class="tabular-nums">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>
