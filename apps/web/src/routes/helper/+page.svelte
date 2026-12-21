<script lang="ts">
  /**
   * The desktop helper: what it does, how to get it, and what it leaves alone. The download is
   * the latest GitHub release, so this page never needs a new version number.
   */
  const RELEASES = "https://github.com/catualus/fogroll/releases/latest";

  const features = [
    {
      title: "Your streak over the game",
      text: "A small card in a corner of the game's screen: the streak, your best, the character and perks you rolled, and the last few results. It shows only while the game is in front.",
    },
    {
      title: "Hotkeys while you play",
      text: "Record a win or a loss, undo one, or roll the next loadout without leaving the game. The card says what each key did.",
    },
    {
      title: "Rules for a win",
      text: "Decide what counts: escaping, a number of kills, or both. Ironman, lives and challenge builds keep runs honest.",
    },
    {
      title: "On stream",
      text: "Browser sources for OBS: the whole card, or the streak, loadout and results on their own, sized and placed as you like.",
    },
    {
      title: "From your phone",
      text: "Scan a code and press Win or Loss on your phone. Messages are end-to-end encrypted through this site.",
    },
    {
      title: "On every PC",
      text: "One sync code keeps the streak and your roll settings the same on each PC and browser you use.",
    },
  ];

  const link =
    "text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent";
</script>

<svelte:head>
  <title>Fogroll Helper: streak overlay for Dead by Daylight</title>
  <meta
    name="description"
    content="A small Windows app that keeps your Fogroll streak and shows it over Dead by Daylight, with hotkeys, OBS sources and phone control."
  />
  <meta property="og:title" content="Fogroll Helper: streak overlay for Dead by Daylight" />
  <meta
    property="og:description"
    content="Keep your streak and show it over the game, with hotkeys, OBS sources and phone control. Free, for Windows."
  />
</svelte:head>

<div class="mx-auto max-w-6xl px-5 pt-12 pb-16 sm:px-8">
  <section aria-labelledby="helper-title" class="max-w-[62ch]">
    <h1
      id="helper-title"
      class="font-display text-5xl font-bold tracking-tight text-ink sm:text-6xl"
    >
      Fogroll Helper
    </h1>
    <p class="mt-4 text-xl leading-relaxed text-quiet">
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
  </section>

  <section aria-label="What it does" class="mt-14">
    <ul class="grid gap-x-10 gap-y-8 border-y border-rule py-10 md:grid-cols-2 lg:grid-cols-3">
      {#each features as feature (feature.title)}
        <li>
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
    </section>

    <section aria-labelledby="game-title">
      <h2 id="game-title" class="font-display text-3xl font-semibold text-ink">
        It leaves the game alone
      </h2>
      <p class="mt-4 leading-relaxed text-quiet">
        The helper only looks at which windows are open, to know when Dead by Daylight is running
        and in front. It doesn't read the game's memory or files, send it keys, or change anything
        in it, and nothing is drawn inside the game: the card is a separate window above it, which
        clicks pass straight through. In exclusive fullscreen nothing can show above the game, so
        play in borderless windowed to see the card.
      </p>
      <p class="mt-3 leading-relaxed text-quiet">
        The code is open on <a class={link} href="https://github.com/catualus/fogroll">GitHub</a>,
        under the MIT license.
      </p>
    </section>
  </div>
</div>
