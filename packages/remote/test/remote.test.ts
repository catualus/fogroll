import { describe, expect, it } from "vitest";
import {
  ACTION_WINDOW_MS,
  brief,
  deriveKeys,
  isSecret,
  newSecret,
  open,
  parseAction,
  fit,
  REMOTE_CHARACTERS,
  ReplayGuard,
  seal,
  STATE_LIMIT,
  type RemoteCharacter,
  type StateMessage,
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
    // Which of the two a vote's button said, and nothing else that comes along.
    const vote = { ...ok, action: "vote", vote: "end" };
    expect(parseAction(vote)).toEqual(vote);
    expect(parseAction({ ...ok, vote: "later", more: 1 })).toEqual(ok);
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

describe("an answer on a phone", () => {
  it("leaves out the perks of a new loadout, which the phone shows", () => {
    expect(brief("New loadout: Leon S. Kennedy, with Lithe, Hex: Ruin, We'll Make It.")).toBe(
      "New loadout: Leon S. Kennedy.",
    );
    expect(
      brief("Win recorded. Streak 3. New loadout: The Nurse, with no perks. Themed: Hexes."),
    ).toBe("Win recorded. Streak 3. New loadout: The Nurse. Themed: Hexes.");
  });

  it("leaves the rest as it is", () => {
    const said = "Loss recorded: 5 of 8 hooks. Streak 0. 1 of 3 lives left.";
    expect(brief(said)).toBe(said);
  });
});

describe("fitting a state message", () => {
  /** The relay's limit on a sealed message (apps/relay LIMITS.body). */
  const RELAY_BODY = 16 * 1024;
  const long = (i: number) => `A character with quite a long name, number ${i}`;
  const character = (i: number): RemoteCharacter => ({
    name: long(i),
    side: "survivor",
    matches: 999,
    wins: 499,
    losses: 499,
    draws: 1,
    winRate: 0.333,
    kills: null,
    escaped: 0.667,
  });
  const icon = "https://fogroll.catualus.dev/icons/0123456789ab.webp";

  function worstCase(): StateMessage {
    return {
      type: "state",
      view: {
        current: 999,
        best: 999,
        mode: "randomizer",
        rule: "You escape or all 4 escape",
        lives: { left: 3, max: 3 },
        ironman: null,
        character: { name: long(0), role: "survivor", portrait: icon },
        perks: [1, 2, 3, 4].map((i) => ({ name: long(i), icon })),
        recent: ["win", "loss", "draw", "void", "win", "win"],
        last: { result: "win", id: 999 },
      },
      pad: {
        ask: "either",
        counts: ["loss", "loss", "draw", "win", "win"],
        hatch: true,
        overlay: true,
      },
      history: Array.from({ length: 10 }, (_, i) => ({
        result: "win" as const,
        character: long(i),
        portrait: icon,
        detail: "Escaped, 4 escaped",
        at: 1_797_000_000_000 + i,
      })),
      stats: {
        matches: 500,
        winRate: 0.5,
        best: 999,
        killer: { matches: 250, winRate: 0.5, kills: 2.5 },
        survivor: { matches: 250, winRate: 0.5, escaped: 0.5 },
        current: character(0),
        characters: Array.from({ length: REMOTE_CHARACTERS }, (_, i) => character(i)),
        more: 60,
      },
      reply: { id: "x".repeat(64), text: long(0).repeat(4) },
    };
  }

  it("leaves a small message alone", () => {
    const message = worstCase();
    message.stats!.characters = message.stats!.characters.slice(0, 3);
    fit(message);
    expect(message.stats!.characters).toHaveLength(3);
    expect(message.stats!.more).toBe(60);
  });

  /** What a message takes once it's sealed, and how much of its table is left. */
  async function fitted(message: StateMessage) {
    fit(message);
    const { characters, more } = message.stats!;
    expect(characters.length + more).toBe(REMOTE_CHARACTERS + 60);
    const { key } = await deriveKeys(newSecret());
    expect((await seal(key, "to-phones", message)).length).toBeLessThan(RELAY_BODY);
    return characters.length;
  }

  it("shortens the character table until the sealed message fits the relay", async () => {
    const message = worstCase();
    // With names twice as long as the game's: with those the whole table fits.
    for (const c of message.stats!.characters) c.name = c.name.repeat(2);
    const left = await fitted(message);
    // As few as it takes: the next one wouldn't have fitted.
    expect(left).toBeGreaterThan(20);
    expect(left).toBeLessThan(REMOTE_CHARACTERS);
    expect(JSON.stringify(message).length).toBeGreaterThan(STATE_LIMIT - 200);
  });

  it("counts what names take in bytes, three for each Japanese letter", async () => {
    const message = worstCase();
    message.view.lang = "ja";
    for (const c of message.stats!.characters) c.name = "ながいなまえのひと・テスト".repeat(2);
    // Short enough by its letters, but not as it's sent.
    expect(JSON.stringify(message).length).toBeLessThan(STATE_LIMIT);
    expect(await fitted(message)).toBeLessThan(REMOTE_CHARACTERS);
  });
});
