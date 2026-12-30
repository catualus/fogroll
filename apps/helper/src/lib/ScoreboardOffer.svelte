<!--
  What the end scoreboards seen come to, above the result buttons: matches whose results were missed,
  then the last one's result to enter, or the one thing missing before there is one (what its icons
  mean, win rules, or the side you played). Nothing when only the player can say, as when it isn't
  clear which survivor was you: the buttons below are for that.
-->
<script lang="ts">
  import {
    answerOf,
    ANSWERS,
    FATE_WORD,
    type Answer,
    type Answers,
    type ShownRow,
  } from "./fates.svelte.ts";
  import type { Helper } from "./helper.svelte.ts";
  import type { Page } from "./Rail.svelte";
  import { CLOCK } from "./scoreboard.svelte.ts";

  let { helper, ongo }: { helper: Helper; ongo: (page: Page) => void } = $props();

  const pressable =
    "transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] disabled:opacity-50";
  const quiet = `rounded-md px-3 py-1.5 font-display text-base font-medium text-quiet hover:bg-lifted hover:text-ink ${pressable}`;
  const main = `rounded-md bg-accent px-3 py-1.5 font-display text-base font-semibold text-on-accent hover:bg-accent-hover ${pressable}`;
  const box =
    "mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2.5";
  /** What a box says: beside its buttons, or above them where that leaves it too narrow to read. */
  const words = "min-w-0 grow basis-56";

  const scoreboard = $derived(helper.scoreboard);
  const offer = $derived(scoreboard.offer);
  const last = $derived(scoreboard.last);
  const at = $derived(last?.at ?? null);
  const from = $derived(at === null ? "" : ` from ${CLOCK.format(at)}`);

  /** What the player said of the last match's icons: nothing yet, for each new match. */
  let said: Answers = $derived.by(() => {
    void at;
    return new Map();
  });
  /** The survivors whose fate shows, as they read with that. Your own can be the only one. */
  const rows = $derived(
    offer?.kind === "unnamed" ? scoreboard.suppose(said).filter((r) => r.marked) : [],
  );
  const answer = $derived(scoreboard.impliedBy(said));
  /** Whether what was said can only be kept: the match is in, or its result is yours to enter. */
  const only = $derived(
    offer?.kind === "unnamed" && (offer.likely || (!answer && rows.every((r) => r.read))),
  );
  let busy = $state(false);

  function say(row: number, fate: Answer) {
    said = new Map([...said, [row, fate]]);
  }

  /** Whose row it is: "You", or "Survivor 3" counted from the top. */
  const who = (row: ShownRow) => (row.row === last?.me ? "You" : `Survivor ${row.row + 1}`);

  async function submit(entered: boolean) {
    busy = true;
    try {
      await scoreboard.answer(said, entered);
    } finally {
      busy = false;
    }
  }
</script>

