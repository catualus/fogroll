<script lang="ts">
  import type { RoleChoice } from "@fogroll/engine";
  import type { Mode } from "@fogroll/streak";
  import { onMount } from "svelte";
  import { onOverlayReady, sendView, type Corner, type HotkeyAction } from "./lib/bridge.ts";
  import { iconUrl } from "./lib/data.ts";
  import { Helper } from "./lib/helper.svelte.ts";

  const helper = new Helper();
  let startError = $state<string | null>(null);

  onMount(() => {
    helper.start().catch((error: unknown) => {
      startError = error instanceof Error ? error.message : String(error);
    });
    const stop = onOverlayReady(() => void sendView(helper.view));
    return () => void stop.then((unlisten) => unlisten());
  });

  // Keep the overlay window in step: what it draws, and whether it shows.
  $effect(() => {
    void sendView(helper.view);
  });
  $effect(() => {
    void helper.overlayShowing;
    helper.syncOverlayWindow();
  });

  const STORE_NAMES = { steam: "Steam", epic: "Epic Games", microsoft: "Microsoft Store" };
  const ACTION_LABELS: Record<HotkeyAction, string> = {
    win: "Record a win",
    loss: "Record a loss",
    undo: "Undo the last result",
    reroll: "Roll a new loadout",
    overlay: "Show or hide the overlay",
  };
  const MODES: { value: Mode; label: string; hint: string }[] = [
    {
      value: "classic",
      label: "Classic",
      hint: "Keep one character and build; roll a new one when you choose.",
    },
    {
      value: "randomizer",
      label: "Randomizer",
      hint: "Every result rolls a new character and build for the next match.",
    },
  ];
  const ROLES: { value: RoleChoice; label: string }[] = [
    { value: "any", label: "Either side" },
    { value: "survivor", label: "Survivor" },
    { value: "killer", label: "Killer" },
  ];
  const CORNERS: { value: Corner; label: string }[] = [
    { value: "top-left", label: "Top left" },
    { value: "top-right", label: "Top right" },
    { value: "bottom-left", label: "Bottom left" },
    { value: "bottom-right", label: "Bottom right" },
  ];
  const SIZES = [
    { value: 0.85, label: "Small" },
    { value: 1, label: "Medium" },
    { value: 1.2, label: "Large" },
  ];

  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

  const pressable =
    "transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] disabled:opacity-50";
  const quietButton = `rounded-md border border-rule px-3 py-1.5 font-display text-lg text-ink hover:border-quiet hover:bg-lifted ${pressable}`;
  const choice =
    "cursor-pointer rounded-md px-3 py-1 font-display text-lg has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent";
</script>

<p class="sr-only" aria-live="polite">{helper.announcement}</p>

