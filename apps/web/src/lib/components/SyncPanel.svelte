<script lang="ts">
  import { focusOn } from "@fogroll/theme/focus.ts";
  import { tick } from "svelte";
  import type { SiteSync } from "../sync.svelte.ts";

  /** `forgets`: this browser deletes what it saves after a while (see forgetful.svelte.ts). */
  let { sync, forgets }: { sync: SiteSync; forgets: boolean } = $props();

  const on = $derived(sync.code !== null);
  /** Hidden until asked for, so it isn't seen on a shared screen or stream. */
  let shown = $state(false);
  let input = $state("");
  let error = $state<string | null>(null);
  let said = $state("");
  let busy = $state(false);
  let confirming = $state(false);
  let confirmButton = $state<HTMLButtonElement>();
  /** The copy couldn't be deleted when last asked, so it's still there. */
  let stillThere = $state(false);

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

  /** What was just copied, for its button to say so. */
  let copied = $state<"code" | "link" | null>(null);
  let copyFailed = $state(false);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;

  async function copy(what: "code" | "link") {
    const text = sync[what];
    if (!text) return;
    clearTimeout(copiedTimer);
    // Emptied first, so a second copy is read out again.
    said = "";
    try {
      await navigator.clipboard.writeText(text);
      copied = what;
      copyFailed = false;
      said = `Copied the sync ${what}.`;
      copiedTimer = setTimeout(() => (copied = null), 2500);
    } catch {
      copied = null;
      copyFailed = true;
    }
  }

  async function ask() {
    confirming = true;
    stillThere = false;
    await tick();
    focusOn(confirmButton);
  }

  async function forget() {
    if (busy) return;
    busy = true;
    stillThere = false;
    try {
      stillThere = !(await sync.forget());
    } finally {
      busy = false;
    }
    if (stillThere) {
      // What went wrong is said above the button, which that may have moved out of sight.
      await tick();
      confirmButton?.scrollIntoView({ block: "nearest" });
      return;
    }
    confirming = false;
    shown = false;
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

{#snippet begin(title: string, why: string)}
  <section aria-labelledby="sync-new-title">
    <h3 id="sync-new-title" class="font-display text-xl font-semibold">{title}</h3>
    <p class="mt-1 text-sm text-quiet">{why}</p>
    <button type="button" class={[primary, "mt-3"]} disabled={busy} onclick={() => void start()}>
      Start syncing
    </button>
  </section>
{/snippet}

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
    {#if forgets}
      {@render begin(
        "If you stay away for a while",
        "After about a month without a visit, this browser can delete all that Fogroll has saved in it. A sync code brings it back: make one here, or join your devices below.",
      )}
    {/if}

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

    {#if !forgets}
      {@render begin(
        "Or start here",
        "Make a code and send this browser's settings to it, then enter it on your other devices.",
      )}
    {/if}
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
        <button type="button" class={[button, "min-w-26"]} onclick={() => void copy("code")}>
          {copied === "code" ? "Code copied" : "Copy the code"}
        </button>
        <button type="button" class={[button, "min-w-26"]} onclick={() => void copy("link")}>
          {copied === "link" ? "Link copied" : "Copy the link"}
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
      {#if copyFailed}
        <p class="mt-2 text-sm text-stain-text" role="alert">
          Couldn't copy it. Show the code and type that in instead.
        </p>
      {/if}
      <p class="mt-2 text-sm text-quiet">
        Keep the code and the link private: they open your streak and settings. Changes made in two
        places at once are combined; where both changed the same setting, this browser's stays.
      </p>
    </section>

    {#if forgets}
      <section aria-labelledby="sync-forgets-title">
        <h3 id="sync-forgets-title" class="font-display text-xl font-semibold">
          If you stay away for a while
        </h3>
        <p class="mt-1 text-sm text-quiet">
          After about a month without a visit, this browser can delete all that Fogroll has saved in
          it, the code too. Do one of these:
        </p>
        <ul class="mt-2 list-disc space-y-1 pl-5 text-sm">
          <li>
            Keep the code somewhere else as well: in the helper, another browser or your notes. It
            brings everything back.
          </li>
          <li>
            Use Fogroll as an app, which the browser leaves alone. Copy the link, then choose Add to
            Home Screen in the Share menu (on a Mac, Add to Dock). The app starts empty: paste the
            link there, in Settings under Sync.
          </li>
        </ul>
      </section>
    {/if}

    <div class="flex flex-wrap gap-2">
      <button type="button" class={button} disabled={busy} onclick={() => void leave()}>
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
        {#if stillThere}
          <p class="mt-2 text-sm text-stain-text" role="alert">
            Couldn't delete the copy: Fogroll's server didn't answer. Check your connection, then
            try again. Until then this browser keeps the code.
          </p>
        {/if}
        <div class="mt-2 flex gap-2">
          <!-- Not disabled while it works: that would take the focus away. -->
          <button
            bind:this={confirmButton}
            type="button"
            class={[primary, "min-w-36 scroll-mb-5"]}
            onclick={() => void forget()}
          >
            {busy ? "Deleting…" : "Delete the copy"}
          </button>
          <button type="button" class={button} disabled={busy} onclick={() => (confirming = false)}>
            Keep it
          </button>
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
