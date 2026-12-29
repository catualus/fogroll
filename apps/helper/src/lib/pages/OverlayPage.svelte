<script lang="ts">
  import OverlayCard from "@fogroll/overlay/OverlayCard.svelte";
  import type { Corner } from "../bridge.ts";
  import type { Helper } from "../helper.svelte.ts";
  import StreamPanel from "../StreamPanel.svelte";
  import TwitchPanel from "../TwitchPanel.svelte";

  let { helper }: { helper: Helper } = $props();

  const overlay = $derived(helper.overlay);

  const CORNERS: { value: Corner; label: string; place: string }[] = [
    { value: "top-left", label: "Top left", place: "top-0 left-0 items-start justify-start" },
    { value: "top-right", label: "Top right", place: "top-0 right-0 items-start justify-end" },
    {
      value: "bottom-left",
      label: "Bottom left",
      place: "bottom-0 left-0 items-end justify-start",
    },
    {
      value: "bottom-right",
      label: "Bottom right",
      place: "bottom-0 right-0 items-end justify-end",
    },
  ];
  const SIZES = [
    { value: 0.85, label: "Small" },
    { value: 1, label: "Medium" },
    { value: 1.2, label: "Large" },
    { value: 1.5, label: "Extra large" },
  ];
  /** The size shown as chosen: the nearest, for a saved value between them. */
  const chosenSize = $derived(
    SIZES.reduce((best, size) =>
      Math.abs(size.value - overlay.settings.scale) < Math.abs(best.value - overlay.settings.scale)
        ? size
        : best,
    ).value,
  );

  /** The preview is a screen, drawn at whatever width fits here. */
  let width = $state(0);
  /** The widest the card gets at this size, in the points it's laid out in. */
  const full = $derived(360 * overlay.settings.scale);
  /** The same in the preview: its share of the real screen, or of one 1600 points wide. */
  const card = $derived(width * (overlay.share ?? full / 1600));

  const status = $derived.by(() => {
    const { game } = helper;
    const { enabled, autoHide } = overlay.settings;
    if (overlay.peeking) return "Showing on screen for a few seconds.";
    if (!enabled) return "Turned off.";
    if (game.running && game.fullscreenMode === 0) {
      return "The game is in exclusive fullscreen, so the card can't show over it.";
    }
    if (overlay.showing) return autoHide ? "Showing now, over the game." : "Showing now.";
    return game.running
      ? "Hidden while another window is in front of the game."
      : "Appears over Dead by Daylight once it starts.";
  });
</script>