{#snippet dismiss()}
  <button type="button" class={quiet} disabled={busy} onclick={() => scoreboard.decline()}>
    Not this
  </button>
{/snippet}

{#each scoreboard.missed as missed (missed.match.at)}
  {const time = $derived(CLOCK.format(missed.match.at))}
  <div class={box}>
    <p class={words}>
      {#if missed.result}
        The match from {time} isn't entered yet. Its scoreboard showed
        <span class="font-display font-semibold">{missed.result.label}</span>.
        {#if missed.result.note}
          <span class="text-sm text-quiet">{missed.result.note}</span>
        {/if}
      {:else}
        The match from {time} isn't entered yet. Its result shows here once the helper knows its icons.
      {/if}
    </p>
    {#if missed.result}
      <button type="button" class={main} onclick={() => scoreboard.enterMissed(missed)}>
        Enter {missed.result.entry}<span class="sr-only">{` for the match from ${time}`}</span>
      </button>
    {/if}
    <button type="button" class={quiet} onclick={() => scoreboard.decline(missed.match)}>
      Not this<span class="sr-only">{` match from ${time}`}</span>
    </button>
  </div>
{/each}

{#if offer?.kind === "enter"}
  <div class={box}>
    <p class={words}>
      The scoreboard{from} shows
      <span class="font-display font-semibold">{offer.label}</span>.
      {#if offer.note}<span class="text-sm text-quiet">{offer.note}</span>{/if}
      {#if offer.likely}
        <span class="text-sm text-quiet">It looks like the match you just entered.</span>
      {/if}
      <button
        type="button"
        class="text-sm text-quiet underline decoration-rule underline-offset-4 hover:text-ink"
        onclick={() => ongo("scoreboard")}
      >
        Read wrong?
      </button>
    </p>
    <button type="button" class={offer.likely ? quiet : main} onclick={() => scoreboard.enter()}>
      {offer.likely ? "Enter it anyway" : `Enter ${offer.entry}`}
    </button>
    {@render dismiss()}
  </div>
{:else if offer?.kind === "unnamed"}
  <div class={[box, "py-3.5"]}>
    <fieldset class="@container w-full" disabled={busy}>
      <legend class="font-display text-xl font-semibold">What happened to each survivor?</legend>
      <p class="mt-0.5 text-sm text-quiet">
        {#if offer.likely}
          The scoreboard{from} looks like the match you just entered. Say what its icons mean, and the
          helper reads the next one by itself.
        {:else}
          The scoreboard{from} has icons the helper doesn't know yet. It learns them from this, so you're
          only asked once.
        {/if}
      </p>
      <ul class="mt-3 grid grid-cols-1 gap-2 @md:grid-cols-2">
        {#each rows as row (row.row)}
          {const now = $derived(row.read ? answerOf(row.read.fate) : null)}
          <li
            class={[
              "flex items-center gap-2 rounded-lg border p-2 transition-colors duration-150",
              now ? "border-accent/60 bg-accent/10" : "border-rule bg-sunk/60",
            ]}
          >
            <div aria-hidden="true" class="flex w-18 shrink-0 flex-col items-center gap-1.5">
              <span class={["text-sm", who(row) === "You" ? "font-semibold" : "text-quiet"]}>
                {who(row)}
              </span>
              <img
                src={row.crop}
                alt=""
                width="56"
                height="56"
                class="size-14 rounded-md bg-sunk"
              />
            </div>
            <div role="radiogroup" aria-label={who(row)} class="min-w-0 grow">
              {#each ANSWERS as fate (fate)}
                <label
                  class={[
                    "flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-sm transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-accent",
                    now === fate ? "font-semibold text-ink" : "text-quiet hover:text-ink",
                  ]}
                >
                  <input
                    type="radio"
                    name={`fate-${row.row}`}
                    class="size-3.5 shrink-0 accent-[var(--accent)]"
                    checked={now === fate}
                    onchange={() => say(row.row, fate)}
                  />
                  {FATE_WORD[fate]}
                </label>
              {/each}
            </div>
          </li>
        {/each}
      </ul>
    </fieldset>
    <div class="flex w-full flex-wrap items-center gap-2">
      {#if only}
        <button
          type="button"
          class={main}
          disabled={busy || said.size === 0}
          onclick={() => submit(true)}
        >
          Save what they mean
        </button>
      {:else}
        <button type="button" class={main} disabled={busy || !answer} onclick={() => submit(false)}>
          {answer ? `Enter ${answer.entry}` : "Enter the result"}
        </button>
      {/if}
      {@render dismiss()}
    </div>
  </div>
{:else if offer?.kind === "rules"}
  <div class={box}>
    <p class={words}>
      {#if helper.streak.rules}
        The scoreboard{from} was seen. Choose Survivor or Killer above to have its result offered here.
      {:else}
        The scoreboard{from} was seen. Pick win rules once, and its result is offered here.
      {/if}
    </p>
    {#if !helper.streak.rules}
      <button type="button" class={main} onclick={() => ongo("streak")}>Pick win rules</button>
    {/if}
    {@render dismiss()}
  </div>
{:else if offer?.kind === "side" && !offer.fixed}
  <div class={box}>
    <p class={words}>
      The scoreboard{from} is from a {offer.played} match. If it counts, choose
      {offer.played === "killer" ? "Killer" : "Survivor"} above to have its result offered here.
    </p>
    {@render dismiss()}
  </div>
{/if}
