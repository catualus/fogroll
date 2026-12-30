<script lang="ts">
  import type { ComponentProps } from "svelte";
  import { iconUrl, language, type Icons } from "../data.svelte.ts";
  import type { RosterEntry } from "../roster.ts";
  import OtherSide from "./OtherSide.svelte";
  import Portrait from "./Portrait.svelte";

  /**
   * link:   each tile is a link (the roster wall).
   * toggle: each tile is a pressed/unpressed button (owned characters).
   * pick:   each tile is a button that chooses that character.
   */
  type Mode =
    | { kind: "link"; href: (entry: RosterEntry) => string }
    | {
        kind: "toggle";
        pressed: (entry: RosterEntry) => boolean;
        onToggle: (entry: RosterEntry) => void;
      }
    | { kind: "pick"; current: string | null; onPick: (entry: RosterEntry) => void };

  interface Props {
    entries: RosterEntry[];
    icons: Icons;
    mode: Mode;
    /** Said when the filter leaves nothing. */
    empty?: string;
    /** The way to what the same search finds on the other side, if anything. */
    elsewhere?: ComponentProps<typeof OtherSide>;
  }

  let { entries, icons, mode, empty = "No one matches.", elsewhere }: Props = $props();

  const tile =
    "group relative flex h-full flex-col overflow-hidden rounded-md border text-left transition-[border-color,background-color,transform] duration-150 ease-out active:scale-[0.97]";
</script>

{#if entries.length === 0}
  <div class="py-8">
    <p class="text-quiet italic">{empty}</p>
    {#if elsewhere}<OtherSide {...elsewhere} />{/if}
  </div>
{:else}
  <!-- With large text or a zoomed page there are still two in a row, narrower than usual, for as
       long as a name has room; then one. In narrow tiles the chapter takes a second line too. -->
  <ul class="@container grid grid-cols-[repeat(auto-fill,minmax(min(8.5rem,47%),1fr))] gap-2.5">
    {#each entries as entry (entry.character.id)}
      {const character = $derived(entry.character)}
      {const chapter = $derived(entry.chapter)}
      {const off = $derived(mode.kind === "toggle" && !mode.pressed(entry))}
      {const current = $derived(mode.kind === "pick" && mode.current === character.id)}
      {#snippet body()}
        <!-- Only the picture dims when not owned; the words keep full contrast. -->
        <span
          class={[
            "relative block aspect-square transition-[opacity,filter] duration-150",
            character.role === "killer" ? "light-killer" : "light-survivor",
            off && "opacity-50 grayscale group-hover:opacity-80",
          ]}
        >
          <!-- The side's light, brighter on hover and on the chosen one. -->
          <span
            class={[
              "glow absolute inset-x-0 -bottom-1/4 h-full transition-opacity duration-200",
              current ? "opacity-100" : "opacity-45 group-hover:opacity-90",
            ]}
          ></span>
          <Portrait
            src={iconUrl(icons.characters[character.id])}
            class="relative size-full pt-2"
            loading="lazy"
          />
          {#if mode.kind === "toggle"}
            <!-- The state in words too, so it never rests on colour alone. -->
            <span
              class={[
                "absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full border text-[11px]",
                off
                  ? "border-rule bg-paper/80 text-transparent"
                  : "border-accent bg-accent text-on-accent",
              ]}
            >
              <svg
                viewBox="0 0 12 12"
                class="size-3"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <path d="m2.5 6.2 2.3 2.3 4.7-5" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </span>
          {/if}
        </span>
        <span class="relative block border-t border-rule px-2.5 pt-1.5 pb-2">
          <span
            class="block font-display text-lg leading-tight font-semibold wrap-break-word text-ink"
            lang={language.shown}
            translate="no"
          >
            {character.name}
          </span>
          <span
            class="block truncate text-xs text-quiet italic @max-[17.5rem]:wrap-break-word @max-[17.5rem]:whitespace-normal"
            lang={off || character.dlcId === null ? undefined : language.shown}
            translate="no"
          >
            {off ? "Not owned" : chapter}
          </span>
        </span>
      {/snippet}
      <li>
        {#if mode.kind === "link"}
          <a
            href={mode.href(entry)}
            class={[tile, "border-rule bg-raised hover:border-quiet hover:bg-lifted"]}
          >
            {@render body()}
          </a>
        {:else if mode.kind === "toggle"}
          <button
            type="button"
            aria-pressed={!off}
            class={[
              tile,
              "w-full",
              off
                ? "border-dashed border-rule bg-paper hover:border-quiet"
                : "border-tile-rim bg-raised hover:border-quiet hover:bg-lifted",
            ]}
            onclick={() => mode.onToggle(entry)}
          >
            {@render body()}
          </button>
        {:else}
          <button
            type="button"
            aria-current={current ? "true" : undefined}
            class={[
              tile,
              "w-full",
              current
                ? "border-accent bg-lifted"
                : "border-rule bg-raised hover:border-quiet hover:bg-lifted",
            ]}
            onclick={() => mode.onPick(entry)}
          >
            {@render body()}
          </button>
        {/if}
      </li>
    {/each}
  </ul>
{/if}
