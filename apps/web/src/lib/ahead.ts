/**
 * Gets the scripts and styles of the site's other main pages in the background, so that a tap on
 * one of them only has to draw it: sooner on a slow line, and without a connection, too.
 *
 * They're only put into the browser's cache, which keeps them for good, as their names change with
 * what's in them. Running them as well would save hardly any more time, and one that got lost on
 * the way would do harm: while the page stays open, its browser remembers which scripts it couldn't
 * get, and every link that needs one of them fails. The same goes for <link rel="preload">.
 */
import { waiting } from "./site.ts";

/**
 * How long nothing may have come over the line before the open page counts as having it all. A slow
 * phone computes for more than a second before it so much as asks for the pictures.
 */
const QUIET = 2000;
/** How long a file may take. On a line as slow as that it would only be in the way. */
const PATIENCE = 10_000;

/**
 * What each of the others needs that the open page doesn't, the likeliest page first, and of its
 * files the smallest. The build writes it into the page's HTML (scripts/pages-ahead.ts).
 */
let left: [string, ...string[]][] | undefined;
let busy = false;

/**
 * Goes on with what's left, one page after another, each once the open page has all it asked for.
 * Leaves it for visitors who told their browser to save data, and on the slowest lines.
 */
export async function loadAhead() {
  const { connection } = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  if (busy || connection?.saveData || connection?.effectiveType?.includes("2g")) return;
  left ??= JSON.parse(document.body.dataset.ahead ?? "[]") as [string, ...string[]][];
  busy = true;
  try {
    for (let files = left[0]; files; files = left[0]) {
      await quiet();
      const [first, ...others] = files;
      await load(first);
      if (await kept(first)) {
        await Promise.all(others.map(load));
        left.shift();
      } else {
        // As in Safari's private windows: all of it would be loaded again when it's needed.
        left = [];
      }
    }
  } catch {
    // The connection is gone, say. The next page change goes on with it, or having one again.
  }
  busy = false;
}

/** Until nothing has come over the line for a while, and the page isn't waiting for its data. */
const quiet = () =>
  new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const again = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (waiting()) return again();
        arrivals.disconnect();
        resolve();
      }, QUIET);
    };
    const arrivals = new PerformanceObserver(again);
    arrivals.observe({ type: "resource" });
    again();
  });

/** Loads a file to its end, without which it isn't kept, and after whatever else is wanted. */
async function load(file: string) {
  // Phones from before 2022 can't set such a limit: there it takes as long as it takes.
  const response = await fetch(file, { priority: "low", signal: AbortSignal.timeout?.(PATIENCE) });
  await response.arrayBuffer();
  if (!response.ok) throw new Error(`${file} didn't load (HTTP ${response.status}).`);
}

/** Whether the browser still has a file that it has just loaded. */
const kept = (file: string) =>
  fetch(file, { cache: "only-if-cached", mode: "same-origin" }).then(
    ({ ok }) => ok,
    () => false,
  );
