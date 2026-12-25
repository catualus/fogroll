<script lang="ts">
  import type { RemoteMatch, RemoteView, Result } from "@fogroll/remote";
  import { widestWord } from "@fogroll/theme/names.ts";

  interface Props {
    /** The last few results, newest first, for a quick look. */
    recent: RemoteView["recent"];
    /** The latest ones in full, newest first. */
    history: RemoteMatch[];
    /** The language of the characters' names. */
    lang: string | undefined;
  }

  let { recent, history, lang }: Props = $props();

  const LETTER: Record<Result, string> = { win: "W", loss: "L", draw: "D", void: "V" };
  const WORD: Record<Result, string> = { win: "Win", loss: "Loss", draw: "Draw", void: "Void" };
  const CHIP: Record<Result, string> = {
    win: "bg-win/25 text-win",
    loss: "bg-stain/25 text-stain-text",
    draw: "bg-lifted text-quiet",
    void: "border border-rule text-quiet",
  };
  const STRIPE: Record<Result, string> = {
    win: "bg-win",
    loss: "bg-stain",
    draw: "bg-quiet",
    void: "bg-rule",
  };
  const WORD_LOOK: Record<Result, string> = {
    win: "text-win",
    loss: "text-stain-text",
    draw: "text-ink",
    void: "text-quiet",
  };

  const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  const dayAndClock = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
  /** A time today, or the day and time before that. */
  const when = (at: number) =>
    (new Date(at).toDateString() === new Date().toDateString() ? clock : dayAndClock).format(at);
</script>

<!-- Its first line shows under the pad, so it's plain there's more below. -->
<section aria-labelledby="recent" class="@container">
  <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
    <h2 id="recent" class="font-display text-2xl leading-tight font-semibold">Recent results</h2>
    <!-- The list below says the same in words. -->
    <span class="flex gap-1" aria-hidden="true">
      {#each recent as result, i (i)}
        <span
          class={[
            "grid size-5 place-items-center rounded-sm font-display text-xs font-bold",
            CHIP[result],
          ]}
        >
          {LETTER[result]}
        </span>
      {/each}
    </span>
  </div>
  <ol class="mt-3 overflow-hidden rounded-xl border border-rule bg-raised/60">
    {#each history as match (match.at)}
      <li
        class="relative flex flex-wrap items-center gap-x-3 border-t border-rule/60 py-2 pr-3 pl-4 first:border-t-0"
      >
        <span class={["absolute inset-y-0 left-0 w-1", STRIPE[match.result]]}></span>
        <span
          class="grid size-9 shrink-0 place-items-end overflow-hidden rounded-full border border-rule bg-sunk @max-[16rem]:hidden"
          aria-hidden="true"
        >
          {#if match.portrait}<img
              src={match.portrait}
              alt=""
              width="36"
              height="36"
              loading="lazy"
              class="size-full object-cover object-top"
            />{/if}
        </span>
        <span class={["w-11 shrink-0 font-display text-lg font-bold", WORD_LOOK[match.result]]}>
          {WORD[match.result]}
        </span>
        <span class="@container min-w-16 flex-1 wrap-break-word">
          <span
            class="block font-display fit-lg leading-tight font-medium"
            style:--widest={widestWord(match.character)}
            lang={match.character ? lang : undefined}
          >
            {match.character || "No loadout"}
          </span>
          {#if match.detail}
            <span class="block text-sm leading-tight text-quiet">{match.detail}</span>
          {/if}
        </span>
        <time
          class="font-display text-sm text-quiet tabular-nums"
          datetime={new Date(match.at).toISOString()}
        >
          {when(match.at)}
        </time>
      </li>
    {/each}
  </ol>
</section>
