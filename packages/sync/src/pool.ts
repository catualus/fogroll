/**
 * Small concurrency helpers for the icon job: a worker pool for CPU work, and a limiter that
 * keeps network requests to a few at a time with a pause after each.
 */

/**
 * Calls `fn` on every item with at most `limit` calls in flight, and returns the results in the
 * items' order (whatever order they finish in). A rejection stops nothing already running and is
 * thrown once every worker has stopped; callers that must not fail catch inside `fn`.
 */
export async function mapConcurrent<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError(`limit must be ≥ 1: ${limit}`);
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index] as T, index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Returns `run(task)`, which runs at most `slots` tasks at once; a slot is reused only `gapMs`
 * after its last task settled. With 4 slots and 750 ms, a server sees at most 4 requests at a
 * time and a short pause on each connection between them.
 */
export function createLimiter(slots: number, gapMs: number) {
  if (!Number.isInteger(slots) || slots < 1) throw new RangeError(`slots must be ≥ 1: ${slots}`);
  let free = slots;
  const waiting: (() => void)[] = [];
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else free += 1;
  };
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (free > 0) free -= 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      setTimeout(release, gapMs);
    }
  };
}
