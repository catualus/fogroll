<script lang="ts">
  import "../app.css";
  import { meta } from "#lib/data.ts";
  import type { LayoutProps } from "./$types";

  let { children }: LayoutProps = $props();

  const dataDate = new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(meta.generatedAt));
  const iconSource = (meta.sources as { name: string; url: string }[]).find(
    (source) => source.name === "deadbydaylight.wiki.gg",
  );
</script>

<svelte:head>
  <title>Fogroll: Dead by Daylight loadout randomizer</title>
</svelte:head>

<a
  href="#main"
  class="sr-only rounded-md bg-ink px-3 py-2 font-display text-lg text-paper focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
>
  Skip to the loadout
</a>

<!-- Bottom padding on phones keeps the pinned Roll bar from covering the footer. -->
<div class="flex min-h-dvh flex-col max-sm:pb-24">
  <header class="mx-auto flex w-full max-w-5xl items-baseline justify-between px-5 pt-6 sm:px-8">
    <a href="/" class="font-display text-2xl font-semibold tracking-tight text-ink" translate="no">
      Fogroll
    </a>
    <p class="text-sm text-quiet">
      Dead by Daylight <span class="tabular-nums" translate="no">{meta.gameVersion}</span>
    </p>
  </header>

  <main id="main" class="mx-auto w-full max-w-5xl flex-1 px-5 pt-8 pb-16 sm:px-8">
    {@render children()}
  </main>

  <footer class="mx-auto w-full max-w-5xl px-5 pb-8 text-sm leading-relaxed text-quiet sm:px-8">
    <div class="max-w-[70ch] space-y-2 border-t border-rule pt-5">
      <p>
        Fogroll is an unofficial, fan-made project, not affiliated with or endorsed by Behaviour
        Interactive. Dead by Daylight and all related names and art are trademarks or copyrights of
        Behaviour Interactive Inc.
      </p>
      <p>
        Game data from <a
          class="underline decoration-rule underline-offset-2 hover:text-ink"
          href="https://dbd.tricky.lol/"
        >
          dbd.tricky.lol
        </a>, updated {dataDate}.
        {#if iconSource}
          Icons from <a
            class="underline decoration-rule underline-offset-2 hover:text-ink"
            href={iconSource.url}
          >
            {iconSource.name}
          </a>.
        {/if}
        Source code on
        <a
          class="underline decoration-rule underline-offset-2 hover:text-ink"
          href="https://github.com/catualus/fogroll"
        >
          GitHub
        </a>, under the MIT license.
      </p>
    </div>
  </footer>
</div>
