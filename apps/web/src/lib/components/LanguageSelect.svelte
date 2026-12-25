<script lang="ts" module>
  /** Which of the page's two fields was used last: that one says when a language doesn't load. */
  let used = $state.raw<string>();
</script>

<script lang="ts">
  import type { LanguageCode } from "@fogroll/schema/languages";
  import { onMount } from "svelte";
  import { language } from "#lib/data.svelte.ts";

  interface Props {
    /** A globe and the language's letters, for the header; otherwise a field with its label. */
    compact?: boolean;
  }

  let { compact = false }: Props = $props();

  const id = $props.id();
  const LABEL = "Names and perk texts in";
  const nameOf = (code: string | null) => language.all.find((l) => l.code === code)?.name ?? "";

  /**
   * Whether the list has every language yet, or only the one picked. Browsers go over the whole
   * list to draw the closed field, and load a font for each script in it: the first roll would
   * wait for that. So the rest comes when someone reaches for the field, or a while later.
   */
  let filled = $state(false);
  const fill = () => (filled = true);
  const listed = $derived(
    filled ? language.all : language.all.filter(({ code }) => code === language.picked),
  );

  function pick(code: LanguageCode) {
    used = id;
    void language.pick(code);
  }

  onMount(() => {
    language.start();
    const later = setTimeout(fill, 5000);
    return () => clearTimeout(later);
  });
</script>

{#snippet field(look: string)}
  <select
    aria-label="{LABEL}…"
    class={look}
    bind:value={() => language.picked, pick}
    onpointerenter={fill}
    onpointerdown={fill}
    onfocus={fill}
  >
    <!-- Heads the list, so whoever opens it from the globe sees what it's for. -->
    <optgroup label={LABEL}>
      {#each listed as { code, name } (code)}
        <option value={code} lang={code}>{name}</option>
      {/each}
    </optgroup>
  </select>
{/snippet}

{#snippet problem(look: string)}
  <p role="status" class={["text-sm text-stain-text empty:hidden", look]}>
    {#if language.failed && used === id}
      Couldn’t load the names in <span lang={language.failed}>{nameOf(language.failed)}</span>. Try
      again in a moment.
    {/if}
  </p>
{/snippet}

<!-- Without the words of any other language there's nothing to pick. -->
{#if language.all.length > 1}
  {#if compact}
    <!-- The narrowest phones have no room for it: the footer has the same field. -->
    <div class="relative max-[22rem]:hidden">
      <!-- The list is the browser's own, opened by the field that lies over the globe unseen. Safari
           keeps that field as wide as its text, which must not widen the page. -->
      <label
        class="relative flex h-10 min-w-10 items-center justify-center gap-1 overflow-hidden rounded-md px-2 text-quiet transition-[color,background-color] duration-150 ease-out hover:bg-raised hover:text-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent max-[24rem]:min-w-9"
        title="{LABEL} {nameOf(language.picked)}"
      >
        <svg
          viewBox="0 0 24 24"
          class="size-5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="8.6" />
          <path d="M3.4 12h17.2M12 3.4c4.8 4.6 4.8 12.6 0 17.2c-4.8-4.6-4.8-12.6 0-17.2z" />
        </svg>
        <span class="w-5 text-base uppercase max-sm:hidden" aria-hidden="true">
          {language.picked.slice(0, 2)}
        </span>
        {@render field("absolute inset-0 size-full cursor-pointer opacity-0")}
      </label>
      {@render problem(
        "absolute top-full right-0 z-20 mt-1 w-56 rounded-md border border-rule bg-raised px-3 py-2",
      )}
    </div>
  {:else}
    <div>
      <label class="flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
        {LABEL}
        {@render field(
          "w-44 max-w-full min-w-0 rounded-md border border-rule bg-raised px-2 py-1 text-ink focus:border-quiet",
        )}
      </label>
      {@render problem("mt-1.5")}
    </div>
  {/if}
{/if}
