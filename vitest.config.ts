import { stripTypeScriptTypes } from "node:module";
import { compileModule } from "svelte/compiler";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    {
      // Modules with runes ($state), as the apps compile them, so their classes can be tested.
      name: "runes",
      enforce: "pre",
      transform(code, id) {
        if (!id.endsWith(".svelte.ts")) return;
        const { js } = compileModule(stripTypeScriptTypes(code), { filename: id });
        return { code: js.code, map: null };
      },
    },
  ],
  test: {
    // Tests of modules with runes sit beside them in src, where TypeScript knows the browser.
    include: [
      "packages/*/test/**/*.test.ts",
      "apps/*/test/**/*.test.ts",
      "apps/*/src/**/*.test.ts",
    ],
    // The heaviest tests take 1 to 3 s of plain computing. On a busy PC a whole run can go eight
    // times slower, which the usual 5 s limit reported as failures. So did the usual 10 s for what's
    // done before and after a test, when closing a relay took longer.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
