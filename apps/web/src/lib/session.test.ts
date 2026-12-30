/** Two tabs of one browser, and links that ask to sync. */
import { newSyncCode, type SlotStore, type SyncDoc } from "@fogroll/remote";
import { parsePrefs, serializePrefs } from "@fogroll/engine";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeHistory, type HistoryEntry } from "./history.ts";
import { savedOwned } from "./owned.svelte.ts";
import { Session } from "./session.ts";

const ALL = ["dwight", "meg", "claudette", "trapper"];
/** Making a sync code's keys is real work, for which a busy PC can need more than waitFor's 1 s. */
const PATIENT = { timeout: 30_000 };

let saved: Map<string, string>;
/** What the browser keeps for the one tab. */
let ofTab: Map<string, string>;
let hash: string;
let copy: { rev: number; doc: SyncDoc } | null;
let leaves: (() => void)[];

/** The relay's slot, as one that any code opens. */
const slot: SlotStore = {
  get: async () => copy,
  put: async (rev, doc) => {
    const now = copy?.rev ?? 0;
    if (now !== rev) return { ok: false, rev: now };
    copy = { rev: rev + 1, doc };
    return { ok: true, rev: rev + 1 };
  },
  remove: async () => void (copy = null),
};

/** Opens a tab. Like a tab the browser put to sleep, it hears nothing until told to. */
function tab(at = "") {
  hash = at;
  const listeners = new Map<string, (event: unknown) => void>();
  const events = {
    addEventListener: (type: string, listen: (event: unknown) => void) =>
      void listeners.set(type, listen),
    removeEventListener: (type: string) => void listeners.delete(type),
  };
  vi.stubGlobal("window", { ...events, history: { state: null, replaceState: () => (hash = "") } });
  vi.stubGlobal("document", { ...events, visibilityState: "visible" });
  const session = new Session(() => slot);
  leaves.push(session.use());
  return {
    ...session,
    session,
    hear: (key: string | null) => listeners.get("storage")?.({ key }),
    /** Brings it to the front. */
    wake: () => listeners.get("visibilitychange")?.({}),
  };
}

beforeEach(() => {
  saved = new Map();
  copy = null;
  leaves = [];
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, text: string) => void saved.set(key, text),
    removeItem: (key: string) => void saved.delete(key),
  });
  ofTab = new Map();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => ofTab.get(key) ?? null,
    setItem: (key: string, text: string) => void ofTab.set(key, text),
  });
  vi.stubGlobal("location", {
    origin: "https://fogroll.test",
    pathname: "/roll/",
    search: "",
    get hash() {
      return hash;
    },
  });
});

afterEach(() => {
  for (const leave of leaves) leave();
  vi.unstubAllGlobals();
});

describe("two tabs", () => {
  it("keep each other's changes to bans, owned characters and filters", () => {
    const one = tab();
    const two = tab();
    one.settings.setBanned(["sprint-burst"], true);
    two.settings.setBanned(["lithe"], true);
    one.settings.setOwned(["meg"], false, ALL);
    two.settings.setFilter("allowNoItem", true);
    one.settings.setChallenge("themed");
    const three = tab();
    expect([...three.settings.banned].sort()).toEqual(["lithe", "sprint-burst"]);
    expect(three.settings.isOwned("meg")).toBe(false);
    expect(three.settings.filters.allowNoItem).toBe(true);
    expect(three.settings.challenge).toBe("themed");
  });

  it("show each other's changes, but each keeps its own side to roll", () => {
    const one = tab();
    const two = tab();
    one.settings.setRole("killer");
    one.settings.setBanned(["lithe"], true);
    two.hear("fogroll:settings");
    expect(two.settings.isBanned("lithe")).toBe(true);
    expect(two.settings.role).toBe("any");
    expect(tab().settings.role).toBe("killer");
  });

  it("keep each other's rolls, also when one build is tuned", () => {
    const one = tab();
    const two = tab();
    one.history.add("c=1");
    two.history.add("c=2");
    one.history.amend("c=1", "c=1b");
    two.hear("fogroll:history");
    expect(two.history.entries.map((e) => e.code)).toEqual(["c=1b", "c=2"]);
  });

  it("start and stop syncing together", async () => {
    const one = tab();
    const two = tab();
    const code = await one.sync.create();
    two.hear("fogroll:sync");
    await vi.waitFor(() => expect(two.sync.status.state).toBe("synced"), PATIENT);
    expect(two.sync.code).toBe(code);
    await one.sync.leave();
    two.hear("fogroll:sync");
    await vi.waitFor(() => expect(two.sync.code).toBeNull(), PATIENT);
    expect(saved.has("fogroll:sync")).toBe(false);
  });

  it("don't bring back a deleted copy, even before hearing that it was", async () => {
    const one = tab();
    one.settings.setBanned(["lithe"], true);
    await one.sync.create();
    const two = tab();
    await vi.waitFor(() => expect(two.sync.status.state).toBe("synced"), PATIENT);
    expect(await one.sync.forget()).toBe(true);
    two.history.add("c=1");
    await two.sync.now();
    await vi.waitFor(() => expect(two.sync.code).toBeNull(), PATIENT);
    expect(saved.has("fogroll:sync")).toBe(false);
    expect(copy).toBeNull();
  });
});

