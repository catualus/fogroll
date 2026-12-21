import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), svelte({ compilerOptions: { runes: true } })],
  clearScreen: false,
  // Cargo writes here while the app runs; watching it fails on locked files.
  server: { watch: { ignored: ["**/src-tauri/**"] } },
  build: { target: "es2024" },
});
