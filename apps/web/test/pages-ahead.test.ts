import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MAIN_PAGES, NOTHING_AHEAD, writePagesAhead } from "../scripts/pages-ahead.ts";

let site: string;
const page = (address: string) => join(site, address, "index.html");
const FILES = "/_app/immutable/";
/** How many characters are in these files. In the others, there's one. */
const SIZES: Record<string, number> = {
  "nodes/roll.js": 900,
  "chunks/engine.js": 50,
  "chunks/roster.js": 1000,
  "nodes/home.js": 70,
};

/** A page as SvelteKit writes it, which needs these files and a font of its own, and the files. */
const write = (address: string, needs: string[], body = NOTHING_AHEAD) => {
  const links = needs.map((name) => {
    const file = join(site, FILES, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "x".repeat(SIZES[name] ?? 1));
    const href = `${address === "/" ? "." : ".."}${FILES}${name}`;
    return `<link href="${href}" rel="${name.endsWith("css") ? "stylesheet" : "modulepreload"}">`;
  });
  const font = `<link rel="preload" as="font" href="${FILES}assets${address}spectral.woff2">`;
  const start = `<script>import("./_app/immutable/entry/start.js")</script>`;
  mkdirSync(dirname(page(address)), { recursive: true });
  writeFileSync(page(address), `${links.join("\n")}${font}<body ${body}><p>Hello</p>${start}`);
};
const ahead = (address: string) => {
  const [, list = ""] =
    /<body data-ahead='([^']*)'>/.exec(readFileSync(page(address), "utf8")) ?? [];
  return (JSON.parse(list) as string[][]).map((files) =>
    files.map((name) => {
      expect(name.startsWith(FILES)).toBe(true);
      return name.slice(FILES.length);
    }),
  );
};

beforeEach(() => {
  site = mkdtempSync(join(tmpdir(), "fogroll-pages-"));
  write("/", ["entry/start.js", "nodes/home.js", "chunks/roster.js", "assets/home.css"]);
  write("/roll/", ["entry/start.js", "nodes/roll.js", "chunks/roster.js", "chunks/engine.js"]);
  write("/perks/", ["entry/start.js", "nodes/perks.js", "chunks/engine.js", "assets/perks.css"]);
  write("/helper/", ["entry/start.js", "nodes/helper.js"]);
  write("/remote/", ["entry/start.js", "nodes/remote.js"]);
});
afterEach(() => rmSync(site, { recursive: true }));

it("each main page names what the others need and it hasn't got, each file once, small ones first", () => {
  writePagesAhead(site);
  expect(MAIN_PAGES).toEqual(["/roll/", "/perks/", "/", "/helper/"]);
  expect(ahead("/")).toEqual([
    ["chunks/engine.js", "nodes/roll.js"],
    ["nodes/perks.js", "assets/perks.css"],
    ["nodes/helper.js"],
  ]);
  expect(ahead("/perks/")).toEqual([
    ["nodes/roll.js", "chunks/roster.js"],
    ["assets/home.css", "nodes/home.js"],
    ["nodes/helper.js"],
  ]);
});

it("the rest of a page stays as it was, and phone control as a whole", () => {
  const before = [page("/helper/"), page("/remote/")].map((file) => readFileSync(file, "utf8"));
  writePagesAhead(site);
  const after = readFileSync(page("/helper/"), "utf8");
  expect(after.replace(/data-ahead='[^']*'/, NOTHING_AHEAD)).toBe(before[0]);
  expect(readFileSync(page("/remote/"), "utf8")).toBe(before[1]);
});

it("a page that needs nothing new isn't in the list", () => {
  write("/helper/", ["entry/start.js"]);
  writePagesAhead(site);
  expect(ahead("/")).toHaveLength(2);
});

it("a page without a place for it stops the build", () => {
  write("/perks/", ["entry/start.js"], "");
  expect(() => writePagesAhead(site)).toThrow(/perks.*has no data-ahead/);
});
