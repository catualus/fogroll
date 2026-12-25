<script lang="ts">
  import { focusOn } from "@fogroll/theme/focus.ts";
  import { tick } from "svelte";
  import type { SiteSync } from "../sync.svelte.ts";

  let { sync }: { sync: SiteSync } = $props();

  const on = $derived(sync.code !== null);
  /** Hidden until asked for, so it isn't seen on a shared screen or stream. */
  let shown = $state(false);
  let input = $state("");
  let error = $state<string | null>(null);
  let said = $state("");
  let busy = $state(false);
  let confirming = $state(false);
  let confirmButton = $state<HTMLButtonElement>();

  const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

  const status = $derived.by(() => {
    const s = sync.status;
    if (s.state === "off") return { tone: "off", text: "Not syncing." };
    if (s.state === "syncing") return { tone: "ready", text: "Syncing…" };
    if (s.state === "synced" && sync.outdated.length > 0) {
      const what = sync.outdated.map((name) => (name === "rolls" ? "roll history" : name));
      return {
        tone: "bad",
        text: `Your ${what.join(" and ")} came from a newer version of Fogroll. Reload this page to sync again.`,
      };
    }
    if (s.state === "synced") return { tone: "good", text: `Synced at ${clock.format(s.at)}.` };
    return { tone: "bad", text: `${s.message} Your settings are safe in this browser.` };
  });

  async function start() {
    busy = true;
    try {
      await sync.create();
      said = "Syncing is on. Enter the code in the helper or another browser.";
    } finally {
      busy = false;
    }
  }

  async function join(event: SubmitEvent) {
    event.preventDefault();
    busy = true;
    try {
      error = await sync.join(input);
      if (!error) {
        input = "";
        said = "Joined. This browser now syncs with your other devices.";
      }
    } finally {
      busy = false;
    }
  }

  let linkProblem = $state<string | null>(null);

  async function acceptLink() {
    busy = true;
    try {
      linkProblem = await sync.acceptLink();
      if (!linkProblem) said = "Joined. This browser now syncs with those devices.";
    } finally {
      busy = false;
    }
  }

  async function copy(text: string | null, what: string) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      said = `Copied the ${what}. Keep it private: it opens your streak and settings.`;
    } catch {
      said = `Couldn't copy the ${what}.`;
    }
  }

  async function ask() {
    confirming = true;
    await tick();
    focusOn(confirmButton);
  }

  async function forget() {
    confirming = false;
    shown = false;
    await sync.forget();
    said = "Deleted the synced copy. This browser no longer syncs.";
  }

  async function leave() {
    shown = false;
    await sync.leave();
    said = "This browser no longer syncs. Your other devices still do.";
  }

  const button =
    "rounded-md border border-rule px-3 py-1.5 font-display text-base text-ink transition-[background-color,border-color,transform] duration-150 ease-out hover:border-quiet hover:bg-raised active:scale-[0.97] disabled:opacity-50";
  const primary =
    "rounded-md bg-accent px-4 py-1.5 font-display text-lg font-semibold text-on-accent transition-[background-color,transform] duration-150 ease-out hover:bg-accent-hover active:scale-[0.97] disabled:opacity-50";
</script>

