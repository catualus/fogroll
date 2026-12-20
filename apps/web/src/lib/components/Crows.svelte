<script lang="ts">
  interface Props {
    /** Bump to send the crows up again; 0 shows none. */
    flight: number;
  }

  let { flight }: Props = $props();

  /** Where each crow starts (left, bottom) and where it flies to. */
  const CROWS = [
    {
      left: "14%",
      bottom: "2rem",
      dx: "-14rem",
      dy: "-16rem",
      r: "-18deg",
      d: "0ms",
      size: "w-9",
      flip: true,
    },
    {
      left: "26%",
      bottom: "1rem",
      dx: "9rem",
      dy: "-20rem",
      r: "12deg",
      d: "60ms",
      size: "w-11",
      flip: false,
    },
    {
      left: "38%",
      bottom: "3rem",
      dx: "22rem",
      dy: "-14rem",
      r: "8deg",
      d: "120ms",
      size: "w-8",
      flip: false,
    },
    {
      left: "20%",
      bottom: "4.5rem",
      dx: "-6rem",
      dy: "-22rem",
      r: "-8deg",
      d: "170ms",
      size: "w-7",
      flip: true,
    },
  ];
</script>

<!--
  Crows startled off the stage when a roll begins: the same few, scattering in different
  directions, flapping as they go. Their sky reaches well above the stage and is clipped at its
  sides, so a crow never widens the page. Decorative; hidden when motion is reduced.
-->
{#key flight}
  {#if flight > 0}
    <span
      aria-hidden="true"
      class="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[44rem] overflow-hidden"
    >
      {#each CROWS as crow, i (i)}
        <svg
          viewBox="0 0 40 24"
          class={["crow absolute text-[#040606]", crow.size, crow.flip && "-scale-x-100"]}
          style:left={crow.left}
          style:bottom={crow.bottom}
          style:--dx={crow.dx}
          style:--dy={crow.dy}
          style:--r={crow.r}
          style:--d={crow.d}
          fill="currentColor"
        >
          <path
            d="M3 17.5 7.5 15C11 11.6 18 10.3 25.5 11.6l4.2-1.6 5.8 2.1-5.6 1.4C26.5 16.3 18.5 17.6 12 16.4L5.5 19.8z"
          />
          <path class="wing" d="M14.5 12.4C17 5.6 22.8 1.3 30.5 1.6 25 4.3 21.7 8.4 21 12z" />
        </svg>
      {/each}
    </span>
  {/if}
{/key}
