import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

// Each test file boots its own PGlite (WASM) and runs migrations; too many in
// parallel starves the CPU and trips hook/test timeouts. Use at most half the CPUs.
const maxWorkers = Math.max(2, Math.floor(os.availableParallelism() / 2));

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    testTimeout: 30000,
    hookTimeout: 60_000,
    maxWorkers,
  },
});
