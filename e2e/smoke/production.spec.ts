import { expect, test } from '@playwright/test';

import { attachAccessServiceToken, requestWithAccess } from './access';
import { expectLocatorCount, expectLocatorVisible } from './assertions';
import { bookingExpectation } from './edition';
import {
  isExactHttpsMediaAssetUrl,
  isExactHttpsUrlOnOrigin,
  readSmokeConfig,
  requiredEnv,
} from './env';

// The private-environment smoke (M6 #190 plus #445): presence/status-level
// assertions over a deployed private stack, never content-text or real
// writes. Mutation posture: read-only plus exactly ONE act, the sign-in (a
// session row, harmless by construction); no booking POSTs, no CMS writes
// and no deploy capability. Every run requires explicit HTTPS origins for
// the selected environment and attaches Access service credentials only to
// those exact hosts. The Admin login document must be fetched directly: any
// redirect on the actual browser request is aborted even same-origin so
// redirected content cannot be fulfilled under the original /login URL.
test.beforeEach(async ({ context }) => {
  const config = readSmokeConfig();
  await attachAccessServiceToken(context, {
    ...config,
    directDocumentUrls: [`${config.adminUrl}/login`],
  });
});

// (1) The api's root-level liveness route, the JSON body is the route's
// fixed contract (apps/api/src/index.ts), not editorial content.
test('api /health answers 200 with its fixed body', async ({ request }) => {
  const config = readSmokeConfig();
  const response = await requestWithAccess(request, config, `${config.apiUrl}/health`);
  expect(response.status()).toBe(200);
  await expect(response.json()).resolves.toEqual({ status: 'ok' });
});

// (2) The landing home renders, the deployed frontend answers over
// chromium. The hero h1 is app chrome, present in every state.
test('the landing home renders', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expectLocatorVisible(page.locator('h1').first(), 'landing home primary heading');
});

// (3) A CMS-fed landing surface renders, /about's loader awaits the
// gallery + testimonial reads (the landing->api->db path on real domains);
// a failing read fails the page, so 200 + the Portfolio section proves a
// ruled render served (data or the pinned empty state, both legitimate).
test('the CMS-fed /about surface renders', async ({ page }) => {
  const response = await page.goto('/about');
  expect(response?.status()).toBe(200);
  await expectLocatorVisible(
    page.getByRole('heading', { name: 'Portfolio', exact: true }),
    'landing about heading'
  );
});

// (4) A media asset loads, its URL pulled from the LIVE gallery payload
// and GET'd: nothing hardcoded, guarding the private read path and the
// copied-across gallery. An empty payload is a red leg by design.
test('a media asset loads from the live gallery payload', async ({ request }) => {
  const config = readSmokeConfig();
  const payload = await requestWithAccess(request, config, `${config.apiUrl}/api/v1/gallery`);
  expect(payload.status()).toBe(200);
  const body = (await payload.json()) as { photos?: { photoUrl?: string }[] };
  const assetUrl = body.photos?.[0]?.photoUrl;
  if (!assetUrl) {
    throw new Error(
      'the live gallery payload carries no photoUrl: an empty gallery is a red smoke, not a skip'
    );
  }
  expect(
    isExactHttpsMediaAssetUrl(assetUrl, config.landingUrl),
    'the live gallery photoUrl must be on the exact approved Landing origin under /media/.'
  ).toBe(true);
  const asset = await requestWithAccess(request, config, assetUrl);
  expect(asset.status()).toBe(200);
  expect(asset.headers()['content-type']?.startsWith('image/')).toBe(true);
});

// (5) The booking route assertion is split by edition: Development serves
// the wizard; V1 Staging answers 404 and renders no booking controls. The
// smoke never submits a booking.
test('the booking route matches the edition', async ({ page }) => {
  const config = readSmokeConfig();
  const expectation = bookingExpectation(config.environment);
  const response = await page.goto('/book');
  expect(response?.status()).toBe(expectation.expectedStatus);
  if (expectation.expectsBookingForm) {
    await expectLocatorVisible(
      page.locator("section[data-step='1']"),
      'development booking step section'
    );
  } else {
    await expectLocatorCount(
      page.locator("section[data-step='1']"),
      0,
      'v1-staging booking step section absent'
    );
    await expectLocatorCount(
      page.locator("a[href^='/book']"),
      0,
      'v1-staging booking links absent'
    );
  }
});

// (6) The admin sign-in page serves, public, outside the _shell gate.
test('the admin sign-in page serves', async ({ page }) => {
  const config = readSmokeConfig();
  const response = await page.goto(`${config.adminUrl}/login`);
  expect(response?.status()).toBe(200);
  await expectLocatorVisible(page.locator('#login-email'), 'admin login email field');
});

// (7) A real smoke-staff sign-in works, the suite's ONE act. The
// BetterAuth email sign-in POST is version-pinned at the admin origin's
// /api/auth catch-all; its 200 + the __Secure- session cookie + the
// dashboard rendering at / prove the authenticated surface lives. A no-follow
// preflight requires the login page to answer 200 directly, so redirected
// content can never be accepted as Admin login content behind a fulfilled URL.
test('a smoke-staff sign-in reaches the authenticated surface', async ({ page, request }) => {
  const config = readSmokeConfig();
  const email = requiredEnv('E2E_SMOKE_STAFF_EMAIL');
  const password = requiredEnv('E2E_SMOKE_STAFF_PASSWORD');

  const loginProbe = await requestWithAccess(request, config, `${config.adminUrl}/login`);
  expect(
    loginProbe.status(),
    'the Admin login page must answer 200 directly without redirecting before credentials are entered.'
  ).toBe(200);

  const loginResponse = await page.goto(`${config.adminUrl}/login`);
  expect(loginResponse?.status(), 'the Admin login page navigation must answer 200.').toBe(200);
  expect(
    isExactHttpsUrlOnOrigin(page.url(), config.adminUrl, '/login'),
    'the sign-in page must remain on the exact Admin origin and /login path before credentials are entered.'
  ).toBe(true);
  const signIn = page.waitForResponse(
    (response) =>
      isExactHttpsUrlOnOrigin(response.url(), config.adminUrl, '/api/auth/sign-in/email') &&
      response.request().method() === 'POST'
  );
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  expect((await signIn).status()).toBe(200);
  await page.waitForURL((url) => url.origin === config.adminUrl && url.pathname === '/');
  await expectLocatorVisible(
    page.getByRole('heading', { name: 'Analytics', exact: true }),
    'authenticated admin heading'
  );

  const sessionCookie = (await page.context().cookies()).find(
    (cookie) => cookie.name === '__Secure-better-auth.session_token'
  );
  expect(sessionCookie).toBeTruthy();
});
