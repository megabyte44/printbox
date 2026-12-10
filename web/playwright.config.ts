import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// The e2e server is fully isolated from any dev server you have running: its own port, build dir, database and
// file storage. The data dir is wiped on every run.
const PORT = Number(process.env.E2E_PORT ?? 3100);
const DATA = process.env.E2E_DATA_DIR ?? path.join(os.tmpdir(), "printbox-e2e");
if (!/(^|[\\/])(printbox-e2e|pb-[\w-]+)$/.test(DATA)) throw new Error(`E2E_DATA_DIR must end in printbox-e2e or pb-*, got ${DATA}`);

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices["Pixel 7"],
    trace: "retain-on-failure",
  },
  webServer: {
    command: `rm -rf "${DATA}" && mkdir -p "${DATA}" && npm run dev -- --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      PORT: String(PORT),
      PUBLIC_BASE_URL: `http://localhost:${PORT}`,
      PGLITE_DIR: path.join(DATA, "pglite"),
      LOCAL_STORAGE_DIR: path.join(DATA, "files"),
      NEXT_DIST_DIR: ".next-e2e",
      NEXT_TSCONFIG: "tsconfig.iso.json",
      STORAGE_DRIVER: "local",
      GOOGLE_CLIENT_ID: "",
      DATABASE_URL: "",
    },
  },
});