describe("a sync link", () => {
  /** Someone's devices, syncing. */
  async function theirs() {
    const them = tab();
    them.settings.setBanned(["theirs"], true);
    them.history.add("c=theirs");
    const code = await them.sync.create();
    leaves.pop()!();
    saved.clear();
    return code;
  }

  it("changes nothing until it's accepted, and leaves the address", async () => {
    const code = await theirs();
    const before = copy;
    const me = tab(`#sync=${code}`);
    me.settings.setBanned(["mine"], true);
    expect(me.sync.offered).toBe(code);
    expect(hash).toBe("");
    me.sync.refuseLink();
    expect(me.sync.offered).toBeNull();
    expect(me.sync.code).toBeNull();
    expect([...me.settings.banned]).toEqual(["mine"]);
    expect(copy).toBe(before);
  });

  it("takes their settings and combines the rolls once accepted", async () => {
    const code = await theirs();
    const me = tab(`#sync=${code}`);
    me.settings.setBanned(["mine"], true);
    me.history.add("c=mine");
    expect(await me.sync.acceptLink()).toBeNull();
    expect(me.sync.offered).toBeNull();
    expect(me.sync.code).toBe(code);
    expect([...me.settings.banned]).toEqual(["theirs"]);
    expect(me.history.entries.map((e) => e.code).sort()).toEqual(["c=mine", "c=theirs"]);
    expect(parsePrefs(copy!.doc.sections.settings!.data).banned).toEqual(["theirs"]);
  });

  it("keeps the current code while asking about another, and asks nothing about its own", async () => {
    const me = tab();
    const mine = await me.sync.create();
    leaves.pop()!();
    const other = newSyncCode();
    const again = tab(`#sync=${other}`);
    await vi.waitFor(() => expect(again.sync.status.state).toBe("synced"), PATIENT);
    expect(again.sync.offered).toBe(other);
    expect(again.sync.code).toBe(mine);
    leaves.pop()!();
    expect(tab(`#sync=${mine}`).sync.offered).toBeNull();
  });

  it("says so when it's incomplete", () => {
    const me = tab("#sync=K7Q2-M9XD");
    expect(me.sync.offered).toBeNull();
    expect(me.sync.linkError).toMatch(/incomplete/);
  });
});

describe("changes on two devices at once", () => {
  /** Saves `change` in the copy, as another device in step with it. */
  function elsewhere(change: { banned?: string[]; rolls?: HistoryEntry[] }) {
    const { sections } = copy!.doc;
    const { banned, rolls } = change;
    const settings = { ...parsePrefs(sections.settings?.data ?? null), ...(banned && { banned }) };
    copy = {
      rev: copy!.rev + 1,
      doc: {
        version: 1,
        sections: {
          settings: { at: Date.now(), data: serializePrefs(settings) },
          rolls: rolls ? { at: Date.now(), data: serializeHistory(rolls) } : sections.rolls!,
        },
      },
    };
  }
  const inCopy = () => parsePrefs(copy!.doc.sections.settings!.data);

  it("keep the helper's bans and what was changed here", async () => {
    const me = tab();
    me.settings.setBanned(["lithe"], true);
    me.history.add("c=1");
    await me.sync.create();
    elsewhere({ banned: ["lithe", "sprint-burst"] });
    me.settings.setOwned(["meg"], false, ALL);
    await me.sync.now();
    expect([...me.settings.banned].sort()).toEqual(["lithe", "sprint-burst"]);
    expect(inCopy()).toMatchObject({
      banned: ["lithe", "sprint-burst"],
      owned: ["claudette", "dwight", "trapper"],
    });
  });

  it("leave a cleared roll history cleared, but for what was rolled since", async () => {
    const me = tab();
    me.history.add("c=1");
    me.history.add("c=2");
    await me.sync.create();
    elsewhere({ rolls: [{ code: "c=3", at: Date.now() + 1 }, ...me.history.entries] });
    me.history.clear();
    await me.sync.now();
    expect(me.history.entries.map((e) => e.code)).toEqual(["c=3"]);
  });

  it("aren't undone after a visit in which this browser couldn't save them", async () => {
    const me = tab();
    me.settings.setBanned(["lithe"], true);
    me.history.add("c=1");
    await me.sync.create();
    elsewhere({ banned: ["lithe", "sprint-burst"] });
    const save = localStorage.setItem;
    localStorage.setItem = (key, text) => {
      if (key === "fogroll:settings") throw new Error("QuotaExceededError");
      save(key, text);
    };
    await me.sync.now();
    expect(me.settings.banned.has("sprint-burst")).toBe(true);
    for (const leave of leaves.splice(0)) leave();
    localStorage.setItem = save;

    const again = tab();
    expect(again.settings.banned.has("sprint-burst")).toBe(false);
    await vi.waitFor(() => expect(again.sync.status.state).toBe("synced"), PATIENT);
    expect(again.settings.banned.has("sprint-burst")).toBe(true);
    expect(inCopy().banned).toEqual(["lithe", "sprint-burst"]);
  });
});

