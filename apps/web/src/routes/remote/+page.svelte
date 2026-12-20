<script lang="ts">
  import {
    isSecret,
    newActionId,
    parseState,
    RelayLink,
    type LinkStatus,
    type Peers,
    type RemoteAction,
    type Result,
    type StateMessage,
  } from "@fogroll/remote";
  import { onMount } from "svelte";

  /**
   * Phone control for the desktop helper. The helper's Phone page shows a QR code for
   * /remote/#<secret>: the secret stays after the #, so it never reaches the server, and it's
   * kept in this browser so the phone stays paired. Everything sent through the relay is sealed
   * with a key from it (packages/remote).
   */
  const STORE = "fogroll.phone";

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
      localStorage.setItem(STORE, fromLink);
      // Off the address bar, so it isn't shared or bookmarked by accident.
      history.replaceState(null, "", location.pathname);
    }
    const secret = localStorage.getItem(STORE);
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

  async function act(action: RemoteAction) {
    if (!link || pending) return;
    const id = newActionId();
    pending = { id, action };
    said = "";
    const result = await link.send({ type: "action", id, action, at: Date.now() });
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
    localStorage.removeItem(STORE);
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
      game.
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
                  {LETTER[result]}
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      </section>

      <section aria-labelledby="after" class="mt-6">
        <h2 id="after" class="font-display text-2xl font-semibold">After the match</h2>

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
                {n}{#if killer}K{:else}<span class="sr-only"> escaped</span>{/if}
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
          <button
            type="button"
            class={small}
            disabled={!ready || !!pending}
            onclick={() => act("void")}
          >
            Void last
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
      <button
        type="button"
        class="mt-3 rounded-md px-2 py-1.5 font-display text-base text-quiet underline decoration-rule underline-offset-2 hover:text-ink"
        onclick={unpair}
      >
        Unpair this phone
      </button>
    </div>
  {/if}
</div>
