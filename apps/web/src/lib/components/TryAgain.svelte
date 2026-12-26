<script lang="ts">
  /**
   * Says why something didn't load, with a button to try again. It belongs on the page while that's
   * still awaited: there's nothing to see of it then, but screen readers hear its words as they come.
   */
  import type { Retry } from "#lib/retry.svelte.ts";

  interface Props {
    retry: Retry;
    /** What didn't load, where the page doesn't say so already: “The perks didn’t load.” */
    lost?: string;
    /** What happens once the site can be reached again: “the perks come by themselves”. */
    later: string;
    /** Looks like the roller's other notices. */
    boxed?: boolean;
  }

  let { retry, lost = "", later, boxed = false }: Props = $props();

  const words = $derived(
    retry.trouble === "unreachable"
      ? `Fogroll can’t be reached. Check your connection: ${later} once it’s back.`
      : `${lost} Trying again usually helps.`.trim(),
  );
</script>

<!-- Left and gone back to, the page may come from the browser's memory, as it was then: it had stopped
     trying, or the site can be reached by now. -->
<svelte:window
  ononline={() => retry.hurry()}
  onpageshow={({ persisted }) => {
    if (persisted) retry.start();
  }}
/>

{#if retry.trouble}
  <div
    class={boxed
      ? "mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border-l-4 border-accent bg-raised px-4 py-3 sm:mt-5 sm:w-fit"
      : "max-w-[60ch] text-quiet"}
  >
    <p>{words}</p>
    <button
      type="button"
      class={[
        "rounded-md font-display active:scale-[0.97]",
        boxed
          ? "-ml-2.5 min-w-20 px-2.5 py-1.5 text-left text-lg text-ink underline underline-offset-4 transition-transform duration-150 ease-out"
          : "mt-5 min-w-32 bg-accent px-4 py-1.5 text-xl font-semibold text-on-accent transition-[background-color,transform] duration-150 ease-out hover:bg-accent-hover",
      ]}
      onclick={() => retry.start()}
    >
      {retry.trying ? "Trying…" : "Try again"}
    </button>
  </div>
{/if}
<p class="sr-only" role="status">
  {retry.trouble ? (retry.trying ? "Trying again." : words) : ""}
</p>
