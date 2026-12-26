import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// What search engines get of each page. The sources are read, as tests run without a build.
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const all = (text: string, what: RegExp) => [...text.matchAll(what)].map((found) => found[1] ?? "");
const TITLE = /<title>([^<]*)<\/title>/g;
const DESCRIPTION = /<meta\s+name="description"\s+content="([^"]*)"/g;

const routes = new URL("../src/routes", import.meta.url);
const pages = readdirSync(routes, { recursive: true, encoding: "utf8" })
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => /(^|\/)\+page\.svelte$/.test(file))
  .map((file) => ({
    address: `https://fogroll.catualus.dev/${file.replace("+page.svelte", "")}`,
    source: read(`src/routes/${file}`),
  }))
  // Phone control: its links hold a secret, so it stays out of search results.
  .filter(({ source }) => !source.includes('content="noindex"'));

describe("the pages, for search engines", () => {
  it.each(pages)("$address says what it is", ({ source }) => {
    const titles = all(source, TITLE);
    const descriptions = all(source, DESCRIPTION);
    expect([titles.length, descriptions.length]).toEqual([1, 1]);
    // Longer ones tend to be cut off in the results.
    expect(titles[0]).toMatch(/^(?=.*Dead by Daylight).{1,60}$/);
    expect(descriptions[0]).toMatch(/^(?=.*Dead by Daylight).{1,160}$/);
  });

  it("no two pages say the same", () => {
    for (const what of [TITLE, DESCRIPTION]) {
      const said = pages.flatMap(({ source }) => all(source, what));
      expect(new Set(said).size).toBe(pages.length);
    }
  });

  it("what's around every page leaves that to them", () => {
    const around = read("src/app.html") + read("src/routes/+layout.svelte");
    expect([...all(around, TITLE), ...all(around, DESCRIPTION)]).toEqual([]);
  });

  it("the sitemap and the server name the same pages", () => {
    const addresses = pages.map(({ address }) => address).sort();
    const server = read("../../deploy/nginx/fogroll.catualus.dev.conf");
    expect(all(read("static/sitemap.xml"), /<loc>([^<]*)<\/loc>/g).sort()).toEqual(addresses);
    expect(all(server, /'<([^>]*)>; rel="canonical"'/g).sort()).toEqual(addresses);
  });
});

// Written any other way, an address can leave visitors on the wrong page, without an error to see.
describe("what a page writes into its address", () => {
  const sources = readdirSync(new URL("../src", import.meta.url), {
    recursive: true,
    encoding: "utf8",
  })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /\.(svelte|ts)$/.test(file) && !file.endsWith(".test.ts"))
    .map((file) => ({ file, source: read(`src/${file}`) }));

  it("goes through keepAddress, which gives up no page change for it", () => {
    const writers = sources.filter(({ source }) => /\bshallow:/.test(source));
    expect(writers.map(({ file }) => file)).toEqual(["lib/address.svelte.ts"]);
  });

  it("leaves SvelteKit's state of the entry in place, which Back needs", () => {
    const states = sources.flatMap(({ source }) =>
      all(source, /\b(?:replace|push)State\(\s*(?:window\.)?([^,]+),/g),
    );
    expect(new Set(states)).toEqual(new Set(["history.state"]));
  });
});
