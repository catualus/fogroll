<script lang="ts">
  import { onMount, tick } from "svelte";
  import { newStreamToken, streamInfo, type StreamInfo } from "./bridge.ts";
  import type { Helper } from "./helper.svelte.ts";
  import { STREAM_PIECES, type StreamPiece } from "./stream.ts";

  let { helper }: { helper: Helper } = $props();

  let info = $state<StreamInfo | null>(null);
  /** The addresses are hidden until asked for, so they don't end up on stream by accident. */
  let shown = $state(false);
  let confirming = $state(false);
  let busy = $state(false);
  let confirmButton = $state<HTMLButtonElement>();

  onMount(() => {
    streamInfo()
      .then((next) => (info = next))
      .catch((error: unknown) => {
        info = { base: null, problem: String(error), oldTaken: false };
      });
  });

  const address = (piece: StreamPiece) => `${info?.base ?? ""}${piece.id}`;
  /** The address with the port and secret blanked out. */
  const masked = (piece: StreamPiece) => `http://127.0.0.1:•••••/obs/••••••••/${piece.id}`;

  async function copy(piece: StreamPiece) {
    try {
      await navigator.clipboard.writeText(address(piece));
      helper.announcement = `Copied the address for ${piece.label.toLowerCase()}.`;
    } catch {
      helper.announcement = "Couldn't copy: show the addresses and copy it by hand.";
    }
  }

  async function ask() {
    confirming = true;
    await tick();
    confirmButton?.focus();
  }

  async function renew() {
    busy = true;
    try {
      info = await newStreamToken();
      // Often made because the old ones were seen on stream, which may still be running.
      shown = false;
      helper.announcement = "New addresses made. Paste them into your OBS sources.";
    } catch (error) {
      helper.announcement = `Couldn't make a new address: ${String(error)}`;
    } finally {
      busy = false;
      confirming = false;
    }
  }

  const button =
    "rounded-md border border-rule px-3 py-1 font-display text-base text-ink transition-[background-color,border-color,transform] duration-150 ease-out hover:border-quiet hover:bg-lifted active:scale-[0.97] disabled:opacity-50";
</script>

<section aria-labelledby="stream-title" class="border-t border-rule/70 pt-6">
  <h2 id="stream-title" class="font-display text-2xl font-semibold">On stream</h2>
  <p class="mt-1 max-w-prose text-quiet">
    OBS can't capture the overlay window, so add the card to your scene as a browser source instead.
    It shows the same thing, and updates as you play. These addresses only work on this PC.
  </p>

  {#if info?.problem}
    <p class="mt-3 rounded-md border-l-4 border-stain bg-raised px-4 py-3">{info.problem}</p>
  {:else if info?.oldTaken}
    <p class="mt-3 max-w-prose rounded-md border-l-4 border-accent bg-raised px-4 py-3">
      An address you copied before doesn't work right now, as another program has its port. If a
      source in OBS is blank, paste its address in again from here: these stay the same after a
      restart.
    </p>
  {/if}

  {#if info?.base}
    <ol class="mt-4 max-w-prose list-decimal space-y-1 pl-5 text-quiet marker:font-display">
      <li>In OBS, add a <span class="text-ink">Browser</span> source to your scene.</li>
      <li>Paste an address below, and set the width and height to the size beside it.</li>
      <li>Resize the source in your scene as you like: it scales without blurring.</li>
    </ol>

    <div class="@container mt-4 overflow-hidden rounded-xl border border-rule bg-raised/60">
      <table class="w-full" aria-labelledby="stream-title">
        <tbody>
          {#each STREAM_PIECES as piece (piece.id)}
            <tr class="border-t border-rule/60 first:border-t-0">
              <th
                scope="row"
                class="py-2.5 pr-3 pl-4 text-left font-display text-lg font-medium whitespace-nowrap"
              >
                {piece.label}
              </th>
              <td class="py-2.5 font-display text-base whitespace-nowrap text-quiet tabular-nums">
                {piece.width} × {piece.height}
              </td>
              <td class="w-full max-w-0 py-2.5 pl-3">
                <code
                  class="block truncate rounded-md bg-sunk px-2 py-1 font-mono text-sm text-quiet"
                  translate="no"
                >
                  {shown ? address(piece) : masked(piece)}
                </code>
              </td>
              <td class="py-2 pr-3 pl-2">
                <button
                  type="button"
                  class={button}
                  aria-label={`Copy the address for ${piece.label.toLowerCase()}`}
                  onclick={() => void copy(piece)}
                >
                  Copy
                </button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    <div class="mt-3 flex flex-wrap items-center gap-2">
      <button type="button" class={button} aria-pressed={shown} onclick={() => (shown = !shown)}>
        {shown ? "Hide the addresses" : "Show the addresses"}
      </button>
      {#if !confirming}
        <button type="button" class={button} disabled={busy} onclick={() => void ask()}>
          Make new addresses
        </button>
      {/if}
    </div>

    {#if confirming}
      <div class="mt-3 max-w-prose rounded-md border-l-4 border-stain bg-raised px-4 py-3">
        <p>
          Make new addresses? Use this if an address was seen by someone else, on stream say. Every
          OBS source on the old ones goes blank until you paste the new ones in.
        </p>
        <div class="mt-2 flex flex-wrap gap-2">
          <button
            bind:this={confirmButton}
            type="button"
            class="rounded-md bg-accent px-4 py-1.5 font-display text-lg font-semibold text-on-accent transition-[background-color,transform] duration-150 ease-out hover:bg-accent-hover active:scale-[0.97] disabled:opacity-50"
            disabled={busy}
            onclick={() => void renew()}
          >
            Make new addresses
          </button>
          <button
            type="button"
            class="rounded-md border border-rule px-4 py-1.5 font-display text-lg transition-[background-color,transform] duration-150 ease-out hover:bg-lifted active:scale-[0.97]"
            onclick={() => (confirming = false)}
          >
            Keep these
          </button>
        </div>
      </div>
    {/if}

    <details class="mt-4 max-w-prose text-sm text-quiet">
      <summary class="cursor-pointer font-display text-base text-ink">
        Change the look in OBS
      </summary>
      <p class="mt-2">
        A browser source's Custom CSS can restyle the card. The parts are named
        <code translate="no">.fogroll-panel</code> (the background), and
        <code translate="no">.fogroll-streak</code>, <code translate="no">.fogroll-loadout</code>
        and <code translate="no">.fogroll-results</code>{#if helper.twitch.available}, with
          <code translate="no">.fogroll-vote</code> for what a chat vote adds{/if}. For no
        background:
        <code translate="no">
          .fogroll-panel {"{"} background: none; border: none; box-shadow: none {"}"}
        </code>
      </p>
    </details>
  {/if}
</section>

<style>
  /* No room for four columns, as with Windows' larger text in a small window: the address goes
     under the piece it's for, with Copy beside it. */
  @container (width < 28rem) {
    table,
    tbody {
      display: block;
    }
    tr {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
    }
    th {
      padding-bottom: 0;
    }
    td:nth-child(2) {
      padding-right: 1rem;
      padding-bottom: 0;
    }
    td:nth-child(3) {
      flex: 1 0 8rem;
      max-width: none;
    }
  }
</style>
