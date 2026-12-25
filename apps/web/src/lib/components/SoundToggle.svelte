<script lang="ts">
  import { onMount } from "svelte";
  import { sound } from "#lib/sound.svelte.ts";

  onMount(() => sound.load());
</script>

<!-- Sound on or off: a speaker, with waves when on and a cross when off. -->
<button
  type="button"
  class="grid size-10 place-items-center rounded-md text-quiet max-[24rem]:w-9 transition-[color,background-color,transform] duration-150 ease-out hover:bg-raised hover:text-ink active:scale-[0.97] aria-pressed:text-accent"
  aria-pressed={sound.enabled}
  aria-label="Sound"
  title={sound.enabled ? "Sound on" : "Sound off"}
  onclick={() => sound.toggle()}
>
  <svg
    viewBox="0 0 24 24"
    class="size-5"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none" />
    {#if sound.enabled}
      <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />
    {:else}
      <path d="m16 9.5 5 5m0-5-5 5" />
    {/if}
  </svg>
</button>
