<script lang="ts">
  interface Props {
    /** Tailwind size of the mark, e.g. "size-8". */
    size?: string;
    /** Show the word beside the mark. */
    word?: boolean;
  }

  let { size = "size-8", word = true }: Props = $props();
</script>

<!--
  The mark: a perk slot (the game's diamond) with a lantern flame inside and fog across its foot.
  Decorative: the word, or the link around it, carries the name.
-->
<span class="inline-flex items-center gap-2.5">
  <svg viewBox="0 0 32 32" class={["shrink-0", size]} aria-hidden="true">
    <path
      d="M16 3.5 28.5 16 16 28.5 3.5 16Z"
      fill="var(--tile)"
      stroke="var(--ink)"
      stroke-width="2"
      stroke-linejoin="round"
    />
    <path
      d="M16 9.5c2.6 3 3.6 5.1 3.6 6.9a3.6 3.6 0 0 1-7.2 0c0-1.8 1-3.9 3.6-6.9Z"
      fill="var(--accent)"
    />
    <path
      d="M5.5 21.5h9M17.5 21.5h9M9 24.5h14"
      stroke="var(--quiet)"
      stroke-width="1.6"
      stroke-linecap="round"
    />
  </svg>
  {#if word}
    <span class="font-display text-2xl leading-none font-bold tracking-tight" translate="no">
      Fogroll
    </span>
  {/if}
</span>
