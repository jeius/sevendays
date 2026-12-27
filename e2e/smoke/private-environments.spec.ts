import {
  type APIRequestContext,
  type APIResponse,
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  type Response as PageResponse,
  test,
} from '@playwright/test';

// Task 7 (#445): private-environment proof for Development and V1 Staging.
// Opt-in only: without E2E_PRIVATE_SCENARIOS=1 every scenario in this file is
// explicitly skipped (a skip is never a pass). With the opt-in, preflight
// fails closed unless the explicit HTTPS targets match the pinned inventory
// and every required identity/denial input is present. No Production or
// default target exists anywhere here.
//
// Read-only posture: GET reads, Better Auth sign-in (session rows only),
// the guard-blocked password-reset POST (no write when correctly disabled),
// and one presign request that mints a signed URL without uploading. No
// content Save, upload PUT, booking POST, release, replay or cleanup is
// performed here; AC5/AC6/AC7 and the other granted operator steps are
// listed as explicitly skipped manual scenarios at the bottom.
//
// Secret hygiene: never log or assert on raw URLs, hostnames, keys, DSNs,
// cookies, response bodies or error messages containing them. Failure
// messages use role labels, booleans and numeric statuses only.
//
// Redirect limitation: Playwright route handlers are not invoked for
// browser-followed redirects, so an allowed host that unexpectedly
// redirects cross-origin could carry headers on the original browser
// request. Every browser navigation is therefore pre-checked with a
// no-follow API request that rejects any non-approved redirect target, and
// only approved hosts are ever navigated. Operator precondition: approved
// hosts do not redirect to foreign origins.
// @ts-expect-error -- the plain ESM policy module ships without a type declaration.
import { validateE2eTargets } from '../../scripts/non-production/release.mjs';
import {
  accessFetchInit,
  accessHeadersForRequest,
  attachAccessServiceToken,
  createCredentialFreeContext,
  fetchWithAccess,
  requestWithAccess,
} from './access';
import { bookingExpectation } from './edition';
import { readSmokeConfig, type SmokeConfig } from './env';

const PRIVATE_OPT_IN_ENV = 'E2E_PRIVATE_SCENARIOS';
const PRIVATE_OPT_IN_VALUE = '1';
const SESSION_COOKIE_NAME = '__Secure-better-auth.session_token';
const SYNTHETIC_UUID = '00000000-0000-4000-8000-000000000000';
const FOREIGN_ORIGIN = 'https://foreign.invalid';
const SYNTHETIC_R2_ORIGIN = `https://${'0'.repeat(32)}.r2.cloudflarestorage.com`;
const UNAVAILABLE_RECOVERY_COPY = 'Password reset is unavailable here. Contact the owner for help.';
const APP_BODY_MARKERS = [
  'Book now',
  'This page never developed.',
  'Welcome back',
  'Sign in to the Sevendays studio console',
  'Audit Log',
] as const;

type DenyTargetKind = 'preview-alias' | 'old-media';
type DenyTarget = { kind: DenyTargetKind; url: string };
type PrivateIdentity = { email: string; password: string };
type PrivateConfig = {
  smoke: SmokeConfig & { accessClientId: string; accessClientSecret: string };
  inventory: { accountId: string; bucket: string; projectRef: string };
  reviewerAccess: { clientId: string; clientSecret: string };
  staff: PrivateIdentity;
  owner: PrivateIdentity;
  denyTargets: DenyTarget[];
};
type AccessConfig = {
  allowedOrigins: string[];
  accessClientId?: string;
  accessClientSecret?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireEnvValue(name: string): string {
  const value = process.env[name];
  if (typeof value !== 'string' || value === '') {
    throw new Error(
      `${name} is required for the opt-in private environment scenarios; supply it from the approved handoff and never echo it.`
    );
  }
  return value;
}

function parseDenyTargets(smoke: SmokeConfig): DenyTarget[] {
  const raw = requireEnvValue('E2E_PRIVATE_DENY_URLS_JSON');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      'E2E_PRIVATE_DENY_URLS_JSON must contain valid JSON: an array of preview-alias and old-media deny targets.'
    );
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error(
      'E2E_PRIVATE_DENY_URLS_JSON must list at least one preview-alias target and one old-media target.'
    );
  }
  const targets: DenyTarget[] = [];
  for (const item of parsed) {
    if (
      !isRecord(item) ||
      Object.keys(item).length !== 2 ||
      (item.kind !== 'preview-alias' && item.kind !== 'old-media') ||
      typeof item.url !== 'string'
    ) {
      throw new Error(
        'each E2E_PRIVATE_DENY_URLS_JSON entry must be exactly {"kind":"preview-alias"|"old-media","url":"https://..."}'
      );
    }
    let url: URL;
    try {
      url = new URL(item.url);
    } catch {
      throw new Error('each E2E_PRIVATE_DENY_URLS_JSON url must be an explicit HTTPS URL.');
    }
    if (
      url.protocol !== 'https:' ||
      url.username !== '' ||
      url.password !== '' ||
      url.search !== '' ||
      url.hash !== ''
    ) {
      throw new Error(
        'each E2E_PRIVATE_DENY_URLS_JSON url must be an HTTPS URL without credentials, query or fragment.'
      );
    }
    if (Array.isArray(smoke.allowedOrigins) && smoke.allowedOrigins.includes(url.origin)) {
      throw new Error(
        'an E2E_PRIVATE_DENY_URLS_JSON target must not be one of the approved private origins.'
      );
    }
    const headers = accessHeadersForRequest(
      { url: item.url, method: 'GET', headers: {} },
      smoke
    ) as Record<string, string> | null;
    if (headers !== null) {
      throw new Error('denial targets must never qualify for Access service-token headers.');
    }
    targets.push({ kind: item.kind, url: item.url });
  }
  if (!targets.some((target) => target.kind === 'preview-alias')) {
    throw new Error('E2E_PRIVATE_DENY_URLS_JSON must include at least one preview-alias target.');
  }
  if (!targets.some((target) => target.kind === 'old-media')) {
    throw new Error('E2E_PRIVATE_DENY_URLS_JSON must include at least one old-media target.');
  }
  return targets;
}

function readPrivateConfig(): PrivateConfig {
  const baseSmoke = readSmokeConfig();
  const accessClientId = requireEnvValue('E2E_ACCESS_CLIENT_ID');
  const accessClientSecret = requireEnvValue('E2E_ACCESS_CLIENT_SECRET');
  const smoke: SmokeConfig & { accessClientId: string; accessClientSecret: string } = {
    ...baseSmoke,
    accessClientId,
    accessClientSecret,
  };

  const reviewerClientId = requireEnvValue('E2E_REVIEWER_ACCESS_CLIENT_ID');
  const reviewerClientSecret = requireEnvValue('E2E_REVIEWER_ACCESS_CLIENT_SECRET');
  if (reviewerClientId === accessClientId) {
    throw new Error(
      'E2E_REVIEWER_ACCESS_CLIENT_ID must be distinct from the staff/smoke Access service token.'
    );
  }

  const rawInventory = requireEnvValue('E2E_INVENTORY_JSON');
  let inventoryValue: unknown;
  try {
    inventoryValue = JSON.parse(rawInventory);
  } catch {
    throw new Error(
      'E2E_INVENTORY_JSON must contain valid JSON from the independently pinned inventory.'
    );
  }
  if (!isRecord(inventoryValue)) {
    throw new Error('E2E_INVENTORY_JSON must be a JSON object.');
  }
  try {
    validateE2eTargets({
      environment: smoke.environment,
      inventory: inventoryValue,
      baseUrl: smoke.landingUrl,
      apiUrl: smoke.apiUrl,
      adminUrl: smoke.adminUrl,
    });
  } catch {
    throw new Error(
      'E2E_INVENTORY_JSON does not match the explicit private target origins or the pinned inventory contract.'
    );
  }
  const accountId = typeof inventoryValue.accountId === 'string' ? inventoryValue.accountId : '';
  const bucket = typeof inventoryValue.bucket === 'string' ? inventoryValue.bucket : '';
  const projectRef = typeof inventoryValue.projectRef === 'string' ? inventoryValue.projectRef : '';
  if (!/^[0-9a-f]{32}$/.test(accountId) || bucket === '' || !/^[a-z0-9]{20}$/.test(projectRef)) {
    throw new Error(
      'E2E_INVENTORY_JSON is missing the pinned account, bucket or project identity.'
    );
  }

  const staff: PrivateIdentity = {
    email: requireEnvValue('E2E_SMOKE_STAFF_EMAIL'),
    password: requireEnvValue('E2E_SMOKE_STAFF_PASSWORD'),
  };
  const owner: PrivateIdentity = {
    email: requireEnvValue('E2E_SMOKE_OWNER_EMAIL'),
    password: requireEnvValue('E2E_SMOKE_OWNER_PASSWORD'),
  };
  if (owner.email === staff.email) {
    throw new Error('E2E_SMOKE_OWNER_EMAIL must differ from E2E_SMOKE_STAFF_EMAIL.');
  }

  return {
    smoke,
    inventory: { accountId, bucket, projectRef },
    reviewerAccess: { clientId: reviewerClientId, clientSecret: reviewerClientSecret },
    staff,
    owner,
    denyTargets: parseDenyTargets(smoke),
  };
}

