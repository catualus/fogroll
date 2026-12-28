import type { BeforeNavigate } from "$app/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Refused, siteFile } from "./site.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a file of the site", () => {
  const CONTENT = { perks: ["Dead Hard"] };
  /** What becomes of a request: an HTTP status, or its answer is lost, all of it or the rest. */
  type Fate = number | "lost" | "cut off";
  let asked: string[];

  /** Asks for the file on a connection where the requests go like this, one after another. */
  const fetched = (...fates: Fate[]) => {
    asked = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      const fate = fates.shift();
      if (fate === "lost" || fate === undefined) throw new TypeError("Failed to fetch");
      if (fate !== "cut off") return new Response(JSON.stringify(CONTENT), { status: fate });
      const half = new TextEncoder().encode(JSON.stringify(CONTENT).slice(0, 9));
      return new Response(
        new ReadableStream({
          start(stream) {
            stream.enqueue(half);
            stream.error(new TypeError("network error"));
          },
        }),
      );
    });
    return siteFile("/data/perks.json");
  };

  it.each<Fate[][]>([[[200]], [["lost", 200]], [["cut off", 200]]])(
    "comes when its requests go like this: %j",
    async (fates) => {
      const requests = fates.length;
      expect(await fetched(...fates)).toEqual(CONTENT);
      expect(asked).toEqual(Array(requests).fill("/data/perks.json"));
    },
  );

  it("doesn't come when it's lost a second time, too", async () => {
    const problem = await fetched("lost", "cut off", 200).catch((error: unknown) => error);
    expect(problem).toBeInstanceOf(TypeError);
    expect(asked).toHaveLength(2);
  });

  it.each([
    [404, true],
    [403, true],
    [502, false],
    [522, false],
  ])(
    "when the site says %i, asks no more, and has been refused it: %s",
    async (status, refused) => {
      const problem = await fetched(status, 200).catch((error: unknown) => error);
      expect(problem).toBeInstanceOf(Error);
      expect(problem instanceof Refused).toBe(refused);
      expect(asked).toHaveLength(1);
    },
  );
});

describe("loading the open page again", () => {
  const ADDRESS = "https://fogroll.test/perks?q=hex";
  let asked: string[];
  let loads: number;
  /** A status, or "silent" when nothing ever comes back. */
  let answer: number | "silent";
  let wholePage: typeof import("./site.ts").wholePage;
  let overtake: typeof import("./site.ts").overtake;

  beforeEach(async () => {
    // A page that has just been opened.
    vi.resetModules();
    ({ wholePage, overtake } = await import("./site.ts"));
    vi.useFakeTimers();
    asked = [];
    loads = 0;
    answer = 200;
    vi.stubGlobal("location", { href: ADDRESS, reload: () => loads++ });
    vi.stubGlobal("fetch", (address: string, { method, cache, signal }: RequestInit) => {
      asked.push(`${method} ${address} ${cache}`);
      if (answer !== "silent") return Promise.resolve({ status: answer });
      return new Promise((_, fail) => signal?.addEventListener("abort", () => fail(signal.reason)));
    });
    // The real one doesn't follow the test's clock.
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException("Too late", "TimeoutError")), ms);
      return controller.signal;
    });
  });

  it("first finds out whether it can be had, past the browser's cache, but not all of it", async () => {
    const load = await wholePage();
    expect([asked, loads]).toEqual([[`HEAD ${ADDRESS} no-store`], 0]);
    load();
    expect(loads).toBe(1);
  });

  it("works on phones from before 2022, which can't set a limit for the answer", async () => {
    vi.stubGlobal("AbortSignal", {});
    (await wholePage())();
    expect([asked, loads]).toEqual([[`HEAD ${ADDRESS} no-store`], 1]);
  });

  it.each([502, 522])("isn't done when the site says %i", async (status) => {
    answer = status;
    await expect(wholePage()).rejects.toThrow(String(status));
  });

  it.each([403, 404])("shows the visitor what the site has to say with a %i", async (status) => {
    answer = status;
    (await wholePage())();
    expect(loads).toBe(1);
  });

  it("isn't done when no answer comes within ten seconds", async () => {
    answer = "silent";
    let waiting = true;
    const problem = wholePage()
      .catch((error: unknown) => error)
      .finally(() => (waiting = false));
    await vi.advanceTimersByTimeAsync(9999);
    expect(waiting).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(await problem).toMatchObject({ name: "TimeoutError" });
  });

  describe("while the visitor opens another one", () => {
    const HELPER = "https://fogroll.test/helper/";
    let cancelled: number;
    /** What SvelteKit says of a page change that's about to begin. */
    const opens = (type: BeforeNavigate["type"], willUnload = false) =>
      overtake({
        type,
        willUnload,
        to: type === "leave" ? null : { url: new URL(HELPER) },
        cancel: () => cancelled++,
      } as unknown as BeforeNavigate);

    beforeEach(() => (cancelled = 0));

    it("leaves it alone until this one is on its way", async () => {
      const load = await wholePage();
      opens("link");
      opens("popstate");
      expect([location.href, cancelled, loads]).toEqual([ADDRESS, 0, 0]);
      load();
      // SvelteKit says so of the loading itself, too.
      opens("leave", true);
      expect([location.href, cancelled, loads]).toEqual([ADDRESS, 0, 1]);
    });

    it("loads that whole then, so that it comes instead", async () => {
      (await wholePage())();
      opens("link");
      expect([location.href, cancelled, loads]).toEqual([HELPER, 1, 1]);
    });

    it("loads the one gone back to, whose address it already has", async () => {
      (await wholePage())();
      opens("popstate");
      // Called off, SvelteKit would go forward again.
      expect([location.href, cancelled, loads]).toEqual([ADDRESS, 0, 2]);
    });

    it("leaves another site's to the browser, which does the same", async () => {
      (await wholePage())();
      opens("link", true);
      expect([location.href, cancelled, loads]).toEqual([ADDRESS, 0, 1]);
    });
  });
});
