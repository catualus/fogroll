<script lang="ts" module>
  export type Page =
    "run" | "streak" | "scoreboard" | "overlay" | "phone" | "sync" | "hotkeys" | "history";
</script>

<script lang="ts">
  import type { Helper } from "./helper.svelte.ts";
  import type { Motion } from "./motion.svelte.ts";

  interface Props {
    page: Page;
    helper: Helper;
    motion: Motion;
    onpage: (page: Page) => void;
  }
  let { page, helper, motion, onpage }: Props = $props();

  const PAGES: { id: Page; label: string; path: string }[] = [
    // A die: rolling the loadout.
    {
      id: "run",
      label: "Run",
      path: "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01",
    },
    // A flame: the streak and its rules.
    {
      id: "streak",
      label: "Streak",
      path: "M12 3c3.5 4 5.5 7 5.5 10.2A5.5 5.5 0 0 1 12 18.7a5.5 5.5 0 0 1-5.5-5.5c0-1.9.8-3.6 2.3-5.4.4 1.6 1.2 2.6 2.4 3C11 8.7 11.2 5.8 12 3Z",
    },
    // A list of results, a skull's eyes at its head: the end scoreboard.
    {
      id: "scoreboard",
      label: "Scoreboard",
      path: "M5 4h14v16H5ZM8 10h8M8 13.5h8M8 17h5M9.5 6.8h.01M14.5 6.8h.01",
    },
    // A screen with a card in its corner.
    {
      id: "overlay",
      label: "Overlay",
      path: "M3.5 5h17v11h-17ZM9 20h6M12 16v4M14 7.5h4.5v3H14Z",
    },
    // A phone.
    {
      id: "phone",
      label: "Phone",
      path: "M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3ZM10.5 18h3",
    },
    // Two arrows chasing each other round: kept in step.
    {
      id: "sync",
      label: "Sync",
      path: "M19.5 12a7.5 7.5 0 0 1-13 5.1M4.5 12a7.5 7.5 0 0 1 13-5.1M17.5 3.5v3.4h-3.4M6.5 20.5v-3.4h3.4",
    },
    {
      id: "hotkeys",
      label: "Hotkeys",
      path: "M3 7h18v10H3ZM6.5 10h1M10 10h1M13.5 10h1M17 10h.5M7.5 13.5h9",
    },
    {
      id: "history",
      label: "History",
      path: "M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v3h3M12 8v4.2l2.8 1.8",
    },
  ];
  const STORE_NAMES = { steam: "Steam", epic: "Epic Games", microsoft: "Microsoft Store" };
  const gameLabel = $derived(
    helper.game.running
      ? `Dead by Daylight is running${helper.game.store ? ` (${STORE_NAMES[helper.game.store]})` : ""}`
      : "Dead by Daylight isn't running",
  );
</script>

<!--
  The app's spine, as in other game companions: one page per job, the game's state at its foot.
-->
<div
  class="flex h-full w-[76px] flex-col items-center overflow-x-hidden overflow-y-auto border-r border-rule bg-sunk py-3 [scrollbar-width:none] short:py-2 cramped:[scrollbar-width:thin]"
>
  <svg viewBox="0 0 32 32" class="size-9 shrink-0 short:size-7" aria-hidden="true">
    <path
      d="M16 3.5 28.5 16 16 28.5 3.5 16Z"
      fill="var(--tile)"
      stroke="var(--ink)"
      stroke-width="2"
      stroke-linejoin="round"
    />
    <path
      d="M16 9.5c2.6 3 3.6 5.1 3.6 6.9a3.6 3.6 0 0 1-7.2 0c0-1.8 1-3.9 3.6-6.9Z"
      fill="var(--accent)"
    />
    <path
      d="M5.5 21.5h9M17.5 21.5h9M9 24.5h14"
      stroke="var(--quiet)"
      stroke-width="1.6"
      stroke-linecap="round"
    />
  </svg>

  <nav aria-label="Helper" class="mt-5 w-full short:mt-3">
    <ul class="flex flex-col gap-1 short:gap-0.5">
      {#each PAGES as item (item.id)}
        {const current = $derived(page === item.id)}
        <li class="relative px-2">
          {#if current}
            <span class="absolute inset-y-2 left-0 w-[3px] rounded-r bg-accent" aria-hidden="true"
            ></span>
          {/if}
          <button
            type="button"
            aria-current={current ? "page" : undefined}
            class={[
              "flex w-full flex-col items-center gap-1 rounded-md py-2 short:py-1.5 font-display text-[0.8rem] leading-none font-medium tracking-wide transition-[color,background-color,transform] duration-150 ease-out active:scale-[0.96]",
              current ? "bg-lifted text-ink" : "text-quiet hover:bg-raised hover:text-ink",
            ]}
            onclick={() => onpage(item.id)}
          >
            <svg
              viewBox="0 0 24 24"
              class={["size-6 short:size-5", current && "text-accent"]}
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d={item.path} />
            </svg>
            {item.label}
          </button>
        </li>
      {/each}
    </ul>
  </nav>

  <div class="mt-auto flex w-full flex-col items-center gap-3 px-2 pt-3 short:gap-2">
    <button
      type="button"
      aria-pressed={motion.on}
      title={motion.on ? "Fog and animation are on" : "Fog and animation are off"}
      class="flex w-full flex-col items-center gap-1 rounded-md py-2 short:py-1.5 font-display text-[0.8rem] leading-none font-medium tracking-wide text-quiet transition-[color,background-color] duration-150 ease-out hover:bg-raised hover:text-ink"
      onclick={() => motion.toggle()}
    >
      <svg
        viewBox="0 0 24 24"
        class="size-6 short:size-5"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path
          d="M3 9c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0M3 14c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0"
        />
        {#if !motion.on}<path d="M4 4l16 16" />{/if}
      </svg>
      Motion
    </button>
    <p class="flex flex-col items-center gap-1.5" role="status" title={gameLabel}>
      <span
        class={[
          "size-2.5 rounded-full",
          helper.game.running
            ? "bg-win shadow-[0_0_8px_var(--win)]"
            : "border border-quiet bg-transparent",
        ]}
        aria-hidden="true"
      ></span>
      <span class="font-display text-[0.8rem] leading-none text-quiet">
        <span class="sr-only">{gameLabel}</span>
        <span aria-hidden="true">{helper.game.running ? "In game" : "No game"}</span>
      </span>
    </p>
  </div>
</div>
