<script lang="ts">
  import {
    MAX_HOOKS,
    PRESETS,
    presetOf,
    sameRules,
    type KillerRule,
    type Rules,
  } from "@fogroll/streak";
  import type { Helper } from "./helper.svelte.ts";

  const HOOK_STEPS = [0, 4, 6, 8, 9, 10, 11, 12];

  /** The killer rule with this many hooks needed; 0 leaves the field out, so presets still match. */
  function withHooks({ minHooks: _, ...killer }: KillerRule, hooks: number): KillerRule {
    return hooks > 0 ? { ...killer, minHooks: hooks } : killer;
  }
  function withGates({ noGates: _, ...killer }: KillerRule, on: boolean): KillerRule {
    return on ? { ...killer, noGates: true } : killer;
  }

  let { helper }: { helper: Helper } = $props();

  const rules = $derived(helper.streak.rules);
  const preset = $derived(presetOf(rules));
  /** Rules waiting for a yes, because applying them ends the running streak. */
  let pending = $state.raw<Rules | null>(null);
  let adjusting = $state(false);

  /** The rules being edited: what's pending, else what's in force, else the first preset. */
  const draft = $derived(pending ?? rules ?? PRESETS[0]!.rules);

  function choose(next: Rules) {
    // Back to the rules in force: nothing changes, so there's nothing to ask.
    if (sameRules(next, rules)) pending = null;
    else if (helper.summary.current > 0) pending = next;
    else {
      pending = null;
      helper.setRules(next);
    }
  }
  const edit = (patch: (r: Rules) => Rules) =>
    choose(patch(structuredClone($state.snapshot(draft))));

  const pressable =
    "transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97]";
  const option =
    "cursor-pointer rounded-md border px-3 py-1 text-center font-display text-lg has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent";
  const on = (selected: boolean) =>
    selected ? "border-accent bg-raised text-ink" : "border-rule text-quiet hover:text-ink";
</script>

