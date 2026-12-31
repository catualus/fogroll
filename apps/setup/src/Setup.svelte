<!--
  Fogroll Setup's window: the night scene filling it, a campfire catching as it opens, and one
  thing to do. Install (or update), watch it go, then start the helper.
-->
<script lang="ts">
  import { FIRELIGHT, MOONLIGHT } from "@fogroll/scene";
  import FogScene from "@fogroll/scene/FogScene.svelte";
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { MediaQuery } from "svelte/reactivity";
  import { Tween } from "svelte/motion";

  interface Status {
    /** The version this setup installs. */
    version: string;
    /** The version already installed, if any. */
    installed: string | null;
  }

  type Step = "loading" | "ready" | "installing" | "done" | "failed";

  let step = $state<Step>("loading");
  let status = $state<Status | null>(null);
  let error = $state("");
  /** What went wrong, and so what "Try again" does: installing, or starting the helper. */
  let failed = $state<"install" | "launch">("install");
  const reduced = new MediaQuery("prefers-reduced-motion: reduce");

  /** Compares two versions like 0.2.1: below zero when a is older. */
  function compare(a: string, b: string): number {
    const pa = a.split(".").map(Number);
    const pb = b.split(".").map(Number);
    for (let i = 0; i < 3; i++) {
      const d = (pa[i] ?? 0) - (pb[i] ?? 0);
      if (d) return d;
    }
    return 0;
  }

  /** What's there already: nothing, an older version, this one, or a newer one. */
  const have = $derived.by(() => {
    if (!status?.installed) return "none";
    const d = compare(status.installed, status.version);
    return d < 0 ? "older" : d > 0 ? "newer" : "same";
  });

  // The fire catches as the window opens, burns higher while it installs, and settles after.
  const fire = new Tween(0, { duration: 1600, easing: cubicOut });
  const lights = $derived([
    {
      x: 0.73,
      y: 0.6,
      reach: 0.36,
      color: FIRELIGHT,
      kind: "flame" as const,
      strength: fire.current,
    },
    { x: 0.35, y: -0.15, reach: 0.9, color: MOONLIGHT, strength: 0.3 },
  ]);

  onMount(() => {
    void fire.set(1, { duration: reduced.current ? 0 : 1600 });
    const load = isTauri()
      ? invoke<Status>("status")
      : Promise.resolve<Status>({ version: "0.0.0", installed: null });
    load.then(
      (s) => {
        status = s;
        step = "ready";
      },
      (e: unknown) => {
        error = String(e);
        step = "failed";
      },
    );
  });

  async function install() {
    step = "installing";
    error = "";
    void fire.set(1.3, { duration: 900 });
    try {
      if (isTauri()) await invoke("install");
      else await new Promise((done) => setTimeout(done, 2600));
      step = "done";
    } catch (e) {
      error = String(e);
      failed = "install";
      step = "failed";
    }
    void fire.set(1, { duration: 1400 });
  }

  async function launch() {
    try {
      await invoke("launch");
    } catch (e) {
      // It may be gone since the setup looked: then there's nothing to start, but to install.
      if (isTauri()) status = await invoke<Status>("status").catch(() => status);
      error = String(e);
      failed = "launch";
      step = "failed";
    }
  }

  /** The one thing to do has the keyboard as it appears: the button pressed before it is gone. */
  const takeKeyboard = (button: HTMLButtonElement) => button.focus();

  const close = () => void getCurrentWindow().close();
  const minimize = () => void getCurrentWindow().minimize();

  // The page is drawn for a window of 760 x 480. Windows' larger text makes it bigger, and on a
  // small screen the window can't grow as much (window_size in main.rs): then it's drawn smaller.
  let width = $state(760);
  let height = $state(480);
  const zoom = $derived(Math.min(width / 760, height / 480));

  const said = $derived(
    step === "installing"
      ? "Installing Fogroll Helper."
      : step === "done"
        ? "Fogroll Helper is installed."
        : step === "failed"
          ? error
          : "",
  );
</script>

<svelte:window bind:innerWidth={width} bind:innerHeight={height} />

