<script lang="ts">
  /**
   * The desktop helper: what it does, how to get it, and what it leaves alone. The download is
   * the latest GitHub release, so this page never needs a new version number. Its pictures are
   * the helper's own card over scenes drawn here: a screenshot would hold the game's art.
   */
  import type { Build } from "#lib/card-demo.svelte.ts";
  import HelperCard from "#lib/components/HelperCard.svelte";
  import HelperScoreboard from "#lib/components/HelperScoreboard.svelte";
  import rolled from "#lib/generated/builds.json";

  const RELEASES = "https://github.com/catualus/fogroll/releases/latest";

  /** Empty in a checkout without game data, which can be type-checked but not run. */
  const builds = rolled as Build[];

  const features = [
    {
      title: "Hotkeys while you play",
      text: "Record a win or a loss, undo one, or roll the next loadout without leaving the game. The card says what each key did, and every key can be changed.",
    },
    {
      title: "A build for every match",
      text: "Keep one build until you roll again, or get a new one after every result. Click any part of it to re-roll it, skip it or ban it.",
    },
    {
      title: "Rules for a win",
      text: "Decide what counts: kills, hooks and closed gates as killer, your own escape or the team's as survivor. Give a streak lives, or go for Ironman: a win with every killer.",
    },
    {
      title: "History and stats",
      text: "Your win rate, your best streak, and how each character has gone for you. A result entered wrong can still be put right later.",
    },
    {
      title: "On stream",
      text: "Browser sources for OBS: the whole card, or the streak, loadout and results on their own, sized and placed as you like.",
    },
    {
      title: "Votes from your chat",
      text: "Sign in with Twitch, and viewers type a number to vote on which perk is rolled again. The card counts along. The helper reads your chat only while a vote is on.",
    },
    {
      title: "From your phone",
      text: "Scan a code and press Win or Loss on your phone. Messages are end-to-end encrypted through this site.",
    },
    {
      title: "On every PC",
      text: "One sync code keeps the streak and your roll settings the same on each PC and browser you use.",
    },
    {
      title: "Names from your game",
      text: "Characters, perks and items as your game calls them, in English, German, Spanish, French, Polish, Brazilian Portuguese, Russian, Japanese, Korean or Traditional Chinese.",
    },
  ];

  const link =
    "text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent";
</script>

<svelte:head>
  <title>Fogroll Helper: streak overlay for Dead by Daylight</title>
  <meta
    name="description"
    content="A free Windows app that counts your Dead by Daylight win streak and shows it over the game, with scoreboard reading, hotkeys, OBS sources and phone control."
  />
  <meta property="og:title" content="Fogroll Helper: streak overlay for Dead by Daylight" />
  <meta
    property="og:description"
    content="Keep your streak and show it over the game, with scoreboard reading, hotkeys, OBS sources and phone control. Free, for Windows."
  />
</svelte:head>

