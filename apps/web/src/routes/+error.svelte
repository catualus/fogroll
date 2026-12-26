<script lang="ts">
  /**
   * Shown for an address the site doesn't have (nginx serves 404.html, the adapter's fallback
   * page, which draws this) and for any page that didn't load, mostly for want of a connection.
   */
  import { onDestroy } from "svelte";
  import { afterNavigate, beforeNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { Retry } from "#lib/retry.svelte.ts";

  const missing = $derived(page.status === 404);
  const retry = new Retry();
  const link =
    "rounded-md px-3 py-1.5 font-display text-xl text-ink underline decoration-rule underline-offset-4 transition-colors hover:bg-raised hover:decoration-accent";

  // By itself only after a link. A page that has just been loaded whole and still fails would
  // otherwise load again and again: there it's up to the visitor.
  afterNavigate(({ type }) => {
    if (!missing && type !== "enter") retry.start();
  });
  beforeNavigate(() => retry.stop());
  onDestroy(() => retry.stop());
</script>

<svelte:head>
  <title>{missing ? "Not found" : "This page didn't load"} · Fogroll</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<svelte:window ononline={() => retry.hurry()} />

<div
  class={["mx-auto max-w-6xl px-5 pt-16 pb-24 sm:px-8", !missing && !retry.unreachable && "late"]}
>
  <h1 class="font-display text-5xl font-bold tracking-tight text-ink sm:text-6xl">
    {missing ? "Lost in the fog" : "This page didn't load"}
  </h1>
  <p class="mt-4 max-w-[60ch] text-lg leading-relaxed text-quiet">
    {#if missing}
      There's nothing at this address. A shared loadout link opens on the roller, so if one sent you
      here, check that it was copied whole.
    {:else if retry.unreachable}
      Fogroll can't be reached. Check your connection: this page opens by itself once it's back.
    {:else}
      Trying again usually helps.
    {/if}
  </p>
  {#if !missing}
    <button
      type="button"
      class="mt-6 min-w-32 rounded-md bg-accent px-4 py-1.5 font-display text-xl font-semibold text-on-accent transition-[background-color,transform] duration-150 ease-out hover:bg-accent-hover active:scale-[0.97]"
      onclick={() => retry.start()}
    >
      {retry.trying ? "Trying…" : "Try again"}
    </button>
    <p class="sr-only" role="status">
      {retry.trying ? "Trying again." : retry.unreachable ? "Fogroll can't be reached." : ""}
    </p>
  {/if}
  <nav aria-label="Ways back" class="mt-8 -ml-3 flex flex-wrap gap-2">
    <a href="/" class={link}>Home</a>
    <a href="/roll/" class={link}>Roll a loadout</a>
    <a href="/perks/" class={link}>Perks</a>
    <a href="/helper/" class={link}>Desktop helper</a>
  </nav>
</div>

<style>
  /* Mostly the page can be had after all, and is there within a moment: until then it says nothing. */
  .late {
    animation: late 0s 0.5s both;
  }
  @keyframes late {
    from {
      visibility: hidden;
    }
  }
</style>