<div class="relative h-full overflow-hidden bg-[#07090a] text-ink" style:zoom>
  <FogScene
    class="absolute inset-0 size-full"
    seed={5}
    horizon={0.58}
    near="right"
    {lights}
    embers={step === "installing" ? 150 : 80}
    still={reduced.current}
  />
  <!-- A shade on the left, so the words read over the woods. -->
  <div
    class="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,#07090ae6_0%,#07090aa6_38%,transparent_70%)]"
  ></div>

  <!-- The title bar: drag the window by it. -->
  <header data-tauri-drag-region class="relative flex h-11 items-center justify-between pl-5">
    <span data-tauri-drag-region class="flex items-center gap-2 text-sm text-quiet">
      <svg viewBox="0 0 32 32" class="size-4" aria-hidden="true">
        <path
          d="M16 3.5 28.5 16 16 28.5 3.5 16Z"
          fill="var(--tile)"
          stroke="var(--ink)"
          stroke-width="2.4"
          stroke-linejoin="round"
        />
        <path
          d="M16 9.5c2.6 3 3.6 5.1 3.6 6.9a3.6 3.6 0 0 1-7.2 0c0-1.8 1-3.9 3.6-6.9Z"
          fill="var(--accent)"
        />
      </svg>
      Fogroll Setup
    </span>
    <span class="flex h-full">
      <button
        type="button"
        class="grid h-full w-12 place-items-center text-quiet transition-colors hover:bg-white/8 hover:text-ink"
        aria-label="Minimize"
        onclick={minimize}
      >
        <svg viewBox="0 0 12 12" class="size-3" aria-hidden="true">
          <path d="M1.5 6h9" stroke="currentColor" stroke-width="1.2" />
        </svg>
      </button>
      <button
        type="button"
        class="grid h-full w-12 place-items-center text-quiet transition-colors hover:bg-blood hover:text-white disabled:opacity-40"
        aria-label="Close"
        disabled={step === "installing"}
        onclick={close}
      >
        <svg viewBox="0 0 12 12" class="size-3" aria-hidden="true">
          <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.2" />
        </svg>
      </button>
    </span>
  </header>

  <main class="relative flex h-[calc(100%-2.75rem)] flex-col justify-center px-12 pb-12">
    <h1
      class="emerge font-display text-7xl leading-[0.86] font-bold tracking-tight"
      style:--delay="350ms"
    >
      Fogroll<br />Helper
    </h1>
    <p class="emerge mt-4 max-w-[34ch] text-[17px] leading-snug text-quiet" style:--delay="550ms">
      A streak overlay for Dead by Daylight. It rolls your loadout, keeps your streak, and shows
      both over the game while you play.
    </p>

    <!-- The one thing to do. Held to one height, so nothing jumps as it changes. -->
    <div class="emerge mt-8 min-h-24" style:--delay="750ms">
      {#if step === "ready" && status}
        {#if have === "none" || have === "older"}
          <button
            type="button"
            class="rounded-md bg-accent px-7 py-2.5 font-display text-2xl font-semibold text-on-accent transition-[background-color,transform] duration-150 hover:bg-accent-hover active:scale-[0.97]"
            onclick={install}
            {@attach takeKeyboard}
          >
            {have === "older" ? `Update to ${status.version}` : "Install"}
          </button>
          <p class="mt-3 text-sm text-quiet">
            {#if have === "older"}
              You have {status.installed}. Your streak and settings stay as they are.
            {:else}
              Version {status.version}. It installs just for you, without administrator rights.
            {/if}
          </p>
        {:else}
          <div class="flex flex-wrap items-center gap-3">
            <button
              type="button"
              class="rounded-md bg-accent px-7 py-2.5 font-display text-2xl font-semibold text-on-accent transition-[background-color,transform] duration-150 hover:bg-accent-hover active:scale-[0.97]"
              onclick={launch}
              {@attach takeKeyboard}
            >
              Start Fogroll Helper
            </button>
            {#if have === "same"}
              <button
                type="button"
                class="rounded-md border border-rule px-5 py-2.5 font-display text-xl transition-[background-color,border-color,transform] duration-150 hover:border-quiet hover:bg-white/5 active:scale-[0.97]"
                onclick={install}
              >
                Reinstall
              </button>
            {/if}
          </div>
          <p class="mt-3 text-sm text-quiet">
            {have === "same"
              ? `Version ${status.version} is already installed.`
              : `You already have a newer version, ${status.installed}.`}
          </p>
        {/if}
      {:else if step === "installing"}
        <p class="font-display text-2xl">Installing{status ? ` ${status.version}` : ""}…</p>
        <div class="mt-3 h-1.5 w-72 overflow-hidden rounded-full bg-white/10">
          <div
            class="sweep h-full w-2/5 rounded-full bg-[linear-gradient(90deg,transparent,var(--accent),#ffd98f,var(--accent),transparent)]"
          ></div>
        </div>
        <p class="mt-3 text-sm text-quiet">If the helper is open, it closes.</p>
      {:else if step === "done"}
        <div class="flex flex-wrap items-center gap-3">
          <button
            type="button"
            class="rounded-md bg-accent px-7 py-2.5 font-display text-2xl font-semibold text-on-accent transition-[background-color,transform] duration-150 hover:bg-accent-hover active:scale-[0.97]"
            onclick={launch}
            {@attach takeKeyboard}
          >
            Start Fogroll Helper
          </button>
          <button
            type="button"
            class="rounded-md border border-rule px-5 py-2.5 font-display text-xl transition-[background-color,border-color,transform] duration-150 hover:border-quiet hover:bg-white/5 active:scale-[0.97]"
            onclick={close}
          >
            Close
          </button>
        </div>
        <p class="mt-3 text-sm text-quiet">
          {have === "none"
            ? "Installed. It's in the Start menu and on your desktop."
            : "Installed. If the helper was open, it's closed now: start it again here."}
        </p>
      {:else if step === "failed"}
        <p class="max-w-[46ch] border-l-4 border-stain pl-3 text-stain-text">{error}</p>
        <div class="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            class="rounded-md border border-rule px-5 py-2 font-display text-xl transition-[background-color,border-color,transform] duration-150 hover:border-quiet hover:bg-white/5 active:scale-[0.97]"
            onclick={failed === "launch" ? launch : install}
            {@attach takeKeyboard}
          >
            Try again
          </button>
          <!-- Never over a newer version. -->
          {#if failed === "launch" && have !== "newer"}
            <button
              type="button"
              class="rounded-md border border-rule px-5 py-2 font-display text-xl transition-[background-color,border-color,transform] duration-150 hover:border-quiet hover:bg-white/5 active:scale-[0.97]"
              onclick={install}
            >
              {have === "none" ? "Install" : "Reinstall"}
            </button>
          {/if}
        </div>
      {/if}
    </div>
  </main>

  <p class="absolute bottom-4 left-12 text-xs text-quiet/80">
    Unofficial and fan-made. It never changes the game or reads its memory.
  </p>
  <p class="sr-only" aria-live="polite">{said}</p>
</div>
