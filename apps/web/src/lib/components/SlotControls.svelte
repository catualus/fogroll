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
    "relative inline-flex size-9 items-center justify-center rounded-md transition-[color,background-color,transform] duration-150 ease-out hover:bg-raised active:scale-[0.94] after:absolute after:-inset-y-1 after:content-['']";
  // The buttons look 36 px but answer taps over 44 × 44: each grows 7 px away from the other
  // and 1 px into the gap between them, so the two areas meet without overlapping.
  const reachLeft = "after:-left-[7px] after:-right-px";
  const reachRight = "after:-left-px after:-right-[7px]";
</script>

<div class="flex shrink-0 gap-0.5">
  <button
    type="button"
    class={[
      iconButton,
      reachLeft,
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
    class={[iconButton, reachRight, locked ? "text-accent" : "text-quiet hover:text-ink"]}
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
