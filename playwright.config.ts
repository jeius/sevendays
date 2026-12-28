import { defineConfig, devices } from '@playwright/test';

// Installed Playwright 1.63.0 captures an accessibility snapshot on failure and
// writes it to error-context.md unless PLAYWRIGHT_NO_COPY_PROMPT is truthy
// (lib/index.js), and defaults preserveOutput to 'always'
// (lib/common/index.js). Setting the env var during config evaluation reaches
// the forked workers, and preserveOutput: 'never' removes each test output
// directory, so protected failures retain no page content locally.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1';

// The Playwright foundation (M6 #189, ADR-0022): one root config,
// chromium-only, walking DEPLOYED environments, no webServer orchestration
// by design. The private-environment contract requires an explicit exact
// HTTPS origin and never defaults a target. Protected diagnostics are
// status-only: no raw list/error reporter is configured, traces, screenshots
// and video are disabled, output preservation is off, Playwright's automatic
// accessibility snapshot capture is disabled, and service workers are blocked
// so they cannot bypass route interception. Explicit visual evidence stays a
// separate opt-in in the visual suite.
// The root package is not a pnpm workspace member, so turbo's `test` task
// cannot see `test:e2e`, `pnpm check` stays browserless by construction,
// and that is the ruling, not an accident.
// Visual baselines: chromium-only forever (ADR-0022), Development edition,
// both themes (#225).
const baseURL = process.env.E2E_BASE_URL;
if (!baseURL) {
  throw new Error(
    'E2E_BASE_URL is not set: point it at the explicit HTTPS origin of the deployment under test. The suites walk deployed environments, not local dev servers, so there is no default.'
  );
}

let parsedBaseUrl: URL;
try {
  parsedBaseUrl = new URL(baseURL);
} catch {
  throw new Error(
    'E2E_BASE_URL must be an explicit HTTPS origin (for example https://sevendays-dev-landing.<subdomain>.workers.dev).'
  );
}
if (
  parsedBaseUrl.protocol !== 'https:' ||
  parsedBaseUrl.origin !== baseURL ||
  parsedBaseUrl.username !== '' ||
  parsedBaseUrl.password !== '' ||
  parsedBaseUrl.search !== '' ||
  parsedBaseUrl.hash !== ''
) {
  throw new Error(
    'E2E_BASE_URL must be an explicit HTTPS origin with no credentials, path, query or fragment.'
  );
}

export default defineConfig({
  testDir: './e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  preserveOutput: 'never',
  reporter: [['./e2e/smoke/status-reporter.ts', { outputFile: 'playwright-report/status.json' }]],
  use: {
    baseURL,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    serviceWorkers: 'block',
  },
  expect: {
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      maxDiffPixelRatio: 0.01,
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
