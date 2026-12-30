import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PLAYWRIGHT_PORT || 3121);
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
    toHaveScreenshot: {
      animations: "disabled",
      maxDiffPixelRatio: 0.04,
    },
  },
  // Platform-scoped baselines so macOS (CoreText/Georgia) and Linux CI (FreeType/DejaVu) each maintain exact verified snapshots without relaxing pixel-diff thresholds
  snapshotPathTemplate: "{testDir}/__screenshots__/{platform}/{arg}{ext}",
  reporter: [
    ["list"],
    ["junit", { outputFile: "reports/qa/playwright-junit.xml" }],
    ["json", { outputFile: "reports/qa/playwright-results.json" }],
    ["html", { outputFolder: "reports/qa/playwright-html", open: "never" }],
  ],
  outputDir: "reports/qa/playwright-artifacts",
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 25_000,
  },
  projects: [
    {
      name: "chromium-desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
  webServer: process.env.PLAYWRIGHT_SKIP_SERVER
    ? undefined
    : {
        command: `npx next start -H 127.0.0.1 -p ${PORT}`,
        url: `${BASE_URL}/api/health`,
        timeout: 60_000,
        reuseExistingServer: !process.env.CI,
        env: {
          NODE_ENV: "production",
          KAAMSETU_DEPLOYMENT_ENV: "demo",
          PHONE_OTP_MODE: "sandbox",
          AUTH_VERIFICATION_MODE: "sandbox",
          SANDBOX_OTP_CODE: "123456",
          ENABLE_IN_MEMORY_RATE_LIMIT_MOCK: "true",
          NEXT_PUBLIC_SUPABASE_URL: "https://placeholder.supabase.co",
          NEXT_PUBLIC_SUPABASE_ANON_KEY: "placeholder-anon-key-playwright-qa",
          SUPABASE_SERVICE_ROLE_KEY: "placeholder-service-key-playwright-qa",
          RATE_LIMIT_HMAC_SECRET:
            "4f8c1d9e2a7b6c5d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d",
          CREDENTIAL_SIGNING_KEY:
            "9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b",
          PAYMENT_GATEWAY_SECRET:
            "1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d",
        },
      },
});
