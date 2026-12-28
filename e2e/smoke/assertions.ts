import { expect, type Locator } from '@playwright/test';

// Status-only polling assertions for protected smoke paths. Playwright 1.63.0
// locator matchers (`expect(locator).toBeVisible()` etc.) capture an aria
// snapshot of the page or element on failure through the matcher snapshot
// path in coreBundle.js independently of PLAYWRIGHT_NO_COPY_PROMPT; the worker
// propagates that snapshot as errorContext and error-context.md before normal
// output cleanup. Those failures also include selectors and call-log page
// detail. These helpers poll only status booleans via expect.poll (a generic
// matcher, never a locator matcher), discard underlying errors and throw a
// static status-only error with a validated label so protected diagnostics
// never carry matcher snapshots, selectors, URLs, cookies or page content.
const DEFAULT_TIMEOUT_MS = 5_000;
const POLL_INTERVALS_MS = [100, 250, 500, 1_000];
const SAFE_LABEL = /^[A-Za-z0-9][A-Za-z0-9 -]*$/;

export type LocatorStatusOptions = {
  timeout?: number;
};

function assertSafeLabel(label: string): void {
  if (!SAFE_LABEL.test(label)) {
    throw new Error('protected assertion label must be static status text.');
  }
}

async function pollLocatorStatus(
  label: string,
  readStatus: () => Promise<string>,
  expectedStatus: string,
  options?: LocatorStatusOptions
): Promise<void> {
  assertSafeLabel(label);
  try {
    await expect
      .poll(readStatus, {
        timeout: options?.timeout ?? DEFAULT_TIMEOUT_MS,
        intervals: POLL_INTERVALS_MS,
        message: `${label}: required status was not observed.`,
      })
      .toBe(expectedStatus);
  } catch {
    throw new Error(`${label}: required status was not observed.`);
  }
}

export async function expectLocatorVisible(
  locator: Locator,
  label: string,
  options?: LocatorStatusOptions
): Promise<void> {
  await pollLocatorStatus(
    label,
    async () => {
      try {
        const count = await locator.count();
        if (count !== 1) return count === 0 ? 'missing' : 'ambiguous';
        return (await locator.isVisible()) ? 'visible' : 'hidden';
      } catch {
        return 'unavailable';
      }
    },
    'visible',
    options
  );
}

export async function expectLocatorCount(
  locator: Locator,
  expectedCount: number,
  label: string,
  options?: LocatorStatusOptions
): Promise<void> {
  await pollLocatorStatus(
    label,
    async () => {
      try {
        return (await locator.count()) === expectedCount ? 'count-matched' : 'count-mismatched';
      } catch {
        return 'count-unavailable';
      }
    },
    'count-matched',
    options
  );
}

export async function expectLocatorDisabled(
  locator: Locator,
  label: string,
  options?: LocatorStatusOptions
): Promise<void> {
  await pollLocatorStatus(
    label,
    async () => {
      try {
        const count = await locator.count();
        if (count !== 1) return count === 0 ? 'missing' : 'ambiguous';
        return (await locator.isDisabled()) ? 'disabled' : 'enabled';
      } catch {
        return 'unavailable';
      }
    },
    'disabled',
    options
  );
}
