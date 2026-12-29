import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The files on "disk", and what was done to them. */
const disk = vi.hoisted(() => ({
  backups: new Map<string, string>(),
  aside: [] as string[],
  /** The saves asked for, those that failed too. */
  saved: [] as [string, string][],
  /** How many saves fail before one works. */
  failing: 0,
}));

vi.mock("../src/lib/bridge.ts", () => ({
  loadBackup: (name: string) => Promise.resolve(disk.backups.get(name) ?? null),
  setAside: (name: string) => {
    disk.aside.push(name);
    return Promise.resolve();
  },
  saveText: (name: string, text: string) => {
    disk.saved.push([name, text]);
    if (disk.failing-- <= 0) return Promise.resolve();
    // As the Rust side says it: a string, not an Error.
    return Promise.reject("There is not enough space on the disk. (os error 112)");
  },
}));

const { dayName, readChecked, saver, versioned, withRetries } =
  await import("../src/lib/recover.ts");

const options = { valid: versioned(1), what: "settings", otherwise: "so the defaults are back" };

beforeEach(() => {
  disk.backups.clear();
  disk.aside = [];
  disk.saved = [];
  disk.failing = 0;
});

describe("reading a saved file that might be damaged", () => {
  it("uses a readable file as it is, and a missing one as missing", async () => {
    const good = JSON.stringify({ version: 1 });
    expect(await readChecked("settings.json", good, options)).toEqual({ text: good, note: null });
    expect(await readChecked("settings.json", null, options)).toEqual({ text: null, note: null });
    expect(disk.aside).toEqual([]);
  });

  it("sets a damaged file aside and puts the backup back, so no save writes over the backup", async () => {
    const backup = JSON.stringify({ version: 1, overlay: {} });
    disk.backups.set("settings.json", backup);
    const checked = await readChecked("settings.json", '{"version":1,"over', options);
    expect(checked.text).toBe(backup);
    expect(checked.note).toMatch(/copy from before its last save is back/);
    expect(disk.aside).toEqual(["settings.json"]);
    expect(disk.saved).toEqual([["settings.json", backup]]);
  });

  it("starts from defaults when the backup is damaged too, and says so", async () => {
    disk.backups.set("settings.json", "not json");
    const checked = await readChecked("settings.json", "{", options);
    expect(checked.text).toBeNull();
    expect(checked.note).toMatch(/no copy to go back to, so the defaults are back/);
    expect(disk.aside).toEqual(["settings.json"]);
    expect(disk.saved).toEqual([]);
  });

  it("goes back to the newest older copy that reads, and says it's older", async () => {
    disk.backups.set("streak.json", "not json");
    const good = JSON.stringify({ version: 1 });
    const older = async () => [
      { day: "2026-12-21", text: "{" },
      { day: "2026-12-20", text: good },
      { day: "2026-12-19", text: '{"version":1,"older":true}' },
    ];
    const checked = await readChecked("streak.json", "{", { ...options, older });
    expect(checked).toMatchObject({ text: good, older: true });
    expect(checked.note).toContain(`start of ${dayName("2026-12-20")}`);
    expect(disk.saved).toEqual([["streak.json", good]]);
  });

  it("knows only the versions it was told", () => {
    expect(versioned(1, 2)('{"version":2}')).toBe(true);
    expect(versioned(1)('{"version":2}')).toBe(false);
    expect(versioned(1)("null")).toBe(false);
  });
});

describe("trying a read again", () => {
  it("gives up only after the last try fails", async () => {
    let calls = 0;
    const flaky = () => (++calls < 3 ? Promise.reject(new Error("busy")) : Promise.resolve("ok"));
    expect(await withRetries(flaky, [0, 0, 0])).toBe("ok");
    expect(calls).toBe(3);
    await expect(withRetries(() => Promise.reject(new Error("gone")), [0, 0])).rejects.toThrow(
      "gone",
    );
  });
});

describe("saving a file after every change", () => {
  const failed = vi.fn();
  const texts = () => disk.saved.map(([, text]) => text);
  beforeEach(() => {
    vi.useFakeTimers();
    failed.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it("tries once more when one fails, and says nothing when that works", async () => {
    const { save } = saver("settings.json", failed);
    disk.failing = 1;
    save("a");
    await vi.advanceTimersByTimeAsync(4000);
    expect(texts()).toEqual(["a"]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(texts()).toEqual(["a", "a"]);
    expect(failed).not.toHaveBeenCalled();
  });

  it("says once that a slider's many saves failed, after trying the last one again", async () => {
    const { save } = saver("settings.json", failed);
    disk.failing = Infinity;
    for (const text of ["a", "b", "c"]) {
      save(text);
      await vi.advanceTimersByTimeAsync(100);
    }
    await vi.advanceTimersByTimeAsync(60_000);
    expect(texts()).toEqual(["a", "b", "c", "c"]);
    expect(failed).toHaveBeenCalledExactlyOnceWith("There is not enough space on the disk");
  });

  it("never puts an older text back over a newer one", async () => {
    const { save } = saver("settings.json", failed);
    disk.failing = 1;
    save("a");
    await vi.advanceTimersByTimeAsync(4000);
    save("b");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(texts()).toEqual(["a", "b"]);
    expect(failed).not.toHaveBeenCalled();
  });

  it("knows whether the newest text is on the disk", async () => {
    const { save, stored } = saver("settings.json", failed);
    expect(await stored()).toBe(true);
    save("a");
    expect(await stored()).toBe(true);
    disk.failing = 1;
    save("b");
    expect(await stored()).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await stored()).toBe(true);
    disk.failing = Infinity;
    save("c");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await stored()).toBe(false);
  });
});
