<script lang="ts">
  import { tick } from "svelte";
  import { encode } from "uqr";
  import type { Helper } from "../helper.svelte.ts";

  let { helper }: { helper: Helper } = $props();

  const phone = $derived(helper.phone);
  const on = $derived(helper.phoneSettings.enabled);
  /** The code is hidden until asked for: anyone who scans it can enter results. */
  let shown = $state(false);
  let confirming = $state(false);
  let confirmButton = $state<HTMLButtonElement>();

  /** The QR code as one SVG path of dark squares, drawn on a light card so phones read it. */
  const qr = $derived.by(() => {
    const link = phone.link;
    if (!link) return null;
    const { size, data } = encode(link, { ecc: "M", border: 0 });
    let path = "";
    data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) path += `M${x} ${y}h1v1h-1Z`;
      }),
    );
    return { size, path };
  });

  const status = $derived.by(() => {
    if (!on) return { tone: "off", text: "Turned off." };
    switch (phone.status) {
      case "open":
        return phone.peers.phones > 0
          ? {
              tone: "good",
              text:
                phone.peers.phones === 1
                  ? "1 phone connected."
                  : `${phone.peers.phones} phones connected.`,
            }
          : { tone: "ready", text: "Ready. Scan the code with your phone." };
      case "closed":
        return { tone: "bad", text: "Can't reach the relay. Trying again." };
      default:
        return { tone: "ready", text: "Connecting to the relay…" };
    }
  });

  async function setOn(next: boolean) {
    if (next) await phone.turnOn();
    else {
      phone.turnOff();
      shown = false;
      confirming = false;
    }
  }

  async function copy() {
    if (!phone.link) return;
    try {
      await navigator.clipboard.writeText(phone.link);
      helper.announcement = "Copied the phone link. Keep it private: it controls your streak.";
    } catch {
      helper.announcement = "Couldn't copy the link.";
    }
  }

  async function ask() {
    confirming = true;
    await tick();
    confirmButton?.focus();
  }

  async function unpair() {
    confirming = false;
    // Whoever saw the old code may be watching still, as on a stream.
    shown = false;
    await phone.unpairAll();
    helper.announcement = "All phones unpaired. Show the new code to pair one again.";
  }

  const button =
    "rounded-md border border-rule px-3 py-1.5 font-display text-base text-ink transition-[background-color,border-color,transform] duration-150 ease-out hover:border-quiet hover:bg-lifted active:scale-[0.97] disabled:opacity-50";
</script>

<div class="space-y-6">
  <header>
    <h1 class="font-display text-4xl leading-none font-bold">Phone</h1>
    <p class="mt-1.5 max-w-prose text-quiet">
      Enter results from your phone, and see your streak and loadout there. Handy when the game has
      your keyboard, or from across the room. No app to install: your phone's browser does it.
    </p>
  </header>

  <!-- Wide: the controls on the left; the pairing code and how it stays private on the right. -->
  <div class="@container">
    <div
      class="grid grid-cols-1 gap-8 @3xl:grid-cols-[minmax(0,1fr)_19rem] @3xl:items-start @3xl:gap-10"
    >
      <div>
        <label
          class="flex cursor-pointer items-center justify-between gap-4 border-b border-rule/70 py-3"
        >
          <span class="font-display text-lg font-medium">Control from your phone</span>
          <input
            type="checkbox"
            role="switch"
            class="peer sr-only"
            checked={on}
            onchange={(e) => void setOn(e.currentTarget.checked)}
          />
          <span
            class="relative h-6 w-11 shrink-0 rounded-full border border-rule bg-sunk transition-colors duration-150 peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent after:absolute after:top-0.5 after:left-0.5 after:size-[1.125rem] after:rounded-full after:bg-quiet after:transition-transform after:duration-150 after:ease-out peer-checked:after:translate-x-5 peer-checked:after:bg-on-accent"
            aria-hidden="true"
          ></span>
        </label>

        <p class="mt-3 flex items-center gap-2 font-display text-base text-quiet" role="status">
          <span
            class={[
              "size-2 shrink-0 rounded-full",
              status.tone === "good" && "bg-win",
              status.tone === "ready" && "bg-accent",
              status.tone === "bad" && "bg-stain",
              status.tone === "off" && "border border-quiet",
            ]}
            aria-hidden="true"
          ></span>
          {status.text}
        </p>

        {#if on}
          <ol class="mt-5 list-decimal space-y-1 pl-5 text-quiet marker:font-display">
            <li>Show the code, and scan it with your phone's camera.</li>
            <li>Open the link it finds. Your phone remembers the pairing from then on.</li>
            <li>Enter results there; the overlay and OBS update as with the hotkeys.</li>
          </ol>

          <div class="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              class={button}
              aria-pressed={shown}
              onclick={() => (shown = !shown)}
            >
              {shown ? "Hide the code" : "Show the code"}
            </button>
            <button type="button" class={button} onclick={() => void copy()}>Copy the link</button>
            {#if !confirming}
              <button type="button" class={button} onclick={() => void ask()}>
                Unpair all phones
              </button>
            {/if}
          </div>

          {#if confirming}
            <div class="mt-3 rounded-md border-l-4 border-stain bg-raised px-4 py-3">
              <p>
                Unpair every phone? Use this if the code or link was seen by someone else. Phones
                you still want need to scan the new code.
              </p>
              <div class="mt-2 flex flex-wrap gap-2">
                <button
                  bind:this={confirmButton}
                  type="button"
                  class="rounded-md bg-accent px-4 py-1.5 font-display text-lg font-semibold text-on-accent transition-[background-color,transform] duration-150 ease-out hover:bg-accent-hover active:scale-[0.97]"
                  onclick={() => void unpair()}
                >
                  Unpair all phones
                </button>
                <button
                  type="button"
                  class="rounded-md border border-rule px-4 py-1.5 font-display text-lg transition-[background-color,transform] duration-150 ease-out hover:bg-lifted active:scale-[0.97]"
                  onclick={() => (confirming = false)}
                >
                  Keep them
                </button>
              </div>
            </div>
          {/if}
        {/if}
      </div>

      <aside class="space-y-5">
        {#if on}
          <div
            class="grid aspect-square w-full max-w-[19rem] place-items-center rounded-xl border border-rule bg-raised/60 p-4"
          >
            {#if shown && qr}
              <svg
                viewBox="-2 -2 {qr.size + 4} {qr.size + 4}"
                class="size-full rounded-md bg-[#f3efe6]"
                shape-rendering="crispEdges"
                role="img"
                aria-label="Pairing code for your phone"
              >
                <path d={qr.path} fill="#0e1316" />
              </svg>
            {:else}
              <p class="px-4 text-center text-sm text-quiet">
                The code stays hidden until you show it, so it isn't seen on stream. Anyone who
                scans it can enter results until you unpair.
              </p>
            {/if}
          </div>
        {/if}
        <section aria-labelledby="private-title">
          <h2 id="private-title" class="font-display text-lg font-semibold">Private</h2>
          <p class="mt-1 text-sm text-quiet">
            Your results and loadout are encrypted on this PC and on your phone. They pass through a
            relay on fogroll.catualus.dev, which can't read them.
          </p>
        </section>
      </aside>
    </div>
  </div>
</div>