function accessConfigFor(
  config: PrivateConfig,
  origins: readonly string[],
  useReviewer = false
): AccessConfig {
  return useReviewer
    ? {
        allowedOrigins: [...origins],
        accessClientId: config.reviewerAccess.clientId,
        accessClientSecret: config.reviewerAccess.clientSecret,
      }
    : {
        allowedOrigins: [...origins],
        accessClientId: config.smoke.accessClientId,
        accessClientSecret: config.smoke.accessClientSecret,
      };
}

function assertAllowedUrl(url: string, allowedOrigins: readonly string[]): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('refusing to use a malformed URL outside the approved private origins.');
  }
  if (!allowedOrigins.includes(parsed.origin) || parsed.username !== '' || parsed.password !== '') {
    throw new Error('refusing to use a URL outside the exact approved private origins.');
  }
}

function assertOriginAllowed(url: string, allowedOrigins: readonly string[], label: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`${label}: landed on a malformed URL outside the approved private origins.`);
  }
  expect(
    allowedOrigins.includes(parsed.origin),
    `${label}: navigation left the exact approved private origins.`
  ).toBe(true);
}

function hasCfAccessHeaders(headers: Headers): boolean {
  let found = false;
  headers.forEach((_value, key) => {
    const lower = key.toLowerCase();
    if (lower === 'cf-access-client-id' || lower === 'cf-access-client-secret') {
      found = true;
    }
  });
  return found;
}

function headerValue(headers: Record<string, string>, name: string): string {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return value;
  }
  return '';
}

function isSharedCacheable(cacheControl: string): boolean {
  if (cacheControl.trim() === '') return false;
  const directives = cacheControl
    .split(',')
    .map((directive) => directive.trim().toLowerCase())
    .filter((directive) => directive !== '');
  if (directives.includes('public')) return true;
  if (directives.some((directive) => directive.startsWith('s-maxage'))) return true;
  const hasMaxAge = directives.some((directive) => directive.startsWith('max-age'));
  const isPrivate = directives.includes('private');
  const isNoStore = directives.includes('no-store');
  return hasMaxAge && !isPrivate && !isNoStore;
}

function expectPrivateNoStore(response: APIResponse, label: string): void {
  const cacheControl = headerValue(response.headers(), 'cache-control').toLowerCase();
  expect(
    cacheControl.includes('private') && cacheControl.includes('no-store'),
    `${label}: response must carry private, no-store caching.`
  ).toBe(true);
}

function isAccessLoginLocation(location: string | null, requestOrigin: string): boolean {
  if (!location) return false;
  try {
    const resolved = new URL(location, requestOrigin);
    if (resolved.protocol !== 'https:') return false;
    if (
      resolved.hostname === 'cloudflareaccess.com' ||
      resolved.hostname.endsWith('.cloudflareaccess.com')
    ) {
      return true;
    }
    return resolved.origin === requestOrigin && resolved.pathname.startsWith('/cdn-cgi/access/');
  } catch {
    return false;
  }
}

function isApprovedRedirectTarget(
  location: string | null,
  requestUrl: string,
  allowedOrigins: readonly string[]
): boolean {
  if (!location) return false;
  try {
    const resolved = new URL(location, requestUrl);
    return (
      resolved.protocol === 'https:' &&
      resolved.username === '' &&
      resolved.password === '' &&
      allowedOrigins.includes(resolved.origin)
    );
  } catch {
    return false;
  }
}

async function assertAccessDenied(
  response: APIResponse,
  options: { requestUrl: string; label: string; allowNotFound?: boolean }
): Promise<void> {
  const status = response.status();
  const contentType = headerValue(response.headers(), 'content-type').toLowerCase();
  const location = headerValue(response.headers(), 'location') || null;
  const requestOrigin = new URL(options.requestUrl).origin;
  const allowNotFound = options.allowNotFound === true;

  if (status >= 300 && status < 400) {
    expect(
      isAccessLoginLocation(location, requestOrigin),
      `${options.label}: denial redirect is not an Access login location.`
    ).toBe(true);
    const body = await response.text().catch(() => '');
    expect(
      !hasAppBodyMarker(body),
      `${options.label}: an application body was exposed behind a denial redirect.`
    ).toBe(true);
    return;
  }

  if (status === 401 || status === 403) {
    const body = await response.text().catch(() => '');
    expect(
      !hasAppBodyMarker(body),
      `${options.label}: an application body was exposed on a denial response.`
    ).toBe(true);
    return;
  }

  if (status === 200) {
    expect(
      contentType.includes('text/html'),
      `${options.label}: a 200 response must be an Access HTML challenge, not protected content.`
    ).toBe(true);
    const body = await response.text().catch(() => '');
    expect(
      /cloudflareaccess\.com|\/cdn-cgi\/access\//i.test(body),
      `${options.label}: a 200 response is not an Access challenge.`
    ).toBe(true);
    expect(
      !hasAppBodyMarker(body),
      `${options.label}: an Access response exposed application content.`
    ).toBe(true);
    return;
  }

  if (allowNotFound && (status === 404 || status === 410)) {
    const body = await response.text().catch(() => '');
    expect(
      !hasAppBodyMarker(body),
      `${options.label}: an absence response exposed application content.`
    ).toBe(true);
    return;
  }

  throw new Error(
    `${options.label}: expected Access denial without a protected payload (status ${status}).`
  );
}

function hasAppBodyMarker(body: string): boolean {
  return APP_BODY_MARKERS.some((marker) => body.includes(marker));
}

async function credentialFreeGet(
  request: APIRequestContext,
  url: string,
  label: string
): Promise<APIResponse> {
  try {
    return await request.get(url, { maxRedirects: 0 });
  } catch {
    throw new Error(
      `${label}: credential-free request did not complete; denial could not be verified.`
    );
  }
}

async function fetchApproved(
  request: APIRequestContext,
  accessConfig: AccessConfig,
  url: string,
  options: Record<string, unknown> = {}
): Promise<APIResponse> {
  assertAllowedUrl(url, accessConfig.allowedOrigins);
  try {
    return await requestWithAccess(request, accessConfig, url, options);
  } catch {
    throw new Error('an approved private request did not complete; no response was received.');
  }
}

