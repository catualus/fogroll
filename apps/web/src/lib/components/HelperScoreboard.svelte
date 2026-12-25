<script lang="ts">
  import OverlayCard from "@fogroll/overlay/OverlayCard.svelte";
  import { MOONLIGHT } from "@fogroll/scene";
  import FogScene from "@fogroll/scene/FogScene.svelte";
  import { cardAtScoreboard, type Build } from "#lib/card-demo.svelte.ts";

  let { builds }: { builds: readonly Build[] } = $props();

  const view = $derived(
    cardAtScoreboard(
      builds.find((build) => build.character.role === "killer"),
      "Scoreboard: 3 kills? Ctrl+Alt+3 enters it",
    ),
  );

  /** What each fate looks like here: signs of our own, not the game's icons. */
  const SIGN = {
    // A meat hook.
    Sacrificed: "M13 2.5V8c3 .7 5 3 5 6a6 6 0 0 1-12 0v-2.5l3 2.5",
    // Out through a door.
    Escaped: "M13 3.5H5v17h8M10 12h10.5M16.5 8l4 4-4 4",
    // A skull.
    Killed:
      "M12 3c-5 0-8.3 3.2-8.3 7.4 0 2.7 1.3 4.5 3.3 5.8V20h10v-3.8c2-1.3 3.3-3.1 3.3-5.8C20.3 6.2 17 3 12 3ZM8.7 10.8h.01M15.3 10.8h.01M12 20v-3",
  } as const;

  /** The four survivors, then the killer, who has no fate: that row is yours. */
  const ROWS: { fate: keyof typeof SIGN | null; score: string }[] = [
    { fate: "Sacrificed", score: "14212" },
    { fate: "Escaped", score: "21530" },
    { fate: "Sacrificed", score: "9845" },
    { fate: "Killed", score: "16077" },
    { fate: null, score: "27310" },
  ];
</script>

<!--
  The end of a match: a scoreboard drawn here, with the names blacked out as the helper blacks them
  out and what it reads marked in amber, and the card saying what it made of that. They sit side by
  side where there's room, as on a PC's screen, and the scoreboard goes under the card where not.
-->
<div class="@container">
  <div
    class="drawn relative h-(--tall) [--tall:32rem] @xl:[--tall:22rem]"
    role="img"
    aria-label="A drawn end scoreboard. Of its four survivors two were sacrificed, one was killed and one escaped, and the killer's row is yours. The card in the corner says: {view
      .notice?.text}."
  >
    <div class="screen absolute inset-0 overflow-hidden">
      <FogScene
        class="size-full"
        seed={5}
        horizon={0.62}
        near="none"
        lights={[{ x: 0.74, y: 0.1, reach: 0.9, color: MOONLIGHT, strength: 1.1 }]}
        exposure={1.3}
        maxScale={1}
        still
      />
      <!-- Darker behind the scoreboard, as in the game, so its rows read over the woods. -->
      <div
        class="absolute inset-0 bg-linear-to-t from-[#05080a]/90 from-55% to-transparent @xl:bg-linear-to-r @xl:from-30% @xl:to-75%"
      ></div>
    </div>

    <div class="absolute inset-x-8 top-[11.5rem] font-display @xl:top-7 @xl:w-62">
      <p class="text-sm leading-none font-semibold tracking-wide text-ink">MATCH</p>
      <p class="mt-0.5 text-2xl leading-none font-bold tracking-wide text-stain">SCOREBOARD</p>
      <ul class="mt-3">
        {#each ROWS as { fate, score }, i (i)}
          <li class="flex items-center gap-3 border-t border-rule/60 py-1.75">
            <span
              class={[
                "grid size-8 shrink-0 place-items-center rounded-[3px]",
                fate && "outline outline-accent/80",
              ]}
            >
              {#if fate}
                <svg
                  viewBox="0 0 24 24"
                  class="size-6 text-ink"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d={SIGN[fate]} />
                </svg>
              {/if}
            </span>
            <span class="flex-1 leading-none">
              <span
                class={[
                  "flex h-4.5 w-32 items-center bg-black px-2 text-sm leading-none",
                  fate && "text-accent",
                ]}
              >
                {fate ?? "You"}
              </span>
              <span class="mt-1.5 flex items-center gap-1.5 text-sm leading-none">
                {#each { length: 4 }, perk (perk)}
                  <span class="size-2 rotate-45 bg-quiet/25"></span>
                {/each}
                <span class="ml-1 size-2.5 rounded-xs bg-quiet/25"></span>
                <span class="size-2.5 rounded-xs bg-quiet/25"></span>
                <!-- The game draws your own score in white, which is how the helper finds you. -->
                <span
                  class={[
                    "ml-auto tabular-nums",
                    fate ? "text-quiet/80" : "font-semibold text-white",
                  ]}
                >
                  {score}
                </span>
              </span>
            </span>
          </li>
        {/each}
      </ul>
    </div>

    <div
      class="absolute top-5 right-5 origin-top-right scale-75 @xs:top-6 @xs:right-6 @xs:scale-85 @2xl:top-7 @2xl:right-7 @2xl:scale-none"
    >
      <OverlayCard {view} animate={false} />
    </div>
  </div>
</div>

<style>
  .screen {
    border: 0.6rem solid #04070a;
    /* Clear of the faded edge, as on the card's picture above. */
    border-bottom: 2px solid transparent;
    border-radius: 1.4rem 1.4rem 0 0;
    mask-image: linear-gradient(to bottom, #000 72%, transparent);
  }
</style>
