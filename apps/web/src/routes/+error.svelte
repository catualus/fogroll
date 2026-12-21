<script lang="ts">
  /**
   * Shown for an address the site doesn't have (nginx serves 404.html, the adapter's fallback
   * page, which draws this) and for any error while a page loads.
   */
  import { page } from "$app/state";

  const missing = $derived(page.status === 404);
  const link =
    "rounded-md px-3 py-1.5 font-display text-xl text-ink underline decoration-rule underline-offset-4 transition-colors hover:bg-raised hover:decoration-accent";
</script>

<svelte:head>
  <title>{missing ? "Not found" : "Something went wrong"} · Fogroll</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<div class="mx-auto max-w-6xl px-5 pt-16 pb-24 sm:px-8">
  <h1 class="font-display text-5xl font-bold tracking-tight text-ink sm:text-6xl">
    {missing ? "Lost in the fog" : "Something went wrong"}
  </h1>
  <p class="mt-4 max-w-[60ch] text-lg leading-relaxed text-quiet">
    {#if missing}
      There's nothing at this address. A shared loadout link opens on the roller, so if one sent you
      here, check that it was copied whole.
    {:else}
      This page couldn't be shown ({page.status}). Reloading usually fixes it.
    {/if}
  </p>
  <nav aria-label="Ways back" class="mt-8 -ml-3 flex flex-wrap gap-2">
    <a href="/" class={link}>Home</a>
    <a href="/roll/" class={link}>Roll a loadout</a>
    <a href="/perks/" class={link}>Perks</a>
    <a href="/helper/" class={link}>Desktop helper</a>
  </nav>
</div>
