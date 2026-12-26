import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Retry } from "./retry.svelte.ts";

/** The site as an open page sees it: what comes back, what was asked for, and how often it loaded. */
class Site {
  /** A status, "gone" without a connection, or "silent" when nothing ever comes back. */
  answer: number | "gone" | "silent" = 200;
  asked: string[] = [];
  loads = 0;

  fetch = async (address: string, { method, cache, signal }: RequestInit) => {
    this.asked.push(`${method} ${address} ${cache}`);
    if (this.answer === "gone") throw new TypeError("Failed to fetch");
    if (this.answer !== "silent") return { status: this.answer };
    return new Promise((_, fail) => signal?.addEventListener("abort", () => fail(signal.reason)));
  };
}

describe("a page that didn't load", () => {
  const ADDRESS = "https://fogroll.test/perks?perk=Dead_Hard";
  /** The page itself, past the browser's cache, but not all of it. */
  const ASKED = `HEAD ${ADDRESS} no-store`;
  let site: Site;
  let retry: Retry;

  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const settled = () => pass(0);
  /** The page tried once, without a connection. */
  const cutOff = async () => {
    site.answer = "gone";
    retry.start();
    await settled();
    site.asked = [];
  };

  beforeEach(() => {
    vi.useFakeTimers();
    site = new Site();
    vi.stubGlobal("fetch", site.fetch);
    vi.stubGlobal("location", { href: ADDRESS, reload: () => site.loads++ });
    // The real one doesn't follow the test's clock.
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException("Too late", "TimeoutError")), ms);
      return controller.signal;
    });
    retry = new Retry();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("is loaded again as soon as the site answers", async () => {
    retry.start();
    expect(retry.trying).toBe(true);
    await settled();
    expect(site.asked).toEqual([ASKED]);
    expect(site.loads).toBe(1);
    // SvelteKit says that the page is being left. Until it's gone, it still looks like it's trying.
    retry.stop();
    expect([retry.trying, retry.unreachable]).toEqual([true, false]);
  });

  it("says that the site is out of reach, and is loaded once it no longer is", async () => {
    await cutOff();
    expect([retry.trying, retry.unreachable, site.loads]).toEqual([false, true, 0]);
    await pass(3000);
    expect(site.asked).toEqual([ASKED]);
    expect([retry.trying, site.loads]).toEqual([false, 0]);
    site.answer = 200;
    await pass(500 + 3000 + 500);
    expect(site.loads).toBe(1);
  });

  it("doesn't wait for its next try when the browser has its connection back", async () => {
    retry.hurry();
    expect(site.asked).toEqual([]);
    await cutOff();
    site.answer = 200;
    retry.hurry();
    await pass(500);
    expect(site.loads).toBe(1);
  });

  it.each([
    [502, 0],
    [522, 0],
    [403, 1],
    [404, 1],
  ])("when the site answers with %i, is loaded %i times", async (status, loads) => {
    site.answer = status;
    retry.start();
    await settled();
    expect([site.loads, retry.unreachable]).toEqual([loads, !loads]);
  });

  it("gives up on an answer that doesn't come", async () => {
    site.answer = "silent";
    retry.start();
    await pass(9999);
    expect([retry.trying, retry.unreachable]).toEqual([true, false]);
    await pass(1);
    expect([retry.trying, retry.unreachable]).toEqual([false, true]);
  });

  it("shows for a moment that it's trying again", async () => {
    await cutOff();
    retry.start();
    await pass(499);
    expect(retry.trying).toBe(true);
    await pass(1);
    expect([retry.trying, retry.unreachable, site.loads]).toEqual([false, true, 0]);
  });

  it("isn't loaded anymore once another page is on its way", async () => {
    retry.start();
    retry.stop();
    await pass(10_000);
    expect(site.loads).toBe(0);

    await cutOff();
    site.answer = 200;
    retry.stop();
    await pass(10_000);
    expect([site.asked, site.loads]).toEqual([[], 0]);
  });
});
