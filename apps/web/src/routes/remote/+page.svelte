<script lang="ts">
  import {
    isSecret,
    newActionId,
    parseState,
    RelayLink,
    type LinkStatus,
    type Peers,
    type RemoteAction,
    type RemoteCharacter,
    type Result,
    type StateMessage,
  } from "@fogroll/remote";
  import { onMount } from "svelte";
  import ConfirmButton from "#lib/components/ConfirmButton.svelte";

  /**
   * Phone control for the desktop helper. The helper's Phone page shows a QR code for
   * /remote/#<secret>: the secret stays after the #, so it never reaches the server, and it's
   * kept in this browser so the phone stays paired. Everything sent through the relay is sealed
   * with a key from it (packages/remote).
   */
  const STORE = "fogroll.phone";

  /** The pairing code kept on this phone; null when there's none or storage is blocked. */
  function stored(): string | null {
    try {
      return localStorage.getItem(STORE);
    } catch {
      return null;
    }
  }

  /** Keeps (or with null, forgets) the pairing code; does nothing where storage is blocked. */
  function store(secret: string | null) {
    try {
      if (secret) localStorage.setItem(STORE, secret);
      else localStorage.removeItem(STORE);
    } catch {
      // Blocked storage: pairing lasts as long as this tab.
    }
  }

  let paired = $state<boolean | null>(null);
  let status = $state<LinkStatus>("connecting");
  let peers = $state.raw<Peers>({ helper: false, phones: 0 });
  let latest = $state.raw<StateMessage | null>(null);
  let link: RelayLink | null = null;
  /** The action waiting for its answer, and what to say meanwhile. */
  let pending = $state<{ id: string; action: RemoteAction } | null>(null);
  let said = $state("");
  let timeout: ReturnType<typeof setTimeout> | undefined;

  onMount(() => {
    const fromLink = location.hash.slice(1);
    if (isSecret(fromLink)) {
      store(fromLink);
      // Off the address bar, so it isn't shared or bookmarked by accident.
      history.replaceState(null, "", location.pathname);
    }
    // With storage blocked (some private modes), the link's code still works until the tab closes.
    const secret = isSecret(fromLink) ? fromLink : stored();
    paired = isSecret(secret);
    if (!isSecret(secret)) return;
    let closed = false;
    void RelayLink.connect({
      relay: `${location.origin}/relay`,
      secret,
      role: "phone",
      onMessage: (message) => {
        const next = parseState(message);
        if (!next) return;
        latest = next;
        if (typeof next.clock === "number") skew = next.clock - Date.now();
        if (next.reply && next.reply.id === pending?.id) {
          said = next.reply.text;
          pending = null;
          clearTimeout(timeout);
        }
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
      clearTimeout(timeout);
    };
  });

  const ready = $derived(status === "open" && peers.helper);
  /** How far the PC's clock is ahead of this phone's, from the latest update. */
  let skew = 0;

  async function act(action: RemoteAction) {
    if (!link || pending) return;
    const id = newActionId();
    pending = { id, action };
    said = "";
    // Stamped in the PC's time: the helper refuses actions more than a few minutes off its clock.
    const result = await link.send({ type: "action", id, action, at: Date.now() + skew });
    if (result !== "sent") {
      pending = null;
      said =
        result === "no-helper"
          ? "The helper isn't connected. Open Fogroll Helper on your PC."
          : "Couldn't reach Fogroll. Check your connection and try again.";
      return;
    }
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      if (pending?.id === id) {
        pending = null;
        said = "No answer from the helper. Check it's running, then try again.";
      }
    }, 6000);
  }

  function unpair() {
    link?.close();
    link = null;
    store(null);
    paired = false;
    latest = null;
  }

  const MODE_LABEL = { classic: "Streak", randomizer: "Randomizer", ironman: "Ironman" } as const;
  const LETTER: Record<Result, string> = { win: "W", loss: "L", draw: "D", void: "V" };
  const CHIP: Record<Result, string> = {
    win: "bg-win/25 text-win",
    loss: "bg-stain/25 text-stain-text",
    draw: "bg-lifted text-quiet",
    void: "border border-rule text-quiet",
  };
  /** A result button's look, by what the rules would make of it, as in the helper. */
  const LOOK: Record<Result, string> = {
    win: "bg-accent text-on-accent",
    loss: "border border-stain/70 bg-stain/15 text-ink",
    draw: "border border-rule bg-lifted text-ink",
    void: "border border-rule text-ink",
  };
  const STRIPE: Record<Result, string> = {
    win: "bg-win",
    loss: "bg-stain",
    draw: "bg-quiet",
    void: "bg-rule",
  };
  const WORD: Record<Result, string> = { win: "Win", loss: "Loss", draw: "Draw", void: "Void" };
  const WORD_LOOK: Record<Result, string> = {
    win: "text-win",
    loss: "text-stain-text",
    draw: "text-ink",
    void: "text-quiet",
  };

  /** Characters the stats table shows before "Show all". */
  const FEW = 8;
  let showAll = $state(false);
  const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });
  const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
  const pct = (rate: number | null) => (rate === null ? "–" : percent.format(rate));
  const average = (c: RemoteCharacter) =>
    c.kills !== null
      ? `, ${decimal.format(c.kills)} kills a match`
      : c.escaped !== null
        ? `, escaped ${pct(c.escaped)}`
        : "";
  const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  const dayAndClock = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
  /** A time today, or the day and time before that. */
  const when = (at: number) =>
    (new Date(at).toDateString() === new Date().toDateString() ? clock : dayAndClock).format(at);

  const press =
    "transition-[background-color,transform,opacity] duration-150 ease-out active:scale-[0.97] disabled:opacity-45";
  const small = `min-h-12 rounded-lg border border-rule bg-raised/70 px-3 font-display text-lg font-medium text-ink ${press}`;

  const connection = $derived(
    status === "closed"
      ? { tone: "bg-stain", text: "Can't reach Fogroll. Trying again." }
      : status === "connecting"
        ? { tone: "bg-accent", text: "Connecting…" }
        : peers.helper
          ? { tone: "bg-win", text: "Connected to your helper." }
          : { tone: "bg-accent", text: "Waiting for the helper. Open Fogroll Helper on your PC." },
  );
