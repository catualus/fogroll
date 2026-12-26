import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

const html = readFileSync(new URL("src/app.html", import.meta.url), "utf8");
const [, script = ""] = /<script>([^]*?)<\/script>/.exec(html) ?? [];
const scriptHash = `sha256-${createHash("sha256").update(script).digest("base64")}` as const;

// The phone relay (apps/relay): nginx passes /relay to it on the server. Locally, run it with
// `pnpm --filter @fogroll/relay dev` and these pass /relay to it the same way.
const relay = { "/relay": { target: "http://127.0.0.1:8790" } };

export default defineConfig({
  server: { proxy: relay },
  preview: { proxy: relay },
  plugins: [
    tailwindcss(),
    sveltekit({
      compilerOptions: {
        // Runes mode everywhere except third-party libraries.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes("node_modules") ? undefined : true,
      },
      // 404.html: a page that draws routes/+error.svelte in the browser, which nginx serves for
      // any address the site doesn't have (error_page in deploy/nginx).
      adapter: adapter({ precompress: true, fallback: "404.html" }),
      // Prerendered, so SvelteKit writes this as a <meta> tag and adds the hash of its own inline
      // startup script, but not of the one in app.html. Everything is served from this site; inline
      // style attributes come from the prerendered markup. frame-ancestors can't go in a meta tag:
      // nginx sends it (deploy/).
      // The one outside script is Cloudflare Web Analytics, which Cloudflare's proxy adds to every
      // page: cookieless visit counts, loaded from static.cloudflareinsights.com and reported to
      // cloudflareinsights.com. Cloudflare's inline bot-detection snippet changes on every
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
