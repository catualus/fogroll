/**
 * Pictures of the game never leave this PC: the code that sends to phones (phone.svelte.ts,
 * through the relay), to other devices (sync.svelte.ts) and to Twitch (chat.ts, twitch.svelte.ts)
 * never reaches the pictures or what's read from them. Checked on the source, as those modules run
 * only inside the helper's window.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..", "..", "..");

/** Every file whose code sends something off this PC. */
const SENDERS = [
  "apps/helper/src/lib/phone.svelte.ts",
  "apps/helper/src/lib/sync.svelte.ts",
  "apps/helper/src/lib/chat.ts",
  "apps/helper/src/lib/twitch.svelte.ts",
  ...readdirSync(join(ROOT, "packages/remote/src")).map((f) => `packages/remote/src/${f}`),
];

/** What reaches a picture of the game, or the fates and crops read from one. */
const PICTURES = [
  "scoreboardPicture",
  "watchedPicture",
  "saveScoreboard",
  "latestScoreboard",
  ".scoreboard",
  "scoreboard.svelte",
  ".fates",
  "fates.svelte",
  "@fogroll/scoreboard",
  "ImageData",
  "createImageBitmap",
  "toDataURL",
];

describe("pictures of the game", () => {
  it.each(SENDERS)("aren't reached from %s", (file) => {
    const source = readFileSync(join(ROOT, file), "utf8");
    for (const name of PICTURES) {
      expect(source.includes(name), `${file} uses ${name}`).toBe(false);
    }
  });
});
