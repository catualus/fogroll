<script lang="ts">
  import "../app.css";
  import { page } from "$app/state";
  import Atmosphere from "#lib/components/Atmosphere.svelte";
  import Logo from "#lib/components/Logo.svelte";
  import MotionToggle from "#lib/components/MotionToggle.svelte";
  import SoundToggle from "#lib/components/SoundToggle.svelte";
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

  const onRoller = $derived(page.url.pathname.startsWith("/roll"));
  const link = "underline decoration-rule underline-offset-2 transition-colors hover:text-ink";
</script>

<a
  href="#main"
  class="sr-only rounded-md bg-ink px-3 py-2 font-display text-lg text-paper focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
>
  Skip to content
</a>

<Atmosphere />

<!-- Bottom padding on phones keeps the roller's pinned Roll bar from covering the footer. -->
<div class={["relative isolate z-[1] flex min-h-dvh flex-col", onRoller && "max-sm:pb-24"]}>
  <header
    class="mx-auto flex w-full max-w-6xl items-center justify-between gap-6 px-5 pt-5 sm:px-8"
  >
    <a href="/" class="rounded-md text-ink" aria-label="Fogroll home">
      <Logo />
    </a>
    <nav aria-label="Site" class="flex items-center gap-1 font-display text-lg">
      <a
        href="/#roster"
        class="rounded-md px-3 py-1.5 text-quiet transition-colors hover:bg-raised hover:text-ink"
      >
        Roster
      </a>
      <a
        href="/roll/"
        aria-current={onRoller ? "page" : undefined}
        class={[
          "rounded-md px-3 py-1.5 transition-colors",
          onRoller ? "text-ink" : "text-quiet hover:bg-raised hover:text-ink",
        ]}
      >
        Roller
      </a>
      <MotionToggle />
      <SoundToggle />
    </nav>
  </header>

  <main id="main" class="w-full flex-1">
    {@render children()}
  </main>

  <footer
    class="mx-auto w-full max-w-6xl px-5 pt-10 pb-8 text-sm leading-relaxed text-quiet sm:px-8"
  >
    <div class="grid gap-6 border-t border-rule pt-6 md:grid-cols-[auto_minmax(0,1fr)] md:gap-12">
      <div>
        <Logo size="size-6" />
        <p class="mt-2 tabular-nums">
          Dead by Daylight <span translate="no">{meta.gameVersion}</span>, data from {dataDate}
        </p>
      </div>
      <div class="max-w-[70ch] space-y-2">
        <p>
          Fogroll is an unofficial, fan-made project, not affiliated with or endorsed by Behaviour
          Interactive. Dead by Daylight and all related names and art are trademarks or copyrights
          of Behaviour Interactive Inc. Licensed characters, their names and likenesses belong to
          their respective owners.
        </p>
        <p>
          Game data from <a class={link} href="https://dbd.tricky.lol/">dbd.tricky.lol</a>.
          {#if iconSource}
            Icons from <a class={link} href={iconSource.url}>{iconSource.name}</a>.
          {/if}
          Source code on <a class={link} href="https://github.com/catualus/fogroll">GitHub</a>,
          under the MIT license.
        </p>
      </div>
    </div>
  </footer>
</div>