describe("a saved sync code", () => {
  it("is known as soon as a page opens, before its keys are made", async () => {
    const code = await tab().sync.create();
    leaves.pop()!();
    expect(tab().sync.code).toBe(code);
  });

  it("is used all the same when the page is brought to the front before they're made", async () => {
    await tab().sync.create();
    leaves.pop()!();
    const { sync, wake } = tab();
    wake();
    await vi.waitFor(() => expect(sync.status.state).toBe("synced"), PATIENT);
  });
});

describe("what's skipped for now", () => {
  it("is kept when the page is loaded again, and gone in another tab", () => {
    const { settings } = tab();
    settings.setAvoided("lithe", true);
    settings.setAvoided("dwight", true);
    settings.setAvoided("lithe", false);
    expect([...tab().settings.avoided]).toEqual(["dwight"]);
    expect([...saved.values()].join()).not.toContain("dwight");
    ofTab.clear();
    expect(tab().settings.avoided.size).toBe(0);
  });

  it("is nothing when what was kept can't be read", () => {
    for (const text of ["{", '{"a":1}', "[1]"]) {
      ofTab.set("fogroll:skipped", text);
      expect(tab().settings.avoided.size).toBe(0);
    }
  });
});

describe("who's owned, for a page without the session", () => {
  it("is what's saved, and everyone when nothing can be read", () => {
    expect(savedOwned()).toBeNull();
    tab().settings.setOwned(["meg"], false, ALL);
    expect(savedOwned()).toEqual(new Set(["dwight", "claudette", "trapper"]));
    for (const text of ["{", "[]", '{"version":2,"owned":[]}', '{"version":1,"owned":[1]}']) {
      saved.set("fogroll:settings", text);
      expect(savedOwned()).toBeNull();
    }
  });
});

describe("going from page to page", () => {
  it("keeps what was skipped for now, and keeps listening while one page takes over", () => {
    const { session, hear } = tab();
    session.settings.setAvoided("lithe", true);
    const leave = session.use();
    leaves.pop()!();
    leaves.push(leave);
    expect(session.settings.avoided.has("lithe")).toBe(true);
    saved.set("fogroll:history", JSON.stringify({ version: 1, entries: [{ code: "c=9", at: 1 }] }));
    hear("fogroll:history");
    expect(session.history.entries).toHaveLength(1);
  });

  it.each(["leave", "forget"] as const)(
    "stays off when another tab ended syncing during a page that doesn't sync (%s)",
    async (end) => {
      const one = tab();
      one.settings.setBanned(["lithe"], true);
      await one.sync.create();
      leaves.pop()!();
      const two = tab();
      await vi.waitFor(() => expect(two.sync.status.state).toBe("synced"), PATIENT);
      await two.sync[end]();
      const left = copy;
      expect(left === null).toBe(end === "forget");

      leaves.push(one.session.use());
      expect(one.sync.code).toBeNull();
      one.history.add("c=1");
      await one.sync.now();
      expect(one.sync.status.state).toBe("off");
      expect(saved.has("fogroll:sync")).toBe(false);
      expect(copy).toBe(left);
    },
  );

  it("goes on syncing for the visit in a browser that saves nothing, until it's stopped", async () => {
    const no = () => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: no, setItem: no, removeItem: no });
    const { session, sync, history } = tab();
    const code = await sync.create();
    leaves.pop()!();
    history.add("c=1");
    leaves.push(session.use());
    expect(sync.code).toBe(code);
    await vi.waitFor(() => expect(copy!.doc.sections.rolls!.data).toContain("c=1"), PATIENT);

    await sync.leave();
    leaves.pop()!();
    leaves.push(session.use());
    expect(sync.code).toBeNull();
    await sync.now();
    expect(sync.status.state).toBe("off");
  });
});
