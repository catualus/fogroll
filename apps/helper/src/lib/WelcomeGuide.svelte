<script lang="ts">
  import type { Helper } from "./helper.svelte.ts";
  import { formatKeys } from "./keys.ts";
  import type { Page } from "./Rail.svelte";

  let { helper, ongo }: { helper: Helper; ongo: (page: Page) => void } = $props();

  const keys = (action: "win" | "loss") => {
    const bound = helper.hotkeys.find((h) => h.action === action)?.keys;
    return bound ? formatKeys(bound) : null;
  };
  const win = $derived(keys("win"));
  const loss = $derived(keys("loss"));

  const link =
    "font-display font-semibold text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";
</script>

<section
  aria-labelledby="welcome-title"
  class="rounded-xl border border-accent/40 bg-raised/80 p-5 shadow-[0_1px_0_0_rgb(255_255_255/0.03)_inset]"
>
  <h2 id="welcome-title" class="font-display text-2xl font-semibold">Getting started</h2>
  <ol class="mt-3 list-decimal space-y-2 pl-5 marker:font-display marker:text-quiet">
    <li>
      Decide what counts as a win, for killer and survivor.
      <button type="button" class={link} onclick={() => ongo("streak")}>Pick win rules</button>
    </li>
    <li>
      Play the loadout below. Click anything in it to roll that part again, skip it or ban it.
    </li>
    <li>
      After each match, enter the result here{#if win && loss}, or in game with
        <kbd class="font-display">{win}</kbd> and <kbd class="font-display">{loss}</kbd>{/if}.
      Mistakes can be fixed on the History page.
    </li>
    <li>
      Your streak shows over the game while it runs.
      <button type="button" class={link} onclick={() => ongo("overlay")}>Place the overlay</button>
    </li>
  </ol>
  <div
    class="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-rule/70 pt-3"
  >
    <p class="min-w-0 grow basis-56 text-sm text-quiet">
      Closing this window keeps Fogroll in the tray, so the hotkeys still work. Quit from the tray
      icon, or change that on the Hotkeys page.
    </p>
    <button
      type="button"
      class="rounded-md border border-rule px-3 py-1.5 font-display text-base font-medium transition-[color,background-color,border-color,transform] duration-150 ease-out hover:border-quiet hover:bg-lifted active:scale-[0.97]"
      onclick={() => helper.dismissWelcome()}
    >
      Got it
    </button>
  </div>
</section>
