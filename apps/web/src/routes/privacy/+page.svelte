<script lang="ts">
  /**
   * What leaves a player's devices, where it goes and how long it's kept. The helper links here
   * too. Every sentence has to be exactly true, so this changes along with what it describes: the
   * site, the relay (apps/relay), the helper, and what the server writes down (deploy/nginx).
   */
  const CHANGED = "30 December 2026";

  const part =
    "grid gap-x-10 gap-y-3 border-t border-rule py-8 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]";
  const title = "font-display text-3xl font-semibold text-ink";
  const text = "max-w-[65ch] space-y-3 leading-relaxed text-quiet";
  const link =
    "text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent";
</script>

<svelte:head>
  <title>Privacy: Fogroll for Dead by Daylight</title>
  <meta
    name="description"
    content="What leaves your devices when you use Fogroll, the Dead by Daylight randomizer, where it goes, and how long it's kept."
  />
  <!-- For those who are here already: nobody needs to find Fogroll through it. -->
  <meta name="robots" content="noindex" />
</svelte:head>

<div class="mx-auto max-w-6xl px-5 pt-12 pb-8 sm:px-8">
  <div class="grid gap-x-10 gap-y-4 pb-10 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
    <h1 class="font-display text-5xl font-bold tracking-tight text-ink sm:text-6xl">Privacy</h1>
    <p class="max-w-[46ch] text-xl leading-relaxed text-quiet">
      Fogroll has no accounts and no ads. What you enter stays on your own devices. This page says
      what does leave them, where it goes, and how long it's kept.
    </p>
  </div>

  <section aria-labelledby="site-title" class={part}>
    <h2 id="site-title" class={title}>This website</h2>
    <div class={text}>
      <p>
        The characters you own, your perk pool, bans, filters and roll history are saved in your
        browser. Deleting the site's data there removes them. What you skip for now is kept only
        until you close the tab.
      </p>
      <p>
        The site sets no cookies. It reaches you through
        <a class={link} href="https://www.cloudflare.com/privacypolicy/">Cloudflare</a>, which sees
        your IP address and what your browser asks for, and may set a cookie of its own if it has to
        check that you aren't a bot. Cloudflare also counts visits for Fogroll: which page was
        opened, which page led there, and how fast it loaded.
      </p>
      <p>
        Fogroll's own server keeps no log of visits. Only when a request fails can its error log
        note the IP address it came from.
      </p>
    </div>
  </section>

  <section aria-labelledby="sync-title" class={part}>
    <h2 id="sync-title" class={title}>Sync</h2>
    <div class={text}>
      <p>
        Sync is off until you make a code or join one. Then your streak, settings and roll history
        are encrypted on your device with a key that comes from the code. Fogroll's server keeps one
        copy for each code, for your other devices to pick up, and can't read it.
      </p>
      <p>
        "Delete the synced copy" removes it at once. A copy no device has used for 180 days is
        deleted by itself.
      </p>
    </div>
  </section>

  <section aria-labelledby="phone-title" class={part}>
    <h2 id="phone-title" class={title}>Phone control</h2>
    <div class={text}>
      <p>
        Messages between your phone and your PC are end-to-end encrypted: Fogroll's server passes
        them on and can't read them. It keeps the latest one in memory, so that a phone shows your
        streak as soon as it connects, and forgets it about 15 minutes after the last device left.
      </p>
    </div>
  </section>

  <section aria-labelledby="helper-title" class={part}>
    <h2 id="helper-title" class={title}>Fogroll Helper</h2>
    <div class={text}>
      <p>
        Your streak, history and settings are files on your PC. Pictures of the scoreboard never
        leave it.
      </p>
      <p>
        The helper gets game data and pictures from this website, and looks on GitHub for a new
        version when it starts and every six hours after that. Both see your IP address then, as
        with any download.
      </p>
      <p>
        If you give it your Steam profile, it opens that profile's public Dead by Daylight page, the
        same one anyone can see. Your PC asks Steam directly, and none of it goes to Fogroll.
      </p>
    </div>
  </section>

  <section aria-labelledby="chat-title" class={part}>
    <h2 id="chat-title" class={title}>Twitch chat votes</h2>
    <div class={text}>
      <p>
        In the helper, from version 0.2.12 on, a streamer's chat can vote on which perk is rolled
        again.
      </p>
      <p>
        <span class="text-ink">If you stream,</span> you sign in on Twitch's own page and allow
        Fogroll one thing: to read chat. The helper keeps that sign-in on your PC, encrypted by
        Windows, and never sends it to Fogroll's server. Signing out in the helper deletes it and
        tells Twitch to end the access. Twitch goes on listing Fogroll under
        <a class={link} href="https://www.twitch.tv/settings/connections">Connections</a>
        in your settings there, where you can remove it, or end the access yourself.
      </p>
      <p>
        <span class="text-ink">If you write in the chat,</span> the streamer's helper reads it only while
        a vote is on, and looks in each message for the number of a perk. So that everyone has one vote,
        it remembers your Twitch ID and your choice until the vote is over, then forgets both. It saves
        no names and no messages, and sends nothing about you to anyone.
      </p>
    </div>
  </section>

  <section aria-labelledby="questions-title" class={part}>
    <h2 id="questions-title" class={title}>Questions</h2>
    <div class={text}>
      <p>
        Fogroll's code is public on
        <a class={link} href="https://github.com/catualus/fogroll">GitHub</a>, so anyone can check
        what this page says. If something is unclear or missing,
        <a class={link} href="https://github.com/catualus/fogroll/issues">ask there</a>.
      </p>
      <p class="text-sm">Last changed on {CHANGED}.</p>
    </div>
  </section>
</div>
