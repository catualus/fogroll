import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  decide,
  deriveSyncKeys,
  forgetSection,
  newSyncCode,
  openDoc,
  parseSyncCode,
  parseSyncSaved,
  sealDoc,
  SyncError,
  syncLink,
  syncOnce,
  Syncer,
  SyncSlot,
  type SlotStore,
  type SyncDoc,
  type SyncOnceOptions,
  type SyncPoint,
  type SyncReport,
  type SyncSide,
} from "../src/index.ts";

describe("sync codes", () => {
  it("are twenty characters in groups of four, each different", () => {
    const code = newSyncCode();
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){4}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(code).not.toBe(newSyncCode());
    expect(parseSyncCode(code)).toBe(code);
  });

  it("forgive case, spacing and look-alike letters, and come out of a link", () => {
    const code = "K7Q2-M9XD-4PH1-R8WT-2CV0";
    expect(parseSyncCode("k7q2 m9xd 4phl r8wt 2cvo")).toBe(code);
    expect(parseSyncCode("K7Q2M9XD4PHIR8WT2CV0")).toBe(code);
    expect(parseSyncCode(syncLink("https://fogroll.catualus.dev", code))).toBe(code);
    expect(parseSyncCode("https://fogroll.catualus.dev/#sync=K7Q2-M9XD-4PH1-R8WT-2CV0&x")).toBe(
      code,
    );
  });

  it("refuse anything that isn't a whole code", () => {
    expect(parseSyncCode("K7Q2-M9XD-4PH1-R8WT")).toBeNull();
    expect(parseSyncCode("K7Q2-M9XD-4PH1-R8WT-2CV0-0")).toBeNull();
    expect(parseSyncCode("K7Q2-M9XD-4PH1-R8WT-2CVU")).toBeNull();
    expect(parseSyncCode("")).toBeNull();
    expect(parseSyncCode("#sync=%E0%A4%A")).toBeNull();
  });

  it("give the same slot and key however the code was typed, and a different one otherwise", async () => {
    const a = await deriveSyncKeys("K7Q2-M9XD-4PH1-R8WT-2CV0");
    const b = await deriveSyncKeys("k7q2m9xd4phlr8wt2cvo");
    const c = await deriveSyncKeys(newSyncCode());
    expect(a.slot).toMatch(/^[0-9a-f]{32}$/);
    expect(a.slot).toBe(b.slot);
    expect(a.slot).not.toBe(c.slot);
    const sealed = await sealDoc(a.key, { version: 1, sections: {} });
    expect(await openDoc(b.key, sealed)).toEqual({ version: 1, sections: {} });
    expect(await openDoc(c.key, sealed)).toBeUndefined();
    await expect(deriveSyncKeys("nope")).rejects.toThrow();
  });
});

describe("sealed copies", () => {
  const doc: SyncDoc = {
    version: 1,
    sections: {
      streak: { at: 1, data: JSON.stringify({ log: Array.from({ length: 500 }, (_, i) => i) }) },
      future: { at: 2, data: "kept for newer devices" },
    },
  };

  it("open to exactly what was sealed, compressed on the way", async () => {
    const { key } = await deriveSyncKeys(newSyncCode());
    const sealed = await sealDoc(key, doc);
    expect(sealed).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(sealed.length).toBeLessThan(JSON.stringify(doc).length);
    expect(await openDoc(key, sealed)).toEqual(doc);
  });

  it("go back and forth with a browser that has no gzip of its own", async () => {
    const { key } = await deriveSyncKeys(newSyncCode());
    const sealed = await sealDoc(key, doc);
    vi.stubGlobal("CompressionStream", undefined);
    vi.stubGlobal("DecompressionStream", undefined);
    const there = await openDoc(key, sealed);
    const back = await sealDoc(key, doc);
    vi.unstubAllGlobals();
    expect(there).toEqual(doc);
    expect(await openDoc(key, back)).toEqual(doc);
  });

  it("don't open when changed or cut short", async () => {
    const { key } = await deriveSyncKeys(newSyncCode());
    const sealed = await sealDoc(key, doc);
    const flipped = sealed.slice(0, 30) + (sealed[30] === "A" ? "B" : "A") + sealed.slice(31);
    expect(await openDoc(key, flipped)).toBeUndefined();
    expect(await openDoc(key, sealed.slice(0, 20))).toBeUndefined();
    expect(await openDoc(key, "")).toBeUndefined();
  });
});

describe("a copy on a relay", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("isn't waited for without end", { timeout: 20_000 }, async () => {
    const keys = await deriveSyncKeys(newSyncCode());
    vi.stubGlobal("fetch", (_url: string, { signal }: RequestInit) => {
      return new Promise((_, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason));
      });
    });
    const enough = AbortSignal.timeout(20);
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(enough);
    await expect(new SyncSlot("https://example.test/relay", keys).get()).rejects.toThrow(
      "Can't reach Fogroll's server.",
    );
  });

  it("is had without a limit by iPhones on iOS 15, which can't set one", async () => {
    const slot = new SyncSlot("https://example.test/relay", await deriveSyncKeys(newSyncCode()));
    const relay = vi.fn(async () => Response.json({ rev: 0 }, { status: 404 }));
    vi.stubGlobal("fetch", relay);
    vi.stubGlobal("AbortSignal", {});
    expect(await slot.get()).toBeNull();
    expect(relay).toHaveBeenCalledOnce();
  });

  // The relay before it could say "you have it": a page or helper may be newer than the relay.
  it("is taken as sent by one that always sends it", async () => {
    const keys = await deriveSyncKeys(newSyncCode());
    const docs = [1, 1, 2].map((at): SyncDoc => ({
      version: 1,
      sections: { streak: { at, data: `streak ${at}` } },
    }));
    let looks = 0;
    vi.stubGlobal("fetch", async () => {
      const doc = docs[looks++]!;
      return Response.json({ rev: looks, data: await sealDoc(keys.key, doc) });
    });
    const slot = new SyncSlot("https://example.test/relay", keys);
    for (const [i, doc] of docs.entries()) expect(await slot.get()).toEqual({ rev: i + 1, doc });
  });
});

