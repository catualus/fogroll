<script lang="ts">
  interface Props {
    /** What the slot holds, for screen readers: "character", "perk 2", ... */
    label: string;
    locked: boolean;
    onToggleLock: () => void;
    onReroll: () => void;
  }

  let { label, locked, onToggleLock, onReroll }: Props = $props();

  const iconButton =
    "inline-flex size-9 items-center justify-center rounded-md transition-[color,background-color,transform] duration-150 ease-out hover:bg-raised active:scale-[0.94]";
</script>

<div class="flex shrink-0 gap-0.5">
  <button
    type="button"
    class={[
      iconButton,
      "text-quiet hover:text-ink disabled:pointer-events-none disabled:opacity-35",
    ]}
    aria-label={`Re-roll ${label}`}
    title="Re-roll this slot"
    disabled={locked}
    onclick={onReroll}
  >
    <svg
      viewBox="0 0 20 20"
      class="size-[18px]"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      aria-hidden="true"
    >
      <path
        d="M16 10a6 6 0 1 1-1.76-4.24M16 4v3.5h-3.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  </button>
  <button
    type="button"
    class={[iconButton, locked ? "text-accent" : "text-quiet hover:text-ink"]}
    aria-label={`Lock ${label}`}
    aria-pressed={locked}
    title={locked ? "Unlock: rolls will change this slot" : "Lock: rolls keep this slot"}
    onclick={onToggleLock}
  >
    <svg
      viewBox="0 0 20 20"
      class="size-[18px]"
      fill={locked ? "currentColor" : "none"}
      stroke="currentColor"
      stroke-width="1.7"
      aria-hidden="true"
    >
      <rect x="4.5" y="9" width="11" height="8" rx="1.5" />
      <path
        d={locked ? "M7 9V6.5a3 3 0 0 1 6 0V9" : "M7 9V6.5a3 3 0 0 1 5.8-1.1"}
        fill="none"
        stroke-linecap="round"
      />
    </svg>
  </button>
</div>
