<script lang="ts">
  import { onMount } from "svelte";
  import {
    desktopStatus,
    setCloseToTray,
    setStartWithWindows,
    type DesktopStatus,
  } from "./bridge.ts";

  /** Null until the Rust side has answered. */
  let status = $state<DesktopStatus | null>(null);
  let problem = $state<string | null>(null);

  onMount(() => {
    desktopStatus().then(
      (now) => (status = now),
      () => (problem = "Couldn’t read these settings."),
    );
  });

  async function change({ key, set }: (typeof options)[number], box: HTMLInputElement) {
    problem = null;
    try {
      status = await set(box.checked);
    } catch (error) {
      problem = typeof error === "string" ? error : "That didn’t change. Try again.";
      // The click ticked it already, and nothing changed that would draw it again.
      box.checked = status?.[key] ?? false;
    }
  }

  const options = [
    {
      id: "start-with-windows",
      label: "Start with Windows",
      hint: "Waits in the tray from when you sign in, so the hotkeys and overlay are ready.",
      key: "startWithWindows",
      set: setStartWithWindows,
    },
    {
      id: "close-to-tray",
      label: "Keep running when the window is closed",
      hint: "Closing the window leaves Fogroll in the tray, hotkeys and all. Quit from the tray icon.",
      key: "closeToTray",
      set: setCloseToTray,
    },
  ] as const;
</script>

<section aria-labelledby="background-title" class="mt-10 border-t border-rule/70 pt-6">
  <h2 id="background-title" class="font-display text-xl font-semibold">In the background</h2>
  <div class="mt-2 space-y-2">
    {#each options as option (option.id)}
      <label class="flex cursor-pointer items-baseline gap-2.5 py-1">
        <input
          type="checkbox"
          class="size-4 shrink-0 translate-y-0.5 accent-[var(--accent)]"
          checked={status?.[option.key] ?? false}
          disabled={status === null}
          aria-labelledby={option.id}
          aria-describedby="{option.id}-hint"
          onchange={(event) => void change(option, event.currentTarget)}
        />
        <span>
          <span id={option.id} class="font-display text-lg">{option.label}</span>
          <span id="{option.id}-hint" class="block text-sm text-quiet">{option.hint}</span>
        </span>
      </label>
    {/each}
  </div>
  {#if problem}
    <p class="mt-2 text-sm text-stain-text" role="alert">{problem}</p>
  {/if}
</section>
