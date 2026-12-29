<script lang="ts">
  import { tick } from "svelte";
  import { openPage } from "./bridge.ts";
  import type { Helper } from "./helper.svelte.ts";
  import { VOTE_SECONDS } from "./settings.ts";

  let { helper }: { helper: Helper } = $props();

  const twitch = $derived(helper.twitch);
  const vote = $derived(helper.vote);
  /** Who's signed in, or the buttons to sign in: one takes the other's place. */
  let account = $state<HTMLElement>();

  // When that's what the keyboard was on, it goes to `data-next` of what comes. That can be long
  // after a button was pressed, as Twitch waits for the code to be confirmed.
  $effect.pre(() => {
    void [twitch.login, twitch.code];
    if (!account?.contains(document.activeElement)) return;
    void tick().then(() => {
      if (!account?.contains(document.activeElement)) {
        account?.querySelector<HTMLElement>("[data-next]")?.focus();
      }
    });
  });

  const button =
    "rounded-md border border-rule px-3 py-1.5 font-display text-base text-ink transition-[background-color,border-color,transform] duration-150 ease-out hover:border-quiet hover:bg-lifted active:scale-[0.97] disabled:opacity-50";
  const primary =
    "rounded-md bg-accent px-4 py-1.5 font-display text-lg font-semibold text-on-accent transition-[background-color,transform] duration-150 ease-out hover:bg-accent-hover active:scale-[0.97] aria-disabled:opacity-50";
</script>

<section aria-labelledby="chat-title" class="border-t border-rule/70 pt-6">
  <h2 id="chat-title" class="font-display text-2xl font-semibold">Chat votes</h2>
  <p class="mt-1 max-w-prose text-quiet">
    Let your Twitch chat vote a perk out of your loadout: viewers type its number, and the one with
    the most votes is rolled again. On stream, the vote shows on
    <span class="text-ink">Whole card</span> and <span class="text-ink">Loadout</span> above.
  </p>

  <!-- Always there, so that a screen reader says the code when it comes. -->
  <div role="status">
    {#if twitch.code}
      <div class="mt-4 max-w-prose rounded-md border-l-4 border-accent bg-raised px-4 py-3">
        <p>
          Confirm this code on Twitch's page, which should be open in your browser now. On another
          device, it's at <span class="text-ink" translate="no">twitch.tv/activate</span>.
        </p>
        <p class="mt-1 font-display text-4xl font-bold tracking-[0.12em]" translate="no">
          {twitch.code}
        </p>
      </div>
    {/if}
  </div>

  <div bind:this={account} class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
    {#if twitch.login}
      <!-- Not the button, where a second Enter would sign out again. -->
      <p class="text-quiet" tabindex="-1" data-next>
        Signed in as
        <span class="font-display text-lg font-semibold text-ink" translate="no">
          {twitch.login}
        </span>
      </p>
      <button type="button" class={button} onclick={() => void twitch.signOut()}>Sign out</button>
    {:else if twitch.code}
      <button type="button" class={button} onclick={() => void twitch.openPage()} data-next>
        Open the page again
      </button>
      <button type="button" class={button} onclick={() => void twitch.signOut()}>Cancel</button>
    {:else}
      <button
        type="button"
        class={primary}
        aria-disabled={twitch.busy}
        onclick={() => twitch.busy || void twitch.signIn()}
        data-next
      >
        {twitch.busy ? "Asking Twitch…" : "Sign in to Twitch"}
      </button>
    {/if}
  </div>
  {#if twitch.login}
    <fieldset class="mt-4 max-w-sm">
      <legend class="font-display text-lg font-medium">How long a vote runs</legend>
      <div class="mt-2 flex rounded-lg border border-rule bg-sunk/60 p-1">
        {#each VOTE_SECONDS as seconds (seconds)}
          {const selected = $derived(vote.settings.seconds === seconds)}
          <label
            class={[
              "flex-1 cursor-pointer rounded-md py-1 text-center font-display text-base font-medium transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
              selected ? "bg-lifted text-ink" : "text-quiet hover:text-ink",
            ]}
          >
            <input
              type="radio"
              name="vote-seconds"
              class="sr-only"
              checked={selected}
              onchange={() => vote.setSeconds(seconds)}
            />
            {seconds} s<span class="sr-only">econds</span>
          </label>
        {/each}
      </div>
    </fieldset>
    <p class="mt-3 max-w-prose text-sm text-quiet">
      Start a vote on the Run page or a paired phone, or set a key for it on the Hotkeys page.
    </p>
  {/if}
  {#if twitch.problem}
    <p class="mt-2 text-sm text-stain-text" role="alert">{twitch.problem}</p>
  {/if}

  <p class="mt-3 max-w-prose text-sm text-quiet">
    Fogroll may only read your chat, and only does while a vote is on. Names and messages stay on
    this PC and are forgotten when it ends.
    <button
      type="button"
      class="text-ink underline decoration-quiet/50 underline-offset-4 hover:decoration-ink"
      onclick={() => void openPage("privacy").catch(() => {})}
    >
      More about privacy
    </button>
  </p>
</section>
