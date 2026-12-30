<script lang="ts">
  import type { Helper } from "./helper.svelte.ts";

  let { helper }: { helper: Helper } = $props();

  let input = $state("");
  /** What went wrong with the last read; empty when it worked. */
  let error = $state("");

  const steam = $derived(helper.steam);
  const saved = $derived(steam.saved);
  /** Adepts Steam lists but that aren't earned, of characters the player owns. */
  const toEarn = $derived.by(() => {
    if (!saved) return [];
    const earned = new Set(saved.achievements.adepts);
    const owned = helper.prefs.owned === null ? null : new Set(helper.prefs.owned);
    const characters = helper.data?.index.snapshot.characters ?? {};
    return saved.achievements.adeptsListed
      .filter((id) => !earned.has(id) && (owned === null || owned.has(id)))
      .map((id) => characters[id]?.name)
      .filter((name): name is string => name !== undefined)
      .sort((a, b) => a.localeCompare(b));
  });

  const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
  const when = new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  });

  async function read(event?: SubmitEvent) {
    event?.preventDefault();
    const profile = saved && !event ? saved.profile : input;
    error = (await steam.read(profile)) ?? "";
    if (!error) input = "";
  }

  function forget() {
    steam.forget();
    error = "";
  }

  const button =
    "rounded-md border border-rule px-3 py-1.5 font-display text-base text-ink transition-[background-color,border-color,transform] duration-150 ease-out hover:border-quiet hover:bg-lifted active:scale-[0.97] disabled:opacity-50";
  const primary =
    "rounded-md bg-accent px-4 py-1.5 font-display text-lg font-semibold text-on-accent transition-[background-color,transform] duration-150 ease-out hover:bg-accent-hover active:scale-[0.97] disabled:opacity-50";
</script>

<section aria-labelledby="steam-title" class="space-y-3">
  <h2 id="steam-title" class="font-display text-2xl font-semibold">Steam achievements</h2>
  {#if !saved}
    <p class="text-quiet">
      See how many Dead by Daylight achievements you have and whose Adepts, from your public Steam
      profile. Your profile and its game details need to be public on Steam.
    </p>
    <form onsubmit={read}>
      <label for="steam-profile" class="text-sm text-quiet">
        Your Steam profile's link, or its custom name
      </label>
      <div class="mt-2 flex gap-2">
        <input
          id="steam-profile"
          bind:value={input}
          autocomplete="off"
          spellcheck="false"
          placeholder="steamcommunity.com/id/yourname"
          aria-invalid={error ? "true" : undefined}
          aria-describedby={error ? "steam-error" : undefined}
          class="min-w-0 flex-1 rounded-md border border-rule bg-sunk px-3 py-1.5 text-base placeholder:text-quiet/60 focus-visible:border-accent focus-visible:outline-none"
        />
        <button type="submit" class={primary} disabled={steam.busy || input.trim() === ""}>
          {steam.busy ? "Reading…" : "Read"}
        </button>
      </div>
      {#if error}
        <p id="steam-error" class="mt-2 text-sm text-stain-text" role="alert">{error}</p>
      {/if}
    </form>
    <p class="text-sm text-quiet">
      Fogroll opens the same page anyone can see on Steam. Your profile stays on this PC, and
      nothing is sent to Fogroll.
    </p>
  {:else}
    {const a = $derived(saved.achievements)}
    <dl class="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-2.5 font-display">
      <div class="rounded-lg border border-rule bg-raised/60 px-4 py-3">
        <dt class="text-sm text-quiet">Achievements</dt>
        <dd class="text-3xl font-semibold tabular-nums">
          {a.earned}<span class="text-lg font-normal text-quiet"> of {a.total}</span>
        </dd>
      </div>
      <div class="rounded-lg border border-rule bg-raised/60 px-4 py-3">
        <dt class="text-sm text-quiet">Adepts</dt>
        <dd class="text-3xl font-semibold text-gold tabular-nums">
          {a.adepts.length}<span class="text-lg font-normal text-quiet">
            of {a.adeptsListed.length}
          </span>
        </dd>
      </div>
      <div class="rounded-lg border border-rule bg-raised/60 px-4 py-3">
        <dt class="text-sm text-quiet">Last two weeks</dt>
        <dd class="text-3xl font-semibold tabular-nums">
          {a.recentHours === null ? "–" : `${decimal.format(a.recentHours)} h`}
        </dd>
      </div>
    </dl>

    {#if toEarn.length > 0}
      <details class="rounded-lg border border-rule bg-raised/60 px-4 py-2.5">
        <summary class="cursor-pointer font-display text-lg">
          Adepts still to earn: {toEarn.length}
        </summary>
        <p class="mt-1.5 pb-1 text-quiet" lang={helper.language.shown} translate="no">
          {toEarn.join(", ")}
        </p>
      </details>
    {/if}

    <label class="flex cursor-pointer items-baseline gap-2.5 py-1">
      <input
        type="checkbox"
        class="size-4 shrink-0 translate-y-0.5 accent-[var(--accent)]"
        checked={saved.skipAdepts}
        aria-describedby="skip-adepts-hint"
        onchange={(event) => steam.setSkipAdepts(event.currentTarget.checked)}
      />
      <span>
        <span class="font-display text-lg">Adept challenge: roll Adepts you haven't earned</span>
        <span id="skip-adepts-hint" class="block text-sm text-quiet">
          Characters whose Adept you have, or who have none on Steam, are left out while anyone else
          is left.
        </span>
      </span>
    </label>

    <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p class="mr-auto text-sm text-quiet">
        From <span class="wrap-anywhere" translate="no">{saved.profile}</span>, read
        {when.format(saved.checkedAt)}. Fogroll reads it again after you play.
      </p>
      <button type="button" class={button} disabled={steam.busy} onclick={() => read()}>
        {steam.busy ? "Reading…" : "Read again"}
      </button>
      <button type="button" class={button} onclick={forget}>Forget</button>
    </div>
    {#if error}
      <p class="text-sm text-stain-text" role="alert">{error} Showing the last read.</p>
    {/if}
  {/if}
</section>
