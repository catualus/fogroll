<script lang="ts">
  import type { Helper } from "./helper.svelte.ts";
  import type { LanguageChoice } from "./settings.ts";

  let { helper }: { helper: Helper } = $props();

  const language = $derived(helper.language);
  const nameOf = (code: string) => language.all.find((l) => l.code === code)?.name ?? "";
  /** What it says while the player hasn't picked one: where the language is from, and which it is. */
  const same = $derived(
    `Same as ${language.fromGame ? "the game" : "Windows"} (${
      language.own ? nameOf(language.own) : "not available, so English"
    })`,
  );

  /**
   * The list starts with the picked one alone: to draw the closed field, the window goes over the
   * whole list and loads a font for each script in it.
   */
  let filled = $state(false);
  const fill = () => (filled = true);
  const listed = $derived(
    filled ? language.all : language.all.filter(({ code }) => code === language.choice),
  );
</script>

<!-- Without the names of any other language there's nothing to pick. -->
{#if language.all.length > 1}
  <div class="mt-2">
    <label class="flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
      Names of characters, perks and items in
      <select
        class="w-60 max-w-full min-w-0 rounded-md border border-rule bg-raised px-2 py-1 text-ink focus:border-quiet"
        bind:value={() => language.choice, (choice: LanguageChoice) => language.pick(choice)}
        onpointerenter={fill}
        onpointerdown={fill}
        onfocus={fill}
      >
        <option value="game">{same}</option>
        {#each listed as { code, name } (code)}
          <option value={code} lang={code}>{name}</option>
        {/each}
      </select>
    </label>
    <p role="status" class="mt-1.5 text-stain-text empty:hidden">
      {#if language.failed}
        Couldn’t load the names in <span lang={language.wanted}>{nameOf(language.wanted)}</span>.
        <button
          type="button"
          class="underline underline-offset-4 hover:text-ink"
          onclick={() => language.again()}
        >
          Try again
        </button>
      {/if}
    </p>
  </div>
{/if}
