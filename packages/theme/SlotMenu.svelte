<script lang="ts" module>
  export interface SlotMenuItem {
    label: string;
    /** A line under the label: what it does, in a few words. */
    hint?: string;
    /** Drawn in the killer red, for the one that can't be taken back in a click. */
    danger?: boolean;
    action: () => void;
  }
</script>

<script lang="ts">
  /**
   * The menu a rolled slot opens on right-click, and in the desktop helper on a click or Enter
   * too: re-roll it, keep it, avoid it for now, or ban it. One at a time. The site's roller also
   * has one for sharing the build, and on phones one for all its other actions.
   */
  import { tick } from "svelte";
  import { focusOn, focusOpener } from "./focus.ts";

  let items = $state.raw<SlotMenuItem[]>([]);
  let title = $state("");
  let titleLang = $state<string>();
  /** What a screen reader calls the menu: its heading, or else what the button for it says. */
  let label = $state("");
  let at = $state({ x: 0, y: 0 });
  let open = $state(false);
  let menu: HTMLDivElement | undefined = $state();
  let returnTo: HTMLElement | null = null;

  /**
   * Opens at a point in the window (the pointer, or the focused slot's corner). The heading is what
   * the menu is about, with the language of a name; leave it empty when the button that opened it
   * says so already.
   */
  export async function show(
    heading: string,
    list: SlotMenuItem[],
    x: number,
    y: number,
    lang?: string,
  ) {
    focusOpener();
    returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    title = heading;
    titleLang = lang;
    label = heading || (returnTo?.getAttribute("aria-label") ?? returnTo?.textContent.trim() ?? "");
    items = list;
    at = { x, y };
    open = true;
    await tick();
    if (!menu) return;
    // Kept inside the window, flipping to the other side of the point when it would spill.
    const { width, height } = menu.getBoundingClientRect();
    at = {
      x: x + width > innerWidth - 8 ? Math.max(8, x - width) : x,
      y: y + height > innerHeight - 8 ? Math.max(8, y - height) : y,
    };
    focusOn(menu.querySelector<HTMLElement>("[role=menuitem]"));
  }

  function close(restore = true) {
    if (!open) return;
    open = false;
    if (restore) focusOn(returnTo, { preventScroll: true });
  }

  function choose(item: SlotMenuItem) {
    close();
    item.action();
  }

  function onKeydown(event: KeyboardEvent) {
    const buttons = [...(menu?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const now = buttons.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => focusOn(buttons[(i + buttons.length) % buttons.length]);
    if (event.key === "Escape") close();
    else if (event.key === "ArrowDown") go(now + 1);
    else if (event.key === "ArrowUp") go(now - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(buttons.length - 1);
    else if (event.key === "Tab") close();
    else return;
    event.preventDefault();
  }
</script>

<svelte:window
  onpointerdowncapture={(event) => {
    if (open && !(event.target instanceof Node && menu?.contains(event.target))) close(false);
  }}
  onblur={() => close(false)}
  onresize={() => close(false)}
  onscrollcapture={(event) => {
    // Not for the menu's own scrolling, which a very low window gives it.
    if (!(event.target instanceof Node && menu?.contains(event.target))) close(false);
  }}
/>

{#if open}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    bind:this={menu}
    role="menu"
    tabindex="-1"
    aria-label={label}
    class="fixed z-50 max-h-[calc(100dvh-1rem)] not-supports-[height:1dvh]:max-h-[calc(100%-1rem)] w-64 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-lg border border-rule bg-raised p-1 shadow-[0_12px_32px_-8px_rgb(0_0_0/0.7)]"
    style:left="{at.x}px"
    style:top="{at.y}px"
    onkeydown={onKeydown}
    oncontextmenu={(event) => event.preventDefault()}
  >
    {#if title}
      <p
        class="truncate px-3 pt-1.5 pb-1 font-display text-base text-quiet"
        lang={titleLang}
        translate="no"
      >
        {title}
      </p>
    {/if}
    {#each items as item (item.label)}
      <button
        type="button"
        role="menuitem"
        class={[
          "block w-full rounded-md px-3 py-1.5 text-left outline-none hover:bg-lifted focus-visible:bg-lifted pointer-coarse:py-2.75",
          item.danger ? "text-stain-text" : "text-ink",
        ]}
        onclick={() => choose(item)}
      >
        <span class="block font-display text-lg leading-tight">{item.label}</span>
        {#if item.hint}
          <span class="block text-sm leading-snug text-quiet">{item.hint}</span>
        {/if}
      </button>
    {/each}
  </div>
{/if}
