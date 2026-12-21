import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts"],
    // The heaviest tests take 1 to 3 s of plain computing. On a busy PC a whole run can go eight
    // times slower, which the usual 5 s limit reported as failures.
    testTimeout: 60_000,
  },
});
