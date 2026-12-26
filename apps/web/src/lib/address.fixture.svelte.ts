// For address.test.ts, which has no SvelteKit and no page around it.

let type = $state<string | null>(null);

/** SvelteKit's word on the page change under way, set by hand. */
export const navigating = {
  get type() {
    return type;
  },
  set type(now) {
    type = now;
  },
};

/** Runs an effect as a page would; returns what ends it. */
export function effect(run: () => void) {
  return $effect.root(() => {
    $effect(run);
  });
}
