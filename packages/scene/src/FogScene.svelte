<!--
  The night scene in a canvas: decoration only, hidden from screen readers and never in the way
  of a click. Size it with `class`; it fills whatever box it's given.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { createScene, type Scene, type SceneOptions } from "./scene.ts";

  interface Props extends SceneOptions {
    class?: string;
  }

  let { class: className = "", ...options }: Props = $props();
  let scene: Scene | undefined;

  function attach(canvas: HTMLCanvasElement) {
    scene = createScene(
      canvas,
      untrack(() => ({ ...options })),
    );
    return () => {
      scene?.destroy();
      scene = undefined;
    };
  }

  $effect(() => {
    const next = { ...options };
    untrack(() => scene?.update(next));
  });
</script>

<canvas aria-hidden="true" class={["pointer-events-none block", className]} {@attach attach}
></canvas>