{#snippet segmented(
  legend: string,
  name: string,
  values: readonly { value: string | number; label: string }[],
  current: string | number,
  pick: (value: string | number) => void,
  disabled = false,
)}
  <fieldset class="mt-3" {disabled}>
    <legend class={["text-sm", disabled ? "text-quiet/60" : "text-quiet"]}>{legend}</legend>
    <div class="mt-1 flex flex-wrap gap-1.5">
      {#each values as v (v.value)}
        <label class={[option, on(current === v.value), disabled && "cursor-default opacity-50"]}>
          <input
            type="radio"
            {name}
            class="sr-only"
            checked={current === v.value}
            onchange={() => pick(v.value)}
          />
          {v.label}
        </label>
      {/each}
    </div>
  </fieldset>
{/snippet}

<section aria-labelledby="rules-title">
  <h2 id="rules-title" class="font-display text-2xl font-semibold">Win rules</h2>
  {#if !rules}
    <p class="mt-1 rounded-md border-l-4 border-accent bg-raised px-3 py-2 text-sm">
      Pick the rules your streak follows. Until you do, Win and Loss are your own call, and the kill
      and escape keys do nothing.
    </p>
  {:else}
    <p class="mt-1 text-sm text-quiet">
      Changing the rules ends the current streak, so each streak follows one set of rules.
    </p>
  {/if}

  <fieldset class="mt-3 grid gap-2">
    <legend class="sr-only">Presets</legend>
    {#each PRESETS as p (p.id)}
      {const selected = $derived((pending ? presetOf(pending) : preset)?.id === p.id)}
      <label
        class={[
          "relative cursor-pointer overflow-hidden rounded-lg border px-4 py-2.5 transition-[background-color,border-color] duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
          selected ? "border-accent/70 bg-lifted" : "border-rule bg-raised/60 hover:border-quiet",
        ]}
      >
        {#if selected}
          <span class="absolute inset-y-0 left-0 w-1 bg-accent" aria-hidden="true"></span>
        {/if}
        <input
          type="radio"
          name="preset"
          class="sr-only"
          checked={selected}
          aria-describedby="preset-{p.id}"
          onchange={() => choose(p.rules)}
        />
        <span class="block font-display text-xl font-bold">{p.name}</span>
        <span id="preset-{p.id}" class="block text-sm text-quiet">{p.description}</span>
      </label>
    {/each}
    {#if rules && !preset && !pending}
      <p class="relative overflow-hidden rounded-lg border border-accent/70 bg-lifted px-4 py-2.5">
        <span class="absolute inset-y-0 left-0 w-1 bg-accent" aria-hidden="true"></span>
        <span class="block font-display text-lg font-semibold">Your own rules</span>
        <span class="block text-sm text-quiet">Set below.</span>
      </p>
    {/if}
  </fieldset>

  <button
    type="button"
    class="mt-3 font-display text-lg text-accent underline-offset-4 hover:underline"
    aria-expanded={adjusting}
    aria-controls={adjusting ? "rules-editor" : undefined}
    onclick={() => (adjusting = !adjusting)}
  >
    {adjusting ? "Hide the rule settings" : "Adjust the rules"}
  </button>

  {#if adjusting}
    <div id="rules-editor" class="mt-2 rounded-lg border border-rule p-4">
      <h3 class="font-display text-lg font-semibold">Killer</h3>
      {@render segmented(
        "Kills to win",
        "min-kills",
        [1, 2, 3, 4].map((n) => ({ value: n, label: n === 4 ? "4K" : `${n}K+` })),
        draft.killer.minKills,
        (v) => edit((r) => ({ ...r, killer: { ...r.killer, minKills: Number(v) } })),
      )}
      {@render segmented(
        "A survivor who escapes through the hatch counts as",
        "killer-hatch",
        [
          { value: "escape", label: "An escape" },
          { value: "kill", label: "A kill" },
        ],
        draft.killer.hatch,
        (v) => edit((r) => ({ ...r, killer: { ...r.killer, hatch: v as "escape" | "kill" } })),
      )}
      {@render segmented(
        "Hooks needed as well",
        "min-hooks",
        HOOK_STEPS.map((n) => ({
          value: n,
          label: n === 0 ? "None" : n === MAX_HOOKS ? "All 12" : `${n}+`,
        })),
        draft.killer.minHooks ?? 0,
        (v) => edit((r) => ({ ...r, killer: withHooks(r.killer, Number(v)) })),
      )}
      <p class="mt-1 text-sm text-quiet">
        12 is every survivor hooked three times. Count them as you go, with a hotkey or your phone.
      </p>
      <label class="mt-3 flex cursor-pointer items-center gap-2.5">
        <input
          type="checkbox"
          class="size-4 shrink-0 accent-[var(--accent)]"
          checked={draft.killer.noGates === true}
          onchange={(e) => {
            const on = e.currentTarget.checked;
            edit((r) => ({ ...r, killer: withGates(r.killer, on) }));
          }}
        />
        A match where the exit gates were opened is a loss
      </label>

      <h3 class="mt-5 font-display text-lg font-semibold">Survivor</h3>
      {@render segmented(
        "You win when",
        "need",
        [
          { value: "me", label: "You escape" },
          { value: "team", label: "Enough escape" },
          { value: "either", label: "Either" },
        ],
        draft.survivor.need,
        (v) =>
          edit((r) => ({
            ...r,
            survivor: { ...r.survivor, need: v as Rules["survivor"]["need"] },
          })),
      )}
      {@render segmented(
        "Survivors who must escape, you included",
        "min-escapes",
        [1, 2, 3, 4].map((n) => ({ value: n, label: n === 4 ? "All 4" : `${n}+` })),
        draft.survivor.minEscapes,
        (v) => edit((r) => ({ ...r, survivor: { ...r.survivor, minEscapes: Number(v) } })),
        draft.survivor.need === "me",
      )}
      <label class="mt-3 flex cursor-pointer items-center gap-2.5">
        <input
          type="checkbox"
          class="size-4 shrink-0 accent-[var(--accent)]"
          checked={draft.survivor.hatchCounts}
          onchange={(e) => {
            const hatchCounts = e.currentTarget.checked;
            edit((r) => ({ ...r, survivor: { ...r.survivor, hatchCounts } }));
          }}
        />
        Escaping through the hatch counts as an escape
      </label>

      <h3 class="mt-5 font-display text-lg font-semibold">Both sides</h3>
      {@render segmented(
        "One short of the rule (a 2K on a 3K rule)",
        "near-miss",
        [
          { value: "loss", label: "A loss" },
          { value: "draw", label: "A draw" },
        ],
        draft.nearMiss,
        (v) => edit((r) => ({ ...r, nearMiss: v as "loss" | "draw" })),
      )}
      <p class="mt-1 text-sm text-quiet">A draw doesn't add to the streak or end it.</p>
      {@render segmented(
        "Lives: losses a streak survives",
        "lives",
        [0, 1, 2, 3].map((n) => ({ value: n, label: n === 0 ? "None" : String(n) })),
        draft.lives,
        (v) => edit((r) => ({ ...r, lives: Number(v) })),
      )}
    </div>
  {/if}

  {#if pending}
    <!-- Last, so it shows next to whatever was just changed. -->
    <div class="mt-3 rounded-md border-l-4 border-stain bg-raised px-4 py-3" role="alert">
      <p>
        Change the rules?
        <!-- A result by hotkey can have ended it since this was asked. -->
        {#if helper.summary.current > 0}
          Your streak of {helper.summary.current} ends; your best stays.
        {/if}
      </p>
      <div class="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          class={`rounded-md bg-accent px-4 py-1.5 font-display text-lg font-semibold text-on-accent hover:bg-accent-hover ${pressable}`}
          onclick={() => {
            helper.setRules(pending!);
            pending = null;
          }}
        >
          Change rules
        </button>
        <button
          type="button"
          class={`rounded-md border border-rule px-4 py-1.5 font-display text-lg hover:bg-lifted ${pressable}`}
          onclick={() => (pending = null)}
        >
          Keep the current rules
        </button>
      </div>
    </div>
  {/if}
</section>
