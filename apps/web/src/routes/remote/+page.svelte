<script lang="ts">
  import {
    Asking,
    brief,
    isSecret,
    NO_ANSWER,
    NO_HELPER,
    NO_RELAY,
    parseState,
    QUICK_MS,
    RelayLink,
    type LinkStatus,
    type Peers,
    type RemoteAction,
    type StateMessage,
  } from "@fogroll/remote";
  import { onMount } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import { Awake } from "#lib/awake.svelte.ts";
  import ConfirmButton from "#lib/components/ConfirmButton.svelte";
  import Logo from "#lib/components/Logo.svelte";
  import RemotePad from "#lib/components/RemotePad.svelte";
  import RemoteResults from "#lib/components/RemoteResults.svelte";
  import RemoteStage from "#lib/components/RemoteStage.svelte";
  import RemoteStats from "#lib/components/RemoteStats.svelte";
  import { motion } from "#lib/motion.svelte.ts";
  import { wholePage } from "#lib/site.ts";

  /**
   * Phone control for the desktop helper. The helper's Phone page shows a QR code for
   * /remote/#<secret>: the secret stays after the #, so it never reaches the server, and it's
   * kept in this browser so the phone stays paired. Everything sent through the relay is sealed
   * with a key from it (packages/remote).
   */
  const STORE = "fogroll.phone";
  /** "off" when the screen may turn off by itself. */
  const SCREEN = "fogroll.phone.screen";

  /** What this phone keeps under a name; null when there's nothing or storage is blocked. */
  function stored(name: string): string | null {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  }

  /** Keeps (or with null, forgets) something; does nothing where storage is blocked. */
  function store(name: string, value: string | null) {
    try {
      if (value) localStorage.setItem(name, value);
      else localStorage.removeItem(name);
    } catch {
      // Blocked storage: it lasts as long as this tab.
    }
  }

  let paired = $state<boolean | null>(null);
  let status = $state<LinkStatus>("connecting");
  let peers = $state.raw<Peers>({ helper: false, phones: 0 });
  let latest = $state.raw<StateMessage | null>(null);
  /** What the relay had kept of the helper's, which can be hours old, until something newer comes. */
  let kept = $state.raw<StateMessage | null>(null);
  let link: RelayLink | null = null;
  /** The code this tab goes by. */
  let secret: string | null = null;
  /** Opened from an iPhone's home screen, where a page can't see what Safari keeps. */
  let homeScreen = $state(false);

  /** The action waiting for its answer, if any, and whether that's taking a while. */
  let pending = $state<RemoteAction | null>(null);
  let slow = $state(false);
  /** The last one asked for, and what came of it, for a while. */
  let asked = $state<RemoteAction | null>(null);
  let said = $state("");
  const SAID_MS = 60_000;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Whether that says nothing came of it. */
  const isTrouble = (text: string) => [NO_ANSWER, NO_HELPER, NO_RELAY].includes(text);
  const news = $derived(
    slow ? { text: "Sending…", bad: false } : { text: said, bad: isTrouble(said) },
  );
  /** It's told beside what was pressed: the overlay's switch, out of sight of the rest, or the pad. */
  const atOverlay = (action: RemoteAction | null) => action === "overlay";
  const padNews = $derived(atOverlay(asked) ? null : news);
  const overlayNews = $derived(atOverlay(asked) ? news : null);

  /** How far the PC's clock is ahead of this phone's, from the latest update. */
  let skew = 0;
  const asking = new Asking({
    send: (message) => link?.send(message) ?? Promise.resolve("failed"),
    clock: () => Date.now() + skew,
    onChange: (waiting, text) => {
      clearTimeout(timer);
      pending = waiting;
      slow = false;
      if (waiting) {
        if (atOverlay(waiting) !== atOverlay(asked)) said = "";
        asked = waiting;
        timer = setTimeout(() => (slow = true), QUICK_MS);
        return;
      }
      said = brief(text);
      // Old news by the next match; trouble stays until something else is pressed.
      if (!isTrouble(said)) timer = setTimeout(() => (said = ""), SAID_MS);
    },
  });
  /** A vote is asked for as its button says: it may be over, or on, by the time that's heard. */
  const act = (action: RemoteAction) =>
    asking.ask(action, action === "vote" ? (latest?.pad.vote?.on ? "end" : "start") : undefined);

  /**
   * Whether the helper can be asked anything. Also while connecting again, if it was there before:
   * a phone just picked up can be pressed at once, and hears what came of it once it's through.
   */
  const ready = $derived(peers.helper && status !== "closed");

  /**
   * Connected, but the helper isn't, for a moment now. Who's there comes just after the connection
   * opens: without the wait, every visit would begin with a flash of "Helper not connected".
   */
  let alone = $state(false);
  const ALONE_MS = 500;
  $effect(() => {
    alone = false;
    if (status !== "open" || peers.helper) return;
    const wait = setTimeout(() => (alone = true), ALONE_MS);
    return () => clearTimeout(wait);
  });

  /**
   * What the relay had kept shows only when there's nothing better: with the helper there, it says
   * itself how things stand, a moment later. Without it, that's the last there is to know. Who's
   * there comes just after what was kept, hence a short wait then too.
   */
  const KEPT_MS = { helper: 1_500, alone: 100 };
  $effect(() => {
    if (!kept) return;
    const state = kept;
    const wait = setTimeout(
      () => {
        kept = null;
        if (!latest || (state.clock ?? 0) > (latest.clock ?? 0)) latest = state;
      },
      peers.helper ? KEPT_MS.helper : KEPT_MS.alone,
    );
    return () => clearTimeout(wait);
  });

  /**
   * The screen stays on for this long after something happens: a touch, or news from the helper.
   * Enough for a queue and a match, not for a whole night. Without a helper there's no use for it.
   */
  const awake = new Awake();
  const WITH_HELPER_MS = 2 * 60 * 60_000;
  const WITHOUT_HELPER_MS = 5 * 60_000;
  let canStayOn = $state(false);
  let stayOn = $state(true);

  function stir() {
    if (paired && canStayOn && stayOn) awake.keep(ready ? WITH_HELPER_MS : WITHOUT_HELPER_MS);
    else awake.drop();
  }
  // When the helper comes or goes, and when the switch is flipped.
  $effect(() => stir());

  /** Why the screen may still turn off, though the switch is on. */
  const screenHelp = $derived(
    awake.refused === "untouched"
      ? "Touch the page once"
      : awake.refused === "denied"
        ? "Refused, maybe to save battery"
        : "",
  );
  /** The press on the switch that's the touch it waited for: it turns nothing off. */
  let firstTouch = false;

  function flipStayOn() {
    if (!firstTouch && awake.refused !== "untouched") {
      stayOn = !stayOn;
      store(SCREEN, stayOn ? null : "off");
    }
    firstTouch = false;
  }

  onMount(() => {
    motion.load();
    canStayOn = Awake.able;
    stayOn = stored(SCREEN) !== "off";
    homeScreen = (navigator as Navigator & { standalone?: boolean }).standalone === true;

    const fromLink = location.hash.slice(1);
    if (isSecret(fromLink)) {
      store(STORE, fromLink);
      // Off the address bar, so it isn't shared or bookmarked by accident. The entry's state is
      // SvelteKit's: without it, Back to this page would change the address alone.
      history.replaceState(history.state, "", location.pathname);
    }
    // With storage blocked (some private modes), the link's code still works until the tab closes.
    const code = isSecret(fromLink) ? fromLink : stored(STORE);
    paired = isSecret(code);
    if (!isSecret(code)) return;
    secret = code;
    let closed = false;
    void RelayLink.connect({
      relay: `${location.origin}/relay`,
      secret: code,
      role: "phone",
      onMessage: (message, old) => {
        const next = parseState(message);
        if (!next) return;
        // Its clock is as old as it is, so it says nothing of the PC's. With the answer to the last
        // press in it, it's new enough to show.
        if (old && !asking.heard(next, old)) {
          kept = next;
          return;
        }
        kept = null;
        latest = next;
        if (old) return;
        if (typeof next.clock === "number") skew = next.clock - Date.now();
        asking.heard(next);
        stir();
      },
      onChange: (s, p) => {
        status = s;
        peers = p;
      },
    }).then((made) => {
      if (closed) made.close();
      else link = made;
    });
    return () => {
      closed = true;
      link?.close();
      asking.close();
      awake.drop();
      clearTimeout(timer);
    };
  });

  /** A pairing link opened in this tab changes only the end of the address: begin again with it. */
  async function followLink() {
    const code = location.hash.slice(1);
    if (!isSecret(code)) return;
    store(STORE, code);
    try {
      const load = await wholePage();
      load();
    } catch {
      // No connection, so nobody to reach either. The next visit goes by the new code.
    }
  }

  function unpair() {
    asking.close();
    link?.close();
    link = null;
    // Another tab may have been paired anew since.
    if (stored(STORE) === secret) store(STORE, null);
    paired = false;
    latest = kept = null;
  }

  const connection = $derived(
    status === "closed"
      ? { tone: "bg-stain", text: "No connection", help: "Can't reach Fogroll. Trying again." }
      : status === "open" && peers.helper
        ? { tone: "bg-win", text: "Connected", help: "" }
        : alone
          ? {
              tone: "bg-accent",
              text: "Helper not connected",
              help: "Open Fogroll Helper on your PC.",
            }
          : { tone: "bg-accent", text: "Connecting…", help: "" },
  );

  interface Toggle extends HTMLButtonAttributes {
    on: boolean;
    words: string;
    /** On, but not doing what it says. */
    idle?: boolean;
  }

  const textLink =
    "text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent";
