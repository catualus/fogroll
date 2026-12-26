import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Forgetful } from "./forgetful.svelte.ts";

const APPLE = "Apple Computer, Inc.";

let saved: Map<string, string>;
let settings: { owned: ReadonlySet<string> | null; banned: ReadonlySet<string> };
let sync: { code: string | null };

/** Opens a page in a browser of this maker: in a tab, from an iPhone's home screen, or the Dock. */
function open(vendor: string, as: "tab" | "home screen" | "dock" = "tab") {
  vi.stubGlobal("navigator", { vendor, standalone: as === "home screen" });
  vi.stubGlobal("matchMedia", () => ({ matches: as === "dock" }));
  const forgetful = new Forgetful(settings, sync);
  forgetful.load();
  return forgetful;
}

beforeEach(() => {
  saved = new Map();
  settings = { owned: new Set(["meg"]), banned: new Set() };
  sync = { code: null };
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, text: string) => void saved.set(key, text),
  });
});
afterEach(() => void vi.unstubAllGlobals());

describe("a browser that forgets", () => {
  it("is WebKit alone", () => {
    expect(open(APPLE).here).toBe("tab");
    for (const vendor of ["Google Inc.", ""]) {
      const other = open(vendor, "dock");
      expect([other.here, other.note]).toEqual([null, null]);
    }
  });

  it("says how to keep what's been set up, once there is something", () => {
    expect(open(APPLE).note).toBe("keep");
    settings = { owned: null, banned: new Set(["lithe"]) };
    expect(open(APPLE).note).toBe("keep");
    settings = { owned: null, banned: new Set() };
    expect(open(APPLE).note).toBeNull();
  });

  it("has nothing to say while syncing", () => {
    const tab = open(APPLE);
    sync.code = "K7Q2-M9XD-4PLH-R8WT-2CVN";
    expect(tab.note).toBeNull();
    settings.owned = null;
    expect(open(APPLE, "home screen").note).toBeNull();
  });

  it("says it again only once it has forgotten that too", () => {
    const tab = open(APPLE);
    tab.dismiss();
    expect(tab.note).toBeNull();
    expect(open(APPLE).note).toBeNull();
    saved.clear();
    expect(open(APPLE).note).toBe("keep");
  });

  it("stays dismissed for the visit where nothing can be saved", () => {
    const blocked = () => {
      throw new DOMException("No", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    const tab = open(APPLE);
    expect(tab.note).toBe("keep");
    tab.dismiss();
    // Another page of the same visit.
    tab.load();
    expect(tab.note).toBeNull();
  });
});

describe("opened as an app there", () => {
  it.each(["home screen", "dock"] as const)("from the %s, it says how to bring that over", (as) => {
    settings = { owned: null, banned: new Set() };
    const app = open(APPLE, as);
    expect([app.here, app.note]).toEqual(["app", "bring"]);
  });

  it("has nothing to say once it has something of its own", () => {
    expect(open(APPLE, "home screen").note).toBeNull();
  });
});
