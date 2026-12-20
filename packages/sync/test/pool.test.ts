import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { createLimiter, mapConcurrent } from "../src/pool.ts";

describe("mapConcurrent", () => {
  it("returns results in the items' order, whatever order they finish in", async () => {
    const delays = [30, 5, 20, 1, 10];
    const out = await mapConcurrent(delays, 3, async (ms, i) => {
      await sleep(ms);
      return `${i}:${ms}`;
    });
    expect(out).toEqual(["0:30", "1:5", "2:20", "3:1", "4:10"]);
  });

  it("never runs more than the limit at once", async () => {
    let running = 0;
    let peak = 0;
    await mapConcurrent(
      Array.from({ length: 20 }, (_, i) => i),
      4,
      async () => {
        running += 1;
        peak = Math.max(peak, running);
        await sleep(2);
        running -= 1;
      },
    );
    expect(peak).toBe(4);
  });

  it("handles an empty list and a limit above the item count", async () => {
    expect(await mapConcurrent([], 8, async () => 1)).toEqual([]);
    expect(await mapConcurrent([1, 2], 8, async (n) => n * 2)).toEqual([2, 4]);
  });

  it("rejects a limit below one", async () => {
    await expect(mapConcurrent([1], 0, async (n) => n)).rejects.toThrow(RangeError);
  });
});

describe("createLimiter", () => {
  it("keeps at most `slots` tasks running", async () => {
    const run = createLimiter(2, 0);
    let running = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 10 }, () =>
        run(async () => {
          running += 1;
          peak = Math.max(peak, running);
          await sleep(3);
          running -= 1;
        }),
      ),
    );
    expect(peak).toBe(2);
  });

  it("waits the gap before reusing a slot", async () => {
    const run = createLimiter(1, 40);
    const starts: number[] = [];
    await Promise.all(
      [0, 1, 2].map(() =>
        run(async () => {
          starts.push(performance.now());
        }),
      ),
    );
    // Timers can fire a hair early; allow a few ms.
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(35);
    expect(starts[2]! - starts[1]!).toBeGreaterThanOrEqual(35);
  });

  it("frees the slot when a task fails", async () => {
    const run = createLimiter(1, 0);
    await expect(run(async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(await run(async () => "next")).toBe("next");
  });
});
