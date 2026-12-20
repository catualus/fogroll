import { describe, expect, it } from "vitest";
import {
  ACTION_WINDOW_MS,
  deriveKeys,
  isSecret,
  newSecret,
  open,
  parseAction,
  ReplayGuard,
  seal,
} from "../src/index.ts";

describe("secrets and keys", () => {
  it("makes 43-character base64url secrets, each different", () => {
    const a = newSecret();
    expect(isSecret(a)).toBe(true);
    expect(a).not.toBe(newSecret());
    expect(isSecret("short")).toBe(false);
    expect(isSecret(`${a.slice(0, 42)}+`)).toBe(false);
  });

  it("derives the same room from the same secret, and a different one otherwise", async () => {
    const secret = newSecret();
    const [a, b, c] = await Promise.all([
      deriveKeys(secret),
      deriveKeys(secret),
      deriveKeys(newSecret()),
    ]);
    expect(a.room).toMatch(/^[0-9a-f]{32}$/);
    expect(a.room).toBe(b.room);
    expect(a.room).not.toBe(c.room);
    // The room isn't the secret, or part of it.
    expect(secret).not.toContain(a.room);
  });

  it("refuses a secret that isn't one", async () => {
    await expect(deriveKeys("not-a-secret")).rejects.toThrow();
  });
});

describe("sealing", () => {
  it("opens what it sealed, only with the same key and direction", async () => {
    const secret = newSecret();
    const { key } = await deriveKeys(secret);
    const { key: other } = await deriveKeys(newSecret());
    const message = { type: "action", id: "x", action: "win", at: 1 };
    const sealed = await seal(key, "to-helper", message);

    expect(sealed).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(sealed).not.toContain("win");
    expect(await open(key, "to-helper", sealed)).toEqual(message);
    expect(await open(key, "to-phones", sealed)).toBeUndefined();
    expect(await open(other, "to-helper", sealed)).toBeUndefined();
    expect(await open(key, "to-helper", "AAAA")).toBeUndefined();
    expect(await open(key, "to-helper", "!!!")).toBeUndefined();
  });

  it("seals the same message differently each time", async () => {
    const { key } = await deriveKeys(newSecret());
    expect(await seal(key, "to-phones", 1)).not.toBe(await seal(key, "to-phones", 1));
  });

  it("notices a changed byte", async () => {
    const { key } = await deriveKeys(newSecret());
    const sealed = await seal(key, "to-phones", { current: 3 });
    const flipped = sealed.slice(0, 20) + (sealed[20] === "A" ? "B" : "A") + sealed.slice(21);
    expect(await open(key, "to-phones", flipped)).toBeUndefined();
  });
});

describe("actions", () => {
  it("accepts only known actions", () => {
    const ok = { type: "action", id: "a", action: "count-3", at: 5 };
    expect(parseAction(ok)).toEqual(ok);
    expect(parseAction({ ...ok, action: "count-5" })).toBeNull();
    expect(parseAction({ ...ok, action: "endStreak" })).toBeNull();
    expect(parseAction({ ...ok, at: "now" })).toBeNull();
    expect(parseAction({ ...ok, id: "x".repeat(65) })).toBeNull();
    expect(parseAction(null)).toBeNull();
  });

  it("refuses an action twice, or one sent too long ago", () => {
    const guard = new ReplayGuard();
    const now = 1_000_000_000;
    const action = { type: "action" as const, id: "a", action: "win" as const, at: now };
    expect(guard.accept(action, now)).toBe(true);
    expect(guard.accept(action, now + 1)).toBe(false);
    expect(guard.accept({ ...action, id: "b", at: now - ACTION_WINDOW_MS - 1 }, now)).toBe(false);
    expect(guard.accept({ ...action, id: "c", at: now + ACTION_WINDOW_MS + 1 }, now)).toBe(false);
    expect(guard.accept({ ...action, id: "d", at: now - 1000 }, now)).toBe(true);
  });
});
