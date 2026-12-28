<!--
  What the last end scoreboard comes to, above the result buttons: its result to enter, or the one
  thing missing before there is one (who escaped, win rules, or the side you played). Nothing when
  only the player can say, as when it isn't clear which survivor was you: the buttons below are for
  that.
-->
<script lang="ts">
  import { FATE_WORD, type ShownRow } from "./fates.svelte.ts";
  import type { Helper } from "./helper.svelte.ts";
  import type { Page } from "./Rail.svelte";

  let { helper, ongo }: { helper: Helper; ongo: (page: Page) => void } = $props();

  const pressable =
    "transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] disabled:opacity-50";
  const quiet = `rounded-md px-3 py-1.5 font-display text-base font-medium text-quiet hover:bg-lifted hover:text-ink ${pressable}`;
  const main = `rounded-md bg-accent px-3 py-1.5 font-display text-base font-semibold text-on-accent hover:bg-accent-hover ${pressable}`;
  const box =
    "mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2.5";
  /** What a box says: beside its buttons, or above them where that leaves it too narrow to read. */
  const words = "min-w-0 grow basis-56";
  const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

  const scoreboard = $derived(helper.scoreboard);
  const offer = $derived(scoreboard.offer);
  const board = $derived(scoreboard.fates.board);
  /** The survivors whose fate shows. Your own can be the only one, while the others play on. */
  const rows = $derived(board?.rows.filter((r) => r.marked) ?? []);
  const from = $derived(scoreboard.seenAt ? ` from ${clock.format(scoreboard.seenAt)}` : "");

  /** The rows ticked as escaped: those read so already, until the player says otherwise. */
  let escaped = $derived(rows.filter((r) => r.read?.fate === "escaped").map((r) => r.row));
  const answer = $derived(scoreboard.impliedBy(escaped));
  let busy = $state(false);

  function tick(row: number, on: boolean) {
    escaped = on ? [...escaped, row] : escaped.filter((r) => r !== row);
  }

  /** Whose row it is: "You", or "Survivor 3" counted from the top. */
  const who = (row: ShownRow) => (row.row === board?.me ? "You" : `Survivor ${row.row + 1}`);

  async function submit(entered: boolean) {
    busy = true;
    try {
      await scoreboard.answer(escaped, entered);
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

{#if offer?.kind === "enter"}
  <div class={box}>
    <p class={words}>
      The scoreboard{from} shows
      <span class="font-display font-semibold">{offer.label}</span>.
      {#if offer.note}<span class="text-sm text-quiet">{offer.note}</span>{/if}
      {#if offer.likely}
        <span class="text-sm text-quiet">It looks like the match you just entered.</span>
      {/if}
    </p>
    <button type="button" class={offer.likely ? quiet : main} onclick={() => scoreboard.enter()}>
      {offer.likely ? "Enter it anyway" : `Enter ${offer.entry}`}
    </button>
    {@render dismiss()}
  </div>
{:else if offer?.kind === "unnamed"}
  <div class={[box, "py-3.5"]}>
    <fieldset class="w-full" disabled={busy}>
      <legend class="font-display text-xl font-semibold">Tick who escaped</legend>
      <p class="mt-0.5 text-sm text-quiet">
        {#if offer.likely}
          The scoreboard{from} looks like the match you just entered. Say what its icons mean, and the
          helper reads the next one by itself.
        {:else}
          The scoreboard{from} has icons the helper doesn't know yet. It learns them from this, so you're
          only asked once.
        {/if}
      </p>
      <ul class="mt-3 grid grid-cols-2 gap-2 @md:grid-cols-4">
        {#each rows as row (row.row)}
          {const on = $derived(escaped.includes(row.row))}
          <li>
            <label
              class={[
                "flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border p-2 transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                on ? "border-accent bg-accent/15" : "border-rule bg-sunk/60 hover:border-quiet",
              ]}
            >
              <span
                aria-hidden="true"
                class={["text-sm", who(row) === "You" ? "font-semibold" : "text-quiet"]}
              >
                {who(row)}
              </span>
              <img
                src={row.crop}
                alt=""
                width="56"
                height="56"
                class="size-14 rounded-md bg-sunk"
              />
              <span class="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  class="size-4 accent-[var(--accent)]"
                  checked={on}
                  aria-label={`${who(row)} escaped`}
                  onchange={(event) => tick(row.row, event.currentTarget.checked)}
                />
                <span aria-hidden="true">
                  {on
                    ? "Escaped"
                    : row.read && row.read.fate !== "escaped"
                      ? FATE_WORD[row.read.fate]
                      : "Died"}
                </span>
              </span>
            </label>
          </li>
        {/each}
      </ul>
    </fieldset>
    <div class="flex w-full flex-wrap items-center gap-2">
      {#if offer.likely || !answer}
        <button type="button" class={main} disabled={busy} onclick={() => submit(true)}>
          Save what they mean
        </button>
      {:else}
        <button type="button" class={main} disabled={busy} onclick={() => submit(false)}>
          Enter {answer.entry}
        </button>
      {/if}
      {@render dismiss()}
      <button type="button" class={[quiet, "ml-auto"]} onclick={() => ongo("scoreboard")}>
        Someone disconnected?
      </button>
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
