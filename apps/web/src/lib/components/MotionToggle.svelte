<script lang="ts">
  import { onMount } from "svelte";
  import { motion } from "#lib/motion.svelte.ts";

  onMount(() => motion.load());
</script>

<!-- Motion on or off: drifting lines when on, still and struck through when off. -->
<button
  type="button"
  class="grid size-10 place-items-center rounded-md text-quiet max-[24rem]:w-9 transition-[color,background-color,transform] duration-150 ease-out hover:bg-raised hover:text-ink active:scale-[0.97] aria-pressed:text-accent"
  aria-pressed={motion.on}
  aria-label="Motion"
  title={motion.on ? "Motion on" : "Motion off"}
  onclick={() => motion.toggle()}
>
  <svg
    viewBox="0 0 24 24"
    class="size-5"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    aria-hidden="true"
  >
    <path d="M3 8.5c3-2 5-2 8 0s5 2 8 0M3 15.5c3-2 5-2 8 0s5 2 8 0" />
    {#if !motion.on}
      <path d="M4 4l16 16" />
    {/if}
  </svg>
</button>
