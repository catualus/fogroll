<script lang="ts">
  /**
   * A button for something that can't be taken back: the first press asks, a second press within
   * a few seconds does it. No dialog in the way, and a stray click does nothing.
   */
  import type { ClassValue } from "svelte/elements";

  let {
    label,
    ask,
    class: className,
    onconfirm,
  }: {
    label: string;
    /** What it says once armed, as a question: "Clear all 12?" */
    ask: string;
    class?: ClassValue;
    onconfirm: () => void;
  } = $props();

  let armed = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function press() {
    clearTimeout(timer);
    if (armed) {
      armed = false;
      onconfirm();
      return;
    }
    armed = true;
    timer = setTimeout(() => (armed = false), 4000);
  }

  $effect(() => () => clearTimeout(timer));
</script>

<button
  type="button"
  class={[className, armed && "text-ink! decoration-accent!"]}
  onclick={press}
  onblur={() => {
    clearTimeout(timer);
    armed = false;
  }}
>
  {armed ? ask : label}
</button>
<span class="sr-only" aria-live="polite">{armed ? `${ask} Press again to confirm.` : ""}</span>
