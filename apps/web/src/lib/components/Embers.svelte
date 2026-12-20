<script lang="ts">
  interface Props {
    /** How many embers. */
    count?: number;
  }

  let { count = 14 }: Props = $props();

  /**
   * Fixed, evenly spread values (a golden-ratio walk), so every ember differs from its neighbours
   * and the page renders the same each time. Negative delays start them mid-flight.
   */
  const embers = $derived(
    Array.from({ length: count }, (_, i) => {
      const r = (i * 0.618034) % 1;
      const q = (i * 0.414214) % 1;
      return {
        x: `${10 + r * 80}%`,
        dx: `${(q - 0.5) * 5}rem`,
        s: `${2 + Math.round(q * 2)}px`,
        t: `${3.6 + r * 3}s`,
        d: `${-(q * 6).toFixed(2)}s`,
      };
    }),
  );
</script>

<!-- Embers rising through the light, in its colour. Decorative. -->
<span aria-hidden="true" class="pointer-events-none absolute inset-0 overflow-hidden">
  {#each embers as ember, i (i)}
    <span
      class="ember"
      style:--x={ember.x}
      style:--dx={ember.dx}
      style:--s={ember.s}
      style:--t={ember.t}
      style:--d={ember.d}
    ></span>
  {/each}
</span>
