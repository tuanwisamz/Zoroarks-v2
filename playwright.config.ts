import { defineConfig, devices } from "@playwright/test";

/** Two test runs side by side need different ports. */
const PORT = Number(process.env.TEST_PORT ?? 3210);
const DEV_PORT = 3211;
const testDevMode = process.env.TEST_DEV === "1";
const address = `http://127.0.0.1:${testDevMode ? DEV_PORT : PORT}`;

/** Tests use the finished build. Run "npm run build" first. TEST_DEV=1 uses development mode instead. */
export default defineConfig({
  testDir: "tests/browser",
  fullyParallel: true,
  workers: 4,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  // Recordings make Firefox several times slower. To record a failing test, add: --trace on
  use: { baseURL: address, trace: "off" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "edge", use: { ...devices["Desktop Edge"], channel: "msedge", viewport: { width: 1280, height: 800 } } },
    { name: "firefox", use: { ...devices["Desktop Firefox"], viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: testDevMode ? `npm run dev -- --port ${DEV_PORT}` : `npm run start -- --port ${PORT}`,
    url: address,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