<div class="mx-auto max-w-6xl px-5 pt-12 pb-16 sm:px-8">
  <section
    aria-labelledby="helper-title"
    class="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:gap-y-10"
  >
    <div>
      <h1
        id="helper-title"
        class="font-display text-5xl font-bold tracking-tight text-ink sm:text-6xl"
      >
        Fogroll Helper
      </h1>
      <p class="mt-4 max-w-[46ch] text-xl leading-relaxed text-quiet">
        A small Windows app for playing a streak: it rolls your loadout, counts your wins, and shows
        where you stand over the game.
      </p>
      <div class="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
        <a
          href={RELEASES}
          class="rounded-md bg-accent px-6 py-3 font-display text-xl font-semibold text-on-accent shadow-[0_0_24px_-6px_var(--accent)] transition-[background-color,transform] duration-150 ease-out hover:bg-accent-hover active:scale-[0.97]"
        >
          Download for Windows
        </a>
        <p class="text-quiet">Free. Windows 10 or 11, 64-bit.</p>
      </div>
    </div>
    <HelperCard {builds} />
  </section>

  <section
    aria-labelledby="scoreboard-title"
    class="mt-16 grid gap-x-12 gap-y-8 sm:mt-20 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] xl:items-center"
  >
    <div class="xl:order-last">
      <h2
        id="scoreboard-title"
        class="font-display text-4xl font-bold tracking-tight text-ink sm:text-5xl"
      >
        It reads the scoreboard
      </h2>
      <div class="mt-4 max-w-[60ch] space-y-3 leading-relaxed text-quiet">
        <p>
          When the match is over, press <kbd class="font-display text-ink">Ctrl+Alt+S</kbd> on the scoreboard.
          The helper reads what happened to each survivor, and which row is yours, from a picture that
          stays on your PC.
        </p>
        <p>
          The card offers the result, and one key enters it. The helper never enters one by itself.
        </p>
        <p>
          The first time it meets a fate's icon, it asks you what it means. On Windows 11 it can
          also notice the scoreboard on its own, if you turn that on.
        </p>
      </div>
    </div>
    <HelperScoreboard {builds} />
  </section>

  <section aria-label="What else it does" class="mt-16">
    <!-- Nine of them: three rows of three, or the last one across both columns. -->
    <ul class="grid gap-x-10 gap-y-8 border-y border-rule py-10 md:grid-cols-2 lg:grid-cols-3">
      {#each features as feature (feature.title)}
        <li class="md:max-lg:last:col-span-2">
          <h2 class="font-display text-2xl font-semibold text-ink">{feature.title}</h2>
          <p class="mt-1 leading-relaxed text-quiet">{feature.text}</p>
        </li>
      {/each}
    </ul>
  </section>

  <div class="mt-12 grid gap-12 md:grid-cols-2">
    <section aria-labelledby="install-title">
      <h2 id="install-title" class="font-display text-3xl font-semibold text-ink">Installing</h2>
      <ol class="mt-4 list-decimal space-y-3 pl-5 leading-relaxed text-quiet marker:text-ink">
        <li>
          From the <a class={link} href={RELEASES}>latest release</a>, download
          <span class="text-ink">Fogroll-Setup</span> and run it. It installs for your Windows user only,
          so it needs no administrator rights.
        </li>
        <li>
          It isn't code-signed yet, so Windows may say it's from an unknown publisher. Choose
          <span class="text-ink">More info</span>, then <span class="text-ink">Run anyway</span>.
          Each release lists the file's SHA-256 if you'd like to check it first.
        </li>
        <li>
          The helper offers each new version in its window when it starts, and never installs one
          while the game is running.
        </li>
      </ol>
      <p class="mt-4 leading-relaxed text-quiet">
        The code is open on <a class={link} href="https://github.com/catualus/fogroll">GitHub</a>,
        under the MIT license, and every release is built there from it.
      </p>
    </section>

    <section aria-labelledby="game-title">
      <h2 id="game-title" class="font-display text-3xl font-semibold text-ink">
        It leaves the game alone
      </h2>
      <div class="mt-4 space-y-3 leading-relaxed text-quiet">
        <p>
          The helper never reads the game's memory, injects into it, sends it keys or changes its
          files. The card is a separate window above the game, there only while the game is in
          front, and clicks pass straight through it.
        </p>
        <p>
          To know when Dead by Daylight is running and in front, it looks at the running programs
          and open windows, the way Task Manager and Alt+Tab do. It reads the game's settings file
          for two things: to name characters and perks in the language you play in, and to warn you
          about exclusive fullscreen, where nothing can show above the game. Play in borderless
          windowed to see the card.
        </p>
        <p>
          Pictures of the scoreboard are taken through Windows, the way OBS does, and never leave
          your PC. Only the end scoreboard is read from them, never anything that could help during
          a match.
        </p>
      </div>
    </section>
  </div>
</div>