async function jsonBody(response: APIResponse, label: string): Promise<unknown> {
  let text: string;
  try {
    text = await response.text();
  } catch {
    throw new Error(`${label}: response body could not be read.`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label}: response was not valid JSON.`);
  }
}

async function expectJsonError(
  response: APIResponse,
  label: string,
  expectedError: string,
  expectedStatus: number
): Promise<void> {
  expect(response.status(), `${label}: unexpected response status.`).toBe(expectedStatus);
  const contentType = headerValue(response.headers(), 'content-type').toLowerCase();
  expect(
    contentType.includes('application/json'),
    `${label}: response must be application/json, not an HTML Access or proxy error.`
  ).toBe(true);
  const body = await jsonBody(response, label);
  expect(
    isRecord(body) && body.error === expectedError,
    `${label}: unexpected JSON error envelope.`
  ).toBe(true);
}

async function withAccessContext<T>(
  browser: Browser,
  accessConfig: AccessConfig,
  run: (context: BrowserContext) => Promise<T>
): Promise<T> {
  const context = await browser.newContext();
  try {
    await attachAccessServiceToken(context, accessConfig);
    return await run(context);
  } finally {
    await context.close();
  }
}

async function withCredentialFreeContext<T>(
  browser: Browser,
  run: (context: BrowserContext) => Promise<T>
): Promise<T> {
  const context = await createCredentialFreeContext(browser);
  try {
    return await run(context);
  } finally {
    await context.close();
  }
}

async function guardNoForeignRedirect(
  request: APIRequestContext,
  accessConfig: AccessConfig,
  url: string,
  label: string
): Promise<void> {
  const response = await fetchApproved(request, accessConfig, url, { method: 'GET' });
  const status = response.status();
  if (status >= 300 && status < 400) {
    const location = headerValue(response.headers(), 'location') || null;
    expect(
      isApprovedRedirectTarget(location, url, accessConfig.allowedOrigins),
      `${label}: approved host returned an untrusted redirect; refusing browser navigation.`
    ).toBe(true);
    return;
  }
  if (status === 401 || status === 403) {
    throw new Error(
      `${label}: the configured Access identity did not reach the approved private page.`
    );
  }
  if (status >= 500) {
    throw new Error(`${label}: approved private page answered with a server error.`);
  }
}

async function gotoApproved(
  page: Page,
  request: APIRequestContext,
  accessConfig: AccessConfig,
  url: string,
  label: string
): Promise<PageResponse> {
  assertAllowedUrl(url, accessConfig.allowedOrigins);
  await guardNoForeignRedirect(request, accessConfig, url, label);
  let response: Awaited<ReturnType<Page['goto']>>;
  try {
    response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  } catch {
    throw new Error(`${label}: browser navigation failed on the approved private target.`);
  }
  if (!response) {
    throw new Error(`${label}: browser navigation returned no response.`);
  }
  assertOriginAllowed(page.url(), accessConfig.allowedOrigins, label);
  return response;
}

function expectPagePath(page: Page, expectedPath: string, label: string): void {
  let pathname = '';
  try {
    pathname = new URL(page.url()).pathname;
  } catch {
    pathname = '';
  }
  expect(pathname, `${label}: unexpected application path.`).toBe(expectedPath);
}

async function expectNoAccessChallenge(page: Page, label: string): Promise<void> {
  const state = await page.evaluate(() => {
    const text = document.body?.innerText ?? '';
    return {
      accessMarker:
        /cloudflareaccess\.com|\/cdn-cgi\/access\//i.test(text) ||
        document.querySelector('form[action*="cdn-cgi/access"]') !== null,
    };
  });
  expect(
    state.accessMarker,
    `${label}: served an Access challenge instead of the application.`
  ).toBe(false);
}

function trackAdminResponseCaching(page: Page, adminOrigin: string): () => number {
  let violations = 0;
  page.on('response', (response) => {
    try {
      const url = new URL(response.url());
      if (url.origin !== adminOrigin) return;
      const contentType = headerValue(response.headers(), 'content-type').toLowerCase();
      const isHtmlOrJson =
        contentType.includes('text/html') ||
        contentType.includes('application/json') ||
        contentType.includes('text/x-component');
      if (!isHtmlOrJson) return;
      const cacheControl = headerValue(response.headers(), 'cache-control');
      if (isSharedCacheable(cacheControl)) violations += 1;
    } catch {
      // Unparseable URLs are not application document/server-fn responses.
    }
  });
  return () => violations;
}

function isAnalyticsOrErrorHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === 'posthog.com' || host.endsWith('.posthog.com')) return true;
  return /(?:^|\.)ingest(?:\.[a-z]{2})?\.sentry\.io$/.test(host);
}

type RequestObservation = {
  foreignRequests: number;
  analyticsOrErrorRequests: number;
  protectedRequests: number;
};

function observeRequests(page: Page, allowedOrigins: readonly string[]): RequestObservation {
  const state: RequestObservation = {
    foreignRequests: 0,
    analyticsOrErrorRequests: 0,
    protectedRequests: 0,
  };
  page.on('request', (request) => {
    try {
      const url = new URL(request.url());
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
      if (!allowedOrigins.includes(url.origin)) state.foreignRequests += 1;
      if (isAnalyticsOrErrorHost(url.hostname)) state.analyticsOrErrorRequests += 1;
      if (
        url.pathname.startsWith('/media/') ||
        url.pathname.startsWith('/api/v1/admin/') ||
        url.pathname.startsWith('/api/admin/')
      ) {
        state.protectedRequests += 1;
      }
    } catch {
      state.foreignRequests += 1;
    }
  });
  return state;
}

async function signInAdmin(
  page: Page,
  request: APIRequestContext,
  accessConfig: AccessConfig,
  config: PrivateConfig,
  identity: PrivateIdentity
): Promise<string> {
  const response = await gotoApproved(
    page,
    request,
    accessConfig,
    `${config.smoke.adminUrl}/login`,
    'admin login'
  );
  expect(response.status(), 'admin login must answer 200 after Access.').toBe(200);
  await expect(page.locator('#login-email')).toBeVisible();
  const signInResponse = page.waitForResponse((candidate) => {
    try {
      const url = new URL(candidate.url());
      return (
        url.origin === config.smoke.adminUrl &&
        url.pathname === '/api/auth/sign-in/email' &&
        candidate.request().method() === 'POST'
      );
    } catch {
      return false;
    }
  });
  await page.locator('#login-email').fill(identity.email);
  await page.locator('#login-password').fill(identity.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  expect((await signInResponse).status(), 'staff sign-in must answer 200.').toBe(200);
  await expect
    .poll(
      () => {
        try {
          const url = new URL(page.url());
          return url.origin === config.smoke.adminUrl && url.pathname === '/';
        } catch {
          return false;
        }
      },
      { message: 'sign-in did not reach the Admin dashboard.' }
    )
    .toBe(true);
  await expect(page.getByRole('heading', { name: 'Analytics', exact: true })).toBeVisible();
  return sessionTokenFrom(page.context(), config.smoke.adminUrl);
}

async function sessionTokenFrom(context: BrowserContext, adminUrl: string): Promise<string> {
  const cookies = await context.cookies(adminUrl);
  const cookie = cookies.find((candidate) => candidate.name === SESSION_COOKIE_NAME);
  if (!cookie || cookie.value === '') {
    throw new Error('sign-in did not establish the Better Auth session cookie.');
  }
  return cookie.value;
}

function sameOriginMediaPath(url: string, origin: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.origin === origin &&
      parsed.username === '' &&
      parsed.password === '' &&
      parsed.pathname.startsWith('/media/')
    );
  } catch {
    return false;
  }
}

function inspectMediaValues(
  value: unknown,
  origin: string,
  path: string,
  failures: string[]
): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      inspectMediaValues(item, origin, `${path}[${index}]`, failures);
    });
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, child] of Object.entries(value)) {
    if (
      typeof child === 'string' &&
      (key === 'photoUrl' || key === 'coverImageUrl' || key === 'logoImageUrl')
    ) {
      if (!sameOriginMediaPath(child, origin)) failures.push(`${path}.${key}`);
      continue;
    }
    if (key === 'coverImage' && isRecord(child)) {
      if (typeof child.src === 'string' && !sameOriginMediaPath(child.src, origin)) {
        failures.push(`${path}.coverImage.src`);
      }
      if (Array.isArray(child.srcset)) {
        child.srcset.forEach((candidate, index) => {
          if (
            isRecord(candidate) &&
            typeof candidate.src === 'string' &&
            !sameOriginMediaPath(candidate.src, origin)
          ) {
            failures.push(`${path}.coverImage.srcset[${index}].src`);
          }
        });
      }
      continue;
    }
    if (isRecord(child) || Array.isArray(child)) {
      inspectMediaValues(child, origin, `${path}.${key}`, failures);
    }
  }
}

let activeConfig: PrivateConfig | undefined;

function currentConfig(): PrivateConfig {
  if (!activeConfig) {
    throw new Error('private environment preflight did not produce a verified configuration.');
  }
  return activeConfig;
}

test.describe('private environment proof (opt-in)', () => {
  test.skip(
    process.env[PRIVATE_OPT_IN_ENV] !== PRIVATE_OPT_IN_VALUE,
    `private-environment scenarios require ${PRIVATE_OPT_IN_ENV}=${PRIVATE_OPT_IN_VALUE}; otherwise they are explicitly skipped and never counted as passes.`
  );

  test.beforeEach(() => {
    activeConfig = readPrivateConfig();
  });

  test('Access credentials are never attached to foreign origins, untrusted redirects, or R2 PUTs', async () => {
    const config = currentConfig();
    const smoke = config.smoke;
    const allowedUrl = `${smoke.landingUrl}/`;

    const allowedHeaders = accessHeadersForRequest(
      { url: allowedUrl, method: 'GET', headers: {} },
      smoke
    ) as Record<string, string> | null;
    expect(
      allowedHeaders !== null &&
        allowedHeaders['CF-Access-Client-Id'] === smoke.accessClientId &&
        allowedHeaders['CF-Access-Client-Secret'] === smoke.accessClientSecret,
      'the exact approved private origin must receive the Access service token headers.'
    ).toBe(true);

    expect(
      accessHeadersForRequest(
        { url: `${FOREIGN_ORIGIN}/probe`, method: 'GET', headers: {} },
        smoke
      ) === null,
      'a foreign origin must never receive Access service token headers.'
    ).toBe(true);

    const syntheticR2Config: AccessConfig = {
      allowedOrigins: [SYNTHETIC_R2_ORIGIN],
      accessClientId: smoke.accessClientId,
      accessClientSecret: smoke.accessClientSecret,
    };
    expect(
      accessHeadersForRequest(
        {
          url: `${SYNTHETIC_R2_ORIGIN}/bucket/tmp/probe.jpg`,
          method: 'PUT',
          headers: {},
        },
        syntheticR2Config
      ) === null,
      'an R2 PUT request must never receive Access service token headers.'
    ).toBe(true);

    const allowedInit = accessFetchInit(allowedUrl, smoke, {}) as RequestInit;
    expect(
      allowedInit.redirect === 'manual',
      'Access-attached fetch init must disable redirect following.'
    ).toBe(true);

    let fetchInit: RequestInit | undefined;
    const fakeFetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      fetchInit = init;
      return new Response(null, {
        status: 302,
        headers: { location: `${FOREIGN_ORIGIN}/redirected` },
      });
    };
    const redirected = await fetchWithAccess(allowedUrl, smoke, {}, fakeFetch);
    expect(
      redirected.status === 302 && fetchInit?.redirect === 'manual',
      'a redirect from an allowed host must be returned without being followed.'
    ).toBe(true);
    expect(
      hasCfAccessHeaders(new Headers(fetchInit?.headers)),
      'allowed-host fetch must carry Access headers only on the initial request.'
    ).toBe(true);

    let foreignInit: RequestInit | undefined;
    const foreignFetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      foreignInit = init;
      return new Response(null, { status: 200 });
    };
    await fetchWithAccess(`${FOREIGN_ORIGIN}/foreign`, smoke, {}, foreignFetch);
    expect(
      !hasCfAccessHeaders(new Headers(foreignInit?.headers)),
      'a foreign-origin fetch must not carry Access headers.'
    ).toBe(true);

    let requestInit: Record<string, unknown> | undefined;
    const fakeRequest = {
      fetch: async (_url: string, init?: Record<string, unknown>) => {
        requestInit = init;
        return { status: () => 302 } as unknown as APIResponse;
      },
    };
    await requestWithAccess(fakeRequest as unknown as APIRequestContext, smoke, allowedUrl, {
      method: 'GET',
    });
    expect(
      requestInit?.maxRedirects === 0,
      'Access-attached API requests must pass maxRedirects: 0.'
    ).toBe(true);
    expect(
      hasCfAccessHeaders(new Headers(requestInit?.headers as HeadersInit | undefined)),
      'an allowed-host API request must carry the Access service token headers.'
    ).toBe(true);
  });

  test('credential-free context cannot read private pages or static content', async ({
    browser,
  }) => {
    const config = currentConfig();
    const smoke = config.smoke;
    await withCredentialFreeContext(browser, async (context) => {
      const probes = [
        { label: 'landing home', url: `${smoke.landingUrl}/` },
        { label: 'landing about', url: `${smoke.landingUrl}/about` },
        { label: 'landing favicon', url: `${smoke.landingUrl}/favicon.svg` },
        { label: 'landing static photo', url: `${smoke.landingUrl}/photos/sd.png` },
        { label: 'admin shell', url: `${smoke.adminUrl}/` },
        { label: 'admin login', url: `${smoke.adminUrl}/login` },
        { label: 'admin favicon', url: `${smoke.adminUrl}/favicon.svg` },
      ];
      for (const probe of probes) {
        const response = await credentialFreeGet(context.request, probe.url, probe.label);
        await assertAccessDenied(response, {
          requestUrl: probe.url,
          label: probe.label,
        });
      }
    });
  });

  test('credential-free context cannot read private APIs, images, or thumbnails', async ({
    browser,
    request,
  }) => {
    const config = currentConfig();
    const smoke = config.smoke;
    const access = accessConfigFor(config, smoke.allowedOrigins);
    const galleryResponse = await fetchApproved(request, access, `${smoke.apiUrl}/api/v1/gallery`);
    expect(galleryResponse.status(), 'authorized gallery read must answer 200.').toBe(200);
    const gallery = await jsonBody(galleryResponse, 'authorized gallery read');
    const photos = isRecord(gallery) && Array.isArray(gallery.photos) ? gallery.photos : [];
    const firstPhoto = isRecord(photos[0]) ? photos[0] : null;
    expect(
      firstPhoto !== null && typeof firstPhoto.photoUrl === 'string' && firstPhoto.photoUrl !== '',
      'the live gallery payload must expose a photo URL; an empty gallery is a red smoke.'
    ).toBe(true);
    const livePhotoUrl = firstPhoto?.photoUrl as string;
    expect(
      sameOriginMediaPath(livePhotoUrl, smoke.landingUrl),
      'the public gallery photo URL must be on the Landing media origin.'
    ).toBe(true);

    await withCredentialFreeContext(browser, async (context) => {
      const probes = [
        { label: 'api health', url: `${smoke.apiUrl}/health` },
        { label: 'api gallery read', url: `${smoke.apiUrl}/api/v1/gallery` },
        {
          label: 'api service packages read',
          url: `${smoke.apiUrl}/api/v1/service-packages`,
        },
        {
          label: 'api admin service packages',
          url: `${smoke.apiUrl}/api/v1/admin/service-packages`,
        },
        {
          label: 'api admin gallery thumbnail',
          url: `${smoke.apiUrl}/api/v1/admin/gallery-photos/${SYNTHETIC_UUID}/thumb`,
        },
        { label: 'api public media read', url: `${smoke.apiUrl}/api/v1/media/site-logo` },
        {
          label: 'api admin media read',
          url: `${smoke.apiUrl}/api/v1/admin/media/site-logo`,
        },
        { label: 'landing live media', url: livePhotoUrl },
        { label: 'landing site-logo read', url: `${smoke.landingUrl}/media/site-logo` },
        {
          label: 'landing gallery-photo read',
          url: `${smoke.landingUrl}/media/gallery-photo/${SYNTHETIC_UUID}`,
        },
        { label: 'admin site-logo read', url: `${smoke.adminUrl}/media/site-logo` },
        {
          label: 'admin package-cover read',
          url: `${smoke.adminUrl}/media/package-cover/${SYNTHETIC_UUID}`,
        },
        {
          label: 'admin gallery thumbnail proxy',
          url: `${smoke.adminUrl}/api/admin/gallery-photos/${SYNTHETIC_UUID}/thumb`,
        },
        {
          label: 'admin package thumbnail proxy',
          url: `${smoke.adminUrl}/api/admin/service-packages/${SYNTHETIC_UUID}/thumb`,
        },
      ];
      for (const probe of probes) {
        const response = await credentialFreeGet(context.request, probe.url, probe.label);
        await assertAccessDenied(response, {
          requestUrl: probe.url,
          label: probe.label,
        });
      }
    });
  });

  test('operator-supplied preview aliases and old media origins deny absent credentials', async ({
    browser,
  }) => {
    const config = currentConfig();
    await withCredentialFreeContext(browser, async (context) => {
      for (const target of config.denyTargets) {
        const label = `${target.kind} denial target`;
        const response = await credentialFreeGet(context.request, target.url, label);
        await assertAccessDenied(response, {
          requestUrl: target.url,
          label,
          allowNotFound: true,
        });
      }
    });
  });

  test('an Access identity without a staff session is not a staff session', async ({
    browser,
    request,
  }) => {
    const config = currentConfig();
    const smoke = config.smoke;
    const access = accessConfigFor(config, smoke.allowedOrigins);

    const noSessionProbes = [
      {
        label: 'admin media without session',
        url: `${smoke.adminUrl}/media/site-logo`,
        status: 401,
        error: 'Authentication required.',
        cache: 'private-no-store' as const,
      },
      {
        label: 'admin gallery thumbnail without session',
        url: `${smoke.adminUrl}/api/admin/gallery-photos/${SYNTHETIC_UUID}/thumb`,
        status: 401,
        error: 'Authentication required.',
        cache: 'no-store' as const,
      },
      {
        label: 'admin package thumbnail without session',
        url: `${smoke.adminUrl}/api/admin/service-packages/${SYNTHETIC_UUID}/thumb`,
        status: 401,
        error: 'Authentication required.',
        cache: 'no-store' as const,
      },
      {
        label: 'api admin service packages without session',
        url: `${smoke.apiUrl}/api/v1/admin/service-packages`,
        status: 401,
        error: 'Authentication required.',
        cache: 'private-no-store' as const,
      },
      {
        label: 'api admin media without session',
        url: `${smoke.apiUrl}/api/v1/admin/media/site-logo`,
        status: 401,
        error: 'Authentication required.',
        cache: 'private-no-store' as const,
      },
    ];
    for (const probe of noSessionProbes) {
      const response = await fetchApproved(request, access, probe.url);
      await expectJsonError(response, probe.label, probe.error, probe.status);
      if (probe.cache === 'private-no-store') {
        expectPrivateNoStore(response, probe.label);
      } else {
        expect(
          headerValue(response.headers(), 'cache-control').toLowerCase().includes('no-store'),
          `${probe.label}: error arm must answer no-store.`
        ).toBe(true);
      }
    }

    await withAccessContext(browser, access, async (context) => {
      const page = await context.newPage();
      const observed = observeRequests(page, smoke.allowedOrigins);
      const response = await gotoApproved(
        page,
        request,
        access,
        `${smoke.adminUrl}/`,
        'admin shell without staff session'
      );
      expect(response.status(), 'admin shell must render its login redirect.').toBe(200);
      await expectNoAccessChallenge(page, 'admin login after Access');
      await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible();
      expectPagePath(page, '/login', 'admin shell without staff session');
      await expect(page.getByRole('heading', { name: 'Analytics', exact: true })).toHaveCount(0);
      expect(
        observed.protectedRequests === 0,
        'Admin login after Access, before staff authentication, must not request protected media or admin APIs.'
      ).toBe(true);
      expect(observed.foreignRequests === 0, 'Admin login must not request foreign origins.').toBe(
        true
      );
    });
  });

  test('a forged foreign app session cookie does not authorize Admin reads', async ({
    browser,
    request,
  }) => {
    const config = currentConfig();
    const smoke = config.smoke;
    const access = accessConfigFor(config, smoke.allowedOrigins);
    const forgedValue = 'foreign-session-token.invalid-signature';

    const apiResponse = await fetchApproved(
      request,
      access,
      `${smoke.apiUrl}/api/v1/admin/service-packages`,
      { method: 'GET', headers: { authorization: `Bearer ${forgedValue}` } }
    );
    await expectJsonError(
      apiResponse,
      'forged session against admin API',
      'Authentication required.',
      401
    );
    expectPrivateNoStore(apiResponse, 'forged session against admin API');

    const mediaResponse = await fetchApproved(
      request,
      access,
      `${smoke.adminUrl}/media/site-logo`,
      { method: 'GET', headers: { cookie: `${SESSION_COOKIE_NAME}=${forgedValue}` } }
    );
    await expectJsonError(
      mediaResponse,
      'forged session against admin media',
      'Authentication required.',
      401
    );
    expectPrivateNoStore(mediaResponse, 'forged session against admin media');

    await withAccessContext(browser, access, async (context) => {
      await context.addCookies([
        {
          name: SESSION_COOKIE_NAME,
          value: forgedValue,
          url: smoke.adminUrl,
          httpOnly: true,
          secure: true,
          sameSite: 'Lax',
        },
      ]);
      const page = await context.newPage();
      const response = await gotoApproved(
        page,
        request,
        access,
        `${smoke.adminUrl}/`,
        'admin shell with forged session'
      );
      expect(response.status(), 'forge session shell must land on the login page.').toBe(200);
      await expectNoAccessChallenge(page, 'admin login with forged session');
      await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible();
      expectPagePath(page, '/login', 'admin shell with forged session');
      await expect(page.getByRole('heading', { name: 'Analytics', exact: true })).toHaveCount(0);

      const mediaFetch = await page.evaluate(async () => {
        const response = await fetch('/media/site-logo', { credentials: 'same-origin' });
        return {
          status: response.status,
          cacheControl: response.headers.get('cache-control') ?? '',
          contentType: response.headers.get('content-type') ?? '',
        };
      });
      expect(
        mediaFetch.status === 401,
        'forged session must not authorize Admin media reads.'
      ).toBe(true);
      expect(
        mediaFetch.cacheControl.toLowerCase().includes('private') &&
          mediaFetch.cacheControl.toLowerCase().includes('no-store'),
        'forged-session media error must answer private, no-store.'
      ).toBe(true);
      expect(
        mediaFetch.contentType.toLowerCase().includes('application/json'),
        'forged-session media error must be a JSON envelope.'
      ).toBe(true);
    });
  });

  test('reviewer Access identity loads Landing first visit with protected assets and is denied Admin/API', async ({
    browser,
    request,
  }) => {
    const config = currentConfig();
    const smoke = config.smoke;
    const reviewerLanding = accessConfigFor(config, [smoke.landingUrl], true);
    const reviewerProbe = accessConfigFor(config, [smoke.adminUrl, smoke.apiUrl], true);

    await withAccessContext(browser, reviewerLanding, async (context) => {
      const page = await context.newPage();
      const observed = observeRequests(page, [smoke.landingUrl]);
      const response = await gotoApproved(
        page,
        request,
        reviewerLanding,
        `${smoke.landingUrl}/about`,
        'reviewer landing first visit'
      );
      expect(
        response.status(),
        'reviewer first visit to Landing must answer 200 without another host login.'
      ).toBe(200);
      expectPagePath(page, '/about', 'reviewer landing first visit');
      await expectNoAccessChallenge(page, 'reviewer landing first visit');
      await expect(page.getByRole('heading', { name: 'Portfolio', exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toHaveCount(0);
      const portfolioImage = page.locator('[data-portfolio-grid] img').first();
      await expect(portfolioImage).toHaveCount(1);
      await portfolioImage.scrollIntoViewIfNeeded();
      await expect
        .poll(
          () =>
            portfolioImage.evaluate(
              (image) =>
                image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0
            ),
          { timeout: 30_000, message: 'reviewer first-visit protected image did not load.' }
        )
        .toBe(true);
      const imageSrc = await portfolioImage.evaluate((image) =>
        image instanceof HTMLImageElement ? image.currentSrc || image.src : ''
      );
      expect(
        sameOriginMediaPath(imageSrc, smoke.landingUrl),
        'the first portfolio image must be a Landing-origin /media/ URL.'
      ).toBe(true);
      const asset = await fetchApproved(request, reviewerLanding, imageSrc);
      expect(asset.status(), 'reviewer protected image must answer 200.').toBe(200);
      expect(
        headerValue(asset.headers(), 'content-type').toLowerCase().startsWith('image/'),
        'reviewer protected image must stream image bytes.'
      ).toBe(true);
      expectPrivateNoStore(asset, 'reviewer protected image');
      const assetBytes = await asset.body();
      expect(assetBytes.length > 0, 'reviewer protected image must not be empty.').toBe(true);
      expect(
        observed.analyticsOrErrorRequests === 0,
        'Landing first visit must make zero analytics or error-reporting requests.'
      ).toBe(true);
      expect(
        observed.foreignRequests === 0,
        'Landing first visit must not request foreign origins.'
      ).toBe(true);
    });

    const adminLogin = await fetchApproved(request, reviewerProbe, `${smoke.adminUrl}/login`);
    await assertAccessDenied(adminLogin, {
      requestUrl: `${smoke.adminUrl}/login`,
      label: 'reviewer token against Admin login',
    });
    const adminShell = await fetchApproved(request, reviewerProbe, `${smoke.adminUrl}/`);
    await assertAccessDenied(adminShell, {
      requestUrl: `${smoke.adminUrl}/`,
      label: 'reviewer token against Admin shell',
    });
    const adminApi = await fetchApproved(
      request,
      reviewerProbe,
      `${smoke.apiUrl}/api/v1/admin/service-packages`
    );
    await assertAccessDenied(adminApi, {
      requestUrl: `${smoke.apiUrl}/api/v1/admin/service-packages`,
      label: 'reviewer token against API admin',
    });
  });

  test('public reads and direct media stay on the consuming private origin and deny unprivileged access', async ({
    browser,
    request,
  }) => {
    const config = currentConfig();
    const smoke = config.smoke;
    const access = accessConfigFor(config, smoke.allowedOrigins);

    const health = await fetchApproved(request, access, `${smoke.apiUrl}/health`);
    expect(health.status(), 'api health with Access must answer 200.').toBe(200);
    const healthBody = await jsonBody(health, 'api health');
    expect(
      isRecord(healthBody) && healthBody.status === 'ok',
      'api health must carry its fixed status contract.'
    ).toBe(true);

    const readPaths = [
      ['gallery', '/api/v1/gallery'],
      ['service packages', '/api/v1/service-packages'],
      ['branches', '/api/v1/branches'],
      ['studio services', '/api/v1/studio-services'],
      ['site settings', '/api/v1/site-settings'],
      ['home reel', '/api/v1/home-reel'],
    ] as const;
    let firstGalleryPhotoUrl = '';
    let firstPackageCoverUrl = '';
    for (const [label, path] of readPaths) {
      const response = await fetchApproved(request, access, `${smoke.apiUrl}${path}`);
      expect(response.status(), `${label}: public read must answer 200.`).toBe(200);
      const body = await jsonBody(response, label);
      const failures: string[] = [];
      inspectMediaValues(body, smoke.landingUrl, label, failures);
      expect(
        failures.length === 0,
        `${label}: media reads must use the Landing /media/ origin (${failures.slice(0, 3).join(', ')}).`
      ).toBe(true);
      if (path === '/api/v1/gallery') {
        const photos = isRecord(body) && Array.isArray(body.photos) ? body.photos : [];
        expect(
          photos.length > 0,
          'the live gallery must contain at least one public photo; an empty catalog is red.'
        ).toBe(true);
        const first = isRecord(photos[0]) ? photos[0] : null;
        firstGalleryPhotoUrl =
          first !== null && typeof first.photoUrl === 'string' ? first.photoUrl : '';
      }
      if (path === '/api/v1/service-packages') {
        const packages = Array.isArray(body) ? body : [];
        expect(
          packages.length > 0,
          'the live catalog must contain at least one active Service Package.'
        ).toBe(true);
        for (const item of packages) {
          if (isRecord(item) && typeof item.coverImageUrl === 'string') {
            firstPackageCoverUrl = item.coverImageUrl;
            break;
          }
        }
      }
    }

    expect(
      sameOriginMediaPath(firstGalleryPhotoUrl, smoke.landingUrl),
      'a public gallery photo URL must be absolute on the Landing origin.'
    ).toBe(true);
    const galleryAsset = await fetchApproved(request, access, firstGalleryPhotoUrl);
    expect(galleryAsset.status(), 'public gallery photo read must answer 200.').toBe(200);
    expect(
      headerValue(galleryAsset.headers(), 'content-type').toLowerCase().startsWith('image/'),
      'public gallery photo read must stream an image.'
    ).toBe(true);
    expectPrivateNoStore(galleryAsset, 'public gallery photo read');
    expect(
      (await galleryAsset.body()).length > 0,
      'public gallery photo read must not be empty.'
    ).toBe(true);

    if (firstPackageCoverUrl !== '') {
      expect(
        sameOriginMediaPath(firstPackageCoverUrl, smoke.landingUrl),
        'a public package cover URL must be absolute on the Landing origin.'
      ).toBe(true);
      const coverAsset = await fetchApproved(request, access, firstPackageCoverUrl);
      expect(coverAsset.status(), 'public package cover read must answer 200.').toBe(200);
      expect(
        headerValue(coverAsset.headers(), 'content-type').toLowerCase().startsWith('image/'),
        'public package cover read must stream an image.'
      ).toBe(true);
      expectPrivateNoStore(coverAsset, 'public package cover read');
    }

    const invalidSelectors = [
      {
        label: 'invalid package-cover id',
        url: `${smoke.landingUrl}/media/package-cover/not-a-uuid`,
        status: 400,
        error: 'Invalid request payload.',
      },
      {
        label: 'unexpected object-key query',
        url: `${smoke.landingUrl}/media/site-logo?key=foreign`,
        status: 400,
        error: 'Invalid request payload.',
      },
      {
        label: 'width on non-package kind',
        url: `${smoke.landingUrl}/media/gallery-photo/${SYNTHETIC_UUID}?width=1200`,
        status: 400,
        error: 'Invalid request payload.',
      },
      {
        label: 'missing eligible media',
        url: `${smoke.landingUrl}/media/package-cover/${SYNTHETIC_UUID}`,
        status: 404,
        error: 'Media not found.',
      },
    ];
    for (const probe of invalidSelectors) {
      const response = await fetchApproved(request, access, probe.url);
      await expectJsonError(response, probe.label, probe.error, probe.status);
      expectPrivateNoStore(response, probe.label);
    }

    await withCredentialFreeContext(browser, async (context) => {
      const denied = await credentialFreeGet(
        context.request,
        firstGalleryPhotoUrl,
        'live gallery image without credentials'
      );
      await assertAccessDenied(denied, {
        requestUrl: firstGalleryPhotoUrl,
        label: 'live gallery image without credentials',
      });
    });
  });

  test('edition split: Development booking and /book 200; V1 Staging booking-free app 404 after authentication', async ({
    browser,
    request,
  }) => {
    const config = currentConfig();
    const smoke = config.smoke;
    const expectation = bookingExpectation(smoke.environment);
    const access = accessConfigFor(config, smoke.allowedOrigins);

    if (smoke.environment === 'development') {
      await withAccessContext(browser, access, async (context) => {
        const page = await context.newPage();
        const response = await gotoApproved(
          page,
          request,
          access,
          `${smoke.landingUrl}/book`,
          'development booking route'
        );
        expect(
          response.status(),
          'Development landing /book must answer the edition expectation.'
        ).toBe(expectation.expectedStatus);
        expectPagePath(page, '/book', 'development booking route');
        await expectNoAccessChallenge(page, 'development booking route');
        await expect(page.locator("section[data-step='1']")).toBeVisible();
        await expect(page.locator("a[href^='/book']").first()).toBeVisible();
      });
      const bookingApi = await fetchApproved(
        request,
        access,
        `${smoke.apiUrl}/api/v1/appointments`
      );
      await expectJsonError(
        bookingApi,
        'development booking endpoint without session',
        'Authentication required.',
        401
      );
      return;
    }

    await withAccessContext(browser, access, async (context) => {
      const page = await context.newPage();
      const bookResponse = await gotoApproved(
        page,
        request,
        access,
        `${smoke.landingUrl}/book`,
        'staging booking route'
      );
      expect(bookResponse.status(), 'V1 Staging /book must answer the edition expectation.').toBe(
        expectation.expectedStatus
      );
      expectPagePath(page, '/book', 'staging booking route');
      expect(
        headerValue(bookResponse.headers(), 'content-type').toLowerCase().includes('text/html'),
        'V1 Staging /book must be an application HTML response, not an auth proxy.'
      ).toBe(true);
      await expectNoAccessChallenge(page, 'staging booking route');
      await expect(
        page.getByRole('heading', { name: 'This page never developed.', exact: true })
      ).toBeVisible();
      await expect(page.locator("section[data-step='1']")).toHaveCount(0);
      await expect(page.locator("a[href^='/book']")).toHaveCount(0);

      const homeResponse = await gotoApproved(
        page,
        request,
        access,
        `${smoke.landingUrl}/`,
        'staging landing home'
      );
      expect(homeResponse.status(), 'V1 Staging landing home must answer 200.').toBe(200);
      await expectNoAccessChallenge(page, 'staging landing home');
      await expect(page.locator("a[href^='/book']")).toHaveCount(0);
      await expect(page.locator("section[data-step='1']")).toHaveCount(0);

      const packagesResponse = await gotoApproved(
        page,
        request,
        access,
        `${smoke.landingUrl}/packages`,
        'staging packages index'
      );
      expect(packagesResponse.status(), 'V1 Staging packages index must answer 200.').toBe(200);
      await expectNoAccessChallenge(page, 'staging packages index');
      await expect(page.locator("a[href^='/book']")).toHaveCount(0);

      const staffToken = await signInAdmin(page, request, access, config, config.staff);

      const withoutSession = await fetchApproved(
        request,
        access,
        `${smoke.apiUrl}/api/v1/appointments`
      );
      await expectJsonError(
        withoutSession,
        'staging booking list without session',
        'Not found.',
        404
      );

      const withSession = await fetchApproved(
        request,
        access,
        `${smoke.apiUrl}/api/v1/appointments`,
        { method: 'GET', headers: { authorization: `Bearer ${staffToken}` } }
      );
      await expectJsonError(
        withSession,
        'staging booking list after staff authentication',
        'Not found.',
        404
      );

      const bookingRecord = await fetchApproved(
        request,
        access,
        `${smoke.apiUrl}/api/v1/appointments/${SYNTHETIC_UUID}`,
        { method: 'GET', headers: { authorization: `Bearer ${staffToken}` } }
      );
      await expectJsonError(
        bookingRecord,
        'staging booking detail after staff authentication',
        'Not found.',
        404
      );
    });
  });

  test('admin login, unavailable recovery, disabled mail copy, and direct reset guards', async ({
    browser,
    request,
  }) => {
    const config = currentConfig();
    const smoke = config.smoke;
    const access = accessConfigFor(config, smoke.allowedOrigins);

    await withAccessContext(browser, access, async (context) => {
      const page = await context.newPage();
      const sharedCacheViolations = trackAdminResponseCaching(page, smoke.adminUrl);
      const loginResponse = await gotoApproved(
        page,
        request,
        access,
        `${smoke.adminUrl}/login`,
        'admin login'
      );
      expect(loginResponse.status(), 'admin login must answer 200.').toBe(200);
      expectPagePath(page, '/login', 'admin login');
      await expectNoAccessChallenge(page, 'admin login');
      await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible();
      await expect(page.locator('#login-email')).toBeVisible();
      await expect(page.locator('#login-password')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Forgot password?', exact: true })).toHaveCount(
        0
      );
      await expect(page.getByText(UNAVAILABLE_RECOVERY_COPY, { exact: true })).toBeVisible();

      const resetResponse = await gotoApproved(
        page,
        request,
        access,
        `${smoke.adminUrl}/login/reset`,
        'admin reset landing'
      );
      expect(resetResponse.status(), 'admin reset landing must answer 200.').toBe(200);
      expectPagePath(page, '/login/reset', 'admin reset landing');
      await expectNoAccessChallenge(page, 'admin reset landing');
      await expect(
        page.getByRole('heading', { name: 'Password reset', exact: true })
      ).toBeVisible();
      await expect(page.getByText(UNAVAILABLE_RECOVERY_COPY, { exact: true })).toBeVisible();
      await expect(page.locator('#reset-password')).toHaveCount(0);
      await expect(page.locator('#reset-confirm')).toHaveCount(0);
      expect(
        sharedCacheViolations() === 0,
        'Admin SSR auth pages must not be shared-cacheable.'
      ).toBe(true);
    });

    const resetRequest = await fetchApproved(
      request,
      access,
      `${smoke.adminUrl}/api/auth/request-password-reset`,
      {
        method: 'POST',
        data: {
          email: 'disabled-reset@invalid.example',
          redirectTo: `${smoke.adminUrl}/login/reset`,
        },
      }
    );
    await expectJsonError(
      resetRequest,
      'direct password reset request with mail off',
      UNAVAILABLE_RECOVERY_COPY,
      503
    );
    expectPrivateNoStore(resetRequest, 'direct password reset request with mail off');

    const resetLink = await fetchApproved(
      request,
      access,
      `${smoke.adminUrl}/api/auth/reset-password/not-a-real-token`
    );
    await expectJsonError(
      resetLink,
      'direct reset link visit with mail off',
      UNAVAILABLE_RECOVERY_COPY,
      503
    );
    expectPrivateNoStore(resetLink, 'direct reset link visit with mail off');
  });

  test('ordinary staff and owner roles are separated: staff cannot read Audit Log while owner can', async ({
    browser,
    request,
  }) => {
    const config = currentConfig();
    const smoke = config.smoke;
    const access = accessConfigFor(config, smoke.allowedOrigins);

    let staffToken = '';
    await withAccessContext(browser, access, async (context) => {
      const page = await context.newPage();
      const sharedCacheViolations = trackAdminResponseCaching(page, smoke.adminUrl);
      staffToken = await signInAdmin(page, request, access, config, config.staff);
      await expect(page.getByRole('link', { name: 'Audit Log', exact: true })).toHaveCount(0);
      const auditResponse = await gotoApproved(
        page,
        request,
        access,
        `${smoke.adminUrl}/audit-log`,
        'staff audit-log visit'
      );
      expect(auditResponse.status(), 'staff audit-log redirect must render the dashboard.').toBe(
        200
      );
      await expectNoAccessChallenge(page, 'staff audit-log visit');
      await expect(page.getByRole('heading', { name: 'Analytics', exact: true })).toBeVisible();
      expectPagePath(page, '/', 'staff audit-log visit');
      await expect(page.getByRole('heading', { name: 'Audit Log', exact: true })).toHaveCount(0);
      expect(
        sharedCacheViolations() === 0,
        'Admin SSR/server-fn responses must not be shared-cacheable.'
      ).toBe(true);
    });

    await withAccessContext(browser, access, async (context) => {
      const page = await context.newPage();
      const sharedCacheViolations = trackAdminResponseCaching(page, smoke.adminUrl);
      const ownerToken = await signInAdmin(page, request, access, config, config.owner);
      expect(
        ownerToken !== staffToken,
        'owner and staff identities must hold separate signed sessions.'
      ).toBe(true);
      await expect(page.getByRole('link', { name: 'Audit Log', exact: true })).toBeVisible();
      const auditResponse = await gotoApproved(
        page,
        request,
        access,
        `${smoke.adminUrl}/audit-log`,
        'owner audit-log visit'
      );
      expect(auditResponse.status(), 'owner audit-log must answer 200.').toBe(200);
      await expectNoAccessChallenge(page, 'owner audit-log visit');
      await expect(page.getByRole('heading', { name: 'Audit Log', exact: true })).toBeVisible();
      expectPagePath(page, '/audit-log', 'owner audit-log visit');
      expect(
        sharedCacheViolations() === 0,
        'Admin SSR/server-fn responses must not be shared-cacheable.'
      ).toBe(true);
    });
  });

  test('staff session reads Admin content, media, thumbnails, presign origin and private cache headers', async ({
    browser,
    request,
  }) => {
    const config = currentConfig();
    const smoke = config.smoke;
    const access = accessConfigFor(config, smoke.allowedOrigins);

    await withAccessContext(browser, access, async (context) => {
      const page = await context.newPage();
      const sharedCacheViolations = trackAdminResponseCaching(page, smoke.adminUrl);
      const staffToken = await signInAdmin(page, request, access, config, config.staff);

      const packagesResponse = await gotoApproved(
        page,
        request,
        access,
        `${smoke.adminUrl}/packages`,
        'admin packages index'
      );
      expect(packagesResponse.status(), 'admin packages index must answer 200.').toBe(200);
      expectPagePath(page, '/packages', 'admin packages index');
      await expectNoAccessChallenge(page, 'admin packages index');
      await expect(page.getByRole('heading', { name: 'Packages', exact: true })).toBeVisible();
      const editLinks = page.locator("a[aria-label='Edit']");
      expect(
        (await editLinks.count()) > 0,
        'the Admin packages table must render at least one real package row.'
      ).toBe(true);
      const editHref = await editLinks.first().getAttribute('href');
      expect(
        typeof editHref === 'string' && /^\/packages\/[0-9a-f-]+\/edit$/.test(editHref),
        'the first package edit link must be a real package editor route.'
      ).toBe(true);

      const editResponse = await gotoApproved(
        page,
        request,
        access,
        `${smoke.adminUrl}${editHref}`,
        'admin package editor'
      );
      expect(editResponse.status(), 'admin package editor must answer 200.').toBe(200);
      await expectNoAccessChallenge(page, 'admin package editor');
      await expect(page.getByLabel('Name', { exact: true })).toBeVisible();
      await expect(page.getByLabel('Description', { exact: true })).toBeVisible();
      const saveButton = page.getByRole('button', { name: 'Save changes', exact: true });
      await expect(saveButton).toBeVisible();
      await expect(saveButton).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Upload cover', exact: true })).toBeVisible();
      await expect(page.getByText('Cover ready: save to bind it.', { exact: true })).toHaveCount(0);

      const galleryApi = await fetchApproved(
        request,
        access,
        `${smoke.apiUrl}/api/v1/admin/gallery-photos`,
        { method: 'GET', headers: { authorization: `Bearer ${staffToken}` } }
      );
      expect(galleryApi.status(), 'authorized admin gallery read must answer 200.').toBe(200);
      expectPrivateNoStore(galleryApi, 'authorized admin gallery read');
      const galleryBody = await jsonBody(galleryApi, 'authorized admin gallery read');
      const photos = Array.isArray(galleryBody) ? galleryBody : [];
      expect(
        photos.length > 0,
        'the Admin gallery read must contain at least one real photo row.'
      ).toBe(true);
      const firstPhoto = isRecord(photos[0]) ? photos[0] : null;
      const photoId = firstPhoto !== null && typeof firstPhoto.id === 'string' ? firstPhoto.id : '';
      const photoUrl =
        firstPhoto !== null && typeof firstPhoto.photoUrl === 'string' ? firstPhoto.photoUrl : '';
      expect(
        photoId !== '' && sameOriginMediaPath(photoUrl, smoke.adminUrl),
        'an Admin gallery photo URL must be an absolute Admin-origin /media/ URL.'
      ).toBe(true);

      const adminMedia = await fetchApproved(request, access, photoUrl, {
        method: 'GET',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${staffToken}` },
      });
      expect(adminMedia.status(), 'staff Admin media read must answer 200.').toBe(200);
      expect(
        headerValue(adminMedia.headers(), 'content-type').toLowerCase().startsWith('image/'),
        'staff Admin media read must stream an image.'
      ).toBe(true);
      expectPrivateNoStore(adminMedia, 'staff Admin media read');
      expect(
        (await adminMedia.body()).length > 0,
        'staff Admin media read must not be empty.'
      ).toBe(true);

      const directAdminMedia = await fetchApproved(
        request,
        access,
        `${smoke.apiUrl}/api/v1/admin/media/gallery-photo/${photoId}`,
        { method: 'GET', headers: { authorization: `Bearer ${staffToken}` } }
      );
      expect(directAdminMedia.status(), 'direct admin media read must answer 200.').toBe(200);
      expect(
        headerValue(directAdminMedia.headers(), 'content-type').toLowerCase().startsWith('image/'),
        'direct admin media read must stream an image.'
      ).toBe(true);
      expectPrivateNoStore(directAdminMedia, 'direct admin media read');

      const thumbnail = await fetchApproved(
        request,
        access,
        `${smoke.adminUrl}/api/admin/gallery-photos/${photoId}/thumb?v=1`,
        {
          method: 'GET',
          headers: { cookie: `${SESSION_COOKIE_NAME}=${staffToken}` },
        }
      );
      expect(thumbnail.status(), 'staff gallery thumbnail must answer 200.').toBe(200);
      expect(
        headerValue(thumbnail.headers(), 'content-type').toLowerCase().startsWith('image/'),
        'staff gallery thumbnail must stream an image.'
      ).toBe(true);
      const thumbCache = headerValue(thumbnail.headers(), 'cache-control').toLowerCase();
      expect(
        thumbCache.includes('private') && !thumbCache.includes('public'),
        'staff gallery thumbnail must be private, never shared-cacheable.'
      ).toBe(true);
      expect(
        (await thumbnail.body()).length > 0,
        'staff gallery thumbnail must not be empty.'
      ).toBe(true);

      const invalidAdminMedia = [
        {
          label: 'admin media object-key query',
          url: `${smoke.adminUrl}/media/site-logo?key=foreign`,
          status: 400,
          error: 'Invalid request payload.',
        },
        {
          label: 'admin media invalid package id',
          url: `${smoke.adminUrl}/media/package-cover/not-a-uuid`,
          status: 400,
          error: 'Invalid request payload.',
        },
        {
          label: 'admin media missing package cover',
          url: `${smoke.adminUrl}/media/package-cover/${SYNTHETIC_UUID}`,
          status: 404,
          error: 'Media not found.',
        },
      ];
      for (const probe of invalidAdminMedia) {
        const response = await fetchApproved(request, access, probe.url, {
          method: 'GET',
          headers: { cookie: `${SESSION_COOKIE_NAME}=${staffToken}` },
        });
        await expectJsonError(response, probe.label, probe.error, probe.status);
        expectPrivateNoStore(response, probe.label);
      }

      // Presign only: mints a server-assigned staging key/URL; no PUT is
      // attempted here and signed PUT success is never treated as attach.
      const presign = await fetchApproved(
        request,
        access,
        `${smoke.apiUrl}/api/v1/admin/media/presign`,
        {
          method: 'POST',
          headers: { authorization: `Bearer ${staffToken}` },
          data: { purpose: 'package-cover', contentType: 'image/jpeg' },
        }
      );
      expect(presign.status(), 'staff presign must answer 200.').toBe(200);
      expectPrivateNoStore(presign, 'staff presign');
      const presignBody = await jsonBody(presign, 'staff presign');
      const stagingKey =
        isRecord(presignBody) && typeof presignBody.key === 'string' ? presignBody.key : '';
      const uploadUrl =
        isRecord(presignBody) && typeof presignBody.uploadUrl === 'string'
          ? presignBody.uploadUrl
          : '';
      expect(
        /^tmp\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/.test(stagingKey),
        'presign must assign a server-generated tmp JPEG staging key.'
      ).toBe(true);
      let parsedUpload: URL | null = null;
      try {
        parsedUpload = new URL(uploadUrl);
      } catch {
        parsedUpload = null;
      }
      expect(
        parsedUpload !== null &&
          parsedUpload.protocol === 'https:' &&
          parsedUpload.origin ===
            `https://${config.inventory.accountId}.r2.cloudflarestorage.com` &&
          parsedUpload.pathname.startsWith(`/${config.inventory.bucket}/tmp/`) &&
          parsedUpload.searchParams.get('X-Amz-Expires') === '900',
        'presign must target the inventory account and bucket with a 900-second signed URL.'
      ).toBe(true);
      expect(
        accessHeadersForRequest({ url: uploadUrl, method: 'PUT', headers: {} }, smoke) === null,
        'the presigned R2 PUT URL must never qualify for Access service-token headers.'
      ).toBe(true);

      expect(
        sharedCacheViolations() === 0,
        'Admin SSR/server-fn responses must not be shared-cacheable.'
      ).toBe(true);
    });
  });

  test('no analytics traffic and no incidental error beacons on private reads; metrics stay off', async ({
    browser,
    request,
  }) => {
    const config = currentConfig();
    const smoke = config.smoke;
    const access = accessConfigFor(config, smoke.allowedOrigins);

    await withAccessContext(browser, access, async (context) => {
      const page = await context.newPage();
      const observed = observeRequests(page, smoke.allowedOrigins);

      const home = await gotoApproved(
        page,
        request,
        access,
        `${smoke.landingUrl}/`,
        'landing analytics check'
      );
      expect(home.status(), 'Landing home must answer 200 for the analytics check.').toBe(200);
      await expectNoAccessChallenge(page, 'landing analytics check');
      await expect(page.locator('h1').first()).toBeVisible();

      const login = await gotoApproved(
        page,
        request,
        access,
        `${smoke.adminUrl}/login`,
        'admin login analytics check'
      );
      expect(login.status(), 'Admin login must answer 200 for the analytics check.').toBe(200);
      await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible();

      await signInAdmin(page, request, access, config, config.staff);
      await expect(page.getByText('Analytics source not configured.').first()).toBeVisible();

      expect(
        observed.analyticsOrErrorRequests === 0,
        'private reads must make zero PostHog analytics or Sentry error-beacon requests.'
      ).toBe(true);
      expect(
        observed.foreignRequests === 0,
        'private reads must not request foreign origins.'
      ).toBe(true);
    });
  });
});