<div class="mx-auto max-w-5xl px-6 py-5">
  <header class="flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-4">
    <h1 class="font-display text-3xl font-semibold">Fogroll Helper</h1>
    <p class="flex items-center gap-2 text-sm" role="status">
      <span
        class={[
          "size-2.5 rounded-full",
          helper.game.running ? "bg-win" : "border border-quiet bg-transparent",
        ]}
        aria-hidden="true"
      ></span>
      {#if helper.game.running}
        Dead by Daylight is running{helper.game.store ? ` (${STORE_NAMES[helper.game.store]})` : ""}
      {:else}
        <span class="text-quiet">Dead by Daylight isn't running</span>
      {/if}
    </p>
  </header>

  {#if startError}
    <p class="mt-4 rounded-md border-l-4 border-stain bg-raised px-4 py-3">
      The helper couldn't start: {startError}
    </p>
  {/if}
  {#if helper.game.fullscreenMode === 0}
    <p class="mt-4 rounded-md border-l-4 border-accent bg-raised px-4 py-3">
      Dead by Daylight is set to exclusive fullscreen, where no overlay can show. In the game's
      graphics settings, switch the display mode to borderless (windowed fullscreen).
    </p>
  {/if}
  {#if helper.dataError}
    <div class="mt-4 rounded-md border-l-4 border-stain bg-raised px-4 py-3">
      <p>{helper.dataError}</p>
      <button type="button" class={[quietButton, "mt-2"]} onclick={() => helper.reloadData()}>
        Try again
      </button>
    </div>
  {/if}

  <div class="mt-6 grid gap-8 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
    <div class="space-y-8">
      <section aria-labelledby="streak-title">
        <h2 id="streak-title" class="sr-only">Streak</h2>
        <div class="flex items-end gap-8">
          <div>
            <p class="font-display text-lg text-quiet">Current streak</p>
            <p class="font-display text-8xl leading-[0.85] font-bold tabular-nums">
              {helper.summary.current}
            </p>
          </div>
          <dl class="grid grid-cols-[auto_auto] gap-x-3 pb-1 font-display text-lg">
            <dt class="text-quiet">Best</dt>
            <dd class="tabular-nums">{helper.summary.best}</dd>
            <dt class="text-quiet">Wins</dt>
            <dd class="tabular-nums">{helper.summary.wins}</dd>
            <dt class="text-quiet">Losses</dt>
            <dd class="tabular-nums">{helper.summary.losses}</dd>
          </dl>
        </div>
        <div class="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            class={`min-w-28 rounded-md bg-accent px-5 py-2 font-display text-xl font-semibold text-on-accent hover:bg-accent-hover ${pressable}`}
            onclick={() => helper.record("win")}
          >
            Win
          </button>
          <button
            type="button"
            class={`min-w-28 rounded-md border border-stain/70 bg-stain/15 px-5 py-2 font-display text-xl font-semibold text-ink hover:bg-stain/30 ${pressable}`}
            onclick={() => helper.record("loss")}
          >
            Loss
          </button>
          <button type="button" class={quietButton} onclick={() => helper.undo()}>Undo</button>
          <button
            type="button"
            class={quietButton}
            disabled={helper.summary.current === 0}
            onclick={() => helper.endStreak()}
          >
            End streak
          </button>
        </div>
      </section>

      <fieldset>
        <legend class="font-display text-xl font-semibold">Mode</legend>
        <div class="mt-2 grid gap-2 sm:grid-cols-2">
          {#each MODES as mode (mode.value)}
            {@const selected = helper.streak.mode === mode.value}
            <label
              class={[
                "cursor-pointer rounded-md border-2 px-4 py-2.5 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                selected ? "border-accent bg-raised" : "border-rule hover:border-quiet",
              ]}
            >
              <input
                type="radio"
                name="mode"
                class="sr-only"
                checked={selected}
                aria-describedby="mode-{mode.value}-hint"
                onchange={() => helper.setMode(mode.value)}
              />
              <span class="block font-display text-lg font-semibold">{mode.label}</span>
              <span id="mode-{mode.value}-hint" class="block text-sm text-quiet">{mode.hint}</span>
            </label>
          {/each}
        </div>
        <p class="mt-2 text-sm text-quiet">
          Changing mode ends the current streak; your best stays.
        </p>
      </fieldset>

      <section aria-labelledby="loadout-title">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 id="loadout-title" class="font-display text-xl font-semibold">Loadout</h2>
          <div class="flex flex-wrap items-center gap-2">
            <fieldset class="flex gap-1 rounded-md border border-rule p-1">
              <legend class="sr-only">Play as</legend>
              {#each ROLES as role (role.value)}
                {@const selected = helper.streak.role === role.value}
                <label
                  class={[
                    choice,
                    selected ? "bg-ink text-paper" : "text-quiet hover:bg-lifted hover:text-ink",
                  ]}
                >
                  <input
                    type="radio"
                    name="role"
                    class="sr-only"
                    checked={selected}
                    onchange={() => helper.setRole(role.value)}
                  />
                  {role.label}
                </label>
              {/each}
            </fieldset>
            <button
              type="button"
              class={quietButton}
              disabled={!helper.data}
              onclick={() => helper.reroll()}
            >
              New loadout
            </button>
          </div>
        </div>
        {#if helper.problem}
          <p class="mt-3 rounded-md border-l-4 border-accent bg-raised px-4 py-3">
            {helper.problem}
          </p>
        {/if}
        {#if helper.shown}
          {@const shown = helper.shown}
          {@const icons = helper.data?.icons}
          <div class="mt-3 rounded-lg border border-rule bg-raised p-4">
            <div class="flex items-center gap-4">
              {#if iconUrl(icons?.characters[shown.character.id])}
                <img
                  src={iconUrl(icons?.characters[shown.character.id])}
                  alt=""
                  class={[
                    "size-20 rounded-md border bg-paper object-cover",
                    shown.character.role === "killer" ? "border-stain/60" : "border-accent/60",
                  ]}
                />
              {/if}
              <div class="min-w-0">
                <p
                  class={[
                    "font-display text-base",
                    shown.character.role === "killer" ? "text-stain" : "text-accent",
                  ]}
                >
                  {shown.character.role === "killer" ? "Killer" : "Survivor"}
                </p>
                <p class="font-display text-3xl leading-tight font-bold" translate="no">
                  {shown.character.name}
                </p>
              </div>
            </div>
            <ul class="mt-4 grid grid-cols-2 gap-x-4 gap-y-2">
              {#each shown.perks as perk (perk.id)}
                <li class="flex min-w-0 items-center gap-2">
                  <span
                    class="relative grid size-11 shrink-0 place-items-center"
                    aria-hidden="true"
                  >
                    <span class="perk-tile size-[1.85rem] rotate-45"></span>
                    {#if iconUrl(icons?.perks[perk.id])}
                      <img src={iconUrl(icons?.perks[perk.id])} alt="" class="relative size-11" />
                    {/if}
                  </span>
                  <span class="truncate font-display text-lg" translate="no">{perk.name}</span>
                </li>
              {/each}
            </ul>
            {#if shown.extras.length > 0}
              <ul class="mt-4 space-y-1 border-t border-rule pt-3 text-sm">
                {#each shown.extras as extra, i (i)}
                  <li class="flex items-center gap-2">
                    {#if extra.icon}
                      <img src={extra.icon} alt="" class="size-7" />
                    {:else}
                      <span class="size-7 rounded border border-dashed border-rule"></span>
                    {/if}
                    <span class="text-quiet">{extra.label}:</span>
                    <span translate="no">{extra.name}</span>
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        {:else if !helper.dataError}
          <p class="mt-3 text-quiet italic">Loading the game data…</p>
        {/if}
      </section>
    </div>

    <div class="space-y-8">
      <section aria-labelledby="overlay-title">
        <h2 id="overlay-title" class="font-display text-xl font-semibold">In-game overlay</h2>
        <p class="mt-1 text-sm text-quiet">
          A small card over the game showing your streak and loadout. It never takes clicks or focus
          from the game, and needs the game in borderless or windowed mode.
        </p>
        <div class="mt-3 space-y-1">
          <label class="flex cursor-pointer items-center gap-2.5 py-1">
            <input
              type="checkbox"
              class="size-4 accent-[var(--accent)]"
              checked={helper.overlay.enabled}
              onchange={(e) => helper.updateOverlay({ enabled: e.currentTarget.checked })}
            />
            Show the overlay
          </label>
          <label class="flex cursor-pointer items-center gap-2.5 py-1">
            <input
              type="checkbox"
              class="size-4 accent-[var(--accent)]"
              checked={helper.overlay.autoHide}
              disabled={!helper.overlay.enabled}
              onchange={(e) => helper.updateOverlay({ autoHide: e.currentTarget.checked })}
            />
            Only while Dead by Daylight is running
          </label>
        </div>
        <fieldset class="mt-3">
          <legend class="font-display text-lg">Corner</legend>
          <div class="mt-1 grid grid-cols-2 gap-1.5">
            {#each CORNERS as corner (corner.value)}
              {@const selected = helper.overlay.corner === corner.value}
              <label
                class={[
                  choice,
                  "border text-center",
                  selected
                    ? "border-accent bg-raised text-ink"
                    : "border-rule text-quiet hover:text-ink",
                ]}
              >
                <input
                  type="radio"
                  name="corner"
                  class="sr-only"
                  checked={selected}
                  onchange={() => helper.updateOverlay({ corner: corner.value })}
                />
                {corner.label}
              </label>
            {/each}
          </div>
        </fieldset>
        <fieldset class="mt-3">
          <legend class="font-display text-lg">Size</legend>
          <div class="mt-1 flex gap-1.5">
            {#each SIZES as size (size.value)}
              {@const selected = helper.overlay.scale === size.value}
              <label
                class={[
                  choice,
                  "flex-1 border text-center",
                  selected
                    ? "border-accent bg-raised text-ink"
                    : "border-rule text-quiet hover:text-ink",
                ]}
              >
                <input
                  type="radio"
                  name="size"
                  class="sr-only"
                  checked={selected}
                  onchange={() => helper.updateOverlay({ scale: size.value })}
                />
                {size.label}
              </label>
            {/each}
          </div>
        </fieldset>
        <label class="mt-3 block">
          <span class="font-display text-lg">Opacity</span>
          <span class="ml-2 text-sm text-quiet tabular-nums">
            {Math.round(helper.overlay.opacity * 100)}%
          </span>
          <input
            type="range"
            min="0.4"
            max="1"
            step="0.05"
            class="mt-1 block w-full accent-[var(--accent)]"
            value={helper.overlay.opacity}
            oninput={(e) => helper.updateOverlay({ opacity: Number(e.currentTarget.value) })}
          />
        </label>
        <p class="mt-2 text-sm text-quiet">
          {helper.overlayShowing
            ? "The overlay is showing now."
            : helper.overlay.enabled
              ? "The overlay appears when Dead by Daylight starts."
              : "The overlay is off."}
        </p>
      </section>

      <section aria-labelledby="hotkeys-title">
        <h2 id="hotkeys-title" class="font-display text-xl font-semibold">Hotkeys</h2>
        <p class="mt-1 text-sm text-quiet">They work while the game has focus.</p>
        <table class="mt-2 w-full text-sm">
          <tbody>
            {#each helper.hotkeys as hotkey (hotkey.action)}
              <tr class="border-t border-rule">
                <td class="py-1.5 pr-3">{ACTION_LABELS[hotkey.action]}</td>
                <td class="py-1.5 text-right whitespace-nowrap">
                  {#if hotkey.registered}
                    <kbd class="rounded border border-rule bg-raised px-1.5 py-0.5 font-display">
                      {hotkey.keys}
                    </kbd>
                  {:else}
                    <span class="text-stain">{hotkey.keys} is taken by another program</span>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="recent-title">
        <h2 id="recent-title" class="font-display text-xl font-semibold">Recent results</h2>
        {#if helper.recent.length === 0}
          <p class="mt-2 text-sm text-quiet italic">
            Nothing yet. Press Win or Loss after a match, or use the hotkeys in game.
          </p>
        {:else}
          <ol class="mt-2 text-sm">
            {#each helper.recent as match (match.at)}
              <li class="flex items-center gap-3 border-t border-rule py-1.5">
                <span
                  class={[
                    "w-10 font-display text-base font-semibold",
                    match.outcome === "win" ? "text-win" : "text-stain",
                  ]}
                >
                  {match.outcome === "win" ? "Win" : "Loss"}
                </span>
                <span class="min-w-0 flex-1 truncate" translate="no">
                  {helper.characterName(match.loadout)}
                </span>
                <span class="text-quiet tabular-nums">{time.format(match.at)}</span>
              </li>
            {/each}
          </ol>
        {/if}
      </section>
    </div>
  </div>

  <footer class="mt-10 border-t border-rule pt-4 text-xs leading-relaxed text-quiet">
    {#if helper.data}
      <p>
        Game data for Dead by Daylight {helper.data.meta.gameVersion}{helper.data.source === "cache"
          ? ", from the saved copy (the site couldn't be reached)"
          : ""}.
      </p>
    {/if}
    <p class="mt-1">
      Fogroll is an unofficial, fan-made project, not affiliated with or endorsed by Behaviour
      Interactive. Dead by Daylight and all related names and art are trademarks or copyrights of
      Behaviour Interactive Inc. The helper never reads, injects into or changes the game.
    </p>
  </footer>
</div>
