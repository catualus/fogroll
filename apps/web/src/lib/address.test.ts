import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effect, navigating } from "./address.fixture.svelte.ts";
import { keepAddress } from "./address.svelte.ts";

// SvelteKit's own modules exist only in its builds.
const goto = vi.hoisted(() => vi.fn<(href: string, options: object) => void>());
vi.mock("$app/navigation", () => ({ goto }));
vi.mock("$app/state", () => import("./address.fixture.svelte.ts"));

/** What the page shows, as an address. */
let shown: string;
/** A browser refuses new addresses after very many in a short time. */
let refused: boolean;
/** Ends the page. */
let leave: () => void;

const written = () => goto.mock.calls.map(([href]) => href);
/** Long enough for effects to run again. */
const settle = () => new Promise((done) => setTimeout(done, 5));

beforeEach(() => {
  shown = "?c=1";
  refused = false;
  leave = () => {};
  navigating.type = null;
  vi.stubGlobal("location", new URL("https://fogroll.test/roll/?role=any"));
  goto.mockReset().mockImplementation((href) => {
    // Asked over and over, it would never end.
    if (goto.mock.calls.length > 9) return;
    navigating.type = "goto";
    if (!refused) location.href = href;
    queueMicrotask(() => (navigating.type = null));
  });
});
afterEach(() => {
  leave();
  vi.unstubAllGlobals();
});

/** Opens the page, while another one may be on its way already. */
async function open(under: string | null = null) {
  navigating.type = under;
  leave = effect(() => keepAddress(shown));
  await settle();
}

describe("a page's address", () => {
  it("follows what it shows, without a page change or a new entry in the history", async () => {
    await open();
    expect(goto.mock.calls).toEqual([
      ["https://fogroll.test/roll/?c=1", { shallow: true, replace: true }],
    ]);
    keepAddress("?c=1");
    expect(goto).toHaveBeenCalledOnce();
    keepAddress("?c=2");
    expect(location.href).toBe("https://fogroll.test/roll/?c=2");
  });

  it.each(["link", "popstate"])("waits while another page is on its way (%s)", async (type) => {
    await open(type);
    shown = "?c=2";
    await settle();
    expect(goto).not.toHaveBeenCalled();
    // The other page didn't come after all, or was this one again.
    navigating.type = null;
    await settle();
    expect(written()).toEqual(["https://fogroll.test/roll/?c=2"]);
  });

  it("isn't written by a page that was left", async () => {
    await open("link");
    leave();
    navigating.type = null;
    await settle();
    expect(goto).not.toHaveBeenCalled();
  });

  it("is written while the one before it still is, as when typing fast", async () => {
    await open();
    navigating.type = "goto";
    keepAddress("?c=2");
    expect(written()).toHaveLength(2);
  });

  it("is asked for once when the browser refuses it, not over and over", async () => {
    refused = true;
    await open();
    expect(goto).toHaveBeenCalledOnce();
  });
});
