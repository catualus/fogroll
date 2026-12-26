<script lang="ts">
  import ChangeList from "./ChangeList.svelte";
  import type { News } from "./news.svelte.ts";

  let { news }: { news: News } = $props();
</script>

<!-- Once after an update, in the place of the first-run guide. The button comes last, as a screen
     reader goes through it, and stands beside the title, where it takes no line of its own. -->
<section
  aria-labelledby="news-title"
  class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-xl border border-accent/40 bg-raised/80 px-5 py-4 shadow-[0_1px_0_0_rgb(255_255_255/0.03)_inset]"
>
  <h2 id="news-title" class="font-display text-2xl font-semibold">What's new in {news.version}</h2>
  <div class="col-span-2 row-start-2 mt-2"><ChangeList changes={news.changes} /></div>
  <button
    type="button"
    class="col-start-2 row-start-1 rounded-md border border-rule px-3 py-1.5 font-display text-base font-medium transition-[color,background-color,border-color,transform] duration-150 ease-out hover:border-quiet hover:bg-lifted active:scale-[0.97]"
    onclick={() => news.putAway()}
  >
    Got it
  </button>
</section>
