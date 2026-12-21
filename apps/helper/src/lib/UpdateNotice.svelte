<script lang="ts">
  import { relaunch } from "@tauri-apps/plugin-process";
  import { check, type Update } from "@tauri-apps/plugin-updater";
  import { onMount } from "svelte";
  import { flushSaves, prepareUpdate } from "./bridge.ts";

  /** Whether Dead by Daylight is running: an update never interrupts a match. */
  let { gameRunning }: { gameRunning: boolean } = $props();

  let update = $state.raw<Update | null>(null);
  let stage = $state<"offered" | "downloading" | "installing" | "failed">("offered");
  /** True once `update` is downloaded, so trying again goes straight to installing. */
  let downloaded = $state(false);
  const busy = $derived(stage === "downloading" || stage === "installing");

  /** How often to look again: the helper can stay in the tray for days. */
  const EVERY = 6 * 60 * 60 * 1000;

  onMount(() => {
    // Dev builds have no release to compare with.
    if (import.meta.env.DEV) return;
    const look = async () => {
      // Offline, or GitHub unreachable: say nothing, and look again later.
      const found = await check().catch(() => null);
      // A newer one can come out while this one waits to be installed.
      if (!found || busy || found.version === update?.version) return;
      update = found;
      downloaded = false;
      stage = "offered";
    };
    void look();
    const timer = setInterval(() => void look(), EVERY);
    return () => clearInterval(timer);
  });

  async function install() {
    if (!update || gameRunning || busy) return;
    try {
      if (!downloaded) {
        stage = "downloading";
        // Checks the download against the public key in tauri.conf.json.
        await update.download();
        downloaded = true;
      }
      // The game was started during the download: it's offered again once that closes.
      if (gameRunning) {
        stage = "offered";
        return;
      }
      stage = "installing";
      // Installing ends the helper at once, without its usual exit: every save goes out first.
      await flushSaves();
      await prepareUpdate().catch(() => {});
      await update.install();
      await relaunch();
    } catch {
      stage = "failed";
    }
  }

  const pressable =
    "transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] disabled:opacity-50";
</script>

{#if update}
  <div class="mb-5 rounded-md border-l-4 border-accent bg-raised px-4 py-3" role="status">
    {#if stage === "downloading"}
      <p>Downloading Fogroll Helper {update.version}…</p>
    {:else if stage === "installing"}
      <p>Installing Fogroll Helper {update.version}. The helper restarts when it's done.</p>
    {:else}
      <p>
        Fogroll Helper {update.version} is ready to install (you have {update.currentVersion}).
        {#if stage === "failed"}
          <span class="text-stain-text">The last try didn't finish; you can try again.</span>
        {/if}
      </p>
      <div class="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          class={`rounded-md bg-accent px-4 py-1.5 font-display text-lg font-semibold text-on-accent hover:bg-accent-hover ${pressable}`}
          disabled={gameRunning}
          onclick={() => void install()}
        >
          Install and restart
        </button>
        {#if gameRunning}
          <span class="text-sm text-quiet">
            Waits until Dead by Daylight closes, so a match is never interrupted.
          </span>
        {/if}
      </div>
    {/if}
  </div>
{/if}
