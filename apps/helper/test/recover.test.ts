import { beforeEach, describe, expect, it, vi } from "vitest";

/** The files on "disk", and what was done to them. */
const disk = vi.hoisted(() => ({
  backups: new Map<string, string>(),
  aside: [] as string[],
  saved: [] as [string, string][],
}));

vi.mock("../src/lib/bridge.ts", () => ({
  loadBackup: (name: string) => Promise.resolve(disk.backups.get(name) ?? null),
  setAside: (name: string) => {
    disk.aside.push(name);
    return Promise.resolve();
  },
  saveText: (name: string, text: string) => {
    disk.saved.push([name, text]);
    return Promise.resolve();
  },
}));

const { dayName, readChecked, versioned, withRetries } = await import("../src/lib/recover.ts");

const options = { valid: versioned(1), what: "settings", otherwise: "so the defaults are back" };

beforeEach(() => {
  disk.backups.clear();
  disk.aside = [];
  disk.saved = [];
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
