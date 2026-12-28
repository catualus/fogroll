import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The smallest first, as the build has them.
const ROLLER = ["/roll.css", "/roll.js", "/engine.js"];
const PERKS = ["/perks.css", "/perks.js"];
const DATA = "/data/snapshot.json";

/** The files asked for and not answered yet. */
let asked: Map<string, (answer: number | "lost" | "cut off") => void>;
/** All of them, in order. */
let requests: string[];
let loadAhead: () => Promise<void>;
let siteFile: typeof import("./site.ts").siteFile;
/** Tells the page that something came over the line. */
let arrives: () => void;
let watching: number;
/** Whether the browser keeps what it loads. */
let keeps: boolean;

/** Everything asked for by now gets this answer. */
const answer = async (fate: number | "lost" | "cut off" = 200) => {
  const all = [...asked.values()];
  asked.clear();
  for (const settle of all) settle(fate);
  await vi.advanceTimersByTimeAsync(0);
};
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(async () => {
  // A page that has just been opened.
  vi.resetModules();
  ({ loadAhead } = await import("./ahead.ts"));
  ({ siteFile } = await import("./site.ts"));
  vi.useFakeTimers();
  asked = new Map();
  requests = [];
  watching = 0;
  keeps = true;
  arrives = () => {};
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("document", {
    body: { dataset: { ahead: JSON.stringify([ROLLER, PERKS]) } },
  });
  vi.stubGlobal("fetch", (url: string, options?: RequestInit) => {
    if (options?.cache === "only-if-cached") {
      // Asked of one that has come. Any other mode is an error with it.
      expect([requests.includes(url), asked.has(url), options.mode]).toEqual([
        true,
        false,
        "same-origin",
      ]);
      return keeps ? Promise.resolve(new Response("")) : Promise.reject(new TypeError("no such"));
    }
    requests.push(options?.priority === "low" ? url : `${url}, before all else`);
    return new Promise<Response>((resolve, reject) => {
      asked.set(url, (fate) => {
        if (fate === "lost") return reject(new TypeError("Failed to fetch"));
        if (fate !== "cut off") return resolve(new Response("{}", { status: fate }));
        const half = new ReadableStream({ start: (it) => it.error(new TypeError("cut off")) });
        resolve(new Response(half));
      });
    });
  });
  vi.stubGlobal(
    "PerformanceObserver",
    class {
      constructor(listener: () => void) {
        arrives = listener;
      }
      observe(what: PerformanceObserverInit) {
        expect(what).toEqual({ type: "resource" });
        watching++;
      }
      disconnect() {
        watching--;
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the other pages' files", () => {
  it("come once nothing has arrived for a while, page by page, after whatever else is wanted", async () => {
    void loadAhead();
    await pass(1900);
    arrives();
    await pass(1999);
    expect(requests).toEqual([]);
    await pass(1);
    expect(requests).toEqual(ROLLER.slice(0, 1));
    await answer();
    expect(requests).toEqual(ROLLER);
    await answer();
    await pass(1999);
    expect(requests).toEqual(ROLLER);
    await pass(1);
    await answer();
    expect(requests).toEqual([...ROLLER, ...PERKS]);
    await answer();
    await pass(60_000);
    expect(requests).toEqual([...ROLLER, ...PERKS]);
    expect(watching).toBe(0);
  });

  it("wait for what the page can't do without, however long that takes", async () => {
    const data = siteFile(DATA);
    void loadAhead();
    await pass(30_000);
    expect(requests).toEqual([`${DATA}, before all else`]);
    await answer();
    await data;
    arrives();
    await pass(2000);
    await answer();
    expect(requests.slice(1)).toEqual(ROLLER);
  });

  it.each([[[404]], [["lost", "lost"]]] as const)(
    "aren't held up by a file that the page didn't get: %j",
    async (fates) => {
      const data = siteFile(DATA).catch(() => {});
      for (const fate of fates) await answer(fate);
      await data;
      void loadAhead();
      await pass(2000);
      await answer();
      expect(requests.slice(fates.length)).toEqual(ROLLER);
    },
  );

  it("are asked for once, however many pages are opened by then", async () => {
    void loadAhead();
    await pass(2000);
    void loadAhead();
    await answer();
    void loadAhead();
    await answer();
    void loadAhead();
    await pass(2000);
    await answer();
    void loadAhead();
    await answer();
    void loadAhead();
    await pass(60_000);
    expect(requests).toEqual([...ROLLER, ...PERKS]);
  });

  it.each([
    ["the first", "lost"],
    ["the first", "cut off"],
    ["the first", 404],
    ["the first", 502],
    ["a later one", "lost"],
    ["a later one", "cut off"],
    ["a later one", 404],
    ["a later one", 502],
  ] as const)(
    "aren't gone on with when %s is answered like this: %s, until the next try",
    async (which, fate) => {
      void loadAhead();
      await pass(2000);
      if (which === "a later one") await answer();
      await answer(fate);
      const tried = [...requests];
      expect(tried).toEqual(which === "the first" ? ROLLER.slice(0, 1) : ROLLER);
      await pass(60_000);
      expect(requests).toEqual(tried);
      void loadAhead();
      await pass(2000);
      await answer();
      await answer();
      await pass(2000);
      await answer();
      expect(requests).toEqual([...tried, ...ROLLER, ...PERKS]);
    },
  );

  it("aren't waited for longer than ten seconds", async () => {
    const patience = vi.spyOn(AbortSignal, "timeout");
    void loadAhead();
    await pass(2000);
    await answer();
    expect(patience.mock.calls).toEqual(ROLLER.map(() => [10_000]));
  });

  it("come to phones from before 2022 as well, which can't set such a limit", async () => {
    vi.stubGlobal("AbortSignal", {});
    void loadAhead();
    await pass(2000);
    await answer();
    await answer();
    await pass(2000);
    await answer();
    expect(requests).toEqual([...ROLLER, ...PERKS]);
  });

  it.each([{ saveData: true }, { effectiveType: "2g" }, { effectiveType: "slow-2g" }])(
    "are left alone for a visitor with this connection: %j",
    async (connection) => {
      vi.stubGlobal("navigator", { connection });
      await loadAhead();
      await pass(60_000);
      expect(requests).toEqual([]);
    },
  );

  it.each([{ saveData: false }, { effectiveType: "3g" }, { effectiveType: "4g" }])(
    "come with this one: %j",
    async (connection) => {
      vi.stubGlobal("navigator", { connection });
      void loadAhead();
      await pass(2000);
      await answer();
      expect(requests).toEqual(ROLLER);
    },
  );

  it("are left alone by a browser that hasn't kept the first, where they'd be loaded in vain", async () => {
    keeps = false;
    for (let change = 0; change < 3; change++) {
      void loadAhead();
      await pass(5000);
      await answer();
    }
    expect([requests, watching]).toEqual([ROLLER.slice(0, 1), 0]);
  });

  it("are none on a page that names none", async () => {
    vi.stubGlobal("document", { body: { dataset: { ahead: "[]" } } });
    await loadAhead();
    await pass(60_000);
    expect([requests, watching]).toEqual([[], 0]);
  });
});