test.describe('private environment manual operator scenarios (never automated)', () => {
  test.skip(
    true,
    'Manual operator steps with separate grants/evidence; automated smoke never performs them and skipped is not a pass. See docs/non-production-runbook.md and e2e/README.md.'
  );

  test('AC5: release SHA/digest identity, skipped destinations, no-write release negatives and unchanged Production evidence', async () => {
    /* Operator-recorded evidence under separate grants; no browser automation. */
  });

  test('AC6: controlled Service Package edit, second approved release, clean-browser persistence, Development/Production unchanged', async () => {
    /* Named operator with separately approved Staging fixture and release authority. */
  });

  test('AC7: pre-handoff recovery and post-Save isolated rollback rehearsals; single-writer reconciliation', async () => {
    /* Operator rehearses on isolated restored copies; never resets the working Staging catalog. */
  });

  test('foreign upload handle attachment/publication denial and signed PUT success is not permission to attach', async () => {
    /* Requires a controlled approved Save/upload test record; automated smoke performs no PUT or Save. */
  });

  test('real cross-environment session rejection with an actual other-environment session', async () => {
    /* Automated smoke covers forged/foreign cookie rejection only; a real foreign session is restricted evidence. */
  });

  test('human reviewer Access OTP exact-email policy separation and owner Access-list review', async () => {
    /* Automated smoke covers a Landing-only reviewer-service token; human OTP policy review is owner-side. */
  });

  test('Development booking disabled-mail confirmation copy and zero email deliveries', async () => {
    /* Requires an approved booking write or relies on Task 2 local suite plus delivery-absence evidence. */
  });

  test('Sentry per-environment error reporting identity and controlled event/read evidence', async () => {
    /* Automated smoke asserts zero analytics traffic and no incidental beacons; Sentry separation is operator/owner read evidence. */
  });

  test('upload PUT origin/CORS and direct public-media/r2.dev denials with approved test objects', async () => {
    /* Automated smoke checks presign origin only; actual PUT/CORS/old-media-object evidence needs a separate grant. */
  });
});
