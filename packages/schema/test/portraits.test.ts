import { describe, expect, it } from "vitest";
import { largePortrait } from "../src/portraits.ts";

describe("largePortrait", () => {
  it.each([
    ["0123456789ab.webp", "0123456789ab-large.webp"],
    ["/icons/0123456789ab.webp", "/icons/0123456789ab-large.webp"],
    // As the helper has it, and sends it to the phone.
    [
      "https://fogroll.catualus.dev/icons/0123456789ab.webp",
      "https://fogroll.catualus.dev/icons/0123456789ab-large.webp",
    ],
  ])("%s → %s", (portrait, large) => {
    expect(largePortrait(portrait)).toBe(large);
  });
});
