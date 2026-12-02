import { defineConfig } from '@playwright/test';

/**
 * By default the tests build the app and run against it on this computer. To run them
 * against the published site instead, set REPORT_BUILDER_URL to its address, ending in
 * a slash: REPORT_BUILDER_URL=https://example.github.io/report-builder/ npx playwright test
 */
const published = process.env.REPORT_BUILDER_URL;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: published ?? 'http://localhost:4173/',
    trace: 'off',
  },
  webServer: published
    ? undefined
    : {
        // Tests run against the built app, because the outbound-request block only exists in the build.
        command: 'npm run build && npm run preview -- --port 4173 --strictPort',
        url: 'http://localhost:4173',
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