describe("deciding a section", () => {
  const here = (digest: string, empty = false) => ({ digest, empty });

  it("sends what only this device has, and leaves an empty one alone", () => {
    expect(decide(here("a"), null, null)).toBe("send");
    expect(decide(here("a", true), null, null)).toBe("same");
  });

  it("takes the copy on a fresh device, and whatever changed only there", () => {
    expect(decide(here("empty", true), "b", null)).toBe("take");
    expect(decide(here("a"), "b", "a")).toBe("take");
  });

  it("sends what changed only here", () => {
    expect(decide(here("b"), "a", "a")).toBe("send");
    // Emptied on purpose since they last met: that is a change to send, not a fresh device.
    expect(decide(here("empty", true), "a", "a")).toBe("send");
  });

  it("takes the copy back over a streak lost to a damaged file, once its meeting is forgotten", () => {
    const raw = JSON.stringify({
      code: "K7Q2-M9XD-4PH1-R8WT-2CV0",
      rev: 3,
      base: { streak: "a", settings: "s" },
      here: { streak: "b", settings: "s" },
    });
    const saved = parseSyncSaved(forgetSection(raw, "streak"));
    expect(saved).toEqual({
      code: "K7Q2-M9XD-4PH1-R8WT-2CV0",
      rev: 3,
      base: { settings: "s" },
      here: { settings: "s" },
    });
    expect(decide(here("empty", true), "a", saved?.base.streak ?? null)).toBe("take");
    // Anything that isn't a saved sync is left as it was.
    expect(forgetSection("", "streak")).toBe("");
    expect(forgetSection(null, "streak")).toBeNull();
  });

  it("calls it a conflict when both changed, or a device with data meets a copy for the first time", () => {
    expect(decide(here("b"), "c", "a")).toBe("conflict");
    expect(decide(here("b"), "c", null)).toBe("conflict");
    expect(decide(here("c"), "c", "a")).toBe("same");
  });
});

/** A copy kept in memory, like the relay's. */
class MemorySlot implements SlotStore {
  copy: { rev: number; doc: SyncDoc } | null = null;
  looks = 0;
  puts = 0;
  /** Runs just before the next save lands, to stage another device saving first. */
  before: (() => void) | null = null;
  /** Runs once the next save has landed, before it's answered. */
  after: (() => void) | null = null;
  /** Runs while the next look, or a deletion, is answered. */
  meanwhile: { get?: () => Promise<unknown>; remove?: () => Promise<unknown> } = {};

  async get() {
    this.looks++;
    const copy = this.copy && structuredClone(this.copy);
    const { get } = this.meanwhile;
    this.meanwhile = {};
    await get?.();
    return copy;
  }
  async put(rev: number, doc: SyncDoc) {
    const { before } = this;
    this.before = null;
    before?.();
    const current = this.copy?.rev ?? 0;
    if (rev !== current) return { ok: false as const, rev: current };
    this.puts++;
    this.copy = { rev: current + 1, doc: structuredClone(doc) };
    const { after } = this;
    this.after = null;
    after?.();
    return { ok: true as const, rev: current + 1 };
  }
  async remove() {
    this.copy = null;
    await this.meanwhile.remove?.();
  }
}

/** A device with one text section. */
function device(name: "streak" | "rolls", data: string, merge?: SyncSide["merge"]) {
  const d: {
    data: string;
    point: SyncPoint;
    side: SyncSide;
    sync(slot: SlotStore, choices?: SyncOnceOptions["choices"]): Promise<SyncReport>;
  } = {
    data,
    point: { rev: 0, base: {} },
    side: {
      name,
      read: () => d.data,
      empty: (v: string) => v === "",
      knows: (v: string) => !v.startsWith("v3:"),
      apply: (v: string) => void (d.data = v),
      merge: merge ?? (() => null),
    },
    async sync(slot, choices = {}) {
      const report = await syncOnce(slot, d.point, [d.side], {
        choices,
        now: () => 5,
        remember: (point) => void (d.point = point),
      });
      d.point = report.point;
      return report;
    },
  };
  return d;
}

