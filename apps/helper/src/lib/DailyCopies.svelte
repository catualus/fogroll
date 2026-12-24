<script lang="ts">
  import { parseState, readsState, summarize, type StreakState } from "@fogroll/streak";
  import { streakCopies } from "./bridge.ts";
  import type { Helper } from "./helper.svelte.ts";
  import { dayName } from "./recover.ts";

  let { helper }: { helper: Helper } = $props();

  interface Copy {
    day: string;
    streak: StreakState;
    current: number;
    best: number;
  }

  /** The copies on disk, once the list has been opened. */
  let copies = $state.raw<Copy[] | null>(null);
  let error = $state("");
  /** The day last gone back to, while that can still be undone. */
  let restored = $state<string | null>(null);
  const undoable = $derived(helper.results.fixedFrom ? restored : null);

  async function load() {
    try {
      copies = (await streakCopies())
        .filter((copy) => readsState(copy.text))
        .map(({ day, text }) => {
          const streak = parseState(text);
          const { current, best } = summarize(streak);
          return { day, streak, current, best };
        });
      error = "";
    } catch (why) {
      error = `The copies couldn't be read. ${String(why)}`;
    }
  }

  function goBack(copy: Copy) {
    helper.results.restore(copy.streak, copy.day);
    restored = copy.day;
  }

  const small =
    "rounded-md border border-rule px-2.5 py-1 font-display text-base text-ink transition-[background-color,border-color,transform] duration-150 ease-out hover:border-quiet hover:bg-lifted active:scale-[0.97]";
</script>

<section aria-labelledby="copies-title" class="space-y-3">
  <h2 id="copies-title" class="font-display text-2xl font-semibold">Daily copies</h2>
  <p class="text-quiet">
    Each day you play, the streak is copied first, as it was before that day’s first match. The
    newest 14 are kept on this PC.
  </p>
  {#if copies === null}
    <button type="button" class={small} onclick={() => void load()}>Show the copies</button>
  {:else if copies.length === 0}
    <p class="rounded-xl border border-dashed border-rule px-5 py-6 text-center text-quiet">
      No copies yet. The first is made the next time your streak changes.
    </p>
  {:else}
    <ul class="overflow-hidden rounded-xl border border-rule bg-raised/60">
      {#each copies as copy (copy.day)}
        <li
          class="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-rule/60 py-2 pr-2 pl-4 first:border-t-0"
        >
          <span class="min-w-0 grow basis-32">
            <span class="block font-display text-lg font-medium">
              Start of {dayName(copy.day)}
            </span>
            <span class="block text-sm text-quiet">Streak {copy.current}, best {copy.best}</span>
          </span>
          {#if undoable === copy.day}
            <button type="button" class={small} onclick={() => helper.results.undoFix()}>
              Undo<span class="sr-only"> going back to {dayName(copy.day)}</span>
            </button>
          {:else}
            <button type="button" class={small} onclick={() => goBack(copy)}>
              Go back<span class="sr-only"> to {dayName(copy.day)}</span>
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if error}<p class="text-sm text-stain-text" role="alert">{error}</p>{/if}
</section>
