import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MAIN_PAGES, NOTHING_AHEAD } from "../scripts/pages-ahead.ts";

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
  // Those that stay out of search results: phone control, whose links hold a secret, and privacy.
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

// Without it, one script lost on the way leaves a visitor with Safari stuck until they close the tab.
describe("the script in every page's HTML", () => {
  const html = read("src/app.html");
  const [whole = "", script = ""] = /<script>([^]*?)<\/script>/.exec(html) ?? [];

  it("is the only one: the browser is told to run no other (vite.config.ts)", () => {
    expect(html.match(/<script/g)).toHaveLength(1);
  });

  it("runs before the page's own scripts are asked for", () => {
    expect(html.indexOf(whole)).toBeLessThan(html.indexOf("%sveltekit.head%"));
  });

  it("asks in another way for the scripts that couldn't be preloaded, and for nothing else", () => {
    const asked: string[] = [];
    let hear: (event: { target: unknown }) => void = () => {};
    const page = {
      addEventListener: (type: string, listener: typeof hear, capture: boolean) => {
        // A link's error doesn't bubble up to the page: it's only heard on the way down.
        expect([type, capture]).toEqual(["error", true]);
        hear = listener;
      },
      fetch: async (address: string) => {
        asked.push(address);
        throw new TypeError("Failed to fetch");
      },
    };
    new Function(...Object.keys(page), script)(...Object.values(page));
    hear({ target: { rel: "stylesheet", href: "/perks.css" } });
    hear({ target: { src: "/icon.webp" } });
    hear({ target: globalThis });
    expect(asked).toEqual([]);
    hear({ target: { rel: "modulepreload", href: "/perks.js" } });
    expect(asked).toEqual(["/perks.js"]);
  });
});

// Cloudflare adds its visit counter to every page, and this one's address can hold the pairing secret.
describe("phone control", () => {
  it("lets no script run but the site's own, whatever is added on the way to the phone", () => {
    const head = /<svelte:head>([^]*)<\/svelte:head>/.exec(read("src/routes/remote/+page.svelte"));
    const policies = all(
      head?.[1] ?? "",
      /<meta\s+http-equiv="content-security-policy"\s+content="([^"]*)"/g,
    );
    expect(policies).toEqual(["script-src 'self' 'unsafe-inline'"]);
  });
});

const sources = readdirSync(new URL("../src", import.meta.url), {
  recursive: true,
  encoding: "utf8",
})
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => /\.(svelte|ts)$/.test(file) && !file.endsWith(".test.ts"))
  .map((file) => ({ file, source: read(`src/${file}`) }));

describe("what the other pages need", () => {
  it("is named for every page that search engines get, so for all but phone control", () => {
    const addresses = pages.map(({ address }) => new URL(address).pathname);
    expect([...MAIN_PAGES].sort()).toEqual(addresses.sort());
  });

  it("has its place in every page's HTML, for the build to fill in", () => {
    expect(read("src/app.html").split(NOTHING_AHEAD)).toHaveLength(2);
    expect(read("vite.config.ts")).toMatch(/files\.adapt\([^]*writePagesAhead\([^]*\.compress\(/);
  });

  it("is loaded once the first page is up, and what's missing later", () => {
    const layout = read("src/routes/+layout.svelte");
    expect(layout).toContain("afterNavigate(loadAhead)");
    expect(layout).toContain("ononline={loadAhead}");
  });
});

describe("what doesn't load", () => {
  it("has no page load itself again before the site answers", () => {
    const loaders = sources.filter(({ source }) => /\blocation\.reload\(/.test(source));
    expect(loaders.map(({ file }) => file)).toEqual(["lib/site.ts"]);
  });

  it("gives way to a link tapped while a page is being loaded again, whichever that is", () => {
    expect(read("src/routes/+layout.svelte")).toContain("beforeNavigate(overtake)");
  });

  it("is tried again when its page comes back from the browser's memory", () => {
    const words = read("src/lib/components/TryAgain.svelte");
    expect(words).toMatch(/onpageshow=.*persisted[^]*if \(persisted\) retry\.start\(\)/);
  });

  it("is said and tried again by every page that needs the game data, until it's left", () => {
    const askers = sources.filter(
      ({ file, source }) => file !== "lib/data.svelte.ts" && /\bsiteData\(/.test(source),
    );
    expect(askers.map(({ file }) => file)).toEqual(["lib/retry.svelte.ts"]);
    const waiting = sources.filter(({ source }) => /\bnew Retry\(/.test(source));
    expect(waiting.map(({ file }) => file).sort()).toEqual([
      "routes/+error.svelte",
      "routes/+page.svelte",
      "routes/perks/+page.svelte",
      "routes/roll/+page.svelte",
    ]);
    for (const { file, source } of waiting) {
      const [, name = "none"] = /const (\w+) = new Retry\(/.exec(source) ?? [];
      for (const part of [`${name}.start()`, `${name}.stop()`]) {
        expect(source, file).toContain(part);
      }
      expect(source, file).toMatch(/<TryAgain\s+(retry={\w+}|{retry})/);
    }
  });
});

// Written any other way, an address can leave visitors on the wrong page, without an error to see.
describe("what a page writes into its address", () => {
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
