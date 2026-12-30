<script lang="ts">
  import type { Fate } from "@fogroll/scoreboard";
  import { onMount } from "svelte";
  import { counts, FATE_HINT, FATE_WORD, FATES, LEARNED, type ShownRow } from "../fates.svelte.ts";
  import { captureCapabilities } from "../bridge.ts";
  import type { Helper } from "../helper.svelte.ts";
  import { shownKeys } from "../keys.ts";

  let { helper }: { helper: Helper } = $props();

  /** Whether Windows lets the game be watched without its yellow border; null if unknown. */
  const borderless = captureCapabilities().then(
    (c) => c.borderless,
    () => null,
  );

  /** What the watcher is doing, by what it says. "off" shows only while it's starting. */
  const WATCH_SAYS = {
    off: { title: "Starting…", more: "", dot: "bg-quiet" },
    waiting: {
      title: "Waiting for the game",
      more: "It starts watching once Dead by Daylight is open and not minimised.",
      dot: "bg-quiet",
    },
    watching: {
      title: "Watching the game",
      more: "The end scoreboard will be noticed by itself.",
      dot: "bg-win",
    },
    refused: { title: "Windows won't let it watch", more: "", dot: "bg-stain" },
    /** Watching, but the game's own settings say Windows can't show it to other programs. */
    unseen: {
      title: "It may not see the game",
      more: "Dead by Daylight is set to exclusive fullscreen, where Windows gives a black picture. Switch its display mode to borderless (windowed fullscreen).",
      dot: "bg-stain",
    },
  } as const;

  const scoreboard = $derived(helper.scoreboard);
  const watch = $derived(
    scoreboard.status.state === "watching" && helper.game.fullscreenMode === 0
      ? "unseen"
      : scoreboard.status.state,
  );
  const fates = $derived(scoreboard.fates);
  const board = $derived(fates.board);
  const learned = $derived(counts(fates.samples));
  const keys = $derived(
    shownKeys(helper.hotkeys.find((h) => h.action === "scoreboard")) ?? "the scoreboard hotkey",
  );
  /** The rows whose read the player wants to correct, on the picture they're of. */
  let corrected = $state.raw<{ board: string | undefined; rows: number[] }>();
  /** None on another match's scoreboard, which can come by itself at any time. */
  const correcting = $derived(corrected?.board === board?.name ? (corrected?.rows ?? []) : []);
  const correct = (rows: number[]) => (corrected = { board: board?.name, rows });
  let busy = $state(false);

  const pressable =
    "transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] disabled:opacity-50";
  const small = `rounded-md border border-rule px-2.5 py-1 font-display text-base text-ink hover:border-quiet hover:bg-lifted ${pressable}`;

  const when = new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  });
  /** "21 December, 15:38", from scoreboard-2026-12-21-153819.png. */
  function savedAt(name: string): string {
    const m = /(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(name);
    if (!m) return name;
    const [, y, mo, d, h, mi, s] = m.map(Number) as number[];
    return when.format(new Date(y!, mo! - 1, d!, h!, mi!, s!));
  }

  onMount(() => {
    if (!fates.board) void fates.read();
  });

  async function readLatest() {
    busy = true;
    correct([]);
    try {
      const read = await fates.read();
      helper.announcement = !read
        ? (fates.problem ?? "No pictures saved yet.")
        : read.scoreboard
          ? "Read the newest picture."
          : "The newest picture isn't the end scoreboard.";
    } finally {
      busy = false;
    }
  }

  async function name(row: ShownRow, fate: Fate) {
    busy = true;
    try {
      await fates.name(row.row, fate);
      correct(correcting.filter((r) => r !== row.row));
      helper.announcement = `Survivor ${row.row + 1} named ${FATE_WORD[fate].toLowerCase()}. The helper reads that icon from now on.`;
    } catch (error) {
      notSaved(error);
    } finally {
      busy = false;
    }
  }

  function notSaved(error: unknown) {
    helper.announcement = `Couldn't save that. ${error instanceof Error ? error.message : String(error)}`;
  }

  async function forget(fate: Fate) {
    busy = true;
    try {
      await fates.forget(fate);
      helper.announcement = `Forgot ${FATE_WORD[fate].toLowerCase()}. You'll be asked to name it again.`;
    } catch (error) {
      notSaved(error);
    } finally {
      busy = false;
    }
  }
</script>

<div class="@container space-y-8">
  <header>
    <h1 class="font-display text-4xl leading-none font-bold">Scoreboard</h1>
    <p class="mt-1.5 max-w-prose text-quiet">
      At the end of a match, press {keys} on the scoreboard. The helper reads what happened to each survivor,
      and which of them was you. Icons it hasn't seen yet are asked about once, on the Run page or here.
    </p>
  </header>

  <div
    class="grid grid-cols-1 gap-8 @4xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] @4xl:items-start @4xl:gap-10"
  >
    <section aria-labelledby="last-picture" class="space-y-3">
      <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 id="last-picture" class="font-display text-2xl font-semibold">Last picture</h2>
        <div class="flex flex-wrap gap-2">
          <button type="button" class={small} disabled={busy || fates.reading} onclick={readLatest}>
            Read the newest
          </button>
          <button type="button" class={small} onclick={() => scoreboard.openFolder()}>
            Open the folder
          </button>
        </div>
      </div>

      {#if fates.problem}
        <p class="rounded-md border-l-4 border-stain bg-raised px-4 py-3">{fates.problem}</p>
      {:else if fates.reading && !board}
        <p class="rounded-xl border border-dashed border-rule px-5 py-10 text-center text-quiet">
          Reading the newest picture…
        </p>
      {:else if !board}
        <p class="rounded-xl border border-dashed border-rule px-5 py-10 text-center text-quiet">
          No pictures yet. Press {keys} when the end-of-match scoreboard is on screen.
        </p>
      {:else if !board.scoreboard}
        <p class="rounded-xl border border-dashed border-rule px-5 py-10 text-center text-quiet">
          The picture from {savedAt(board.name)} isn't the end scoreboard, so there are no fates to read.
          Save one while the scoreboard is showing.
        </p>
      {:else}
        <p class="text-sm text-quiet">
          {board.name.startsWith("seen-") ? "Seen" : "Saved"}
          {savedAt(board.name)}.{board.me === 4 ? " You were the killer." : ""}
          Survivors from top to bottom.
        </p>
        <ol class="overflow-hidden rounded-xl border border-rule bg-raised/60">
          {#each board.rows as row (row.row)}
            {const asking = $derived(row.marked && (!row.read || correcting.includes(row.row)))}
            <li class="flex flex-wrap gap-x-4 gap-y-2 border-t border-rule/60 p-4 first:border-t-0">
              <img
                src={row.crop}
                alt={row.read
                  ? `Survivor ${row.row + 1}'s fate icon`
                  : `Survivor ${row.row + 1}'s fate icon, not named yet`}
                width="72"
                height="72"
                class="size-[72px] shrink-0 rounded-md border border-rule bg-sunk"
              />
              <div class="min-w-0 grow basis-40">
                <p class="text-sm text-quiet">
                  Survivor {row.row + 1}{row.row === board.me ? " (you)" : ""}
                </p>
                {#if !row.marked}
                  <p class="font-display text-lg text-quiet">No fate shown</p>
                {:else if row.read && !asking}
                  <p class="font-display text-xl font-semibold">{FATE_WORD[row.read.fate]}</p>
                  <button
                    type="button"
                    class="mt-1 text-sm text-quiet underline decoration-rule underline-offset-4 hover:text-ink"
                    onclick={() => correct([...correcting, row.row])}
                  >
                    Not right?
                  </button>
                {/if}
                {#if asking}
                  <fieldset class="mt-0.5">
                    <legend class="font-display text-lg font-medium">
                      What does this icon mean?
                    </legend>
                    <div class="mt-2 flex flex-wrap gap-2">
                      {#each FATES as fate (fate)}
                        <button
                          type="button"
                          class={small}
                          disabled={busy}
                          title={FATE_HINT[fate]}
                          onclick={() => name(row, fate)}
                        >
                          {FATE_WORD[fate]}
                        </button>
                      {/each}
                    </div>
                  </fieldset>
                {/if}
              </div>
            </li>
          {/each}
        </ol>
      {/if}
    </section>

    <div class="space-y-8">
      <section aria-labelledby="watching" class="space-y-3">
        <h2 id="watching" class="font-display text-2xl font-semibold">Watch for it</h2>
        {#await borderless then can}
          {#if can === false}
            <p class="text-sm text-quiet">
              Needs Windows 11. On this version, Windows would draw a yellow border around the game
              the whole time the helper watches it.
            </p>
          {/if}
          {#if scoreboard.watching}
            {const now = $derived(WATCH_SAYS[watch])}
            <p class="flex items-baseline gap-2.5">
              <span
                aria-hidden="true"
                class={["size-2.5 shrink-0 -translate-y-px rounded-full", now.dot]}
              ></span>
              <span>
                <span class="font-display text-lg font-medium">{now.title}</span>
                <span class="block text-sm text-quiet">
                  {scoreboard.status.state === "refused"
                    ? `${scoreboard.status.why} It tries again every minute.`
                    : now.more}
                </span>
              </span>
            </p>
          {/if}
          <div class="space-y-2 rounded-xl border border-rule bg-raised/60 px-4 py-3">
            <label class="flex cursor-pointer items-baseline gap-2.5">
              <input
                type="checkbox"
                class="size-4 shrink-0 translate-y-0.5 accent-[var(--accent)]"
                checked={scoreboard.watch.on}
                disabled={can === false}
                aria-describedby="watch-hint"
                onchange={(event) => scoreboard.setWatch({ on: event.currentTarget.checked })}
              />
              <span>
                <span class="font-display text-base">Look for the scoreboard by itself</span>
                <span id="watch-hint" class="block text-sm text-quiet">
                  While the game is open, the helper checks for the end scoreboard about once a
                  second and offers its result on the Run page. It never enters one for you. It
                  reads only the scoreboard's title, fates and scores, never the match itself.
                </span>
              </span>
            </label>
            <label class="flex cursor-pointer items-baseline gap-2.5">
              <input
                type="checkbox"
                class="size-4 shrink-0 translate-y-0.5 accent-[var(--accent)]"
                checked={scoreboard.watch.keep}
                disabled={can === false || !scoreboard.watch.on}
                aria-describedby="keep-hint"
                onchange={(event) => scoreboard.setWatch({ keep: event.currentTarget.checked })}
              />
              <span>
                <span class="font-display text-base">Keep a picture of each one</span>
                <span id="keep-hint" class="block text-sm text-quiet">
                  Off, nothing it sees is saved. On, the left of each scoreboard goes in the
                  pictures folder's "seen" folder with every player's name blacked out. The newest
                  10 stay.
                </span>
              </span>
            </label>
          </div>
        {/await}
        {#if scoreboard.paused}
          <p class="text-sm text-stain-text">{scoreboard.paused}</p>
        {/if}
      </section>

      <section aria-labelledby="learned" class="space-y-3">
        <h2 id="learned" class="font-display text-2xl font-semibold">Fates learned</h2>
        <p class="text-sm text-quiet">
          Kept on this PC as numbers, not pictures. Forget one if it's being read wrong.
        </p>
        <ul class="overflow-hidden rounded-xl border border-rule bg-raised/60">
          {#each LEARNED.filter((f) => FATES.includes(f) || learned[f] > 0) as fate (fate)}
            <li
              class="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-rule/60 px-4 py-3 first:border-t-0"
            >
              <span class="min-w-0 grow basis-40">
                <span class="block font-display text-lg font-medium">{FATE_WORD[fate]}</span>
                <span class="block text-sm text-quiet">
                  {FATE_HINT[fate].charAt(0).toUpperCase() + FATE_HINT[fate].slice(1)}.
                  {learned[fate] === 0
                    ? "Not seen yet."
                    : learned[fate] === 1
                      ? "Learned from 1 icon."
                      : `Learned from ${learned[fate]} icons.`}
                </span>
              </span>
              {#if learned[fate] > 0}
                <button type="button" class={small} disabled={busy} onclick={() => forget(fate)}>
                  Forget
                </button>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    </div>
  </div>
</div>
