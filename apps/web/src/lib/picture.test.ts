import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COLORS, FOG, RARITIES } from "./picture.ts";

// A canvas can't use the page's styles, so the picture has some of the theme's values itself.
const theme = readFileSync(
  new URL("../../../../packages/theme/theme.css", import.meta.url),
  "utf8",
).replaceAll("\r\n", "\n");

describe("the picture of a build", () => {
  it("has the theme's colours", () => {
    for (const [name, color] of Object.entries(COLORS)) {
      expect(theme).toContain(`\n  --${name}: ${color};\n`);
    }
    for (const [rarity, color] of Object.entries(RARITIES)) {
      expect(theme).toContain(`\n[data-rarity="${rarity}"] {\n  --rarity: ${color};\n`);
    }
  });

  it("has the theme's fog", () => {
    const pictures = [...theme.matchAll(/url\("(data:image[^"]+)"\)/g)].map(([, url]) =>
      decodeURIComponent(url!),
    );
    expect(pictures).toContain(decodeURIComponent(FOG).replaceAll('"', "'"));
  });
});