<div class="space-y-6">
  <p class="text-quiet">
    Keep your owned characters, perk pool, banned perks, filters and roll history the same in every
    browser and in the desktop helper, which also syncs its streak. There's no account: one sync
    code links your devices, and everything is encrypted with it before it leaves this browser.
  </p>

  {#if sync.linkError}
    <p class="rounded-md border-l-4 border-stain bg-raised px-4 py-3" role="alert">
      {sync.linkError}
    </p>
  {/if}

  {#if sync.offered}
    <section
      class="rounded-md border-l-4 border-accent bg-raised px-4 py-3"
      aria-labelledby="sync-link-title"
    >
      <h3 id="sync-link-title" class="font-display text-xl font-semibold">Join from this link?</h3>
      <p class="mt-1">
        Joining replaces this browser's owned characters, bans, perk pool, filters and challenge
        with the synced ones. Your roll history is added to theirs, and changes on either side reach
        the other.
        {#if on}This browser stops syncing with its current code.{/if}
      </p>
      <p class="mt-2">Only join with a link you copied from your own device.</p>
      {#if linkProblem}
        <p class="mt-2 text-sm text-stain-text" role="alert">{linkProblem}</p>
      {/if}
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" class={primary} disabled={busy} onclick={() => void acceptLink()}>
          Join and replace
        </button>
        <button type="button" class={button} disabled={busy} onclick={() => sync.refuseLink()}>
          Keep mine
        </button>
      </div>
    </section>
  {/if}

  <p class="flex items-center gap-2 font-display text-base text-quiet" role="status">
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

  {#if !on}
    <section aria-labelledby="sync-join-title">
      <h3 id="sync-join-title" class="font-display text-xl font-semibold">Join your devices</h3>
      <form class="mt-1" onsubmit={join}>
        <label for="sync-code" class="text-sm text-quiet">
          Enter the code from the helper's Sync page or another browser, or paste its link. This
          browser takes the synced settings in place of its own; roll histories are combined.
        </label>
        <div class="mt-2 flex flex-wrap gap-2">
          <input
            id="sync-code"
            bind:value={input}
            autocomplete="off"
            spellcheck="false"
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
            aria-invalid={error ? "true" : undefined}
            aria-describedby={error ? "sync-error" : undefined}
            class="min-w-0 flex-[1_1_12rem] rounded-md border border-rule bg-raised px-3 py-1.5 font-mono tracking-wider uppercase placeholder:text-quiet/60 focus:border-quiet"
          />
          <button type="submit" class={button} disabled={busy || input.trim() === ""}>Join</button>
        </div>
        {#if error}
          <p id="sync-error" class="mt-2 text-sm text-stain-text">{error}</p>
        {/if}
      </form>
    </section>

    <section aria-labelledby="sync-new-title">
      <h3 id="sync-new-title" class="font-display text-xl font-semibold">Or start here</h3>
      <p class="mt-1 text-sm text-quiet">
        Make a code and send this browser's settings to it, then enter it on your other devices.
      </p>
      <button type="button" class={[primary, "mt-3"]} disabled={busy} onclick={() => void start()}>
        Start syncing
      </button>
    </section>
  {:else}
    <section aria-labelledby="sync-code-title">
      <h3 id="sync-code-title" class="font-display text-xl font-semibold">Your sync code</h3>
      <p
        class="mt-2 rounded-md border border-rule bg-raised px-4 py-3 font-mono text-lg tracking-wider"
        aria-label={shown ? `Sync code ${sync.code}` : "Sync code, hidden"}
      >
        {shown ? sync.code : "••••-••••-••••-••••-••••"}
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <button type="button" class={button} aria-pressed={shown} onclick={() => (shown = !shown)}>
          {shown ? "Hide the code" : "Show the code"}
        </button>
        <button type="button" class={button} onclick={() => void copy(sync.code, "sync code")}>
          Copy the code
        </button>
        <button type="button" class={button} onclick={() => void copy(sync.link, "sync link")}>
          Copy the link
        </button>
        <button
          type="button"
          class={button}
          disabled={sync.status.state === "syncing"}
          onclick={() => void sync.now()}
        >
          Sync now
        </button>
      </div>
      <p class="mt-2 text-sm text-quiet">
        Settings changed in two places at once keep this browser's; roll histories are combined.
      </p>
    </section>

    <div class="flex flex-wrap gap-2">
      <button type="button" class={button} onclick={() => void leave()}>
        Stop syncing in this browser
      </button>
      {#if !confirming}
        <button type="button" class={button} onclick={() => void ask()}>
          Delete the synced copy
        </button>
      {/if}
    </div>
    {#if confirming}
      <div class="rounded-md border-l-4 border-stain bg-raised px-4 py-3">
        <p>
          Delete the copy from Fogroll's server and stop syncing here? Use this if the code was seen
          by someone else. Devices still using the code would save it again, so stop syncing on them
          too, then start again with a new code. Every device keeps its own data.
        </p>
        <div class="mt-2 flex gap-2">
          <button
            bind:this={confirmButton}
            type="button"
            class={primary}
            onclick={() => void forget()}
          >
            Delete the copy
          </button>
          <button type="button" class={button} onclick={() => (confirming = false)}>Keep it</button>
        </div>
      </div>
    {/if}
  {/if}

  <p class="sr-only" aria-live="polite">{said}</p>

  <p class="text-sm text-quiet">
    Fogroll's server keeps one encrypted copy for each code. It can't read it, and deletes a copy no
    device has used for 180 days.
  </p>
</div>
