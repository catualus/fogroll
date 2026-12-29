import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { writePagesAhead } from "./scripts/pages-ahead.ts";

const html = readFileSync(new URL("src/app.html", import.meta.url), "utf8");
const [, script = ""] = /<script>([^]*?)<\/script>/.exec(html) ?? [];
const scriptHash = `sha256-${createHash("sha256").update(script).digest("base64")}` as const;

// 404.html: a page that draws routes/+error.svelte in the browser, which nginx serves for any
// address the site doesn't have (error_page in deploy/nginx).
const files = adapter({ fallback: "404.html" });

// The phone relay (apps/relay): nginx passes /relay to it on the server. Locally, run it with
// `pnpm --filter @fogroll/relay dev` and these pass /relay to it the same way.
const relay = { "/relay": { target: "http://127.0.0.1:8790" } };

export default defineConfig({
  server: { proxy: relay },
  preview: { proxy: relay },
  build: {
    // The oldest browsers the site is for: the first that know cascade layers (March 2022), which
    // Tailwind puts nearly all styles in. iPhones that stay on iOS 15, such as the 7, have Safari
    // 15.6. It skips every rule for `(width >= 40rem)`, so this writes `(min-width: 40rem)`.
    // Only for the styles: those browsers run the scripts as they are, and `target` would add 4 KB.
    cssTarget: ["chrome99", "edge99", "firefox97", "safari15.4", "ios15.4"],
  },
  plugins: [
    tailwindcss(),
    sveltekit({
      compilerOptions: {
        // Runes mode everywhere except third-party libraries.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes("node_modules") ? undefined : true,
      },
      adapter: {
        ...files,
        async adapt(builder) {
          await files.adapt(builder);
          writePagesAhead("build");
          // The .gz beside every text file, which nginx sends. The adapter's own `precompress`
          // would make them before the pages are finished.
          await builder.compress("build");
        },
      },
      // Prerendered, so SvelteKit writes this as a <meta> tag and adds the hash of its own inline
      // startup script, but not of the one in app.html. Everything is served from this site; inline
      // style attributes come from the prerendered markup. frame-ancestors can't go in a meta tag:
      // nginx sends it (deploy/).
      // The one outside script is Cloudflare Web Analytics, which Cloudflare's proxy adds to every
      // page: cookieless visit counts, loaded from static.cloudflareinsights.com and reported to
      // /cdn-cgi/rum on this site's own address, or to cloudflareinsights.com. Phone control keeps
      // it out (routes/remote). Cloudflare's inline bot-detection snippet changes on every
      // request, so it can't be hashed and stays blocked.
      csp: {
        mode: "hash",
        directives: {
          "default-src": ["self"],
          "script-src": ["self", scriptHash, "https://static.cloudflareinsights.com"],
          "style-src": ["self", "unsafe-inline"],
          "img-src": ["self", "data:"],
          "font-src": ["self"],
          "connect-src": ["self", "https://cloudflareinsights.com"],
          "object-src": ["none"],
          "base-uri": ["self"],
          "form-action": ["self"],
        },
      },
    }),
  ],
});
