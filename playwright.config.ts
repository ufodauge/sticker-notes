import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 4173);

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${PORT}/`,
    // the first-visit tutorial (and its sample stickers) is left out; e2e/tutorial.spec.ts has it
    storageState: {
      cookies: [],
      origins: [
        {
          origin: `http://localhost:${PORT}`,
          // the flat desk: the 3D one (`/` otherwise) has its own tests, at `?room`
          localStorage: [
            { name: "sticker-notes:skip-tutorial", value: "1" },
            { name: "sticker-notes:flat-desk", value: "1" },
            { name: "sticker-notes:light-room", value: "1" },
          ],
        },
      ],
    },
  },
  projects: [
    { name: "chromium", testIgnore: /scale\.spec/, use: { ...devices["Pixel 7"] } },
    { name: "webkit", testIgnore: /scale\.spec/, use: { ...devices["iPhone 15"] } },
    // the frame-time measurements run alone, one after the other, when the rest are done: beside
    // the room's software-drawn WebGL tests they would be measuring the machine's load
    {
      name: "chromium-perf",
      testMatch: /scale\.spec/,
      dependencies: ["chromium", "webkit"],
      use: {
        ...devices["Pixel 7"],
        // a window Chromium takes for hidden is throttled to a few frames a second (2 runs in 5
        // here measured ~350 ms a frame, the app unchanged)
        launchOptions: {
          args: [
            "--disable-renderer-backgrounding",
            "--disable-background-timer-throttling",
            "--disable-backgrounding-occluded-windows",
          ],
        },
      },
    },
    {
      name: "webkit-perf",
      testMatch: /scale\.spec/,
      dependencies: ["chromium-perf"],
      use: { ...devices["iPhone 15"] },
    },
  ],
  webServer: {
    command: `vp build && vp preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    env: { VITE_DEBUG: "1" },
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
