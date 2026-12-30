<script lang="ts">
  /**
   * A tab list. The parent renders the panels, each with id `{prefix}-panel-{tab.id}`,
   * role="tabpanel" and aria-labelledby `{prefix}-tab-{tab.id}`. Arrow keys, Home and End move
   * between tabs (automatic activation: the panels are cheap to show).
   */
  import { focusOn } from "@fogroll/theme/focus.ts";

  interface Tab {
    id: string;
    label: string;
    /** Shown after the label, e.g. "51". */
    count?: string;
  }

  interface Props {
    tabs: Tab[];
    selected: string;
    prefix: string;
    label: string;
  }

  let { tabs, selected = $bindable(), prefix, label }: Props = $props();

  let list: HTMLDivElement | undefined = $state();

  function move(event: KeyboardEvent) {
    // The browser's own: Alt and an arrow goes back a page.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const at = tabs.findIndex((tab) => tab.id === selected);
    const next =
      event.key === "ArrowRight"
        ? (at + 1) % tabs.length
        : event.key === "ArrowLeft"
          ? (at - 1 + tabs.length) % tabs.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? tabs.length - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    selected = tabs[next]!.id;
    focusOn(list?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]);
  }
</script>

<!-- Tabs that don't fit go on to a second row: off the edge, nothing would say they're there. -->
<div
  bind:this={list}
  role="tablist"
  aria-label={label}
  tabindex="-1"
  class="flex flex-wrap gap-x-1 shadow-[inset_0_-1px_0_var(--rule)]"
  onkeydown={move}
>
  {#each tabs as tab (tab.id)}
    {const active = $derived(tab.id === selected)}
    <button
      type="button"
      role="tab"
      id="{prefix}-tab-{tab.id}"
      aria-selected={active}
      aria-controls={active ? `${prefix}-panel-${tab.id}` : undefined}
      tabindex={active ? 0 : -1}
      class={[
        "shrink-0 border-b-2 px-3 pt-1 pb-2 font-display text-lg transition-colors",
        active ? "border-accent text-ink" : "border-transparent text-quiet hover:text-ink",
      ]}
      onclick={() => (selected = tab.id)}
    >
      {tab.label}
      {#if tab.count}
        <span class="ml-0.5 text-base text-quiet tabular-nums">{tab.count}</span>
      {/if}
    </button>
  {/each}
</div>