</script>

<!-- Browsers only allow some things right after a touch: keeping the screen on is one. -->
<svelte:window ontouchend={stir} onclick={stir} onhashchange={followLink} />
<svelte:document onvisibilitychange={stir} />

<svelte:head>
  <title>Phone control · Fogroll</title>
  <meta name="robots" content="noindex" />
  <!-- On top of the site's own policy (vite.config.ts): here only this site's scripts run. It keeps
       out the visit counter that Cloudflare adds to every page, as this one's address can hold the
       pairing secret. The site's policy still says which inline scripts may run. -->
  <meta http-equiv="content-security-policy" content="script-src 'self' 'unsafe-inline'" />
</svelte:head>

{#snippet toggle({ on, words, idle = false, ...rest }: Toggle)}
  <button
    type="button"
    role="switch"
    aria-checked={on}
    class="flex min-h-11 items-center gap-2.5 text-left font-display transition-opacity duration-200 disabled:opacity-45"
    {...rest}
  >
    {words}
    <span
      class={[
        "relative h-5 w-9 shrink-0 rounded-full border transition-colors duration-150",
        "after:absolute after:top-0.5 after:left-0.5 after:size-3.5 after:rounded-full after:transition-transform after:duration-150 after:ease-out",
        on ? "border-accent after:translate-x-4" : "border-rule",
        on && !idle ? "bg-accent after:bg-on-accent" : "bg-sunk",
        on && idle && "after:bg-accent",
        !on && "after:bg-quiet",
      ]}
      aria-hidden="true"
    ></span>
  </button>
{/snippet}

<!-- Clipped sideways: the light behind the character reaches past the edge. (Safari before 16 only
     knows `hidden`, which does it by a box that could scroll.) -->
<div
  class="mx-auto w-full max-w-md overflow-x-hidden px-5 pt-1 pb-10 supports-[overflow:clip]:overflow-x-clip sm:max-w-4xl sm:px-8"
>
  {#if !paired}
    <div class="flex min-h-11 items-center"><Logo size="size-7" word={paired === false} /></div>
  {/if}
  {#if paired === false}
    <div class="max-w-md text-lg leading-relaxed">
      <h1 class="mt-8 font-display text-5xl leading-none font-bold tracking-tight">
        Phone control
      </h1>
      <p class="mt-4 text-quiet">
        Enter your results from this phone, with your streak and loadout in front of you. It isn't
        paired with your PC yet:
      </p>
      <ol class="mt-4 list-decimal space-y-2 pl-6 marker:font-display marker:text-quiet">
        <li>In Fogroll Helper on your PC, open Phone and turn on “Control from your phone”.</li>
        <li>Show the code there, and scan it with this phone's camera.</li>
      </ol>
      {#if homeScreen}
        <p class="mt-4 text-quiet">
          On an iPhone that opens Safari, and this page works there: opened from the home screen, it
          can't see the pairing.
        </p>
      {/if}
      <p class="mt-8 text-quiet">
        Don't have the helper? It's a small Windows app that keeps your streak and shows it over the
        game. <a href="/helper/" class={textLink}>Get Fogroll Helper</a>.
      </p>
    </div>
  {:else if paired}
    <h1 class="sr-only">Phone control</h1>
    <!--
      One screen: the streak and loadout above, the buttons at its foot, and a hint of more. Its
      room is kept while they're on their way, so nothing jumps when they come.
    -->
    <div
      class={[
        "grid grid-cols-1 grid-rows-[auto_1fr_auto] gap-x-10 sm:grid-cols-2 sm:grid-rows-[auto_1fr]",
        // Chrome before 108 has no svh.
        (latest || !connection.help) && [
          "min-h-[calc(100svh-3.75rem)] sm:min-h-[min(100svh-3.75rem,28rem)]",
          "not-supports-[height:1svh]:min-h-[calc(100vh-3.75rem)] not-supports-[height:1svh]:sm:min-h-[min(100vh-3.75rem,28rem)]",
        ],
      ]}
    >
      <header class="font-display text-base text-quiet sm:col-span-2">
        <div
          class="relative flex min-h-11 flex-wrap items-center justify-between gap-x-3 whitespace-nowrap"
        >
          <p class="flex items-center gap-2" role="status">
            <Logo size="size-7" word={false} />
            <span class={["size-2 shrink-0 rounded-full", connection.tone]} aria-hidden="true"
            ></span>
            {connection.text}
          </p>
          {#if canStayOn}
            {@render toggle({
              on: stayOn,
              words: "Keep screen on",
              idle: screenHelp !== "",
              "aria-describedby": "screen-help",
              onpointerdown: () => (firstTouch = awake.refused === "untouched"),
              onclick: flipStayOn,
            })}
            <!-- Takes no room: on an iPhone it goes at the first touch, often one of the buttons
                 below, and those mustn't move just then. -->
            <p
              id="screen-help"
              class="pointer-events-none absolute right-0 -bottom-1 text-sm leading-none text-ink"
            >
              {screenHelp}
            </p>
          {/if}
        </div>
        <p role="status" class={["text-ink", connection.help && "pb-1"]}>{connection.help}</p>
      </header>

      {#if latest}
        <RemoteStage view={latest.view} {ready} onReroll={() => act("reroll")} />
        <div class="mt-3 sm:self-end">
          <RemotePad pad={latest.pad} {ready} {pending} {slow} news={padNews} {act} />
        </div>
      {:else if connection.help}
        <p class="mt-2 max-w-prose text-quiet sm:col-span-2">
          Your streak and the buttons show here once this phone reaches the helper, running on your
          PC with phone control on.
        </p>
      {/if}
    </div>

    {#if latest}
      <div class="mt-4 grid grid-cols-1 items-start gap-x-10 gap-y-8 sm:mt-8 sm:grid-cols-2">
        <div class="grid grid-cols-1 gap-y-4">
          {#if latest.history?.length}
            <RemoteResults
              recent={latest.view.recent}
              history={latest.history}
              lang={latest.view.lang}
            />
          {/if}
          <div class="text-lg">
            {@render toggle({
              on: latest.pad.overlay,
              words: "Show the overlay on your PC",
              disabled: !ready,
              onclick: () => act("overlay"),
            })}
            <!-- That it worked shows on the switch, so it's only said aloud. -->
            <p
              role="status"
              class={[
                "font-display text-base",
                overlayNews?.bad
                  ? "pb-2 text-stain-text"
                  : overlayNews && slow
                    ? "pb-2 text-quiet"
                    : "sr-only",
              ]}
            >
              {overlayNews?.text}
            </p>
          </div>
        </div>
        {#if latest.stats && latest.stats.matches > 0}
          <RemoteStats stats={latest.stats} lang={latest.view.lang} />
        {/if}
      </div>
    {/if}

    <footer class="mt-8 border-t border-rule pt-4 text-sm text-quiet">
      <p class="max-w-prose">
        Results and your loadout are encrypted on this phone and on your PC; the relay passing them
        along can't read them.
      </p>
      <p class="mt-2 max-w-prose">
        Fogroll is unofficial and fan-made, not affiliated with or endorsed by Behaviour
        Interactive.
      </p>
      <div class="mt-2 -ml-2 flex flex-wrap gap-x-4 font-display text-base">
        <a
          href="/"
          class="flex min-h-11 items-center px-2 underline decoration-rule underline-offset-2 hover:text-ink"
        >
          Go to the Fogroll site
        </a>
        <ConfirmButton
          label="Unpair this phone"
          ask="Unpair? You'd scan the code again."
          class="min-h-11 px-2 text-quiet underline decoration-rule underline-offset-2 hover:text-ink"
          onconfirm={unpair}
        />
      </div>
    </footer>
  {/if}
</div>
