<script lang="ts">
  import { focusOn } from "@fogroll/theme/focus.ts";
  import { tick } from "svelte";

  /** For a search that finds nothing on the side on show, but something on the other one. */
  interface Props {
    /** How many it finds there. */
    count: number;
    /** What they are, for one of them: "killer" or "survivor perk". */
    what: string;
    /** The element id of the other side's tab, which has the focus once this button is gone. */
    tab: string;
    onShow: () => void;
  }

  let { count, what, tab, onShow }: Props = $props();

  async function show() {
    // Asked for first: once that side is on show, `tab` names this one's.
    const shown = document.getElementById(tab);
    onShow();
    await tick();
    focusOn(shown);
  }
</script>

{#if count > 0}
  <button
    type="button"
    class="mt-2 block rounded text-left text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent"
    onclick={show}
  >
    Show {count} matching {what}{count === 1 ? "" : "s"}
  </button>
{/if}
