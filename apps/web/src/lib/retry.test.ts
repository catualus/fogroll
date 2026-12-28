import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Retry } from "./retry.svelte.ts";
import { Refused } from "./site.ts";

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const settled = () => pass(0);

/** What the site does when it's asked for something. */
let site: "answers" | "gone" | "refuses";
/** How often the game data was asked for, and how often the whole page was loaded again. */
let asked: number;
let loads: number;
/** What an earlier page got already. */
let loaded: string | undefined;

vi.mock("./data.svelte.ts", () => ({
  siteData: async () => {
    asked++;
    if (site === "gone") throw new TypeError("Failed to fetch");
    if (site === "refuses") throw new Refused("HTTP 404");
    return "the game data";
  },
  loadedData: () => loaded,
}));

beforeEach(() => {
  vi.useFakeTimers();
  site = "answers";
  asked = loads = 0;
  loaded = undefined;
  vi.stubGlobal("location", { href: "https://fogroll.test/perks/", reload: () => loads++ });
  vi.stubGlobal("fetch", async () => {
    if (site === "gone") throw new TypeError("Failed to fetch");
    return { status: 200 };
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the game data, for a page that shows it", () => {
  let shown: unknown[];
  let retry: Retry;
  /** It was tried once, without a connection. */
  const cutOff = async () => {
    site = "gone";
    retry.start();
    await settled();
    asked = 0;
  };

  beforeEach(() => {
    shown = [];
    retry = new Retry((data) => void shown.push(data));
  });

  it("is shown as soon as it's there", async () => {
    expect([retry.trying, retry.trouble]).toEqual([false, null]);
    retry.start();
    expect([retry.trying, retry.trouble]).toEqual([true, null]);
    await settled();
    expect([asked, shown]).toEqual([1, ["the game data"]]);
    await pass(60_000);
    expect([asked, shown.length, loads]).toEqual([1, 1, 0]);
  });

  // Any later, and going back to a page would end up somewhere else than where it was left.
  it("is shown before anything else happens when it's there already", () => {
    loaded = "the game data";
    retry.start();
    expect([asked, shown]).toEqual([0, ["the game data"]]);
  });

  it("is asked for again by itself until the site can be reached", async () => {
    await cutOff();
    expect([retry.trying, retry.trouble]).toEqual([false, "unreachable"]);
    await pass(2999);
    expect(asked).toBe(0);
    await pass(1);
    expect(asked).toBe(1);
    // Nobody pressed anything: the words stay as they are.
    expect([retry.trying, retry.trouble]).toEqual([false, "unreachable"]);
    await pass(10_000);
    expect(asked).toBeGreaterThan(2);
    site = "answers";
    await pass(3500);
    expect([shown.length, loads]).toEqual([1, 0]);
  });

  it("comes sooner when the browser has its connection back", async () => {
    retry.hurry();
    expect(asked).toBe(0);
    await cutOff();
    site = "answers";
    retry.hurry();
    await settled();
    expect([asked, shown.length]).toEqual([1, 1]);
  });

  it("shows for a moment that a press does something, unless it comes at once", async () => {
    await cutOff();
    retry.start();
    await pass(499);
    expect(retry.trying).toBe(true);
    await pass(1);
    expect([retry.trying, retry.trouble]).toEqual([false, "unreachable"]);
    site = "answers";
    retry.start();
    await settled();
    expect(shown).toHaveLength(1);
  });

  it("isn't shown, nor asked for again, once the page has been left", async () => {
    retry.start();
    retry.stop();
    await settled();
    expect([asked, shown]).toEqual([1, []]);

    await cutOff();
    site = "answers";
    retry.stop();
    await pass(60_000);
    expect([asked, shown]).toEqual([0, []]);

    // Nor if it's left while a press still shows.
    await cutOff();
    retry.start();
    await pass(100);
    retry.stop();
    await pass(60_000);
    expect(asked).toBe(1);

    // Nor if the connection comes back before the next page does.
    await cutOff();
    retry.stop();
    site = "answers";
    retry.hurry();
    await settled();
    expect([asked, shown]).toEqual([0, []]);
  });

  describe("when the site won't give it", () => {
    beforeEach(async () => {
      site = "refuses";
      retry.start();
      await settled();
      asked = 0;
    });

    it("isn't asked for again by itself, nor is the page loaded again", async () => {
      expect([retry.trying, retry.trouble]).toEqual([false, "stuck"]);
      retry.hurry();
      await pass(60_000);
      expect([asked, loads, retry.trouble]).toEqual([0, 0, "stuck"]);
    });

    it("has the whole page loaded again when the visitor asks for it", async () => {
      retry.start();
      expect(retry.trying).toBe(true);
      await settled();
      expect([asked, shown, loads]).toEqual([0, [], 1]);
    });

    it("has it loaded once there's a connection, if there's none by then", async () => {
      site = "gone";
      retry.start();
      await settled();
      expect([retry.trouble, loads]).toEqual(["unreachable", 0]);
      site = "answers";
      await pass(3000);
      expect([asked, loads]).toEqual([0, 1]);
    });
  });
});

describe("a page that didn't load itself", () => {
  let retry: Retry;
  beforeEach(() => (retry = new Retry()));

  it("is loaded again as soon as the site answers", async () => {
    expect([retry.trying, retry.trouble]).toEqual([false, "stuck"]);
    retry.start();
    await settled();
    expect(loads).toBe(1);
    // SvelteKit says that the page is being left. Until it's gone, it still looks like it's trying.
    retry.stop();
    expect([retry.trying, retry.trouble]).toEqual([true, "stuck"]);
  });

  it("is loaded once the site can be reached again", async () => {
    site = "gone";
    retry.start();
    await settled();
    expect([retry.trying, retry.trouble, loads]).toEqual([false, "unreachable", 0]);
    site = "answers";
    retry.hurry();
    await settled();
    expect(loads).toBe(1);
  });

  it("is loaded after all when it was left and comes back from the browser's memory", async () => {
    site = "gone";
    retry.start();
    await settled();
    retry.stop();
    // TryAgain.svelte does that then. From here on it's as if it had never been left.
    retry.start();
    await settled();
    expect([retry.trying, retry.trouble]).toEqual([true, "unreachable"]);
    site = "answers";
    retry.hurry();
    await settled();
    expect([asked, loads]).toEqual([0, 1]);
  });
});
