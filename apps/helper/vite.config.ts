import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";
import { defineConfig } from "vite";

// Two pages, one per window: the helper's own window and the in-game overlay.
export default defineConfig({
  plugins: [tailwindcss(), svelte({ compilerOptions: { runes: true } })],
  clearScreen: false,
  // Cargo writes here while the app runs; watching it fails on locked files.
  server: { watch: { ignored: ["**/src-tauri/**"] } },
  build: {
    target: "es2024",
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        overlay: resolve(import.meta.dirname, "overlay.html"),
      },
    },
  },
});