describe("syncing", () => {
  it("carries one device's data to a fresh one, and changes back and forth", async () => {
    const slot = new MemorySlot();
    const a = device("streak", "A1");
    const b = device("streak", "");
    expect((await a.sync(slot)).sent).toEqual(["streak"]);
    expect(await b.sync(slot)).toMatchObject({ took: ["streak"], sent: [] });
    expect(b.data).toBe("A1");

    b.data = "B2";
    await b.sync(slot);
    expect((await a.sync(slot)).took).toEqual(["streak"]);
    expect(a.data).toBe("B2");
    expect(slot.copy?.doc.sections.streak).toEqual({ at: 5, data: "B2" });
  });

  it("never overwrites a change made here while it was syncing", async () => {
    const slot = new MemorySlot();
    const a = device("streak", "A1");
    const b = device("streak", "");
    await a.sync(slot);
    await b.sync(slot);
    a.data = "A2";
    await a.sync(slot);

    // A result is entered on b just after the sync read its streak.
    let entered = false;
    b.side.read = () => {
      const now = b.data;
      if (!entered) {
        entered = true;
        b.data = "A1 and a match";
      }
      return now;
    };
    const report = await b.sync(slot);
    expect(b.data).toBe("A1 and a match");
    expect(report.conflicts.map((c) => c.local)).toEqual(["A1 and a match"]);
  });

  it("saves nothing when nothing changed", async () => {
    const slot = new MemorySlot();
    const a = device("streak", "A1");
    await a.sync(slot);
    await a.sync(slot);
    await a.sync(slot);
    expect(slot.puts).toBe(1);
  });

  it("holds a section changed on both sides, until the person chooses", async () => {
    const slot = new MemorySlot();
    const a = device("streak", "A1");
    const b = device("streak", "");
    await a.sync(slot);
    await b.sync(slot);
    a.data = "A2";
    b.data = "B2";
    await a.sync(slot);

    const held = await b.sync(slot);
    expect(held.conflicts).toEqual([
      { name: "streak", local: "B2", remote: { at: 5, data: "A2" } },
    ]);
    expect(b.data).toBe("B2");
    expect(slot.copy?.doc.sections.streak?.data).toBe("A2");

    await b.sync(slot, { streak: { keep: "local", seen: held.conflicts[0]! } });
    expect(slot.copy?.doc.sections.streak?.data).toBe("B2");
    await a.sync(slot);
    expect(a.data).toBe("B2");
  });

  it("asks again when what the answer gives up has changed since", async () => {
    const slot = new MemorySlot();
    const a = device("streak", "A1");
    const b = device("streak", "B1");
    await a.sync(slot);
    const seen = (await b.sync(slot)).conflicts[0]!;

    // Another match here: the synced one was only chosen over what was here before it.
    b.data = "B2";
    const again = await b.sync(slot, { streak: { keep: "remote", seen } });
    expect(again.conflicts.map((c) => c.local)).toEqual(["B2"]);
    expect(b.data).toBe("B2");

    // And one on the other device, which this one hasn't shown yet.
    a.data = "A2";
    await a.sync(slot);
    const other = await b.sync(slot, { streak: { keep: "local", seen: again.conflicts[0]! } });
    expect(other.conflicts.map((c) => c.remote.data)).toEqual(["A2"]);
    expect(slot.copy?.doc.sections.streak?.data).toBe("A2");

    // What's kept may have gone on meanwhile.
    b.data = "B3";
    await b.sync(slot, { streak: { keep: "local", seen: other.conflicts[0]! } });
    expect(slot.copy?.doc.sections.streak?.data).toBe("B3");
  });

  it("knows its own save again when the answer to it was lost", async () => {
    const slot = new MemorySlot();
    const a = device("streak", "A1");
    await a.sync(slot);
    a.data = "A2";
    slot.after = () => {
      throw new SyncError("offline", "No answer.");
    };
    await expect(a.sync(slot)).rejects.toThrow("No answer.");
    expect(slot.copy?.doc.sections.streak?.data).toBe("A2");

    // Also with a match since: that goes on from what arrived.
    a.point = parseSyncSaved(JSON.stringify({ code: newSyncCode(), ...a.point }))!;
    a.data = "A3";
    expect(await a.sync(slot)).toMatchObject({ sent: ["streak"], conflicts: [] });
    expect(slot.copy?.doc.sections.streak?.data).toBe("A3");
    expect(a.point.sent).toBeUndefined();
  });

  it("still asks when that save never arrived and another device's did", async () => {
    const slot = new MemorySlot();
    const a = device("streak", "A1");
    const b = device("streak", "");
    await a.sync(slot);
    await b.sync(slot);
    a.data = "A2";
    slot.before = () => {
      throw new SyncError("offline", "No connection.");
    };
    await expect(a.sync(slot)).rejects.toThrow("No connection.");
    b.data = "B2";
    await b.sync(slot);
    expect((await a.sync(slot)).conflicts).toHaveLength(1);
    expect(a.data).toBe("A2");
  });

  it("remembers what it took and settled though the save after it failed", async () => {
    const slot = new MemorySlot();
    const a = device("streak", "A1");
    const rolls = device("rolls", "r1");
    let point: SyncPoint = { rev: 0, base: {} };
    const both = () =>
      syncOnce(slot, point, [a.side, rolls.side], { remember: (p) => void (point = p) });
    point = (await both()).point;
    slot.copy!.doc.sections.streak = { at: 6, data: "A2" };
    slot.copy!.rev++;
    rolls.data = "r2";
    slot.before = () => {
      throw new SyncError("offline", "No connection.");
    };
    await expect(both()).rejects.toThrow("No connection.");
    expect(a.data).toBe("A2");

    a.data = "A3";
    const report = await both();
    expect(report.conflicts).toEqual([]);
    expect(slot.copy?.doc.sections).toMatchObject({
      streak: { data: "A3" },
      rolls: { data: "r2" },
    });
  });

  it("gives a merge what both had before", async () => {
    const slot = new MemorySlot();
    const pasts: (string | null)[] = [];
    const merge: SyncSide["merge"] = (local, remote, _first, past) => {
      pasts.push(past);
      return `${local}+${remote.data}`;
    };
    const a = device("rolls", "1", merge);
    const b = device("rolls", "", merge);
    a.side.remembers = b.side.remembers = true;
    await a.sync(slot);
    await b.sync(slot);
    a.data = "A";
    b.data = "B";
    await a.sync(slot);
    await b.sync(slot);
    expect(pasts).toEqual(["1"]);
    a.data = "C";
    b.data = "D";
    await b.sync(slot);
    await a.sync(slot);
    // Its own save was the last meeting, not the merge it hasn't seen.
    expect(pasts).toEqual(["1", "A"]);
  });

  it("can keep the synced side instead", async () => {
    const slot = new MemorySlot();
    const a = device("streak", "A1");
    const b = device("streak", "B1");
    await a.sync(slot);
    const seen = (await b.sync(slot)).conflicts[0]!;
    await b.sync(slot, { streak: { keep: "remote", seen } });
    expect(b.data).toBe("A1");
    expect(slot.puts).toBe(1);
  });

  it("merges where the section can", async () => {
    const slot = new MemorySlot();
    const union = (local: string, remote: { data: string }) =>
      [...new Set([...local, ...remote.data])].sort().join("");
    const a = device("rolls", "ab", union);
    const b = device("rolls", "", union);
    await a.sync(slot);
    await b.sync(slot);
    a.data = "abc";
    b.data = "abd";
    await a.sync(slot);
    expect((await b.sync(slot)).conflicts).toEqual([]);
    expect(b.data).toBe("abcd");
    await a.sync(slot);
    expect(a.data).toBe("abcd");
  });

  it("starts over when another device saves first, without losing either change", async () => {
    const slot = new MemorySlot();
    const a = device("streak", "A1");
    const rolls = device("rolls", "r1");
    await a.sync(slot);
    a.data = "A2";
    slot.before = () => {
      // Another device's section lands between this one's read and its save.
      slot.copy = {
        rev: slot.copy!.rev + 1,
        doc: { version: 1, sections: { ...slot.copy!.doc.sections, rolls: { at: 9, data: "r1" } } },
      };
    };
    await a.sync(slot);
    expect(slot.copy?.doc.sections).toEqual({
      streak: { at: 5, data: "A2" },
      rolls: { at: 9, data: "r1" },
    });
    expect(a.point.rev).toBe(slot.copy?.rev);
    expect(rolls.data).toBe("r1");
  });

  it("neither takes nor overwrites what a newer version saved", async () => {
    const slot = new MemorySlot();
    const a = device("streak", "A1");
    await a.sync(slot);
    // Another device, updated first, moves the streak to a format this one doesn't know.
    slot.copy = { rev: 2, doc: { version: 1, sections: { streak: { at: 6, data: "v3:A2" } } } };
    expect(await a.sync(slot)).toMatchObject({ outdated: ["streak"], took: [], sent: [] });
    a.data = "A1 and a match";
    expect((await a.sync(slot)).outdated).toEqual(["streak"]);
    expect(a.data).toBe("A1 and a match");
    expect(slot.copy.doc.sections.streak!.data).toBe("v3:A2");
    // Updated: both have changed since they last met, so the person is asked.
    a.side.knows = () => true;
    expect((await a.sync(slot)).conflicts).toHaveLength(1);
  });

  it("doesn't send back a copy without what it couldn't keep of it", async () => {
    const slot = new MemorySlot();
    const old = device("streak", "");
    // A newer version adds "+note", which this one drops when it reads the streak.
    old.side.apply = (v) => void (old.data = v.replace("+note", ""));
    slot.copy = { rev: 1, doc: { version: 1, sections: { streak: { at: 1, data: "A1+note" } } } };
    expect((await old.sync(slot)).took).toEqual(["streak"]);
    expect(old.data).toBe("A1");
    expect(await old.sync(slot)).toMatchObject({ sent: [], took: [], conflicts: [] });
    expect(slot.copy.doc.sections.streak!.data).toBe("A1+note");
    // The other device's next change still arrives, and this one's own still go out.
    slot.copy = { rev: 2, doc: { version: 1, sections: { streak: { at: 2, data: "A2+note" } } } };
    expect(await old.sync(slot)).toMatchObject({ took: ["streak"], conflicts: [] });
    old.data = "A3";
    expect((await old.sync(slot)).sent).toEqual(["streak"]);
  });

  it("keeps sections it doesn't use", async () => {
    const slot = new MemorySlot();
    slot.copy = { rev: 3, doc: { version: 1, sections: { future: { at: 1, data: "x" } } } };
    const a = device("streak", "A1");
    await a.sync(slot);
    expect(slot.copy.doc.sections.future).toEqual({ at: 1, data: "x" });
  });
});