{#snippet toggle(label: string, checked: boolean, disabled: boolean, change: (on: boolean) => void)}
  <label
    class={[
      "flex cursor-pointer items-center justify-between gap-4 border-b border-rule/70 py-3",
      disabled && "cursor-default opacity-50",
    ]}
  >
    <span class="font-display text-lg font-medium">{label}</span>
    <input
      type="checkbox"
      role="switch"
      class="peer sr-only"
      {checked}
      {disabled}
      onchange={(e) => change(e.currentTarget.checked)}
    />
    <span
      class="relative h-6 w-11 shrink-0 rounded-full border border-rule bg-sunk transition-colors duration-150 peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent after:absolute after:top-0.5 after:left-0.5 after:size-[1.125rem] after:rounded-full after:bg-quiet after:transition-transform after:duration-150 after:ease-out peer-checked:after:translate-x-5 peer-checked:after:bg-on-accent"
      aria-hidden="true"
    ></span>
  </label>
{/snippet}

<div class="space-y-6">
  <header>
    <h1 class="font-display text-4xl leading-none font-bold">Overlay</h1>
    <p class="mt-1.5 max-w-prose text-quiet">
      A small card over the game with your streak and loadout. It never takes clicks or focus from
      the game, and needs the game in borderless or windowed mode.
    </p>
  </header>

  <div class="@container">
    <div class="grid grid-cols-1 gap-8 @3xl:grid-cols-[17rem_minmax(0,1fr)]">
      <div>
        {@render toggle("Show the overlay", overlay.settings.enabled, false, (on) =>
          overlay.update({ enabled: on }),
        )}
        {@render toggle(
          "Only over the game",
          overlay.settings.autoHide,
          !overlay.settings.enabled,
          (on) => overlay.update({ autoHide: on }),
        )}

        <fieldset class="mt-5">
          <legend class="font-display text-lg font-medium">Size</legend>
          <div class="mt-2 grid grid-cols-2 rounded-lg border border-rule bg-sunk/60 p-1 @3xs:flex">
            {#each SIZES as size (size.value)}
              {const selected = $derived(chosenSize === size.value)}
              <label
                class={[
                  "flex-1 cursor-pointer rounded-md py-1 text-center font-display text-base font-medium transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                  selected ? "bg-lifted text-ink" : "text-quiet hover:text-ink",
                ]}
              >
                <input
                  type="radio"
                  name="size"
                  class="sr-only"
                  checked={selected}
                  onchange={() => overlay.update({ scale: size.value })}
                />
                {size.label}
              </label>
            {/each}
          </div>
        </fieldset>

        <label class="mt-5 block">
          <span class="flex items-baseline justify-between font-display text-lg font-medium">
            Background
            <span class="text-base text-quiet tabular-nums">
              {Math.round(overlay.settings.opacity * 100)}%
            </span>
          </span>
          <input
            type="range"
            min="0.4"
            max="1"
            step="0.05"
            class="mt-2 block w-full accent-[var(--accent)]"
            value={overlay.settings.opacity}
            aria-describedby="background-note"
            oninput={(e) => overlay.update({ opacity: Number(e.currentTarget.value) })}
          />
          <span id="background-note" class="mt-1 block text-sm text-quiet">
            How solid the card is behind its text. The streak and icons stay sharp.
          </span>
        </label>

        <button
          type="button"
          class="mt-5 rounded-md border border-rule px-3 py-1.5 font-display text-base text-ink transition-[color,background-color,border-color,transform] duration-150 ease-out hover:border-quiet hover:bg-lifted active:scale-[0.97] disabled:opacity-50"
          disabled={overlay.peeking}
          onclick={() => overlay.peek()}
        >
          Show it for 10 seconds
        </button>

        <p class="mt-3 flex items-center gap-2 font-display text-base text-quiet" role="status">
          <span
            class={["size-2 rounded-full", overlay.showing ? "bg-win" : "border border-quiet"]}
            aria-hidden="true"
          ></span>
          {status}
        </p>
      </div>

      <fieldset class="min-w-0">
        <legend class="font-display text-lg font-medium">
          Corner <span class="font-normal text-quiet">(click a corner of the screen)</span>
        </legend>
        <div
          bind:clientWidth={width}
          class="relative mt-2 aspect-video overflow-hidden rounded-lg border border-rule bg-[radial-gradient(120%_90%_at_50%_110%,#2a3a3f,#111a1e_55%,#0a0e10)]"
        >
          <!-- A suggestion of a map in the fog, so the card reads as sitting over the game. -->
          <div
            class="absolute inset-x-0 bottom-0 h-2/5 bg-[linear-gradient(to_top,rgb(120_145_155/0.18),transparent)]"
            aria-hidden="true"
          ></div>
          {#each CORNERS as corner (corner.value)}
            {const selected = $derived(overlay.settings.corner === corner.value)}
            <label
              class={[
                "group absolute flex h-1/2 w-1/2 cursor-pointer p-[1.5%] has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-accent",
                corner.place,
              ]}
            >
              <input
                type="radio"
                name="corner"
                class="sr-only"
                checked={selected}
                onchange={() => overlay.update({ corner: corner.value })}
              />
              <span class="sr-only">{corner.label}</span>
              {#if selected}
                <span style:zoom={card / full} aria-hidden="true">
                  <OverlayCard view={helper.card} animate={false} />
                </span>
              {:else}
                <span
                  class="grid place-items-center rounded-md border border-dashed border-quiet/40 font-display text-sm text-quiet/80 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-has-focus-visible:opacity-100"
                  style:width="{card | 0}px"
                  style:height="{((card * 176) / 360) | 0}px"
                  aria-hidden="true"
                >
                  {card > 64 ? "Put it here" : ""}
                </span>
              {/if}
            </label>
          {/each}
        </div>
        <p class="mt-2 text-sm text-quiet">
          The overlay goes on whichever screen the game is on, and follows it.
        </p>
      </fieldset>
    </div>
  </div>

  <StreamPanel {helper} />
  {#if helper.twitch.available}
    <TwitchPanel {helper} />
  {/if}
</div>
