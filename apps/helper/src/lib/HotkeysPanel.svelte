<script lang="ts">
  import type { HotkeyAction } from "./bridge.ts";
  import type { Helper } from "./helper.svelte.ts";
  import { formatKeys, keysFromEvent, mayBlockAltGr } from "./keys.ts";

  let { helper }: { helper: Helper } = $props();

  const LABELS: Record<HotkeyAction, string> = {
    win: "Win, or you escaped",
    loss: "Loss, or you died",
    "count-0": "0",
    "count-1": "1",
    "count-2": "2",
    "count-3": "3",
    "count-4": "4",
    hatch: "Mark the hatch on the last result",
    void: "Void a match that shouldn't count",
    undo: "Undo the last result",
    reroll: "Roll a new loadout",
    overlay: "Show or hide the overlay",
  };
  /** How an action is named outside the table, where the count rows lose their heading. */
  const name = (action: HotkeyAction) =>
    action.startsWith("count-") ? `${LABELS[action]} kills or escapes` : LABELS[action];

  const pressable =
    "transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] disabled:opacity-50";
  const small = `rounded-md border border-rule px-2.5 py-1 font-display text-base text-ink hover:border-quiet hover:bg-lifted ${pressable}`;

  /** The action waiting for new keys, if any. */
  let listening = $state<HotkeyAction | null>(null);
  /** Why the last change didn't happen, shown by that row. */
  let problem = $state<{ action: HotkeyAction | null; text: string } | null>(null);
  let busy = $state(false);

  const altGr = $derived(helper.hotkeys.some((h) => h.keys && mayBlockAltGr(h.keys)));
  const anyTaken = $derived(helper.hotkeys.some((h) => h.keys && !h.registered));

  async function listen(action: HotkeyAction) {
    problem = null;
    await helper.pauseHotkeys();
    listening = action;
  }

  async function stopListening() {
    if (!listening) return;
    listening = null;
    await helper.resumeHotkeys();
  }

  async function change(action: HotkeyAction, keys: string | null) {
    busy = true;
    const why = await helper.setHotkey(action, keys);
    busy = false;
    if (why) {
      problem = { action, text: why };
    } else {
      problem = null;
      helper.announcement = keys
        ? `${name(action)} is now ${formatKeys(keys)}.`
        : `${name(action)} has no hotkey now.`;
    }
  }

  function onKeydown(event: KeyboardEvent) {
    const action = listening;
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.code === "Escape" && !event.ctrlKey && !event.altKey && !event.shiftKey) {
      void stopListening();
      return;
    }
    const keys = keysFromEvent(event);
    if (!keys) return; // Only modifiers so far: wait for the key.
    listening = null;
    const other = helper.hotkeys.find((h) => h.action !== action && h.keys === keys);
    if (other) {
      problem = {
        action,
        text: `${formatKeys(keys)} is already used for “${name(other.action)}”.`,
      };
      void helper.resumeHotkeys();
      return;
    }
    void change(action, keys);
  }

  async function reset() {
    busy = true;
    const why = await helper.resetHotkeys();
    busy = false;
    problem = why ? { action: null, text: why } : null;
    if (!why) helper.announcement = "Hotkeys are back to the defaults.";
  }
</script>

<!-- Capture phase, so the key never reaches the focused button. Leaving the window cancels. -->
<svelte:window onkeydowncapture={onKeydown} onblur={() => void stopListening()} />

{#snippet row(action: HotkeyAction, keys: string | null, registered: boolean)}
  <tr class="border-t border-rule align-top">
    <td class="py-1.5 pr-3">
      {#if action.startsWith("count-")}<span class="sr-only">Kills or escapes:</span>{/if}
      {LABELS[action]}
    </td>
    <td class="py-1.5 text-right whitespace-nowrap">
      {#if listening === action}
        <span
          class="rounded border border-dashed border-accent px-1.5 py-0.5 font-display text-accent"
        >
          Press keys
        </span>
      {:else if keys}
        <kbd class="rounded border border-rule bg-raised px-1.5 py-0.5 font-display">
          {formatKeys(keys)}
        </kbd>
      {:else}
        <span class="text-quiet">Off</span>
      {/if}
    </td>
    <td class="py-1 pl-2 text-right whitespace-nowrap">
      {#if listening === action}
        <button type="button" class={small} onclick={() => void stopListening()}>Cancel</button>
      {:else}
        <button
          type="button"
          class={small}
          disabled={busy || listening !== null}
          aria-label={`Change the hotkey for ${name(action)}`}
          onclick={() => void listen(action)}
        >
          Change
        </button>
        {#if keys}
          <button
            type="button"
            class={small}
            disabled={busy || listening !== null}
            aria-label={`Turn off the hotkey for ${name(action)}`}
            onclick={() => void change(action, null)}
          >
            Off
          </button>
        {/if}
      {/if}
    </td>
  </tr>
  <!-- Notes get their own line, so the table doesn't reflow around them. -->
  {#if listening === action}
    <tr>
      <td colspan="3" class="pb-2 text-right text-accent" aria-live="assertive">
        Press the new keys now, holding Ctrl or Alt. Esc cancels.
      </td>
    </tr>
  {:else if problem?.action === action}
    <tr>
      <td colspan="3" class="pb-2 text-right text-stain">
        <span role="alert">{problem.text}</span>
      </td>
    </tr>
  {:else if keys && !registered}
    <tr>
      <td colspan="3" class="pb-2 text-right text-stain">
        Another program already uses {formatKeys(keys)}.
      </td>
    </tr>
  {/if}
{/snippet}

<section aria-labelledby="hotkeys-title">
  <h2 id="hotkeys-title" class="font-display text-xl font-semibold">Hotkeys</h2>
  <p class="mt-1 text-sm text-quiet">They work while the game has focus.</p>
  <table class="mt-2 w-full text-sm">
    <tbody>
      {#each helper.hotkeys as hotkey (hotkey.action)}
        {#if hotkey.action === "count-0"}
          <tr class="border-t border-rule">
            <th scope="col" colspan="3" class="pt-2 pb-1 text-left font-normal text-quiet">
              Kills, or survivors who escaped
            </th>
          </tr>
        {/if}
        {@render row(hotkey.action, hotkey.keys, hotkey.registered)}
      {/each}
    </tbody>
  </table>

  {#if problem && problem.action === null}
    <p class="mt-2 text-sm text-stain" role="alert">{problem.text}</p>
  {/if}
  <div class="mt-3 flex flex-wrap gap-2">
    <button
      type="button"
      class={small}
      disabled={busy || listening !== null}
      onclick={() => void reset()}
    >
      Put back the defaults
    </button>
    {#if anyTaken}
      <button
        type="button"
        class={small}
        disabled={busy || listening !== null}
        onclick={() => void helper.resumeHotkeys()}
      >
        Try the taken keys again
      </button>
    {/if}
  </div>
  {#if altGr}
    <p class="mt-3 text-sm text-quiet">
      On keyboards with an AltGr key (German, Polish, French and others), Ctrl+Alt with a letter,
      number or symbol can stop you typing a character, such as {"{"} or ł, while the helper runs. If
      that happens, change those hotkeys: Ctrl+Alt with a numpad key, or a function key, is safe.
    </p>
  {/if}
</section>
