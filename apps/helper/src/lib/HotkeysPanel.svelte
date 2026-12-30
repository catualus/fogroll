<script lang="ts">
  import { tick } from "svelte";
  import { captureCapabilities, type HotkeyAction } from "./bridge.ts";
  import type { Helper } from "./helper.svelte.ts";
  import { keysFromEvent, numpadIsOff, shownKeys } from "./keys.ts";

  let { helper }: { helper: Helper } = $props();

  /** Whether Windows lets a picture be taken without its yellow border; null if unknown. */
  const borderless = captureCapabilities().then(
    (c) => c.borderless,
    () => null,
  );

  const LABELS: Record<HotkeyAction, string> = {
    win: "Win, or you escaped",
    loss: "Loss, or you died",
    "count-0": "0",
    "count-1": "1",
    "count-2": "2",
    "count-3": "3",
    "count-4": "4",
    hook: "Count a hook (killer)",
    "hook-minus": "Take a hook off the count",
    hatch: "Mark the hatch on the last result",
    gates: "Mark the exit gates opened on the last result",
    void: "Void a match that shouldn't count",
    undo: "Undo the last result",
    reroll: "Roll a new loadout",
    vote: "Let chat vote, or end the vote",
    overlay: "Show or hide the overlay",
    scoreboard: "Read the scoreboard",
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

  const isCount = (action: HotkeyAction) => action.startsWith("count-");
  const isResult = (action: HotkeyAction) => action === "win" || action === "loss";
  /** Whether an action can do anything: chat votes need a way to sign in to Twitch. */
  const works = (action: HotkeyAction) => action !== "vote" || helper.twitch.available;
  /** The table's three row groups: Win and Loss, the count keys, then the rest. */
  const results = $derived(helper.hotkeys.filter((h) => isResult(h.action)));
  const counts = $derived(helper.hotkeys.filter((h) => isCount(h.action)));
  const others = $derived(
    helper.hotkeys.filter((h) => !isResult(h.action) && !isCount(h.action) && works(h.action)),
  );

  /** Keys that also type a character on the player's keyboard, so they wait for the game. */
  const typing = $derived(helper.hotkeys.filter((h) => h.typing).map((h) => shownKeys(h) ?? ""));
  const list = new Intl.ListFormat("en", { type: "conjunction" });

  /** Each row's Change button, so focus can go back to it after listening. */
  const changeButtons: Partial<Record<HotkeyAction, HTMLButtonElement>> = {};
  let cancelButton = $state<HTMLButtonElement>();

  // Leaving the page while it listens (another page in the rail) must not leave every hotkey off.
  $effect(() => () => {
    if (listening) void helper.resumeHotkeys();
  });

  async function listen(action: HotkeyAction) {
    problem = null;
    await helper.pauseHotkeys();
    listening = action;
    await tick();
    cancelButton?.focus();
  }

  /** Puts focus back on the row's Change button once it is back in the page. */
  async function refocus(action: HotkeyAction) {
    await tick();
    changeButtons[action]?.focus();
  }

  async function stopListening() {
    const action = listening;
    if (!action) return;
    listening = null;
    helper.announcement = "Hotkey unchanged.";
    void refocus(action);
    await helper.resumeHotkeys();
  }

  function fail(action: HotkeyAction | null, text: string) {
    problem = { action, text };
    helper.announcement = text;
  }

  async function change(action: HotkeyAction, keys: string | null) {
    busy = true;
    const why = await helper.setHotkey(action, keys);
    busy = false;
    void refocus(action);
    if (why) {
      fail(action, why);
    } else {
      problem = null;
      const now = shownKeys(helper.hotkeys.find((h) => h.action === action));
      helper.announcement = now
        ? `${name(action)} is now ${now}.`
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
    const why = numpadIsOff(event)
      ? "With Num Lock off or Shift held, Windows takes that for another key. Turn Num Lock on and leave out Shift."
      : other && `${shownKeys(other)} is already used for “${name(other.action)}”.`;
    if (why) {
      fail(action, why);
      void refocus(action);
      void helper.resumeHotkeys();
      return;
    }
    void change(action, keys);
  }

  async function reset() {
    busy = true;
    const why = await helper.resetHotkeys();
    busy = false;
    if (why) fail(null, why);
    else {
      problem = null;
      helper.announcement = "Hotkeys are back to the defaults.";
    }
  }
</script>

<!-- Capture phase, so the key never reaches the focused button. Leaving the window cancels. -->
<svelte:window onkeydowncapture={onKeydown} onblur={() => void stopListening()} />

<!-- The same column widths in each table, so keys and buttons line up from one list to the next. -->
{#snippet columns()}
  <colgroup>
    <col />
    <col class="w-40" />
    <col class="w-36" />
  </colgroup>
{/snippet}

{#snippet row(action: HotkeyAction, keys: string | null, registered: boolean)}
  <tr class="action border-t border-rule/60 align-middle">
    <td class="py-2.5 pr-3 pl-4 font-display text-lg font-medium">
      {#if action.startsWith("count-")}<span class="sr-only">Kills or escapes:</span>{/if}
      {LABELS[action]}
    </td>
    <td class="py-2.5 text-right whitespace-nowrap">
      {#if listening === action}
        <span
          class="rounded-md border border-dashed border-accent px-2 py-1 font-display text-base text-accent"
        >
          Press keys
        </span>
      {:else if keys}
        <kbd
          class="rounded-md border border-rule border-b-2 bg-lifted px-2 py-0.5 font-display text-base font-medium"
        >
          {keys}
        </kbd>
      {:else}
        <span class="font-display text-base text-quiet">Off</span>
      {/if}
    </td>
    <td class="py-2 pr-3 pl-4 text-left whitespace-nowrap">
      {#if listening === action}
        <button
          bind:this={cancelButton}
          type="button"
          class={small}
          aria-describedby="listening-note"
          onclick={() => void stopListening()}
        >
          Cancel
        </button>
      {:else}
        <button
          bind:this={changeButtons[action]}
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
      <td id="listening-note" colspan="3" class="px-4 pb-2.5 text-right text-sm text-accent">
        Press the new keys now, holding Ctrl or Alt. Esc cancels.
      </td>
    </tr>
  {:else if problem?.action === action}
    <tr>
      <td colspan="3" class="px-4 pb-2.5 text-right text-sm text-stain-text">
        {problem.text}
      </td>
    </tr>
  {:else if keys && !registered}
    <tr>
      <td colspan="3" class="px-4 pb-2.5 text-right text-sm text-stain-text">
        Another program already uses {keys}. Close it, or pick different keys.
      </td>
    </tr>
  {/if}
{/snippet}

<!-- Two tables, side by side when wide: the result keys, and the rest. -->
<div class="@container">
  <header>
    <h1 class="font-display text-4xl leading-none font-bold">Hotkeys</h1>
    <p class="mt-1.5 text-quiet">
      Enter results without leaving the game: they work while the game has focus.
    </p>
  </header>
  <div class="mt-5 grid gap-6 @4xl:grid-cols-2 @4xl:items-start">
    <section aria-labelledby="hotkeys-results">
      <h2 id="hotkeys-results" class="font-display text-xl font-semibold">After the match</h2>
      <div class="mt-2 overflow-hidden rounded-xl border border-rule bg-raised/60">
        <table
          class="w-full [&_tbody:first-child_tr:first-child]:border-t-0"
          aria-labelledby="hotkeys-results"
        >
          {@render columns()}
          <!-- The count keys sit in their own row group, under a heading for the group. -->
          <tbody>
            {#each results as hotkey (hotkey.action)}
              {@render row(hotkey.action, shownKeys(hotkey), hotkey.registered)}
            {/each}
          </tbody>
          {#if counts.length > 0}<tbody>
              <tr class="border-t border-rule/60 bg-sunk/40">
                <th
                  scope="rowgroup"
                  colspan="3"
                  class="px-4 pt-3 pb-1.5 text-left font-display text-base font-medium text-quiet"
                >
                  Kills, or survivors who escaped
                </th>
              </tr>
              {#each counts as hotkey (hotkey.action)}
                {@render row(hotkey.action, shownKeys(hotkey), hotkey.registered)}
              {/each}
            </tbody>{/if}
        </table>
      </div>
    </section>
    <section aria-labelledby="hotkeys-others">
      <h2 id="hotkeys-others" class="font-display text-xl font-semibold">Other keys</h2>
      <div class="mt-2 overflow-hidden rounded-xl border border-rule bg-raised/60">
        <table
          class="w-full [&_tbody:first-child_tr:first-child]:border-t-0"
          aria-labelledby="hotkeys-others"
        >
          {@render columns()}
          <tbody>
            {#each others as hotkey (hotkey.action)}
              {@render row(hotkey.action, shownKeys(hotkey), hotkey.registered)}
            {/each}
          </tbody>
        </table>
      </div>
      <p class="mt-3 text-sm text-quiet">
        On the scoreboard after a match, its key reads each survivor's fate and offers you the
        result. The picture it reads stays on this PC. The game needs to be borderless (Fullscreen
        Windowed), not exclusive fullscreen.
        {#await borderless then can}
          {#if can === false}
            On this version of Windows, a yellow border shows around the game for the moment a
            picture is taken; Windows 11 lets the helper leave it out.
          {/if}
        {/await}
      </p>
      {#if helper.scoreboard.paused}
        <p class="mt-2 text-sm text-stain-text">{helper.scoreboard.paused}</p>
      {/if}
      <button type="button" class="{small} mt-2" onclick={() => helper.scoreboard.openFolder()}>
        Open the pictures folder
      </button>
    </section>
  </div>

  {#if problem && problem.action === null}
    <p class="mt-2 text-sm text-stain-text">{problem.text}</p>
  {/if}
  <button
    type="button"
    class="{small} mt-3"
    disabled={busy || listening !== null}
    onclick={() => void reset()}
  >
    Put back the defaults
  </button>
  {#if typing.length > 0}
    <p class="mt-3 max-w-[75ch] text-sm text-quiet">
      On your keyboard, {list.format(typing)} also {typing.length === 1 ? "types" : "type"} a character
      with AltGr. So {typing.length === 1 ? "it works" : "they work"} only while the game is in front,
      and only with the left Alt key. To use {typing.length === 1 ? "it" : "them"} anywhere, pick a function
      key, or Ctrl+Alt with a numpad key.
    </p>
  {/if}
</div>

<style>
  /* No room for three columns, as with Windows' larger text in a small window: what doesn't fit
     beside an action goes under it. */
  @container (width < 28rem) {
    table,
    tbody,
    tr,
    th,
    td {
      display: block;
    }
    colgroup {
      display: none;
    }
    .action {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      padding-block: 0.375rem;
      padding-right: 0.75rem;
    }
    .action > * {
      padding-block: 0.25rem;
    }
    .action > :first-child {
      flex: 1 1 auto;
    }
    .action > :nth-child(2) {
      padding-left: 1rem;
    }
    .action > :last-child {
      margin-left: auto;
      padding-right: 0;
    }
  }
</style>
