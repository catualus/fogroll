/**
 * Writes into each main page which scripts and styles the others need that it doesn't have itself,
 * for src/lib/ahead.ts to get them in the background. Only the finished pages can tell: those files'
 * names change with what's in them.
 */
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The pages the menu leads to, by address, the likeliest one first. */
export const MAIN_PAGES = ["/roll/", "/perks/", "/", "/helper/"];
/** As src/app.html has it, and phone control and the "not found" page keep it: few go on there. */
export const NOTHING_AHEAD = 'data-ahead="[]"';

/** `site` is the folder with the finished site. */
export function writePagesAhead(site: string) {
  const pages = MAIN_PAGES.map((address) => {
    const file = join(site, address, "index.html");
    const html = readFileSync(file, "utf8");
    return { file, html, needs: html.match(/\/_app\/immutable\/[^"]+\.(?:js|css)/g) ?? [] };
  });
  // The smallest file of a page comes first: it's loaded alone, to see whether it's kept.
  const size = (name: string) => statSync(join(site, name)).size;
  for (const { file, html, needs } of pages) {
    if (!html.includes(NOTHING_AHEAD)) throw new Error(`${file} has no ${NOTHING_AHEAD}.`);
    const there = new Set(needs);
    const ahead: string[][] = [];
    for (const page of pages) {
      const missing = new Set(page.needs.filter((name) => !there.has(name)));
      if (missing.size > 0) ahead.push([...missing].sort((a, b) => size(a) - size(b)));
      for (const name of missing) there.add(name);
    }
    writeFileSync(file, html.replace(NOTHING_AHEAD, `data-ahead='${JSON.stringify(ahead)}'`));
  }
}
