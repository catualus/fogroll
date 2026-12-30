<script lang="ts">
  import type { Mode } from "@fogroll/streak";
  import { tick } from "svelte";
  import type { Helper } from "../helper.svelte.ts";
  import RulesPanel from "../RulesPanel.svelte";

  let { helper }: { helper: Helper } = $props();

  const ironmanCount = $derived(
    helper.killers.length > 0 ? `, ${helper.killers.length} in all` : "",
  );
  const MODES: { value: Mode; label: string; hint: string }[] = $derived([
    { value: "classic", label: "Classic", hint: "One character and build until you roll again." },
    {
      value: "randomizer",
      label: "Randomizer",
      hint: "A new character and build after every result.",
    },
    {
      value: "ironman",
      label: "Ironman",
      hint: `Win once with ${helper.ironmanOf}${ironmanCount}. Run out of lives and it starts over.`,
    },
  ]);
  const labelOf = (mode: Mode) => MODES.find((m) => m.value === mode)!.label;

  /** A mode picked while a streak runs, waiting for the player to confirm. */
  let pending = $state<Mode | null>(null);
  const shown = $derived(pending ?? helper.streak.mode);
  let confirmButton = $state<HTMLButtonElement>();

  async function choose(mode: Mode) {
    if (mode === helper.streak.mode) {
      pending = null;
      return;
    }
    if (helper.summary.current > 0) {
      // Arrow keys move through radios one by one: nothing ends until the player confirms.
      pending = mode;
      await tick();
      confirmButton?.focus();
      return;
    }
    apply(mode);
  }

  function apply(mode: Mode) {
    const ended = helper.summary.current;
    pending = null;
    helper.setMode(mode);
    helper.announcement = ended
      ? `${labelOf(mode)} mode. Your streak of ${ended} ended.`
      : `${labelOf(mode)} mode.`;
  }
</script>

<!-- Wide: the modes as a column on the left, the win rules beside them. -->
<div class="@container space-y-8">
  <header>
    <h1 class="font-display text-4xl leading-none font-bold">Streak</h1>
    <p class="mt-1.5 text-quiet">How you play the run, and what counts as a win.</p>
  </header>

  <div
    class="grid grid-cols-1 gap-8 @4xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] @4xl:items-start @4xl:gap-10"
  >
    <fieldset>
      <legend class="font-display text-2xl font-semibold">Mode</legend>
      <div class="mt-3 grid gap-2.5 @xl:grid-cols-3 @4xl:grid-cols-1">
        {#each MODES as mode (mode.value)}
          {const selected = $derived(shown === mode.value)}
          <label
            class={[
              "relative cursor-pointer overflow-hidden rounded-lg border px-4 py-3 transition-[background-color,border-color] duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
              selected
                ? "border-accent/70 bg-lifted"
                : "border-rule bg-raised/60 hover:border-quiet",
            ]}
          >
            {#if selected}
              <span class="absolute inset-y-0 left-0 w-1 bg-accent" aria-hidden="true"></span>
            {/if}
            <input
              type="radio"
              name="mode"
              class="sr-only"
              checked={selected}
              aria-describedby="mode-{mode.value}-hint"
              onchange={() => void choose(mode.value)}
            />
            <span class="block font-display text-2xl font-bold">{mode.label}</span>
            <span id="mode-{mode.value}-hint" class="mt-0.5 block text-sm text-quiet">
              {mode.hint}
            </span>
          </label>
        {/each}
      </div>
      {#if pending}
        <div class="mt-3 rounded-md border-l-4 border-stain bg-raised px-4 py-3">
          <p>
            Switch to {labelOf(pending)}?
            <!-- A result by hotkey can have ended it since this was asked. -->
            {#if helper.summary.current > 0}
              Your streak of {helper.summary.current} ends; your best stays.
            {/if}
          </p>
          <div class="mt-2 flex flex-wrap gap-2">
            <button
              bind:this={confirmButton}
              type="button"
              class="rounded-md bg-accent px-4 py-1.5 font-display text-lg font-semibold text-on-accent transition-[background-color,transform] duration-150 ease-out hover:bg-accent-hover active:scale-[0.97]"
              onclick={() => apply(pending!)}
            >
              Switch to {labelOf(pending)}
            </button>
            <button
              type="button"
              class="rounded-md border border-rule px-4 py-1.5 font-display text-lg transition-[background-color,transform] duration-150 ease-out hover:bg-lifted active:scale-[0.97]"
              onclick={() => (pending = null)}
            >
              Keep {labelOf(helper.streak.mode)}
            </button>
          </div>
        </div>
      {:else}
        <p class="mt-2 text-sm text-quiet">
          Changing mode ends the current streak; your best stays.
        </p>
      {/if}
    </fieldset>

    <RulesPanel {helper} />
  </div>
</div>
