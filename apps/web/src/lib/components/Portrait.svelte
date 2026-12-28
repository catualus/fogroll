<script lang="ts">
  import type { ClassValue } from "svelte/elements";
  import { LARGE_PORTRAIT_SIZE, largePortrait, PORTRAIT_SIZE } from "@fogroll/schema/portraits";

  interface Props {
    /** The portrait's URL; null when there's no art (or licensed art is switched off). */
    src: string | null;
    /** Sizing and layout classes for the box (a string, array or object, as for `class`). */
    class?: ClassValue;
    /**
     * How wide it's shown, as an image's `sizes`, where that's large: a screen that can show more
     * than the usual file has gets the larger one.
     */
    sizes?: string;
    /** Fade the bust into the fog at its feet. */
    fade?: boolean;
    /** "lazy" for long grids. */
    loading?: "eager" | "lazy";
  }

  let { src, class: className = "", sizes, fade = true, loading = "eager" }: Props = $props();

  /** The portrait whose larger file didn't come, so it's shown from the usual one. */
  let failed = $state<string | null>(null);
  const srcset = $derived(
    src && sizes && src !== failed
      ? `${src} ${PORTRAIT_SIZE}w, ${largePortrait(src)} ${LARGE_PORTRAIT_SIZE}w`
      : undefined,
  );
</script>

<!--
  Portraits are busts on transparency, so they stand straight on the page. A character without
  art gets a generic silhouette. Always decorative: the name is written beside it.

  `loading`, `sizes` and `srcset` come before `src`, as attributes are set in this order. Browsers
  start loading a picture they know from an earlier page the moment it has its address, and Safari
  any picture. The other way round, every visit but the first downloaded all the portraits in panels
  nobody had opened, and Safari would get both files of one that's shown large.

  A large one is decoded with the frame it's first seen in. Chrome would do so a frame later, as it
  has many pixels, and a spin would land on an empty stage.
-->
<span class={["grid place-items-end", className]} aria-hidden="true">
  {#if src}
    <img
      {loading}
      decoding={sizes ? "sync" : "async"}
      {sizes}
      {srcset}
      {src}
      alt=""
      width="320"
      height="320"
      class={["size-full object-contain object-bottom", fade && "fade-feet"]}
      onerror={() => (failed = src)}
    />
  {:else}
    <svg viewBox="0 0 64 64" class="size-4/5 justify-self-center text-rule" fill="currentColor">
      <circle cx="32" cy="25" r="12" />
      <path d="M8 64c0-15 10.7-24 24-24s24 9 24 24z" />
    </svg>
  {/if}
</span>