</script>

<svelte:head>
  <title>Phone control · Fogroll</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<div class="mx-auto max-w-md px-5 pt-6 pb-16">
  <h1 class="font-display text-4xl leading-none font-bold">Phone control</h1>

  {#if paired === false}
    <p class="mt-3 text-quiet">
      This phone isn't paired yet. In Fogroll Helper on your PC, open <span class="text-ink">
        Phone
      </span>, turn on <span class="text-ink">Control from your phone</span>, show the code, and
      scan it with this phone's camera.
    </p>
    <p class="mt-3 text-quiet">
      Don't have the helper? It's a small Windows app that keeps your streak and shows it over the
      game. <a
        href="/helper/"
        class="text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent"
      >
        Get Fogroll Helper
      </a>.
    </p>
  {:else if paired}
    <p class="mt-3 flex items-center gap-2 font-display text-base text-quiet" role="status">
      <span class={["size-2 shrink-0 rounded-full", connection.tone]} aria-hidden="true"></span>
      {connection.text}
    </p>

    {#if latest}
      {@const view = latest.view}
      {@const pad = latest.pad}
      <section
        aria-label="Your streak"
        class="mt-4 grid grid-cols-[6.5rem_minmax(0,1fr)] gap-4 rounded-xl border border-rule bg-raised/60 p-4"
      >
        <div class="flex flex-col items-center justify-center border-r border-rule/70 pr-4">
          <span class="font-display text-base leading-none text-quiet">
            {MODE_LABEL[view.mode]}
          </span>
          <span
            class={[
              "font-display text-[4rem] leading-[0.95] font-bold tabular-nums",
              view.last?.result === "win"
                ? "text-win"
                : view.last?.result === "loss"
                  ? "text-stain-text"
                  : "text-ink",
            ]}
          >
            {view.ironman ? view.ironman.beaten : view.current}
          </span>
          <span class="font-display text-base leading-none text-quiet">
            {view.ironman ? `of ${view.ironman.total}` : `Best ${view.best}`}
          </span>
          {#if view.lives}
            <span class="mt-2 flex gap-1" aria-label="{view.lives.left} of {view.lives.max} lives">
              {#each { length: view.lives.max }, i (i)}
                <span
                  class={[
                    "size-2 rotate-45",
                    i < view.lives.left ? "bg-accent" : "border border-quiet/60",
                  ]}
                ></span>
              {/each}
            </span>
          {/if}
        </div>
        <div class="flex min-w-0 flex-col justify-center gap-2.5">
          {#if view.character}
            <div class="flex min-w-0 items-center gap-2.5">
              <span
                class={[
                  "grid size-11 shrink-0 place-items-center overflow-hidden rounded-full border bg-sunk",
                  view.character.role === "killer" ? "border-stain/70" : "border-accent/70",
                ]}
              >
                {#if view.character.portrait}
                  <img src={view.character.portrait} alt="" class="size-full object-cover" />
                {/if}
              </span>
              <span class="min-w-0">
                <span class="block truncate font-display text-xl leading-tight font-semibold">
                  {view.character.name}
                </span>
                <span class="block truncate font-display text-sm leading-tight text-quiet">
                  Win: {view.rule}
                </span>
                {#if view.challenge}
                  <span class="block truncate font-display text-sm leading-tight text-accent">
                    <span class="sr-only">Challenge:</span>
                    {view.challenge}
                  </span>
                {/if}
              </span>
            </div>
            <ul class="flex gap-1" aria-label="Perks">
              {#each view.perks as perk, i (i)}
                <li class="relative grid size-11 place-items-center" title={perk.name}>
                  <span class="perk-tile size-[1.85rem] rotate-45"></span>
                  {#if perk.icon}
                    <img src={perk.icon} alt={perk.name} class="relative size-11" />
                  {:else}
                    <span class="sr-only">{perk.name}</span>
                  {/if}
                </li>
              {/each}
            </ul>
          {:else}
            <span class="text-sm text-quiet italic">No loadout yet</span>
          {/if}
          {#if view.recent.length}
            <ul class="flex gap-1" aria-label="Last results, newest first">
              {#each view.recent as result, i (i)}
                <li
                  class={[
                    "grid size-5 place-items-center rounded-sm font-display text-xs font-bold",
                    CHIP[result],
                  ]}
                >
                  <span aria-hidden="true">{LETTER[result]}</span>
                  <span class="sr-only">{WORD[result]}</span>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      </section>

      <section aria-labelledby="after" class="mt-6">
        <h2 id="after" class="font-display text-2xl font-semibold">After the match</h2>

        {#if pad.hooks}
          {@const hooks = pad.hooks}
          <p id="hooks" class="mt-3 text-sm text-quiet">Hooks this match, as they happen:</p>
          <div class="mt-1.5 grid grid-cols-3 gap-2" role="group" aria-labelledby="hooks">
            <button
              type="button"
              class={["min-h-14 rounded-lg border border-rule font-display text-3xl", press]}
              disabled={!ready || !!pending || hooks.count === 0}
              onclick={() => act("hook-minus")}
            >
              <span aria-hidden="true">−</span><span class="sr-only">Take a hook off</span>
            </button>
            <span
              class={[
                "grid place-items-center font-display text-3xl font-bold tabular-nums",
                hooks.count >= hooks.need ? "text-win" : "text-ink",
              ]}
            >
              <span>
                {hooks.count}<span class="text-lg font-medium text-quiet">
                  {` of ${hooks.need}`}
                </span>
              </span>
            </span>
            <button
              type="button"
              class={["min-h-14 rounded-lg font-display text-3xl font-bold", LOOK.win, press]}
              disabled={!ready || !!pending || hooks.count >= 12}
              onclick={() => act("hook")}
            >
              <span aria-hidden="true">+</span><span class="sr-only">Count a hook</span>
            </button>
          </div>
        {/if}

        {#if pad.ask === "kills" || pad.ask === "escapes"}
          {@const killer = pad.ask === "kills"}
          <div
            class="mt-3 grid grid-cols-5 gap-2"
            role="group"
            aria-label={killer ? "Kills" : "Survivors who escaped"}
          >
            {#each pad.counts as look, n (n)}
              <button
                type="button"
                class={[
                  "min-h-16 rounded-lg font-display text-2xl font-semibold",
                  LOOK[look],
                  press,
                ]}
                disabled={!ready || !!pending}
                onclick={() => act(`count-${n}` as RemoteAction)}
              >
                {n}{#if killer}K{:else}<span class="sr-only">{" escaped"}</span>{/if}
              </button>
            {/each}
          </div>
          <p class="mt-2 text-sm text-quiet">
            {killer ? "How many you killed." : "How many survivors escaped, you included."}
          </p>
        {:else}
          <div class="mt-3 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              class={["min-h-20 rounded-lg font-display text-3xl font-bold", LOOK.win, press]}
              disabled={!ready || !!pending}
              onclick={() => act("win")}
            >
              {pad.ask === "call" ? "Win" : "I escaped"}
            </button>
            <button
              type="button"
              class={["min-h-20 rounded-lg font-display text-3xl font-bold", LOOK.loss, press]}
              disabled={!ready || !!pending}
              onclick={() => act("loss")}
            >
              {pad.ask === "call" ? "Loss" : "I died"}
            </button>
          </div>
          {#if pad.ask === "either"}
            <p id="team" class="mt-3 text-sm text-quiet">Or, if you died, how many escaped:</p>
            <div class="mt-1.5 grid grid-cols-5 gap-2" role="group" aria-labelledby="team">
              {#each pad.counts as _, n (n)}
                <button
                  type="button"
                  class={small}
                  disabled={!ready || !!pending}
                  onclick={() => act(`count-${n}` as RemoteAction)}
                >
                  {n}
                </button>
              {/each}
            </div>
          {/if}
        {/if}

        <div class="mt-4 grid grid-cols-2 gap-2">
          {#if pad.hatch}
            <button
              type="button"
              class={small}
              disabled={!ready || !!pending}
              onclick={() => act("hatch")}
            >
              Hatch on last
            </button>
          {/if}
          {#if pad.gates}
            <button
              type="button"
              class={small}
              disabled={!ready || !!pending}
              onclick={() => act("gates")}
            >
              Gates opened on last
            </button>
          {/if}
          <button
            type="button"
            class={small}
            disabled={!ready || !!pending}
            onclick={() => act("void")}
            title="A disconnect or crash: it counts as neither a win nor a loss"
          >
            Void this match<span class="sr-only">: it counts as neither a win nor a loss</span>
          </button>
          <button
            type="button"
            class={small}
            disabled={!ready || !!pending}
            onclick={() => act("undo")}
          >
            Undo
          </button>
          <button
            type="button"
            class={small}
            disabled={!ready || !!pending}
            onclick={() => act("reroll")}
          >
            New loadout
          </button>
          <button
            type="button"
            class={small}
            aria-pressed={pad.overlay}
            disabled={!ready || !!pending}
            onclick={() => act("overlay")}
          >
            Overlay {pad.overlay ? "on" : "off"}
          </button>
        </div>

        <p class="mt-3 min-h-6 text-quiet" role="status" aria-live="polite">
          {pending ? "Sending…" : said}
        </p>
      </section>

      {#if latest.history?.length}
        <section aria-labelledby="recent" class="mt-6">
          <h2 id="recent" class="font-display text-2xl font-semibold">Recent results</h2>
          <ol class="mt-3 overflow-hidden rounded-xl border border-rule bg-raised/60">
            {#each latest.history as match (match.at)}
              <li
                class="relative flex items-center gap-3 border-t border-rule/60 py-2 pr-3 pl-4 first:border-t-0"
              >
                <span class={["absolute inset-y-0 left-0 w-1", STRIPE[match.result]]}></span>
                <span
                  class="grid size-9 shrink-0 place-items-end overflow-hidden rounded-full border border-rule bg-sunk"
                  aria-hidden="true"
                >
                  {#if match.portrait}<img
                      src={match.portrait}
                      alt=""
                      width="36"
                      height="36"
                      loading="lazy"
                      class="size-full object-cover object-top"
                    />{/if}
                </span>
                <span class={["w-11 font-display text-lg font-bold", WORD_LOOK[match.result]]}>
                  {WORD[match.result]}
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block truncate font-display text-lg leading-tight font-medium">
                    {match.character || "No loadout"}
                  </span>
                  {#if match.detail}
                    <span class="block truncate text-sm leading-tight text-quiet">
                      {match.detail}
                    </span>
                  {/if}
                </span>
                <time
                  class="font-display text-sm text-quiet tabular-nums"
                  datetime={new Date(match.at).toISOString()}
                >
                  {when(match.at)}
                </time>
              </li>
            {/each}
          </ol>
        </section>
      {/if}

      {#if latest.stats && latest.stats.matches > 0}
        {@const stats = latest.stats}
        <section aria-labelledby="stats" class="mt-6">
          <h2 id="stats" class="font-display text-2xl font-semibold">Stats</h2>
          <dl class="mt-3 grid grid-cols-3 gap-2 font-display">
            <div class="rounded-lg border border-rule bg-raised/60 px-3 py-2">
              <dt class="text-sm text-quiet">Played</dt>
              <dd class="text-2xl font-semibold tabular-nums">{stats.matches}</dd>
            </div>
            <div class="rounded-lg border border-rule bg-raised/60 px-3 py-2">
              <dt class="text-sm text-quiet">Win rate</dt>
              <dd class="text-2xl font-semibold tabular-nums">{pct(stats.winRate)}</dd>
            </div>
            <div class="rounded-lg border border-rule bg-raised/60 px-3 py-2">
              <dt class="text-sm text-quiet">Best streak</dt>
              <dd class="text-2xl font-semibold text-gold tabular-nums">{stats.best}</dd>
            </div>
          </dl>
          <ul class="mt-3 space-y-1 text-quiet">
            {#if stats.current}
              <li>
                <span class="font-display text-ink">{stats.current.name}:</span>
                {stats.current.matches} played, {pct(stats.current.winRate)} won{average(
                  stats.current,
                )}
              </li>
            {/if}
            {#if stats.killer}
              <li>
                <span class="font-display text-ink">As killer:</span>
                {pct(stats.killer.winRate)} won{stats.killer.kills === null
                  ? ""
                  : `, ${decimal.format(stats.killer.kills)} kills a match`}
              </li>
            {/if}
            {#if stats.survivor}
              <li>
                <span class="font-display text-ink">As survivor:</span>
                {pct(stats.survivor.winRate)} won{stats.survivor.escaped === null
                  ? ""
                  : `, escaped ${pct(stats.survivor.escaped)}`}
              </li>
            {/if}
          </ul>

          {#if stats.characters.length}
            <table
              class="mt-4 w-full border-separate border-spacing-0 overflow-hidden rounded-xl border border-rule bg-raised/60"
            >
              <caption class="sr-only">Each character played, most played first</caption>
              <thead class="text-left text-sm text-quiet">
                <tr>
                  <th scope="col" class="py-2 pl-3 font-normal">Character</th>
                  <th scope="col" class="px-2 py-2 text-right font-normal">Played</th>
                  <th scope="col" class="px-2 py-2 text-right font-normal">
                    <abbr title="Wins, losses and draws" class="no-underline">W–L</abbr>
                  </th>
                  <th scope="col" class="py-2 pr-3 pl-2 text-right font-normal">Won</th>
                </tr>
              </thead>
              <tbody>
                {#each showAll ? stats.characters : stats.characters.slice(0, FEW) as c, i (i)}
                  <tr class="[&>*]:border-t [&>*]:border-rule/60">
                    <th scope="row" class="max-w-0 py-2 pl-3 text-left font-normal">
                      <span class="block truncate font-display text-base font-medium">
                        {c.name}
                      </span>
                    </th>
                    <td class="px-2 text-right font-display tabular-nums">{c.matches}</td>
                    <td class="px-2 text-right font-display text-quiet tabular-nums">
                      {c.wins}–{c.losses}{c.draws ? `–${c.draws}` : ""}
                    </td>
                    <td class="pr-3 pl-2 text-right font-display tabular-nums">{pct(c.winRate)}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
            {#if stats.characters.length > FEW}
              <button
                type="button"
                class={["mt-2 w-full", small]}
                aria-expanded={showAll}
                onclick={() => (showAll = !showAll)}
              >
                {showAll ? "Show fewer" : `Show all ${stats.characters.length} characters`}
              </button>
            {/if}
            {#if stats.more > 0 && showAll}
              <p class="mt-2 text-sm text-quiet">
                And {stats.more} more; the helper's History page lists them all.
              </p>
            {/if}
          {/if}
          <p class="mt-3 text-sm text-quiet">
            Across all modes. Win rate leaves out draws and voids.
          </p>
        </section>
      {/if}
    {:else if status === "open" && !peers.helper}
      <p class="mt-4 text-quiet">
        Your streak shows here once the helper is running on your PC with phone control on.
      </p>
    {/if}

    <div class="mt-10 border-t border-rule pt-4 text-sm text-quiet">
      <p>
        Results and your loadout are encrypted on this phone and on your PC; the relay passing them
        along can't read them.
      </p>
      <ConfirmButton
        label="Unpair this phone"
        ask="Unpair? You'd scan the code again."
        class="mt-3 rounded-md px-2 py-1.5 font-display text-base text-quiet underline decoration-rule underline-offset-2 hover:text-ink"
        onconfirm={unpair}
      />
    </div>
  {/if}
</div>