describe("a device's sync", () => {
  /** `shared`: what another window of the same device saves too, like a browser's tabs. */
  function setup(slot = new MemorySlot(), data = "", shared?: { text: string | null }) {
    const d = device("streak", data);
    const store = shared ?? { text: null as string | null };
    const syncer = new Syncer({
      relay: "unused",
      sides: [d.side],
      load: async () => store.text,
      save: (text) => void (store.text = text),
      ...(shared && { stillSaved: (code) => parseSyncSaved(store.text)?.code === code }),
      changed: () => {},
      everyMs: 3_600_000,
      open: () => slot,
    });
    return { d, store, syncer, slot };
  }

  /** Two windows of one device, syncing. */
  async function windows() {
    const one = setup(undefined, "A1", { text: null });
    const code = await one.syncer.create();
    const two = setup(one.slot, "A1", one.store);
    await two.syncer.start();
    return { one, two, code, slot: one.slot, store: one.store };
  }

  /** Until it's on another code than `from`, and still has the keys to work out from it. */
  async function takesUp(syncer: Syncer, from: string | null = null) {
    for (let i = 0; i < 20 && syncer.code === from; i++) await Promise.resolve();
    expect(syncer.code).not.toBe(from);
  }

  it("makes a code, joins it elsewhere, and remembers both", async () => {
    const one = setup(undefined, "A1");
    const code = await one.syncer.create();
    expect(one.syncer.status.state).toBe("synced");
    expect(parseSyncSaved(one.store.text)?.code).toBe(code);

    const two = setup(one.slot);
    expect(await two.syncer.join(code.toLowerCase())).toBeNull();
    expect(two.d.data).toBe("A1");
    expect(parseSyncSaved(two.store.text)).toMatchObject({ code, rev: 1 });
    one.syncer.stop();
    two.syncer.stop();
  });

  it("says why it can't join", async () => {
    const { syncer } = setup();
    expect(await syncer.join("hello")).toMatch(/isn't a sync code/);
    expect(await syncer.join(newSyncCode())).toMatch(/Nothing is synced/);
    expect(syncer.code).toBeNull();
  });

  it("asks about a conflict and settles it when told", async () => {
    const one = setup(undefined, "A1");
    const code = await one.syncer.create();
    const two = setup(one.slot, "B1");
    await two.syncer.join(code);
    expect(two.syncer.conflicts.map((c) => c.name)).toEqual(["streak"]);
    two.syncer.choose("streak", "remote");
    await two.syncer.sync();
    expect(two.syncer.conflicts).toEqual([]);
    expect(two.d.data).toBe("A1");
    one.syncer.stop();
    two.syncer.stop();
  });

  it("keeps a choice until the relay is reached, and matches entered meanwhile", async () => {
    const one = setup(undefined, "A1");
    const code = await one.syncer.create();
    const two = setup(one.slot, "B1");
    await two.syncer.join(code);
    const chooseOffline = async () => {
      const get = vi
        .spyOn(one.slot, "get")
        .mockRejectedValue(new SyncError("offline", "No connection."));
      two.syncer.choose("streak", "remote");
      await vi.waitFor(() => expect(two.syncer.status.state).toBe("failed"));
      expect(two.syncer.chosen("streak")).toBe("remote");
      get.mockRestore();
    };
    await chooseOffline();
    two.d.data = "B2";
    await two.syncer.sync();
    expect(two.d.data).toBe("B2");
    expect(two.syncer.conflicts.map((c) => c.local)).toEqual(["B2"]);
    expect(two.syncer.chosen("streak")).toBeNull();

    // With nothing entered, it's settled as soon as the relay answers.
    await chooseOffline();
    await two.syncer.sync();
    expect(two.d.data).toBe("A1");
    expect(two.syncer.conflicts).toEqual([]);
    one.syncer.stop();
    two.syncer.stop();
  });

  it("doesn't send an older streak over the copy when the newer one never got on the disk", async () => {
    const one = setup(undefined, "A1");
    const code = await one.syncer.create();
    const two = setup(one.slot);
    await two.syncer.join(code);
    const onDisk = two.d.data;

    // The disk is full from here on: what's taken is only in memory.
    two.d.side.stored = async () => false;
    one.d.data = "A2";
    await one.syncer.sync();
    await two.syncer.sync();
    expect(two.d.data).toBe("A2");

    const restarted = async () => {
      const again = setup(one.slot, onDisk);
      again.store.text = two.store.text;
      await again.syncer.start();
      again.syncer.stop();
      return again.d.data;
    };
    expect(await restarted()).toBe("A2");

    // The same goes for one entered here, which only the copy has then.
    two.d.data = "A3";
    await two.syncer.sync();
    expect(await restarted()).toBe("A3");
    expect(one.slot.copy?.doc.sections.streak?.data).toBe("A3");

    // Once it can be saved, that's what the next start goes on from.
    two.d.side.stored = async () => true;
    await two.syncer.sync();
    expect(parseSyncSaved(two.store.text)).toEqual(two.syncer.saved);
    one.syncer.stop();
    two.syncer.stop();
  });

  it("picks the saved code up again on start, and forgets it on leave", async () => {
    const one = setup(undefined, "A1");
    const code = await one.syncer.create();
    one.syncer.stop();
    const again = setup(one.slot, "A1");
    again.store.text = one.store.text;
    await again.syncer.start();
    expect(again.syncer.code).toBe(code);
    await again.syncer.forget();
    expect(again.syncer.code).toBeNull();
    expect(again.store.text).toBeNull();
    expect(one.slot.copy).toBeNull();
  });

  it("writes what it keeps only when that changed, and again after a write that failed", async () => {
    const slot = new MemorySlot();
    const d = device("streak", "A1");
    let fails = false;
    const written: string[] = [];
    const syncer = new Syncer({
      relay: "unused",
      sides: [d.side],
      load: async () => null,
      save: async (text) => {
        if (fails) throw new Error("disk full");
        written.push(text!);
      },
      changed: () => {},
      everyMs: 3_600_000,
      open: () => slot,
    });
    await syncer.create();
    const before = written.length;
    await syncer.sync();
    await syncer.sync();
    expect(written.length).toBe(before);

    d.data = "A2";
    fails = true;
    await syncer.sync();
    expect(written.length).toBe(before);
    fails = false;
    await syncer.sync();
    expect(written.length).toBe(before + 1);
    expect(parseSyncSaved(written.at(-1)!)).toEqual(syncer.saved);
    syncer.stop();
  });

  const fine = async () => {};
  const held = async () => {
    throw new SyncError("unread", "Another program has the file.");
  };
  const full = async () => {
    throw new Error("disk full");
  };
  /** One that keeps its state in a file, which can turn out to be `held`, or the disk `full`. */
  function onDisk(slot: MemorySlot, data: string, text: string | null) {
    const d = device("streak", data);
    const file = { text, reading: fine, saving: fine };
    const syncer = new Syncer({
      relay: "unused",
      sides: [d.side],
      load: async () => {
        await file.reading();
        return file.text;
      },
      save: async (text) => {
        await file.saving();
        file.text = text;
      },
      changed: () => {},
      open: () => slot,
    });
    return { d, file, syncer };
  }

  /** What a device keeps that has synced A1. */
  async function synced() {
    const { syncer, slot, store } = setup(undefined, "A1");
    const code = await syncer.create();
    syncer.stop();
    return { code, slot, text: store.text };
  }

  describe("that can't read or save its code", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it("says so, and starts once it can be read", async () => {
      const { code, slot, text } = await synced();
      const { d, file, syncer } = onDisk(slot, "A1", text);
      file.reading = held;
      await syncer.start();
      expect(syncer.status).toMatchObject({
        kind: "unread",
        message: "Another program has the file.",
      });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(syncer.code).toBeNull();

      file.reading = fine;
      d.data = "A2";
      await vi.advanceTimersByTimeAsync(10_000);
      await vi.waitFor(() => expect(syncer.status.state).toBe("synced"));
      expect(syncer.code).toBe(code);
      expect(slot.copy!.doc.sections.streak!.data).toBe("A2");
      syncer.stop();
    });

    it("is off when there turns out to be none", async () => {
      const { file, syncer } = onDisk(new MemorySlot(), "A1", null);
      file.reading = held;
      await syncer.start();
      expect(syncer.status.state).toBe("failed");
      file.reading = fine;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(syncer.status.state).toBe("off");
      expect(vi.getTimerCount()).toBe(0);
    });

    it("doesn't try again once stopped, also when that's while it's read", async () => {
      const { slot, text } = await synced();
      const { file, syncer } = onDisk(slot, "A1", text);
      file.reading = held;
      await syncer.start();
      syncer.stop();
      const starting = syncer.start();
      syncer.stop();
      await starting;
      expect(vi.getTimerCount()).toBe(0);

      file.reading = fine;
      const again = syncer.start();
      syncer.stop();
      await again;
      expect(syncer.code).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("goes on with it when a new one is asked for before it's read", async () => {
      const { code, slot, text } = await synced();
      const { file, syncer } = onDisk(slot, "A1", text);
      const starting = syncer.start();
      expect(await syncer.create()).toBe(code);
      await starting;
      expect(syncer.code).toBe(code);
      expect(parseSyncSaved(file.text)?.code).toBe(code);
      syncer.stop();
    });

    it("goes on with it when a new one is asked for and it can be read after all", async () => {
      const { code, slot, text } = await synced();
      const { file, syncer } = onDisk(slot, "A1", text);
      file.reading = held;
      await syncer.start();
      // Held for longer: it isn't saved over, however often a new one is asked for.
      for (let i = 0; i < 2; i++) {
        await expect(syncer.create()).rejects.toThrow("There may be a code here already");
      }
      expect(syncer.status).toMatchObject({ kind: "unread" });
      expect(file.text).toBe(text);

      file.reading = fine;
      expect(await syncer.create()).toBe(code);
      expect(syncer.status.state).toBe("synced");
      expect(parseSyncSaved(file.text)?.code).toBe(code);
      syncer.stop();
    });

    it("makes way for one that's entered, while it can't be read, if that can be saved", async () => {
      const other = await synced();
      const { slot, text } = await synced();
      const { file, syncer } = onDisk(other.slot, "A1", text);
      file.reading = held;
      file.saving = full;
      await syncer.start();
      await expect(syncer.join(other.code)).rejects.toThrow("disk full");
      await vi.waitFor(() => expect(syncer.status).toMatchObject({ kind: "unread" }));
      expect(syncer.code).toBeNull();
      expect(file.text).toBe(text);

      file.saving = fine;
      expect(await syncer.join(other.code)).toBeNull();
      expect(syncer.status.state).toBe("synced");
      expect(parseSyncSaved(file.text)?.code).toBe(other.code);
      expect(slot.copy!.doc.sections.streak!.data).toBe("A1");
      syncer.stop();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("says it's on as soon as it's read, while it can't be saved again yet", async () => {
      const { code, slot, text } = await synced();
      const { file, syncer } = onDisk(slot, "A1", text);
      const { looks } = slot;
      let save: (() => void) | undefined;
      file.saving = () => new Promise<void>((done) => (save = done));
      const starting = syncer.start();
      await vi.waitFor(() => expect(save).toBeDefined());
      expect(syncer.status.state).toBe("syncing");
      expect(syncer.code).toBe(code);
      expect(slot.looks).toBe(looks);
      file.saving = fine;
      save!();
      await starting;
      expect(syncer.status.state).toBe("synced");
      syncer.stop();
    });

    it("doesn't go on once it's stopped while it's saved again", async () => {
      const { slot, text } = await synced();
      const { file, syncer } = onDisk(slot, "A1", text);
      const { looks } = slot;
      file.saving = async () => syncer.stop();
      await syncer.start();
      expect(slot.looks).toBe(looks);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("syncs all the same when it can't be saved again at the start, and saves it later", async () => {
      const { code, slot, text } = await synced();
      const { d, file, syncer } = onDisk(slot, "A1", text);
      file.saving = full;
      await syncer.start();
      expect(syncer.status.state).toBe("synced");
      expect(syncer.code).toBe(code);
      // Regularly too, not only when something changes here.
      const other = onDisk(slot, "A1", text);
      await other.syncer.start();
      other.syncer.stop();
      other.d.data = "A2";
      await other.syncer.sync();
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.waitFor(() => expect(d.data).toBe("A2"));

      file.saving = fine;
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.waitFor(() => expect(parseSyncSaved(file.text)?.rev).toBe(2));
      syncer.stop();
    });

    it.each(["create", "join"] as const)(
      "stays off, with nothing sent or taken, when a fresh one can't be saved (%s)",
      async (how) => {
        const other = await synced();
        const slot = how === "create" ? new MemorySlot() : other.slot;
        const mine = how === "create" ? "A2" : "";
        const { d, file, syncer } = onDisk(slot, mine, null);
        const { puts } = slot;
        file.saving = async () => {
          // As after a match that's entered right then.
          await syncer.sync();
          await full();
        };
        const taken = how === "create" ? syncer.create() : syncer.join(other.code);
        await expect(taken).rejects.toThrow("disk full");
        await vi.advanceTimersByTimeAsync(120_000);
        expect(syncer.code).toBeNull();
        expect(syncer.status.state).toBe("off");
        expect([slot.puts, d.data]).toEqual([puts, mine]);
        expect(vi.getTimerCount()).toBe(0);

        file.saving = fine;
        const code = await syncer.create();
        expect(parseSyncSaved(file.text)?.code).toBe(code);
        syncer.stop();
      },
    );

    it("goes on with one that's entered before it's clear that a new one can't be saved", async () => {
      const { code, slot } = await synced();
      const { file, syncer } = onDisk(slot, "", null);
      let fail: (() => void) | undefined;
      file.saving = () => new Promise((_, no) => (fail = () => no(new Error("disk full"))));
      const made = syncer.create();
      await vi.waitFor(() => expect(fail).toBeDefined());
      file.saving = fine;
      expect(await syncer.join(code)).toBeNull();
      fail!();
      await expect(made).rejects.toThrow("disk full");
      expect(syncer.status.state).toBe("synced");
      expect(syncer.code).toBe(code);
      syncer.stop();
    });
  });

  it.each(["start", "create"] as const)(
    "stays off when left while its keys are made (%s)",
    async (how) => {
      const { slot, store, syncer } = setup(undefined, "A1");
      if (how === "start") store.text = JSON.stringify({ code: newSyncCode(), rev: 1, base: {} });
      const starting = syncer[how]();
      await takesUp(syncer);
      await syncer.leave();
      await starting;
      expect(syncer.code).toBeNull();
      expect(store.text).toBeNull();
      expect(slot.looks).toBe(0);
    },
  );

  it("follows what another window of the same device saved", async () => {
    const one = setup(undefined, "A1");
    const code = await one.syncer.create();
    // A second window sharing the first one's saved state, opened before it started syncing.
    const two = setup(one.slot, "A1");
    two.store.text = one.store.text;
    await two.syncer.reload();
    expect(two.syncer.code).toBe(code);

    // The first moves on; without taking up its meeting, the second would send its own back.
    one.d.data = "A2";
    await one.syncer.sync();
    two.d.data = "A2";
    two.store.text = one.store.text;
    await two.syncer.reload();
    const other = setup(one.slot);
    await other.syncer.join(code);
    other.d.data = "A3";
    await other.syncer.sync();
    await two.syncer.sync();
    expect(two.syncer.conflicts).toEqual([]);
    expect(two.d.data).toBe("A3");

    two.store.text = null;
    await two.syncer.reload();
    expect(two.syncer.code).toBeNull();
    expect(two.syncer.status.state).toBe("off");
    one.syncer.stop();
    other.syncer.stop();
  });

  it("runs no more syncs once stopped, not even one that was waiting", async () => {
    const { syncer, slot } = setup(undefined, "A1");
    await syncer.create();
    const before = slot.looks;
    const syncing = syncer.sync();
    void syncer.sync();
    syncer.stop();
    await syncing;
    expect(slot.looks).toBe(before + 1);
  });

  it.each(["before", "after"])(
    "deletes the copy for good, also with a sync begun just %s that would save it again",
    async (when) => {
      const { d, syncer, slot, store } = setup(undefined, "A1");
      await syncer.create();
      d.data = "A2";
      if (when === "before") void syncer.sync();
      // While the copy is already gone, and the answer still on its way.
      slot.meanwhile.remove = () => syncer.sync();
      expect(await syncer.forget()).toBe(true);
      expect(slot.copy).toBeNull();
      expect(store.text).toBeNull();
      expect(syncer.status.state).toBe("off");
    },
  );

  it("deletes the copy for good, also when it's started again before the answer", async () => {
    const { d, syncer, slot, store } = setup(undefined, "A1");
    await syncer.create();
    d.data = "A2";
    // As when the page is left and come back to.
    slot.meanwhile.remove = () => {
      syncer.stop();
      return syncer.start();
    };
    expect(await syncer.forget()).toBe(true);
    expect(slot.copy).toBeNull();
    expect(store.text).toBeNull();
    expect(syncer.status.state).toBe("off");
  });

  it("goes on with a code that another window took up while the old copy was deleted", async () => {
    const { syncer, slot, store } = setup(undefined, "A1");
    await syncer.create();
    const next = newSyncCode();
    slot.meanwhile.remove = () => {
      store.text = JSON.stringify({ code: next, rev: 0, base: {} });
      return syncer.reload();
    };
    expect(await syncer.forget()).toBe(true);
    expect(syncer.code).toBe(next);
    expect(syncer.status.state).toBe("synced");
    expect(parseSyncSaved(store.text)).toMatchObject({ code: next, rev: 1 });
    syncer.stop();
  });

  it("goes on with its code when the copy couldn't be deleted, to try again", async () => {
    const { d, syncer, slot, store } = setup(undefined, "A1");
    const code = await syncer.create();
    vi.spyOn(slot, "remove").mockRejectedValueOnce(new SyncError("offline", "Can't reach it."));
    expect(await syncer.forget()).toBe(false);
    expect(syncer.code).toBe(code);
    expect(parseSyncSaved(store.text)?.code).toBe(code);
    d.data = "A2";
    await syncer.sync();
    expect(slot.copy?.doc.sections.streak?.data).toBe("A2");
    expect(await syncer.forget()).toBe(true);
    expect(slot.copy).toBeNull();
    expect(store.text).toBeNull();
  });

  it("stays off when another window gave the code up while this one was stopped", async () => {
    const { one, two, slot, store } = await windows();
    one.syncer.stop();
    await two.syncer.forget();
    await one.syncer.start();
    expect(one.syncer.code).toBeNull();
    expect(one.syncer.status.state).toBe("off");
    one.d.data = "A2";
    await one.syncer.sync();
    expect(slot.copy).toBeNull();
    expect(store.text).toBeNull();
  });

  it("doesn't use a code given up in another window it hasn't heard from", async () => {
    const { one, two, slot, store } = await windows();
    await two.syncer.forget();
    one.d.data = "A2";
    await one.syncer.sync();
    await vi.waitFor(() => expect(one.syncer.status.state).toBe("off"));
    expect(slot.copy).toBeNull();
    expect(store.text).toBeNull();
  });

  it("saves nothing once the code is given up in another window during a sync", async () => {
    const { one, two, slot, store } = await windows();
    one.d.data = "A2";
    slot.meanwhile.get = () => two.syncer.forget();
    await one.syncer.sync();
    expect(slot.copy).toBeNull();
    expect(store.text).toBeNull();
    one.syncer.stop();
  });

  it("doesn't keep the code either when that sync only took something", async () => {
    const { one, two, slot, store } = await windows();
    const streak = { at: 9, data: "B1" };
    slot.copy = { rev: 2, doc: { version: 1, sections: { streak } } };
    slot.meanwhile.get = () => two.syncer.leave();
    await one.syncer.sync();
    expect(one.d.data).toBe("B1");
    expect(store.text).toBeNull();
    one.syncer.stop();
  });

  it("takes up the code that another window has moved on to", async () => {
    const { one, two, code } = await windows();
    await two.syncer.leave();
    const next = await two.syncer.create();
    expect(next).not.toBe(code);
    await one.syncer.sync();
    await vi.waitFor(() => expect(one.syncer.code).toBe(next));
    one.syncer.stop();
    two.syncer.stop();
  });

  it("goes off when another window gives the code up while its keys are made", async () => {
    const { one, two, slot, store } = await windows();
    one.syncer.stop();
    const { syncer } = setup(slot, "A1", store);
    const starting = syncer.start();
    await takesUp(syncer);
    await two.syncer.leave();
    await starting;
    expect(store.text).toBeNull();
    expect(syncer.code).toBeNull();
    expect(syncer.status.state).toBe("off");
  });

  it("does nothing more once it's stopped while its keys are made", async () => {
    const { slot, store, syncer } = setup(undefined, "A1", { text: null });
    store.text = JSON.stringify({ code: newSyncCode(), rev: 0, base: {} });
    const starting = syncer.start();
    await takesUp(syncer);
    syncer.stop();
    // Another window moves on to another code, which isn't for this one until it starts again.
    const next = JSON.stringify({ code: newSyncCode(), rev: 0, base: {} });
    store.text = next;
    await starting;
    expect(store.text).toBe(next);
    expect(slot.looks).toBe(0);
  });

  it("gets going all the same when another window syncs while its keys are made", async () => {
    const { one, two, slot, store } = await windows();
    one.syncer.stop();
    const older = store.text;
    two.d.data = "A2";
    await two.syncer.sync();
    two.syncer.stop();
    const newer = store.text;
    expect(newer).not.toBe(older);

    store.text = older;
    const { syncer } = setup(slot, "A2", store);
    const starting = syncer.start();
    await takesUp(syncer);
    store.text = newer;
    await syncer.reload();
    // The older meeting isn't saved over it, not even until the first look at the copy.
    let kept: string | null = null;
    slot.meanwhile.get = async () => void (kept = store.text);
    await starting;
    expect(syncer.status.state).toBe("synced");
    expect(parseSyncSaved(kept)).toEqual(parseSyncSaved(newer));
    syncer.stop();
  });

  it("leaves the copy it was on alone while it moves on to another code", async () => {
    const { d, slot, store, syncer } = setup(undefined, "A1", { text: null });
    const code = await syncer.create();
    const before = [slot.looks, slot.puts];
    store.text = JSON.stringify({ code: newSyncCode(), rev: 0, base: {} });
    const moving = syncer.reload();
    await takesUp(syncer, code);
    // As after a match that's entered right then, before the new one's copy can be opened.
    d.data = "A2";
    await syncer.sync();
    expect([slot.looks, slot.puts]).toEqual(before);
    await moving;
    syncer.stop();
  });

  it("reads saved state carefully", () => {
    expect(parseSyncSaved(null)).toBeNull();
    expect(parseSyncSaved("{")).toBeNull();
    expect(parseSyncSaved(JSON.stringify({ code: "bad", rev: 1, base: {} }))).toBeNull();
    expect(
      parseSyncSaved(
        JSON.stringify({ code: "k7q2m9xd4phlr8wt2cvo", rev: 2, base: { streak: "d", x: 1 } }),
      ),
    ).toEqual({ code: "K7Q2-M9XD-4PH1-R8WT-2CV0", rev: 2, base: { streak: "d" } });
  });
});
