<script lang="ts">
  import type { ClassValue } from "svelte/elements";

  interface Props {
    /** The portrait's URL; null when there's no art (or licensed art is switched off). */
    src: string | null;
    /** Sizing and layout classes for the box (a string, array or object, as for `class`). */
    class?: ClassValue;
    /** Fade the bust into the fog at its feet. */
    fade?: boolean;
    /** "lazy" for long grids. */
    loading?: "eager" | "lazy";
  }

  let { src, class: className = "", fade = true, loading = "eager" }: Props = $props();
</script>

<!--
  Portraits are busts on transparency, so they stand straight on the page. A character without
  art gets a generic silhouette. Always decorative: the name is written beside it.

  `loading` comes before `src`, as attributes are set in this order: a picture the browser knows
  from an earlier page starts loading the moment it has its address. The other way round, every
  visit but the first downloaded all the portraits in panels nobody had opened.
-->
<span class={["grid place-items-end", className]} aria-hidden="true">
  {#if src}
    <img
      {loading}
      {src}
      alt=""
      width="320"
      height="320"
      decoding="async"
      class={["size-full object-contain object-bottom", fade && "fade-feet"]}
    />
  {:else}
    <svg viewBox="0 0 64 64" class="size-4/5 justify-self-center text-rule" fill="currentColor">
      <circle cx="32" cy="25" r="12" />
      <path d="M8 64c0-15 10.7-24 24-24s24 9 24 24z" />
    </svg>
  {/if}
</span>
