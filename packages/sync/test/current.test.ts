import { describe, expect, it } from "vitest";
import { isCurrent, readUpstream } from "../src/current.ts";
import { normalize } from "../src/normalize.ts";
import { DATASETS, type DatasetName, type RawData } from "../src/upstream.ts";
import { FIXED_NOW, makeOverrides, makeRaw } from "./fixture.ts";

/** The snapshot built from `raw`. */
const built = (raw = makeRaw()) => normalize(raw, makeOverrides(), FIXED_NOW).snapshot;

const disabled = (...items: string[]) => items.map((item) => ({ item, type: "perk" }));

/** `raw` after an update of the game's perks. */
function updated(raw = makeRaw()): RawData {
  raw.versions["perks"]!.version = "99.0.0";
  raw.perks["Sprint"]!.description = "Run even faster.";
  return raw;
}

describe("isCurrent", () => {
  it("holds while nothing changed, whatever order upstream lists things in", () => {
    const raw = { ...makeRaw(), killswitch: disabled("Perk_B", "Perk_A") };
    const last = built(raw);
    expect(isCurrent(raw, last)).toBe(true);
    raw.killswitch.reverse();
    expect(isCurrent(raw, last)).toBe(true);
  });

  it("ends when something is disabled or enabled again, with every version the same", () => {
    const raw = { ...makeRaw(), killswitch: disabled("Perk_A") };
    const last = built(raw);
    expect(isCurrent({ ...raw, killswitch: [] }, last)).toBe(false);
    expect(isCurrent({ ...raw, killswitch: disabled("Perk_A", "Perk_B") }, last)).toBe(false);
  });

  it("ends with a new version", () => {
    expect(isCurrent(updated(), built())).toBe(false);
  });

  it("holds when only lists the snapshot doesn't use changed", () => {
    const raw = makeRaw();
    raw.versions["archives"]!.lastupdate = 99;
    expect(isCurrent(raw, built())).toBe(true);
  });

  it("doesn't hold for anything else than those two datasets", () => {
    expect(isCurrent({ versions: null, killswitch: null }, built())).toBe(false);
  });
});

describe("readUpstream", () => {
  /** An upstream that says what it was asked for, and keeps its answers as the real one does. */
  function source(upstream: RawData, answers: Partial<RawData>) {
    const asked: DatasetName[] = [];
    const saved: Partial<Record<DatasetName, unknown>> = { ...answers };
    return {
      asked,
      download: async (name: DatasetName) => {
        asked.push(name);
        return (saved[name] = upstream[name]);
      },
      saved: async (name: DatasetName) => saved[name] ?? null,
    };
  }

  it("asks for two datasets when nothing changed, and uses the saved ones for the rest", async () => {
    const from = source(makeRaw(), makeRaw());
    expect(await readUpstream(from, built())).toEqual(makeRaw());
    expect(from.asked).toEqual(["versions", "killswitch"]);
  });

  it("asks for everything after an update", async () => {
    const from = source(updated(), makeRaw());
    expect(await readUpstream(from, built())).toEqual(updated());
    expect(from.asked.toSorted()).toEqual([...DATASETS].sort());
  });

  it("asks for everything when something was switched off", async () => {
    const from = source({ ...makeRaw(), killswitch: disabled("Perk_A") }, makeRaw());
    await readUpstream(from, built());
    expect(from.asked).toHaveLength(DATASETS.length);
  });

  it("doesn't use answers that aren't the last snapshot's", async () => {
    // An update whose sync was blocked, and that upstream has taken back since.
    const from = source(makeRaw(), updated());
    expect(await readUpstream(from, built())).toEqual(makeRaw());
    expect(from.asked).toHaveLength(DATASETS.length);
  });

  it("asks again for an answer that's missing", async () => {
    const { maps: _, ...rest } = makeRaw();
    const from = source(makeRaw(), rest);
    expect(await readUpstream(from, built())).toEqual(makeRaw());
    expect(from.asked).toEqual(["versions", "killswitch", "maps"]);
  });

  it("asks for everything without a last snapshot", async () => {
    const from = source(makeRaw(), makeRaw());
    await readUpstream(from, null);
    expect(from.asked).toHaveLength(DATASETS.length);
  });
});
