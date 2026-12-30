<script lang="ts">
  import { FIRELIGHT, MOONLIGHT } from "@fogroll/scene";
  import FogScene from "@fogroll/scene/FogScene.svelte";
  import { onMount, tick, untrack } from "svelte";
  import { onOverlayReady, sendStreamView, sendView } from "./lib/bridge.ts";
  import { Helper } from "./lib/helper.svelte.ts";
  import BackgroundPanel from "./lib/BackgroundPanel.svelte";
  import HotkeysPanel from "./lib/HotkeysPanel.svelte";
  import LanguageField from "./lib/LanguageField.svelte";
  import { Motion } from "./lib/motion.svelte.ts";
  import HistoryPage from "./lib/pages/HistoryPage.svelte";
  import OverlayPage from "./lib/pages/OverlayPage.svelte";
  import PhonePage from "./lib/pages/PhonePage.svelte";
  import RunPage from "./lib/pages/RunPage.svelte";
  import ScoreboardPage from "./lib/pages/ScoreboardPage.svelte";
  import StreakPage from "./lib/pages/StreakPage.svelte";
  import SyncPage from "./lib/pages/SyncPage.svelte";
  import Rail, { type Page } from "./lib/Rail.svelte";
  import UpdateNotice from "./lib/UpdateNotice.svelte";

  const helper = new Helper();
  const motion = new Motion();
  let startError = $state<string | null>(null);
  let page = $state<Page>("run");
  let content = $state<HTMLElement>();

  onMount(() => {
    const stopMotion = motion.start();
    helper.start().catch((error: unknown) => {
      startError = error instanceof Error ? error.message : String(error);
    });
    const stop = onOverlayReady(() => void sendView(helper.card));
    return () => {
      stopMotion();
      helper.stop();
      void stop.then((unlisten) => unlisten());
    };
  });

  // Keep the overlay window and the OBS sources in step: what they draw, and whether it shows.
  // The view is worked out afresh on any change, often the same as before: only a real
  // change is sent.
  let sentView = "";
  $effect(() => {
    const view = helper.card;
    const text = JSON.stringify(view);
    if (text === sentView) return;
    sentView = text;
    void sendView(view);
    sendStreamView(view).catch(() => {});
  });
  // And paired phones: the streak, the loadout, the results and stats, and how to draw the result
  // buttons.
  $effect(() => {
    void helper.view;
    void helper.pad;
    // The streak too: the hatch toggle and undo change results and stats the view doesn't show.
    void helper.streak;
    helper.phone.update();
  });
  $effect(() => {
    void helper.overlay.showing;
    helper.overlay.sync();
  });
  $effect(() => {
    void helper.scoreboard.watching;
    void helper.scoreboard.watch.keep;
    helper.scoreboard.syncWatcher();
  });

  // The live region empties, then takes the new text a moment later: a screen reader only
  // speaks a change, so this is what makes a repeated message ("Nothing to undo.") read again.
  let spoken = $state("");
  $effect(() => {
    void helper.announced;
    const text = helper.announcement;
    spoken = "";
    const timer = setTimeout(() => (spoken = text), 60);
    return () => clearTimeout(timer);
  });

  /** The last message, shown on pages without a place for it for as long as it takes to read. */
  let notice = $state("");
  $effect(() => {
    void helper.announced;
    const text = helper.announcement;
    // Only a new message shows: going to another page doesn't bring the last one back.
    const ownLine = untrack(
      () => page === "run" || (page === "history" && helper.results.fixed?.said === text),
    );
    if (!text || ownLine) {
      notice = "";
      return;
    }
    notice = text;
    const timer = setTimeout(() => (notice = ""), Math.max(5000, text.length * 60));
    return () => clearTimeout(timer);
  });

  async function go(next: Page) {
    page = next;
    content?.scrollTo({ top: 0 });
    // Move focus to the new page's heading, so keyboard and screen-reader users land on it.
    await tick();
    const heading = content?.querySelector<HTMLElement>("h1");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
</script>

<!-- No browser menu ("Save image as", "Inspect") on right-click: this is an app, not a page.
     Text fields keep theirs, for copy and paste. -->
<svelte:window
  oncontextmenu={(event) => {
    const target = event.target;
    const editable =
      target instanceof HTMLElement &&
      (target.isContentEditable || /^(INPUT|TEXTAREA)$/.test(target.tagName));
    if (!editable && !window.getSelection()?.toString()) event.preventDefault();
  }}
/>

<p class="sr-only" aria-live="polite">{spoken}</p>

<div class="grid h-full grid-cols-[auto_minmax(0,1fr)]">
  <Rail {page} {helper} {motion} onpage={go} />

  <!-- Clipped, never scrolled: only the page inside scrolls. Should anything still scroll this
       box (a focused element out of view), it goes straight back. -->
  <div
    class="relative isolate min-h-0 overflow-hidden"
    onscroll={(event) => {
      event.currentTarget.scrollTop = 0;
      event.currentTarget.scrollLeft = 0;
    }}
  >
    <!-- The night the pages sit in: woods low behind them, a campfire off to the right. It only
         moves while this window is in front, and holds still while the game runs, so it never
         takes the GPU from the game. -->
    <FogScene
      class="absolute inset-0 -z-10 size-full"
      seed={23}
      horizon={0.7}
      near="none"
      lights={[
        { x: 0.88, y: 0.8, reach: 0.3, color: FIRELIGHT, kind: "flame", strength: 0.85 },
        { x: 0.3, y: -0.12, reach: 0.8, color: MOONLIGHT, strength: 0.25 },
      ]}
      embers={motion.lite ? 0 : 40}
      exposure={0.85}
      fps={30}
      maxScale={motion.lite ? 1 : 1.5}
      still={!motion.on || motion.idle || helper.game.running}
    />

    <!-- relative: the hidden inputs inside (sr-only is position: absolute) must place themselves
         in this scrolling box. Placed against the clipped box around it, a focused one sat out
         of view, and the browser scrolled that clipped box to show it, pushing the whole page
         half out of the window. -->
    <main
      bind:this={content}
      class="relative h-full overflow-y-auto [&_h1]:outline-none"
      tabindex="-1"
    >
      <!-- Only Windows' larger text makes the page narrower than sm: it zooms the page, so the
           window holds less of it. -->
      <div class="mx-auto max-w-6xl px-4 py-5 sm:px-8 sm:py-7">
        {#if startError}
          <div
            class="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border-l-4 border-stain bg-raised px-4 py-3"
            role="alert"
          >
            <p class="min-w-0 grow basis-64">
              The helper couldn't start: {startError}
              {#if !helper.loaded}
                Your saved streak is untouched: nothing is saved until it can be read.
              {/if}
            </p>
            <button
              type="button"
              class="rounded-md border border-rule px-3 py-1.5 text-sm text-ink hover:border-quiet"
              onclick={() => location.reload()}
            >
              Try again
            </button>
          </div>
        {/if}
        {#if helper.game.fullscreenMode === 0}
          <p class="mb-5 rounded-md border-l-4 border-accent bg-raised px-4 py-3">
            Dead by Daylight is set to exclusive fullscreen, where no overlay can show. In the
            game's graphics settings, switch the display mode to borderless (windowed fullscreen).
          </p>
        {/if}
        <UpdateNotice gameRunning={helper.game.running} />
        {#if helper.sync.conflicts.length > 0 && page !== "sync"}
          <div
            class="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border-l-4 border-accent bg-raised px-4 py-3"
          >
            <p class="min-w-0 grow basis-64">
              Your streak changed here and on another device. Choose which to keep before it syncs
              again.
            </p>
            <button
              type="button"
              class="rounded-md border border-rule px-3 py-1 font-display text-base hover:border-quiet hover:bg-lifted"
              onclick={() => go("sync")}
            >
              Choose
            </button>
          </div>
        {/if}
        {#if helper.dataError}
          <div class="mb-5 rounded-md border-l-4 border-stain bg-raised px-4 py-3">
            <p>{helper.dataError}</p>
            <button
              type="button"
              class="mt-2 rounded-md border border-rule px-3 py-1 font-display text-base hover:border-quiet hover:bg-lifted"
              onclick={() => helper.reloadData()}
            >
              Try again
            </button>
          </div>
        {/if}

        {#if startError && !helper.loaded}
          <!-- The pages would show an empty streak and take results that can't be saved. -->
        {:else if page === "run"}
          <RunPage {helper} ongo={(next) => void go(next)} />
        {:else if page === "streak"}
          <StreakPage {helper} />
        {:else if page === "scoreboard"}
          <ScoreboardPage {helper} />
        {:else if page === "overlay"}
          <OverlayPage {helper} />
        {:else if page === "phone"}
          <PhonePage {helper} />
        {:else if page === "sync"}
          <SyncPage {helper} />
        {:else if page === "hotkeys"}
          <HotkeysPanel {helper} />
          <BackgroundPanel />
        {:else}
          <HistoryPage {helper} />
        {/if}

        <footer class="mt-12 border-t border-rule/70 pt-4 text-xs leading-relaxed text-quiet">
          <!-- A line's height until the start has asked, so nothing under it moves. -->
          <p class="min-h-[1lh]">
            {#if helper.version}Fogroll Helper {helper.version}.{/if}
            {#if helper.data}
              Game data for Dead by Daylight {helper.data.meta.gameVersion}{helper.data.source ===
              "cache"
                ? ", from the saved copy (the site couldn't be reached)"
                : ""}.
            {/if}
          </p>
          {#if helper.data}<LanguageField {helper} />{/if}
          <p class="mt-2">
            Fogroll is an unofficial, fan-made project, not affiliated with or endorsed by Behaviour
            Interactive. Dead by Daylight and all related names and art are trademarks or copyrights
            of Behaviour Interactive Inc. The helper never changes the game, injects into it or
            reads its memory.
          </p>
        </footer>
      </div>
    </main>

    <!-- What the helper just said, on pages with no line of their own for it (the Run page shows
         it under the result buttons, History under its list). Screen readers already hear it from
         the live region above, so this copy is hidden from them. -->
    {#if notice}
      <p
        class="notice pointer-events-none absolute inset-x-0 bottom-5 mx-auto w-fit max-w-[min(36rem,calc(100%-2.5rem))] rounded-lg border border-rule bg-raised px-4 py-2.5 text-ink shadow-[0_12px_32px_-12px_rgb(0_0_0/0.7)]"
        aria-hidden="true"
      >
        {notice}
      </p>
    {/if}
  </div>
</div>

<style>
  .notice {
    transition:
      opacity 200ms var(--ease-out),
      translate 200ms var(--ease-out);
    @starting-style {
      opacity: 0;
      translate: 0 6px;
    }
  }
</style>
