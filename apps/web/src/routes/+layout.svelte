<script lang="ts">
  import "../app.css";
  import { afterNavigate, beforeNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { PRELOAD_FONTS } from "@fogroll/theme/fonts.ts";
  import { loadAhead } from "#lib/ahead.ts";
  import Atmosphere from "#lib/components/Atmosphere.svelte";
  import LanguageSelect from "#lib/components/LanguageSelect.svelte";
  import Logo from "#lib/components/Logo.svelte";
  import MotionToggle from "#lib/components/MotionToggle.svelte";
  import SoundToggle from "#lib/components/SoundToggle.svelte";
  import { DATA_URL, language, meta } from "#lib/data.svelte.ts";
  import { longDate } from "#lib/labels.ts";
  import { LANGUAGE_KEY } from "#lib/language.svelte.ts";
  import { overtake } from "#lib/site.ts";
  import type { LayoutProps } from "./$types";

  let { children }: LayoutProps = $props();

  beforeNavigate(overtake);
  // Also once the first page is up. What didn't come then is tried again with a connection.
  afterNavigate(loadAhead);

  const iconSource = (meta.sources as { name: string; url: string }[]).find(
    (source) => source.name === "deadbydaylight.wiki.gg",
  );

  const onRoller = $derived(page.url.pathname.startsWith("/roll"));
  /** Phone control is a tool of its own, held during a match: no menu around it to press. */
  const onRemote = $derived(page.route.id === "/remote");
  /**
   * Whether the page this visit starts on waits for the game data. The front page's characters do
   * too, but came no sooner: a slow phone is still busy with the scripts by then. Later pages ask
   * for it as soon as they open, and mostly find it loaded.
   */
  const startsWithData = ["/roll", "/perks"].includes(page.route.id ?? "");
  const here = (path: string) => page.url.pathname.startsWith(path);
  const nav = [
    { href: "/perks/", path: "/perks", label: "Perks" },
    { href: "/roll/", path: "/roll", label: "Roller" },
    { href: "/helper/", path: "/helper", label: "Helper" },
  ];
  const link = "underline decoration-rule underline-offset-2 transition-colors hover:text-ink";
</script>

<!-- The fonts of the first screen start loading with the page, not once the CSS asks for them,
     so headings don't swap face after they've drawn. The game data does too, not once the scripts
     have run, but gives way to all the first words need. Both need crossorigin, though they're the
     site's own: it's how they're asked for. -->
<svelte:head>
  {#each PRELOAD_FONTS as href (href)}
    <link rel="preload" as="font" type="font/woff2" {href} crossorigin="anonymous" />
  {/each}
  {#if startsWithData}
    <link rel="preload" as="fetch" href={DATA_URL} crossorigin="anonymous" fetchpriority="low" />
  {/if}
  <!-- Phone control has its own, so that added to a home screen it opens itself. -->
  <link rel="manifest" href={onRemote ? "/remote/manifest.json" : "/manifest.webmanifest"} />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
</svelte:head>

<!-- A language picked in another tab, or everything cleared there (no key). -->
<svelte:window
  ononline={loadAhead}
  onstorage={({ key }) => {
    if (key === LANGUAGE_KEY || key === null) language.follow();
  }}
/>

{#if onRemote}
  <Atmosphere still />
  <main class="relative isolate z-[1] min-h-dvh">
    {@render children()}
  </main>
{:else}
  <a
    href="#main"
    class="sr-only rounded-md bg-ink px-3 py-2 font-display text-lg text-paper focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
  >
    Skip to content
  </a>

  <Atmosphere />

  <!-- Bottom padding on phones keeps the roller's pinned Roll bar from covering the footer. -->
  <div class={["relative isolate z-[1] flex min-h-dvh flex-col", onRoller && "max-sm:pb-24"]}>
    <!-- With large text or a zoomed page the links stand closer, then go under the logo, instead of
         off the screen. -->
    <header
      class="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-5 pt-5 max-[21.6rem]:gap-x-2 max-[19.4rem]:flex-wrap max-[19.4rem]:gap-y-1 sm:gap-6 sm:px-8"
    >
      <!-- On narrow phones the mark alone, so the whole nav fits beside it. -->
      <a href="/" class="rounded-md text-ink" aria-label="Fogroll home">
        <span class="max-[419px]:hidden"><Logo /></span>
        <span class="min-[420px]:hidden"><Logo word={false} /></span>
      </a>
      <nav
        aria-label="Site"
        class="flex items-center gap-0.5 font-display text-lg max-[19.4rem]:-mx-1 max-[19.4rem]:flex-wrap max-[19.4rem]:gap-0 sm:gap-1"
      >
        <!-- Left out on phones, where the header has no room: the logo goes home too. -->
        <a
          href="/#roster"
          class="rounded-md px-3 py-1.5 text-quiet transition-colors hover:bg-raised hover:text-ink max-sm:hidden"
        >
          Roster
        </a>
        {#each nav as item (item.href)}
          {const current = $derived(here(item.path))}
          <a
            href={item.href}
            aria-current={current ? "page" : undefined}
            class={[
              "rounded-md px-2 py-1.5 transition-colors max-[24rem]:px-1.5 max-[21.6rem]:px-1 sm:px-3",
              current ? "text-ink" : "text-quiet hover:bg-raised hover:text-ink",
            ]}
          >
            {item.label}
          </a>
        {/each}
        <MotionToggle />
        <SoundToggle />
        <LanguageSelect compact />
      </nav>
    </header>

    <main id="main" class="w-full flex-1">
      {@render children()}
    </main>

    <footer
      class="mx-auto w-full max-w-6xl px-5 pt-10 pb-8 text-sm leading-relaxed text-quiet sm:px-8"
    >
      <div
        class="grid grid-cols-1 gap-6 border-t border-rule pt-6 md:grid-cols-[auto_minmax(0,1fr)] md:gap-12"
      >
        <div>
          <Logo size="size-6" />
          <p class="mt-2 tabular-nums">
            Dead by Daylight <span translate="no">{meta.gameVersion}</span>, data from
            {longDate(meta.generatedAt)}
          </p>
          <div class="mt-3"><LanguageSelect /></div>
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
            under the MIT license. <a class={link} href="/privacy/">Privacy</a>: what's kept about
            you, and where.
          </p>
        </div>
      </div>
    </footer>
  </div>
{/if}
