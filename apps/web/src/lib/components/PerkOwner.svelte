<script lang="ts">
  import type { Character } from "@fogroll/schema";
  import { language } from "../data.svelte.ts";

  interface Props {
    /** The character a perk belongs to; null for a general perk. */
    owner: Character | null;
  }

  let { owner }: Props = $props();
</script>

<!-- "The Plague’s perk"; in another language the name alone, as an English ending doesn't fit it. -->
{#if owner === null}
  General perk
{:else if language.shown === "en"}
  {owner.name}’s perk
{:else}
  <span lang={language.shown} translate="no">{owner.name}</span>
{/if}
