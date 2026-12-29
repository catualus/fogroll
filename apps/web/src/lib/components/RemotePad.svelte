<script lang="ts">
  import type { Ask, RemoteAction, RemotePad, Result } from "@fogroll/remote";

  interface Props {
    /** Which buttons the win rules call for. */
    pad: RemotePad;
    /** Whether the helper can be asked anything now. */
    ready: boolean;
    /** What was pressed and hasn't been answered yet; `slow` once that takes a while. */
    pending: RemoteAction | null;
    slow: boolean;
    /** What's to say of the last press here, if anything; `bad` when nothing came of it. */
    news: { text: string; bad: boolean } | null;
    act: (action: RemoteAction) => void;
  }

  let { pad, ready, pending, slow, news, act }: Props = $props();

  const QUESTION: Record<Ask, string> = {
    call: "How did the match go?",
    kills: "How many did you kill?",
    escapes: "How many escaped, you included?",
    escape: "Did you escape?",
    either: "Did you escape?",
  };
  /** A result button's look, by what the rules would make of it, as in the helper. */
  const LOOK: Record<Result, string> = {
    win: "bg-accent text-on-accent",
    loss: "border border-stain/70 bg-stain/15 text-ink",
    draw: "border border-rule bg-lifted text-ink",
    void: "border border-rule text-ink",
  };
  const PLAIN = "border border-rule bg-lifted/60 text-ink";
  /**
   * For what's pressed after every match; large already, so it grows only as far as it fits (where
   * the browser knows its container's width: Safari from 16 on).
   */
  const BIG =
    "min-h-17 text-[length:1.875rem] supports-[width:1cqw]:text-[length:min(1.875rem,10cqw)]";
  /** Four survivors, three hooks each. */
  const MOST_HOOKS = 12;

  /** What came of the last press, or else how the stream's chat votes. */
  const says = $derived(news?.text || pad.vote?.said || "");
  /**
   * What's said is as large as two lines of it can be: a letter is about 0.37 of its height wide,
   * and the 8 more are for the words that don't fill the first line. Only the longest, why nothing
   * can be rolled, need a third line at the smallest size.
   */
  const size = $derived(`clamp(0.8125rem, 5.4 * (100cqw - 0.5rem) / ${says.length + 8}, 1.125rem)`);

  /** The rarer ones, under the results. */
  const others = $derived(
    (
      [
        [pad.hatch, "hatch", "Hatch on last", ""],
        [pad.gates, "gates", "Gates opened on last", ""],
        [true, "void", "Void this match", ": it counts as neither a win nor a loss"],
        [true, "undo", "Undo", " the last result"],
        [pad.vote, "vote", pad.vote?.on ? "End the vote" : "Let chat vote", ""],
      ] as const
    ).filter(([shown]) => shown),
  );
  /** The vote takes no row of its own, which a small phone has no room for. */
  const columns = $derived(
    others.length === 4 && pad.vote
      ? "grid-cols-4 @min-[18rem]:*:px-1.5"
      : others.length % 2
        ? "grid-cols-3 [&>:nth-child(5)]:col-span-2"
        : "grid-cols-2",
  );
</script>

{#snippet key(action: RemoteAction, look: string, words: string, more = "", off = false)}
  <!-- Not `disabled` while waiting: that would drop the keyboard's place on every press. -->
  <button
    type="button"
    class={[
      "rounded-lg font-display transition-[transform,opacity] duration-200 ease-out active:scale-[0.97] active:duration-75 disabled:opacity-45",
      look,
      // While it takes long nothing more is taken, from the button pressed either.
      pending && (slow ? "opacity-45" : pending !== action && "opacity-75"),
    ]}
    disabled={!ready || off}
    onclick={() => act(action)}
  >
    {words}{#if more}<span class="sr-only">{more}</span>{/if}
  </button>
{/snippet}

<!--
  What a match came to. It stands at the foot of the screen, under the thumb, and always keeps
  room for two lines above the buttons: they never move under a finger when an answer comes.
  A phone set to large text leaves it little room of its own, hence the container's measures.
-->
<section
  data-pad
  aria-labelledby="after"
  class="@container rounded-xl border border-rule bg-raised/85 px-3 pt-1.5 pb-3 select-none"
>
  <h2 id="after" class="sr-only">After the match</h2>
  <div
    class="grid min-h-12 items-center px-1 pb-1 font-display text-lg leading-[1.2] [&>*]:[grid-area:1/1]"
  >
    <p role="status" class={[news?.bad && "text-stain-text"]} style:font-size={size}>{says}</p>
    {#if !says}
      <p class="text-quiet">{QUESTION[pad.ask]}</p>
    {/if}
  </div>

  {#if pad.hooks}
    {const { count, need } = $derived(pad.hooks)}
    <!-- Counted while the match goes on, without a look at the phone: + is the big one. -->
    <div
      class="mb-2 grid grid-cols-[4rem_auto_minmax(0,1fr)] items-center @max-[15rem]:grid-cols-[4rem_minmax(0,1fr)] @max-[15rem]:gap-x-2"
      role="group"
      aria-label="Hooks this match"
    >
      {@render key("hook-minus", `min-h-12 text-3xl ${PLAIN}`, "−", " Take a hook off", count <= 0)}
      <p
        class="px-3.5 font-display text-lg text-quiet @max-[15rem]:col-span-2 @max-[15rem]:row-start-1 @max-[15rem]:px-1"
      >
        <span
          class={[
            "inline-block min-w-8 text-right text-3xl font-bold tabular-nums",
            count >= need ? "text-win" : "text-ink",
          ]}
        >
          {count}
        </span>
        of {need} hooks
      </p>
      {@render key("hook", `min-h-12 text-3xl ${PLAIN}`, "+", " Count a hook", count >= MOST_HOOKS)}
    </div>
  {/if}

  {#if pad.ask === "kills" || pad.ask === "escapes"}
    {const killer = $derived(pad.ask === "kills")}
    <div
      class="grid grid-cols-5 gap-2"
      role="group"
      aria-label={killer ? "Kills" : "Survivors who escaped"}
    >
      {#each pad.counts as result, n (n)}
        {@render key(
          `count-${n}` as RemoteAction,
          `${BIG} font-semibold ${LOOK[result]}`,
          killer ? `${n}K` : `${n}`,
          killer ? "" : " escaped",
        )}
      {/each}
    </div>
  {:else}
    {const call = $derived(pad.ask === "call")}
    <div class="grid grid-cols-2 gap-2">
      {@render key("win", `${BIG} font-bold ${LOOK.win}`, call ? "Win" : "I escaped")}
      {@render key("loss", `${BIG} font-bold ${LOOK.loss}`, call ? "Loss" : "I died")}
    </div>
    {#if pad.ask === "either"}
      <p id="team" class="mt-2 px-1 font-display text-base text-quiet">
        Or, if you died, how many escaped:
      </p>
      <div class="mt-1 grid grid-cols-5 gap-2" role="group" aria-labelledby="team">
        {#each pad.counts as _, n (n)}
          {@render key(
            `count-${n}` as RemoteAction,
            `min-h-11 text-xl font-medium ${PLAIN}`,
            `${n}`,
          )}
        {/each}
      </div>
    {/if}
  {/if}

  <div class={["mt-2 grid gap-2", columns]}>
    {#each others as [, action, words, more] (action)}
      {@render key(action, `min-h-11 text-base leading-tight font-medium ${PLAIN}`, words, more)}
    {/each}
  </div>
</section>
