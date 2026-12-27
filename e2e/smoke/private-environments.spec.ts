import {
  type APIRequestContext,
  type APIResponse,
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  type Response as PageResponse,
  type Request as PlaywrightRequest,
  type TestInfo,
  test,
} from '@playwright/test';

// Task 7 (#445): private-environment proof for Development and V1 Staging.
// Opt-in only: without E2E_PRIVATE_SCENARIOS=1 every scenario in this file is
// explicitly skipped (a skip is never a pass). With the opt-in, preflight
// fails closed unless the explicit HTTPS targets match the pinned inventory
// and every required identity/denial input is present. No Production or
// default target exists anywhere here.
//
// Read-only posture: all automated requests are GET reads and browser page
// loads plus same-origin Admin reads; no sign-in POST, password-reset
// request, presign/upload, content Save, booking POST, release, replay,
// session creation/revocation or cleanup is performed here. Per-role session
// state is supplied as an already-approved cookie value through protected
// inputs and injected ONLY for the exact Admin origin (host-only cookie), so
// no persistent session rows are created and the cookie never reaches other
// origins. Side-effect-prone auth/upload/booking checks are explicitly
// manual operator scenarios with separate grants at the bottom.
//
// Sentry: private frontend builds intentionally initialize the browser SDK
// with VITE_SENTRY_DSN/RELEASE/ENVIRONMENT. The SDK default browserSession
// integration sends a session envelope on idle and route changes. The
// request observer allows ONLY a POST to the independently pinned inventory
// Sentry origin/project/key whose envelope contains a single session item
// with zero errors, the pinned environment and a full release SHA. It never
// blanket-trusts foreign hosts, other Sentry projects, error events or
// unexpected paths; PostHog and credential leaks remain hard failures. Real
// Sentry project/event correlation stays manual operator evidence.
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
const ACCESS_CHALLENGE_PATTERN = /cloudflareaccess\.com|\/cdn-cgi\/access\/|cloudflare access/i;

type DenyTargetKind = 'preview-alias' | 'old-media';
type DenyTarget = { kind: DenyTargetKind; url: string };
type SentryTarget = { origin: string; projectId: string; publicKey: string };
type PrivateConfig = {
  smoke: SmokeConfig & { accessClientId: string; accessClientSecret: string };
  inventory: { accountId: string; bucket: string; projectRef: string; sentry: SentryTarget };
  reviewerAccess: { clientId: string; clientSecret: string };
  staffSession: string;
  ownerSession: string;
  denyTargets: DenyTarget[];
};
type AccessConfig = {
  allowedOrigins: string[];
  accessClientId?: string;
  accessClientSecret?: string;
};
type PrivateRole = 'staff' | 'owner';
type SameOriginGetSummary = {
  status: number;
  contentType: string;
  cacheControl: string;
  cfCacheStatus: string;
  byteLength: number;
  jsonError: string | null;
};
type CacheObservation = {
  sharedCacheViolations: number;
  unprovenCacheResponses: number;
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
  const sentryDsn = typeof inventoryValue.sentryDsn === 'string' ? inventoryValue.sentryDsn : '';
  const sentryProjectId =
    typeof inventoryValue.sentryProjectId === 'string' ? inventoryValue.sentryProjectId : '';
  let sentryUrl: URL | null = null;
  try {
    sentryUrl = new URL(sentryDsn);
  } catch {
    sentryUrl = null;
  }
  if (
    !/^[0-9a-f]{32}$/.test(accountId) ||
    bucket === '' ||
    !/^[a-z0-9]{20}$/.test(projectRef) ||
    sentryUrl === null ||
    sentryProjectId === '' ||
    sentryUrl.username === ''
  ) {
    throw new Error(
      'E2E_INVENTORY_JSON is missing the pinned account, bucket, project or Sentry identity.'
    );
  }
  if (!/^o[0-9]+\.ingest(?:\.[a-z]{2})?\.sentry\.io$/.test(sentryUrl.hostname)) {
    throw new Error('E2E_INVENTORY_JSON Sentry DSN is not on the pinned Sentry ingest host.');
  }
  if (smoke.allowedOrigins.includes(sentryUrl.origin)) {
    throw new Error('the pinned Sentry origin must be distinct from the approved app origins.');
  }
  const sentry: SentryTarget = {
    origin: sentryUrl.origin,
    projectId: sentryProjectId,
    publicKey: sentryUrl.username,
  };
  const sentryHeaders = accessHeadersForRequest(
    { url: `${sentry.origin}/api/${sentry.projectId}/envelope/`, method: 'POST', headers: {} },
    smoke
  ) as Record<string, string> | null;
  if (sentryHeaders !== null) {
    throw new Error('the pinned Sentry ingest origin must never qualify for Access headers.');
  }

  const staffSession = requireEnvValue('E2E_SMOKE_STAFF_SESSION_COOKIE');
  const ownerSession = requireEnvValue('E2E_SMOKE_OWNER_SESSION_COOKIE');
  for (const [name, value] of [
    ['E2E_SMOKE_STAFF_SESSION_COOKIE', staffSession],
    ['E2E_SMOKE_OWNER_SESSION_COOKIE', ownerSession],
  ] as const) {
    if (/[\s;]/.test(value)) {
      throw new Error(
        `${name} must contain only the approved session cookie value, without whitespace or separators.`
      );
    }
  }
  if (staffSession === ownerSession) {
    throw new Error('staff and owner session state must be distinct identities.');
  }

  return {
    smoke,
    inventory: { accountId, bucket, projectRef, sentry },
    reviewerAccess: { clientId: reviewerClientId, clientSecret: reviewerClientSecret },
    staffSession,
    ownerSession,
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
      !contentType.includes('application/json') && !body.trim().startsWith('{'),
      `${options.label}: a JSON application denial is not an acceptable edge denial.`
    ).toBe(true);
    expect(
      !hasAppBodyMarker(body),
      `${options.label}: an application body was exposed on a denial response.`
    ).toBe(true);
    if (allowNotFound) {
      return;
    }
    expect(
      contentType.includes('text/html') && ACCESS_CHALLENGE_PATTERN.test(body),
      `${options.label}: 401/403 must be a positively identified Cloudflare Access denial.`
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
      ACCESS_CHALLENGE_PATTERN.test(body),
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
      !contentType.includes('application/json') &&
        !body.trim().startsWith('{') &&
        !hasAppBodyMarker(body),
      `${options.label}: an alternate/retired origin absence must not return an application JSON/body envelope.`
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

function annotateUnprovenAdminCache(
  testInfo: TestInfo,
  label: string,
  unprovenCount: number
): void {
  if (unprovenCount <= 0) return;
  testInfo.annotations.push({
    type: 'admin-cache-unproven',
    description: `${label}: ${unprovenCount} Admin HTML/server-function response(s) had missing or ambiguous Cache-Control. Operator read-only deployed header and cf-cache-status proof is required; green smoke is not acceptance.`,
  });
}

function cacheDirectiveState(cacheControl: string): 'shared' | 'explicit-private' | 'unproven' {
  const trimmed = cacheControl.trim();
  if (trimmed === '') return 'unproven';
  if (isSharedCacheable(trimmed)) return 'shared';
  const directives = trimmed
    .split(',')
    .map((directive) => directive.trim().toLowerCase())
    .filter((directive) => directive !== '');
  if (directives.includes('private') || directives.includes('no-store')) {
    return 'explicit-private';
  }
  return 'unproven';
}

function trackAdminResponseCaching(
  page: Page,
  adminOrigin: string
): {
  sharedViolations: () => number;
  unprovenResponses: () => number;
} {
  const observation: CacheObservation = {
    sharedCacheViolations: 0,
    unprovenCacheResponses: 0,
  };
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
      const cacheStatus = headerValue(response.headers(), 'cf-cache-status').toLowerCase();
      if (
        cacheStatus === 'hit' ||
        cacheStatus === 'stale' ||
        cacheStatus === 'updating' ||
        cacheStatus === 'revalidated'
      ) {
        observation.sharedCacheViolations += 1;
      }
      const state = cacheDirectiveState(headerValue(response.headers(), 'cache-control'));
      if (state === 'shared') observation.sharedCacheViolations += 1;
      if (state === 'unproven') observation.unprovenCacheResponses += 1;
    } catch {
      // Unparseable URLs are not application document/server-fn responses.
    }
  });
  return {
    sharedViolations: () => observation.sharedCacheViolations,
    unprovenResponses: () => observation.unprovenCacheResponses,
  };
}

function isPostHogHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'posthog.com' || host.endsWith('.posthog.com');
}

function isSentryHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'sentry.io' || host.endsWith('.sentry.io');
}

function requestCarriesSensitiveHeaders(headers: Record<string, string>): boolean {
  return Object.keys(headers).some((key) => {
    const lower = key.toLowerCase();
    return (
      lower === 'cf-access-client-id' ||
      lower === 'cf-access-client-secret' ||
      lower === 'authorization' ||
      lower === 'cookie'
    );
  });
}

function isExpectedSentrySessionRequest(
  request: PlaywrightRequest,
  url: URL,
  sentry: SentryTarget,
  environment: SmokeConfig['environment']
): boolean {
  if (request.method() !== 'POST') return false;
  if (url.origin !== sentry.origin) return false;
  if (
    url.pathname !== `/api/${sentry.projectId}/envelope/` &&
    url.pathname !== `/api/${sentry.projectId}/envelope`
  ) {
    return false;
  }
  if (url.searchParams.get('sentry_version') !== '7') return false;
  if (url.searchParams.get('sentry_key') !== sentry.publicKey) return false;
  const body = request.postData();
  if (typeof body !== 'string' || body === '') return false;
  const lines = body.split('\n');
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  if (lines.length !== 3) return false;
  let header: unknown;
  let itemHeader: unknown;
  let payload: unknown;
  try {
    header = JSON.parse(lines[0] ?? '');
    itemHeader = JSON.parse(lines[1] ?? '');
    payload = JSON.parse(lines[2] ?? '');
  } catch {
    return false;
  }
  if (!isRecord(header) || typeof header.sent_at !== 'string') return false;
  if (!isRecord(itemHeader) || itemHeader.type !== 'session') return false;
  if (!isRecord(payload)) return false;
  if (typeof payload.sid !== 'string' || payload.sid === '') return false;
  if (typeof payload.status !== 'string' || payload.errors !== 0) return false;
  const attrs = isRecord(payload.attrs) ? payload.attrs : null;
  if (!attrs) return false;
  if (attrs.environment !== environment) return false;
  if (typeof attrs.release !== 'string' || !/^[0-9a-f]{40}$/.test(attrs.release)) return false;
  return true;
}

type RequestObservation = {
  foreignRequests: number;
  posthogRequests: number;
  unexpectedSentryOrErrorRequests: number;
  expectedSentrySessionRequests: number;
  accessCredentialLeaks: number;
  protectedRequests: number;
};

function observeRequests(
  page: Page,
  allowedOrigins: readonly string[],
  sentry: SentryTarget,
  environment: SmokeConfig['environment']
): RequestObservation {
  const state: RequestObservation = {
    foreignRequests: 0,
    posthogRequests: 0,
    unexpectedSentryOrErrorRequests: 0,
    expectedSentrySessionRequests: 0,
    accessCredentialLeaks: 0,
    protectedRequests: 0,
  };
  page.on('request', (request) => {
    try {
      const url = new URL(request.url());
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
      const approved = allowedOrigins.includes(url.origin);
      if (!approved && requestCarriesSensitiveHeaders(request.headers())) {
        state.accessCredentialLeaks += 1;
      }
      if (isPostHogHostname(url.hostname)) {
        state.posthogRequests += 1;
        return;
      }
      if (isSentryHostname(url.hostname)) {
        if (isExpectedSentrySessionRequest(request, url, sentry, environment)) {
          state.expectedSentrySessionRequests += 1;
        } else {
          state.unexpectedSentryOrErrorRequests += 1;
          if (!approved) state.foreignRequests += 1;
        }
        return;
      }
      if (!approved) state.foreignRequests += 1;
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

function expectNoUnexpectedTraffic(observed: RequestObservation, label: string): void {
  expect(observed.posthogRequests === 0, `${label}: PostHog analytics traffic must be zero.`).toBe(
    true
  );
  expect(
    observed.unexpectedSentryOrErrorRequests === 0,
    `${label}: unexpected Sentry/error traffic, error events or wrong project/environment must be zero.`
  ).toBe(true);
  expect(
    observed.accessCredentialLeaks === 0,
    `${label}: no Access or app-session credentials may leak to unapproved origins.`
  ).toBe(true);
  expect(
    observed.foreignRequests === 0,
    `${label}: no unexpected foreign requests are allowed.`
  ).toBe(true);
}

function sessionCookieFor(config: PrivateConfig, role: PrivateRole): string {
  return role === 'staff' ? config.staffSession : config.ownerSession;
}

async function withRoleSessionContext<T>(
  browser: Browser,
  config: PrivateConfig,
  accessConfig: AccessConfig,
  role: PrivateRole,
  run: (context: BrowserContext) => Promise<T>
): Promise<T> {
  const sessionValue = sessionCookieFor(config, role);
  return withAccessContext(browser, accessConfig, async (context) => {
    await context.addCookies([
      {
        name: SESSION_COOKIE_NAME,
        value: sessionValue,
        url: `${config.smoke.adminUrl}/`,
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
      },
    ]);
    const adminCookies = await context.cookies(`${config.smoke.adminUrl}/`);
    const landingCookies = await context.cookies(`${config.smoke.landingUrl}/`);
    const apiCookies = await context.cookies(`${config.smoke.apiUrl}/`);
    expect(
      adminCookies.some(
        (cookie) => cookie.name === SESSION_COOKIE_NAME && cookie.value === sessionValue
      ),
      `${role} session cookie must be scoped to the exact Admin origin.`
    ).toBe(true);
    expect(
      landingCookies.some((cookie) => cookie.name === SESSION_COOKIE_NAME),
      `${role} session cookie must not be scoped to the Landing origin.`
    ).toBe(false);
    expect(
      apiCookies.some((cookie) => cookie.name === SESSION_COOKIE_NAME),
      `${role} session cookie must not be scoped to the API origin.`
    ).toBe(false);
    return run(context);
  });
}

async function sameOriginGet(
  page: Page,
  adminOrigin: string,
  path: string
): Promise<SameOriginGetSummary> {
  let currentOrigin = '';
  try {
    currentOrigin = new URL(page.url()).origin;
  } catch {
    currentOrigin = '';
  }
  expect(
    currentOrigin === adminOrigin,
    'same-origin Admin read must run from the exact Admin origin.'
  ).toBe(true);
  expect(
    path.startsWith('/') && !path.startsWith('//'),
    'same-origin Admin read path must be a root-relative path.'
  ).toBe(true);
  return page.evaluate(async (targetPath) => {
    let response: Response;
    try {
      response = await fetch(targetPath, {
        credentials: 'same-origin',
        redirect: 'error',
      });
    } catch {
      return {
        status: 0,
        contentType: '',
        cacheControl: '',
        cfCacheStatus: '',
        byteLength: 0,
        jsonError: null,
      };
    }
    const contentType = response.headers.get('content-type') ?? '';
    const cacheControl = response.headers.get('cache-control') ?? '';
    const cfCacheStatus = response.headers.get('cf-cache-status') ?? '';
    const buffer = await response.arrayBuffer();
    let jsonError: string | null = null;
    if (contentType.toLowerCase().includes('application/json')) {
      try {
        const parsed: unknown = JSON.parse(new TextDecoder().decode(buffer));
        if (
          parsed !== null &&
          typeof parsed === 'object' &&
          'error' in parsed &&
          typeof (parsed as { error?: unknown }).error === 'string'
        ) {
          jsonError = (parsed as { error: string }).error;
        }
      } catch {
        jsonError = null;
      }
    }
    return {
      status: response.status,
      contentType,
      cacheControl,
      cfCacheStatus,
      byteLength: buffer.byteLength,
      jsonError,
    };
  }, path);
}

async function readApprovedJson(
  request: APIRequestContext,
  accessConfig: AccessConfig,
  url: string,
  label: string
): Promise<unknown> {
  const response = await fetchApproved(request, accessConfig, url);
  expect(response.status(), `${label}: approved read must answer 200.`).toBe(200);
  return jsonBody(response, label);
}

function expectSummaryPrivateNoStore(summary: SameOriginGetSummary, label: string): void {
  const cacheControl = summary.cacheControl.toLowerCase();
  expect(
    cacheControl.includes('private') && cacheControl.includes('no-store'),
    `${label}: response must carry private, no-store caching.`
  ).toBe(true);
  const cacheStatus = summary.cfCacheStatus.toLowerCase();
  expect(
    cacheStatus !== 'hit' &&
      cacheStatus !== 'stale' &&
      cacheStatus !== 'updating' &&
      cacheStatus !== 'revalidated',
    `${label}: response must not be served from a shared cache.`
  ).toBe(true);
}

function expectAdminMediaSummary(
  summary: SameOriginGetSummary,
  label: string,
  allowNotFound = false
): void {
  if (allowNotFound && (summary.status === 404 || summary.status === 410)) {
    expect(
      summary.contentType.toLowerCase().includes('application/json') &&
        summary.jsonError === 'Media not found.' &&
        summary.byteLength > 0,
      `${label}: missing eligible media must answer the JSON not-found envelope.`
    ).toBe(true);
    expectSummaryPrivateNoStore(summary, label);
    return;
  }
  expect(summary.status === 200, `${label}: expected a 200 image response.`).toBe(true);
  expect(
    summary.contentType.toLowerCase().startsWith('image/'),
    `${label}: response must stream an image.`
  ).toBe(true);
  expect(summary.byteLength > 0, `${label}: image response must not be empty.`).toBe(true);
  expectSummaryPrivateNoStore(summary, label);
}

async function openExactStudioServiceEditor(page: Page, serviceName: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate((name) => {
          const rows = Array.from(document.querySelectorAll('tbody tr'));
          const matches = rows.filter((row) =>
            Array.from(row.querySelectorAll('td p')).some(
              (paragraph) => (paragraph.textContent ?? '').trim() === name
            )
          );
          if (matches.length === 0) return 'missing';
          if (matches.length > 1) return 'duplicate';
          return matches[0]?.querySelector('button[aria-label="Edit"]') instanceof HTMLElement
            ? 'ready'
            : 'no-edit';
        }, serviceName),
      {
        timeout: 30_000,
        message:
          'the exact public studio-service row was not uniquely rendered with its Edit control.',
      }
    )
    .toBe('ready');
  const clicked = await page.evaluate((name) => {
    const rows = Array.from(document.querySelectorAll('tbody tr'));
    const matches = rows.filter((row) =>
      Array.from(row.querySelectorAll('td p')).some(
        (paragraph) => (paragraph.textContent ?? '').trim() === name
      )
    );
    if (matches.length !== 1) return false;
    const button = matches[0]?.querySelector('button[aria-label="Edit"]');
    if (!(button instanceof HTMLElement)) return false;
    button.click();
    return true;
  }, serviceName);
  expect(clicked, 'the exact studio-service row Edit control must open the editor.').toBe(true);
}

async function collectRenderedImageUrls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const urls = new Set<string>();
    for (const img of Array.from(document.images)) {
      const src = img.currentSrc || img.src;
      if (src.startsWith('http://') || src.startsWith('https://')) urls.add(src);
      for (const part of img.srcset.split(',')) {
        const candidate = part.trim().split(/\s+/)[0] ?? '';
        if (candidate.startsWith('http://') || candidate.startsWith('https://')) {
          urls.add(candidate);
        }
      }
    }
    return [...urls];
  });
}

function expectAdminImageOrigins(
  urls: readonly string[],
  adminOrigin: string,
  label: string
): void {
  for (const raw of urls) {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      throw new Error(`${label}: an Admin-rendered image URL was malformed.`);
    }
    expect(
      parsed.origin === adminOrigin && parsed.username === '' && parsed.password === '',
      `${label}: every Admin-rendered image must use the exact Admin origin.`
    ).toBe(true);
  }
}

function sameOriginMediaPath(url: string, origin: string): boolean {
  return sameOriginMediaSelector(url, origin, '/media/');
}

function sameOriginMediaSelector(url: string, origin: string, prefix: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.origin === origin &&
      parsed.username === '' &&
      parsed.password === '' &&
      parsed.pathname.startsWith(prefix)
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
    expect(
      accessHeadersForRequest(
        {
          url: `${config.inventory.sentry.origin}/api/${config.inventory.sentry.projectId}/envelope/`,
          method: 'POST',
          headers: {},
        },
        smoke
      ) === null,
      'the pinned Sentry ingest origin must never receive Access service token headers.'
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

  test('the navigation guard rejects a synthetic approved-host redirect to a foreign origin without following it', async () => {
    const config = currentConfig();
    const smoke = config.smoke;
    const access = accessConfigFor(config, smoke.allowedOrigins);
    const allowedUrl = `${smoke.landingUrl}/redirect-probe`;
    let fetchCalls = 0;
    let gotoCalls = 0;
    const capturedUrls: string[] = [];
    let capturedInit: Record<string, unknown> | undefined;
    const fakeRequest = {
      fetch: async (url: string, init?: Record<string, unknown>) => {
        fetchCalls += 1;
        capturedUrls.push(url);
        capturedInit = init;
        return {
          status: () => 302,
          headers: () => ({ location: `${FOREIGN_ORIGIN}/foreign-target` }),
        } as unknown as APIResponse;
      },
    };
    const fakePage = {
      goto: async () => {
        gotoCalls += 1;
        return null;
      },
    } as unknown as Page;

    let guardRejected = false;
    try {
      await guardNoForeignRedirect(
        fakeRequest as unknown as APIRequestContext,
        access,
        allowedUrl,
        'synthetic untrusted redirect guard'
      );
    } catch (error) {
      guardRejected = error instanceof Error && error.message.includes('untrusted redirect');
    }
    expect(guardRejected, 'the navigation guard must reject a foreign redirect target.').toBe(true);
    expect(fetchCalls === 1, 'the guard must issue exactly one no-follow probe.').toBe(true);
    expect(
      capturedUrls.length === 1 && capturedUrls.every((url) => url === allowedUrl),
      'the guard must only probe the exact approved URL and never a foreign target.'
    ).toBe(true);
    expect(capturedInit?.maxRedirects === 0, 'the guard probe must use maxRedirects: 0.').toBe(
      true
    );
    expect(
      hasCfAccessHeaders(new Headers(capturedInit?.headers as HeadersInit | undefined)),
      'the guard probe may carry Access headers only to the approved origin.'
    ).toBe(true);

    let gotoRejected = false;
    try {
      await gotoApproved(
        fakePage,
        fakeRequest as unknown as APIRequestContext,
        access,
        allowedUrl,
        'synthetic untrusted redirect navigation'
      );
    } catch (error) {
      gotoRejected = error instanceof Error && error.message.includes('untrusted redirect');
    }
    expect(gotoRejected, 'gotoApproved must reject before navigating on a foreign redirect.').toBe(
      true
    );
    expect(gotoCalls === 0, 'gotoApproved must not call page.goto after a rejected redirect.').toBe(
      true
    );
    expect(fetchCalls === 2, 'navigation preflight must stop without any foreign request.').toBe(
      true
    );
    expect(
      capturedUrls.length === 2 && capturedUrls.every((url) => url === allowedUrl),
      'navigation preflight must never issue a request to the foreign redirect target.'
    ).toBe(true);
  });

  test('Sentry session observer accepts only the pinned origin/project/environment session envelope', async () => {
    const config = currentConfig();
    const smoke = config.smoke;
    const sentry = config.inventory.sentry;
    const expectedUrl = new URL(
      `${sentry.origin}/api/${sentry.projectId}/envelope/?sentry_version=7&sentry_key=${sentry.publicKey}`
    );
    const makeBody = (
      itemType: string,
      payload: Record<string, unknown>,
      sentAt = '2026-01-01T00:00:00.000Z'
    ) =>
      `${JSON.stringify({ sent_at: sentAt, sdk: { name: 'synthetic', version: '1.0.0' } })}\n${JSON.stringify({ type: itemType })}\n${JSON.stringify(payload)}`;
    const validPayload = {
      sid: 'a'.repeat(32),
      init: true,
      status: 'ok',
      errors: 0,
      attrs: { environment: smoke.environment, release: 'a'.repeat(40) },
    };
    const fakeRequest = (method: string, body: string | null) =>
      ({
        method: () => method,
        postData: () => body,
      }) as unknown as PlaywrightRequest;

    expect(
      isExpectedSentrySessionRequest(
        fakeRequest('POST', makeBody('session', validPayload)),
        expectedUrl,
        sentry,
        smoke.environment
      ),
      'a minimal pinned session envelope must be allowed.'
    ).toBe(true);

    const wrongProjectUrl = new URL(
      `${sentry.origin}/api/${sentry.projectId}1/envelope/?sentry_version=7&sentry_key=${sentry.publicKey}`
    );
    expect(
      isExpectedSentrySessionRequest(
        fakeRequest('POST', makeBody('session', validPayload)),
        wrongProjectUrl,
        sentry,
        smoke.environment
      ),
      'a different Sentry project must be rejected.'
    ).toBe(false);

    const wrongKeyUrl = new URL(
      `${sentry.origin}/api/${sentry.projectId}/envelope/?sentry_version=7&sentry_key=other-public-key`
    );
    expect(
      isExpectedSentrySessionRequest(
        fakeRequest('POST', makeBody('session', validPayload)),
        wrongKeyUrl,
        sentry,
        smoke.environment
      ),
      'a different Sentry public key must be rejected.'
    ).toBe(false);

    expect(
      isExpectedSentrySessionRequest(
        fakeRequest(
          'POST',
          makeBody('session', {
            ...validPayload,
            attrs: { environment: 'v1-production', release: 'a'.repeat(40) },
          })
        ),
        expectedUrl,
        sentry,
        smoke.environment
      ),
      'a session tagged with another environment must be rejected.'
    ).toBe(false);

    const errorItemPayload = {
      event_id: 'a'.repeat(32),
      message: 'synthetic error event',
      environment: smoke.environment,
      release: 'a'.repeat(40),
    };
    expect(
      isExpectedSentrySessionRequest(
        fakeRequest('POST', makeBody('event', errorItemPayload)),
        expectedUrl,
        sentry,
        smoke.environment
      ),
      'an error event on normal load must be rejected even on the pinned endpoint.'
    ).toBe(false);

    expect(
      isExpectedSentrySessionRequest(
        fakeRequest(
          'POST',
          makeBody('session', {
            ...validPayload,
            errors: 1,
          })
        ),
        expectedUrl,
        sentry,
        smoke.environment
      ),
      'a session recording errors must be rejected.'
    ).toBe(false);

    expect(
      isExpectedSentrySessionRequest(
        fakeRequest(
          'POST',
          makeBody('session', {
            ...validPayload,
            attrs: { environment: smoke.environment, release: 'not-a-release-sha' },
          })
        ),
        expectedUrl,
        sentry,
        smoke.environment
      ),
      'a session with a malformed release identity must be rejected.'
    ).toBe(false);

    expect(
      isExpectedSentrySessionRequest(
        fakeRequest('POST', makeBody('session', validPayload)),
        expectedUrl,
        sentry,
        'v1-staging' === smoke.environment ? 'development' : 'v1-staging'
      ),
      'the pinned environment mismatch must reject the session envelope.'
    ).toBe(false);
  });

  test('credential-free checks distinguish Access-shaped denials from application JSON and untrusted redirects', async () => {
    const config = currentConfig();
    const smoke = config.smoke;
    const probeUrl = `${smoke.landingUrl}/denial-classifier-probe`;
    const makeResponse = (
      status: number,
      headers: Record<string, string>,
      body: string
    ): APIResponse =>
      ({
        status: () => status,
        headers: () => headers,
        text: async () => body,
      }) as unknown as APIResponse;

    let appJsonRejected = false;
    try {
      await assertAccessDenied(
        makeResponse(
          401,
          { 'content-type': 'application/json' },
          '{"error":"Authentication required."}'
        ),
        { requestUrl: probeUrl, label: 'application JSON 401' }
      );
    } catch {
      appJsonRejected = true;
    }
    expect(
      appJsonRejected,
      'an application JSON 401 must not be accepted as an Access denial.'
    ).toBe(true);

    let foreignRedirectRejected = false;
    try {
      await assertAccessDenied(makeResponse(302, { location: `${FOREIGN_ORIGIN}/login` }, ''), {
        requestUrl: probeUrl,
        label: 'foreign redirect',
      });
    } catch {
      foreignRedirectRejected = true;
    }
    expect(
      foreignRedirectRejected,
      'a redirect to a foreign origin must not be accepted as an Access login redirect.'
    ).toBe(true);

    let accessHtmlAccepted = false;
    try {
      await assertAccessDenied(
        makeResponse(403, { 'content-type': 'text/html' }, '<html>Cloudflare Access</html>'),
        { requestUrl: probeUrl, label: 'Access-shaped 403' }
      );
      accessHtmlAccepted = true;
    } catch {
      accessHtmlAccepted = false;
    }
    expect(accessHtmlAccepted, 'a positively identified Access-shaped 403 must be accepted.').toBe(
      true
    );

    let retiredAbsenceAccepted = false;
    try {
      await assertAccessDenied(
        makeResponse(404, { 'content-type': 'application/xml' }, '<Error>NoSuchKey</Error>'),
        { requestUrl: FOREIGN_ORIGIN, label: 'retired origin absence', allowNotFound: true }
      );
      retiredAbsenceAccepted = true;
    } catch {
      retiredAbsenceAccepted = false;
    }
    expect(
      retiredAbsenceAccepted,
      'an alternate/retired origin explicit non-application 404 absence must be accepted.'
    ).toBe(true);
  });

  test('Admin cache classification treats missing headers as unproven and shared directives as violations', async () => {
    expect(cacheDirectiveState(''), 'missing Cache-Control must be unproven, never a pass.').toBe(
      'unproven'
    );
    expect(cacheDirectiveState('private, no-store')).toBe('explicit-private');
    expect(cacheDirectiveState('no-store')).toBe('explicit-private');
    expect(cacheDirectiveState('public, max-age=60')).toBe('shared');
    expect(cacheDirectiveState('max-age=60')).toBe('shared');
    expect(cacheDirectiveState('s-maxage=30')).toBe('shared');
    expect(cacheDirectiveState('no-cache')).toBe('unproven');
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
      const observed = observeRequests(
        page,
        smoke.allowedOrigins,
        config.inventory.sentry,
        smoke.environment
      );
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
      expectNoUnexpectedTraffic(observed, 'Admin login without staff session');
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
      const observed = observeRequests(
        page,
        [smoke.landingUrl],
        config.inventory.sentry,
        smoke.environment
      );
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
      expectNoUnexpectedTraffic(observed, 'reviewer Landing first visit');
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
    const apiHealth = await fetchApproved(request, reviewerProbe, `${smoke.apiUrl}/health`);
    await assertAccessDenied(apiHealth, {
      requestUrl: `${smoke.apiUrl}/health`,
      label: 'reviewer token against unauthenticated-200 API health',
    });
    const apiGallery = await fetchApproved(
      request,
      reviewerProbe,
      `${smoke.apiUrl}/api/v1/gallery`
    );
    await assertAccessDenied(apiGallery, {
      requestUrl: `${smoke.apiUrl}/api/v1/gallery`,
      label: 'reviewer token against unauthenticated-200 API gallery',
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
    let firstBranchCoverUrl = '';
    let firstServiceCoverUrl = '';
    let firstLogoUrl = '';
    let firstHomeReelFrameUrl = '';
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
      if (path === '/api/v1/branches') {
        const branches = Array.isArray(body) ? body : [];
        for (const item of branches) {
          if (
            isRecord(item) &&
            typeof item.coverImageUrl === 'string' &&
            item.coverImageUrl !== ''
          ) {
            firstBranchCoverUrl = item.coverImageUrl;
            break;
          }
        }
      }
      if (path === '/api/v1/studio-services') {
        const services = Array.isArray(body) ? body : [];
        for (const item of services) {
          if (
            isRecord(item) &&
            typeof item.coverImageUrl === 'string' &&
            item.coverImageUrl !== ''
          ) {
            firstServiceCoverUrl = item.coverImageUrl;
            break;
          }
        }
      }
      if (path === '/api/v1/site-settings') {
        if (isRecord(body) && typeof body.logoImageUrl === 'string') {
          firstLogoUrl = body.logoImageUrl;
        }
      }
      if (path === '/api/v1/home-reel') {
        const frames = isRecord(body) && Array.isArray(body.frames) ? body.frames : [];
        for (const frame of frames) {
          if (isRecord(frame) && typeof frame.photoUrl === 'string' && frame.photoUrl !== '') {
            firstHomeReelFrameUrl = frame.photoUrl;
            break;
          }
        }
      }
    }

    const publicAssets = [
      {
        label: 'public gallery photo',
        url: firstGalleryPhotoUrl,
        selector: '/media/gallery-photo/',
        required: true,
      },
      {
        label: 'public package cover',
        url: firstPackageCoverUrl,
        selector: '/media/package-cover/',
        required: false,
      },
      {
        label: 'public branch cover',
        url: firstBranchCoverUrl,
        selector: '/media/branch-cover/',
        required: false,
      },
      {
        label: 'public service cover',
        url: firstServiceCoverUrl,
        selector: '/media/service-cover/',
        required: false,
      },
      {
        label: 'public site logo',
        url: firstLogoUrl,
        selector: '/media/site-logo',
        required: false,
      },
      {
        label: 'public home reel frame',
        url: firstHomeReelFrameUrl,
        selector: '/media/home-reel-frame/',
        required: false,
      },
    ] as const;
    for (const asset of publicAssets) {
      if (asset.url === '') {
        if (asset.required) {
          throw new Error(`${asset.label}: required public media asset URL is missing.`);
        }
        continue;
      }
      expect(
        sameOriginMediaSelector(asset.url, smoke.landingUrl, asset.selector),
        `${asset.label} URL must be absolute on the Landing origin with the expected selector path.`
      ).toBe(true);
      const response = await fetchApproved(request, access, asset.url);
      expect(response.status(), `${asset.label} read must answer 200.`).toBe(200);
      expect(
        headerValue(response.headers(), 'content-type').toLowerCase().startsWith('image/'),
        `${asset.label} read must stream an image.`
      ).toBe(true);
      expectPrivateNoStore(response, `${asset.label} read`);
      expect((await response.body()).length > 0, `${asset.label} read must not be empty.`).toBe(
        true
      );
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
    });

    const bookingList = await fetchApproved(request, access, `${smoke.apiUrl}/api/v1/appointments`);
    await expectJsonError(
      bookingList,
      'staging booking list after Access authentication',
      'Not found.',
      404
    );
    const bookingRecord = await fetchApproved(
      request,
      access,
      `${smoke.apiUrl}/api/v1/appointments/${SYNTHETIC_UUID}`
    );
    await expectJsonError(
      bookingRecord,
      'staging booking detail after Access authentication',
      'Not found.',
      404
    );
  });

  test('admin login and unavailable recovery copy are disabled; direct reset guards are manual', async ({
    browser,
    request,
  }, testInfo) => {
    const config = currentConfig();
    const smoke = config.smoke;
    const access = accessConfigFor(config, smoke.allowedOrigins);

    await withAccessContext(browser, access, async (context) => {
      const page = await context.newPage();
      const cacheTracker = trackAdminResponseCaching(page, smoke.adminUrl);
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
        cacheTracker.sharedViolations() === 0,
        'Admin SSR auth pages must not carry shared-cache directives; missing Cache-Control requires operator deployed cache proof.'
      ).toBe(true);
      annotateUnprovenAdminCache(testInfo, 'Admin auth pages', cacheTracker.unprovenResponses());
    });
  });

  test('ordinary staff and owner roles are separated: staff cannot read Audit Log while owner can', async ({
    browser,
    request,
  }, testInfo) => {
    const config = currentConfig();
    const smoke = config.smoke;
    const access = accessConfigFor(config, smoke.allowedOrigins);

    await withRoleSessionContext(browser, config, access, 'staff', async (context) => {
      const page = await context.newPage();
      const cacheTracker = trackAdminResponseCaching(page, smoke.adminUrl);
      const dashboardResponse = await gotoApproved(
        page,
        request,
        access,
        `${smoke.adminUrl}/`,
        'staff dashboard'
      );
      expect(dashboardResponse.status(), 'staff dashboard must answer 200.').toBe(200);
      await expect(page.getByRole('heading', { name: 'Analytics', exact: true })).toBeVisible();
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
        cacheTracker.sharedViolations() === 0,
        'Admin SSR/server-fn responses must not carry shared-cache directives; missing Cache-Control requires operator proof.'
      ).toBe(true);
      annotateUnprovenAdminCache(testInfo, 'staff Admin pages', cacheTracker.unprovenResponses());
    });

    await withRoleSessionContext(browser, config, access, 'owner', async (context) => {
      const page = await context.newPage();
      const cacheTracker = trackAdminResponseCaching(page, smoke.adminUrl);
      const dashboardResponse = await gotoApproved(
        page,
        request,
        access,
        `${smoke.adminUrl}/`,
        'owner dashboard'
      );
      expect(dashboardResponse.status(), 'owner dashboard must answer 200.').toBe(200);
      await expect(page.getByRole('heading', { name: 'Analytics', exact: true })).toBeVisible();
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
        cacheTracker.sharedViolations() === 0,
        'Admin SSR/server-fn responses must not carry shared-cache directives; missing Cache-Control requires operator proof.'
      ).toBe(true);
      annotateUnprovenAdminCache(testInfo, 'owner Admin pages', cacheTracker.unprovenResponses());
    });
  });

  test('staff session reads Admin content, media origins, thumbnails and cache directives without session writes', async ({
    browser,
    request,
  }, testInfo) => {
    const config = currentConfig();
    const smoke = config.smoke;
    const access = accessConfigFor(config, smoke.allowedOrigins);

    const publicGallery = await readApprovedJson(
      request,
      access,
      `${smoke.apiUrl}/api/v1/gallery`,
      'public gallery for Admin proof'
    );
    const publicPhotos =
      isRecord(publicGallery) && Array.isArray(publicGallery.photos) ? publicGallery.photos : [];
    expect(
      publicPhotos.length > 0,
      'public gallery must contain at least one eligible photo for the Admin proof.'
    ).toBe(true);
    const firstPublicPhoto = isRecord(publicPhotos[0]) ? publicPhotos[0] : null;
    const publicPhotoId =
      firstPublicPhoto !== null && typeof firstPublicPhoto.id === 'string'
        ? firstPublicPhoto.id
        : '';
    expect(
      publicPhotoId !== '' &&
        sameOriginMediaSelector(
          firstPublicPhoto !== null && typeof firstPublicPhoto.photoUrl === 'string'
            ? firstPublicPhoto.photoUrl
            : '',
          smoke.landingUrl,
          '/media/gallery-photo/'
        ),
      'public gallery photo id and Landing-origin URL are required.'
    ).toBe(true);

    const publicPackages = await readApprovedJson(
      request,
      access,
      `${smoke.apiUrl}/api/v1/service-packages`,
      'public packages for Admin proof'
    );
    const packagesList = Array.isArray(publicPackages) ? publicPackages : [];
    expect(
      packagesList.length > 0,
      'public catalog must contain at least one active Service Package for the Admin proof.'
    ).toBe(true);

    const publicBranches = await readApprovedJson(
      request,
      access,
      `${smoke.apiUrl}/api/v1/branches`,
      'public branches for Admin proof'
    );
    const branchesList = Array.isArray(publicBranches) ? publicBranches : [];
    let publicBranchId = '';
    for (const item of branchesList) {
      if (
        isRecord(item) &&
        typeof item.id === 'string' &&
        typeof item.coverImageUrl === 'string' &&
        sameOriginMediaSelector(item.coverImageUrl, smoke.landingUrl, '/media/branch-cover/')
      ) {
        publicBranchId = item.id;
        break;
      }
    }

    const publicServices = await readApprovedJson(
      request,
      access,
      `${smoke.apiUrl}/api/v1/studio-services`,
      'public studio services for Admin proof'
    );
    const servicesList = Array.isArray(publicServices) ? publicServices : [];
    let publicServiceId = '';
    let publicServiceName = '';
    for (const item of servicesList) {
      if (
        isRecord(item) &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        item.name.trim() !== '' &&
        typeof item.coverImageUrl === 'string' &&
        sameOriginMediaSelector(item.coverImageUrl, smoke.landingUrl, '/media/service-cover/')
      ) {
        publicServiceId = item.id;
        publicServiceName = item.name;
        break;
      }
    }

    const publicSettings = await readApprovedJson(
      request,
      access,
      `${smoke.apiUrl}/api/v1/site-settings`,
      'public site settings for Admin proof'
    );
    const publicLogoUrl =
      isRecord(publicSettings) && typeof publicSettings.logoImageUrl === 'string'
        ? publicSettings.logoImageUrl
        : '';

    const publicReel = await readApprovedJson(
      request,
      access,
      `${smoke.apiUrl}/api/v1/home-reel`,
      'public home reel for Admin proof'
    );
    const reelFrames =
      isRecord(publicReel) && Array.isArray(publicReel.frames) ? publicReel.frames : [];
    let publicHomeReelFrameId = '';
    for (const frame of reelFrames) {
      if (
        isRecord(frame) &&
        typeof frame.id === 'string' &&
        typeof frame.photoUrl === 'string' &&
        sameOriginMediaSelector(frame.photoUrl, smoke.landingUrl, '/media/home-reel-frame/')
      ) {
        publicHomeReelFrameId = frame.id;
        break;
      }
    }

    await withRoleSessionContext(browser, config, access, 'staff', async (context) => {
      const page = await context.newPage();
      const cacheTracker = trackAdminResponseCaching(page, smoke.adminUrl);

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
      const tableRows = page.locator('tbody tr[data-row-id]');
      await expect(tableRows.first()).toBeVisible({ timeout: 30_000 });
      const editLinks = tableRows.locator("a[aria-label='Edit']");
      await expect(editLinks.first()).toBeVisible({ timeout: 30_000 });
      expect(
        (await editLinks.count()) > 0,
        'the Admin packages table must render at least one real package row.'
      ).toBe(true);
      const coveredRow = tableRows.filter({ has: page.locator('img') }).first();
      const hasCoveredRow = (await coveredRow.count()) > 0;
      const chosenEditLink = hasCoveredRow
        ? coveredRow.locator("a[aria-label='Edit']").first()
        : editLinks.first();
      await expect(chosenEditLink).toBeVisible();
      const editHref = await chosenEditLink.getAttribute('href');
      expect(
        typeof editHref === 'string' && /^\/packages\/[0-9a-f-]+\/edit$/.test(editHref),
        'the selected package edit link must be a real package editor route.'
      ).toBe(true);
      const packageId =
        typeof editHref === 'string'
          ? (editHref.match(/\/packages\/([^/]+)\/edit/)?.[1] ?? '')
          : '';
      expect(packageId !== '', 'the package editor route must carry a package id.').toBe(true);
      expectAdminImageOrigins(
        await collectRenderedImageUrls(page),
        smoke.adminUrl,
        'Admin packages index'
      );

      const editResponse = await gotoApproved(
        page,
        request,
        access,
        `${smoke.adminUrl}${editHref}`,
        'admin package editor'
      );
      expect(editResponse.status(), 'admin package editor must answer 200.').toBe(200);
      await expectNoAccessChallenge(page, 'admin package editor');
      const coreCard = page
        .locator('[data-slot="card"]')
        .filter({ has: page.locator('[data-slot="card-title"]', { hasText: 'Core' }) });
      await expect(coreCard).toHaveCount(1);
      const nameField = coreCard.getByLabel('Name', { exact: true });
      const descriptionField = coreCard.getByLabel('Description', { exact: true });
      await expect(nameField).toHaveCount(1);
      await expect(nameField).toBeVisible();
      await expect(descriptionField).toHaveCount(1);
      await expect(descriptionField).toBeVisible();
      expect(
        await descriptionField.evaluate((field) => field.tagName),
        'the Core package description field must be the single package textarea, not an inclusion-row input.'
      ).toBe('TEXTAREA');
      const saveButton = page.getByRole('button', { name: 'Save changes', exact: true });
      await expect(saveButton).toBeVisible();
      await expect(saveButton).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Upload cover', exact: true })).toBeVisible();
      await expect(page.getByText('Cover ready: save to bind it.', { exact: true })).toHaveCount(0);
      const coverCard = page
        .locator('[data-slot="card"]')
        .filter({ has: page.locator('[data-slot="card-title"]', { hasText: 'Cover' }) });
      const coverImage = coverCard.locator('img[alt$=" cover"]');
      if (hasCoveredRow) {
        await expect(coverImage).toHaveCount(1);
        const coverSrc = await coverImage.first().getAttribute('src');
        expect(
          typeof coverSrc === 'string' &&
            sameOriginMediaSelector(coverSrc, smoke.adminUrl, `/media/package-cover/${packageId}`),
          'the Admin package cover preview must be an Admin-origin /media/package-cover/ URL.'
        ).toBe(true);
        const coverSummary = await sameOriginGet(
          page,
          smoke.adminUrl,
          `/media/package-cover/${packageId}`
        );
        expectAdminMediaSummary(coverSummary, 'Admin package cover media');
      } else {
        const missingCover = await sameOriginGet(
          page,
          smoke.adminUrl,
          `/media/package-cover/${packageId}`
        );
        expectAdminMediaSummary(
          missingCover,
          'Admin package cover media without a covered package',
          true
        );
      }
      expectAdminImageOrigins(
        await collectRenderedImageUrls(page),
        smoke.adminUrl,
        'Admin package editor'
      );

      const galleryResponse = await gotoApproved(
        page,
        request,
        access,
        `${smoke.adminUrl}/gallery`,
        'admin gallery'
      );
      expect(galleryResponse.status(), 'admin gallery must answer 200.').toBe(200);
      await expectNoAccessChallenge(page, 'admin gallery');
      await expect(page.getByRole('heading', { name: 'Gallery', exact: true })).toBeVisible();
      const galleryCards = page.locator('[data-row-id]');
      await expect(galleryCards.first()).toBeVisible({ timeout: 30_000 });
      const adminPhotoId = await galleryCards.first().getAttribute('data-row-id');
      expect(
        typeof adminPhotoId === 'string' && /^[0-9a-f-]{36}$/.test(adminPhotoId),
        'the Admin gallery must expose a real photo row id.'
      ).toBe(true);
      const galleryPhotoId = typeof adminPhotoId === 'string' ? adminPhotoId : '';
      const thumbImage = page
        .locator(`img[src*="/api/admin/gallery-photos/${galleryPhotoId}/thumb"]`)
        .first();
      await expect(thumbImage).toHaveCount(1);
      const thumbSrc = await thumbImage.getAttribute('src');
      expect(
        typeof thumbSrc === 'string' &&
          thumbSrc.startsWith(`/api/admin/gallery-photos/${galleryPhotoId}/thumb`),
        'the Admin gallery thumbnail must render through the same-origin thumb proxy.'
      ).toBe(true);
      const thumbSummary = await sameOriginGet(
        page,
        smoke.adminUrl,
        `/api/admin/gallery-photos/${galleryPhotoId}/thumb?v=1`
      );
      expect(thumbSummary.status === 200, 'staff gallery thumbnail must answer 200.').toBe(true);
      expect(
        thumbSummary.contentType.toLowerCase().startsWith('image/'),
        'staff gallery thumbnail must stream an image.'
      ).toBe(true);
      expect(thumbSummary.byteLength > 0, 'staff gallery thumbnail must not be empty.').toBe(true);
      const thumbCache = thumbSummary.cacheControl.toLowerCase();
      expect(
        thumbCache.includes('private') && !thumbCache.includes('public'),
        'staff gallery thumbnail must be private, never shared-cacheable.'
      ).toBe(true);
      expectAdminImageOrigins(
        await collectRenderedImageUrls(page),
        smoke.adminUrl,
        'Admin gallery'
      );
      const adminGalleryMedia = await sameOriginGet(
        page,
        smoke.adminUrl,
        `/media/gallery-photo/${galleryPhotoId}`
      );
      expectAdminMediaSummary(adminGalleryMedia, 'Admin gallery-photo media');

      if (publicBranchId !== '') {
        const branchesResponse = await gotoApproved(
          page,
          request,
          access,
          `${smoke.adminUrl}/branches`,
          'admin branches'
        );
        expect(branchesResponse.status(), 'admin branches must answer 200.').toBe(200);
        await expectNoAccessChallenge(page, 'admin branches');
        await expect(page.getByRole('heading', { name: 'Branches', exact: true })).toBeVisible();
        const branchRow = page.locator(`tr[data-row-id="${publicBranchId}"]`);
        await expect(branchRow).toHaveCount(1);
        await branchRow.locator("button[aria-label='Edit']").first().click();
        const branchCover = page.locator('img[alt$=" cover"]').first();
        await expect(branchCover).toBeVisible({ timeout: 30_000 });
        const branchSrc = await branchCover.getAttribute('src');
        expect(
          typeof branchSrc === 'string' &&
            sameOriginMediaSelector(
              branchSrc,
              smoke.adminUrl,
              `/media/branch-cover/${publicBranchId}`
            ),
          'the Admin branch cover preview must be an Admin-origin /media/branch-cover/ URL.'
        ).toBe(true);
        expectAdminImageOrigins(
          await collectRenderedImageUrls(page),
          smoke.adminUrl,
          'Admin branch editor'
        );
        const branchMedia = await sameOriginGet(
          page,
          smoke.adminUrl,
          `/media/branch-cover/${publicBranchId}`
        );
        expectAdminMediaSummary(branchMedia, 'Admin branch-cover media');
      }

      if (publicServiceId !== '') {
        expect(
          publicServiceName !== '',
          'the selected public studio service must expose its name for exact row selection.'
        ).toBe(true);
        const servicesResponse = await gotoApproved(
          page,
          request,
          access,
          `${smoke.adminUrl}/studio-services`,
          'admin studio services'
        );
        expect(servicesResponse.status(), 'admin studio services must answer 200.').toBe(200);
        await expectNoAccessChallenge(page, 'admin studio services');
        await expect(
          page.getByRole('heading', { name: 'Studio services', exact: true })
        ).toBeVisible();
        await openExactStudioServiceEditor(page, publicServiceName);
        const serviceNameInput = page.getByLabel('Name', { exact: true });
        await expect(serviceNameInput).toBeVisible();
        expect(
          await serviceNameInput.evaluate(
            (input, expected) => input instanceof HTMLInputElement && input.value === expected,
            publicServiceName
          ),
          'the opened studio-service editor must match the exact public service row.'
        ).toBe(true);
        const serviceCover = page.locator('img[alt$=" cover"]').first();
        await expect(serviceCover).toBeVisible({ timeout: 30_000 });
        const serviceSrc = await serviceCover.getAttribute('src');
        expect(
          typeof serviceSrc === 'string' &&
            sameOriginMediaSelector(
              serviceSrc,
              smoke.adminUrl,
              `/media/service-cover/${publicServiceId}`
            ),
          'the Admin studio-service cover preview must be an Admin-origin /media/service-cover/ URL.'
        ).toBe(true);
        expectAdminImageOrigins(
          await collectRenderedImageUrls(page),
          smoke.adminUrl,
          'Admin studio-service editor'
        );
        const serviceMedia = await sameOriginGet(
          page,
          smoke.adminUrl,
          `/media/service-cover/${publicServiceId}`
        );
        expectAdminMediaSummary(serviceMedia, 'Admin service-cover media');
      }

      const settingsResponse = await gotoApproved(
        page,
        request,
        access,
        `${smoke.adminUrl}/settings`,
        'admin settings'
      );
      expect(settingsResponse.status(), 'admin settings must answer 200.').toBe(200);
      await expectNoAccessChallenge(page, 'admin settings');
      await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Site', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Brand', exact: true })).toBeVisible();
      const reelSection = page.locator('[data-settings-section="homepage-reel"]');
      await expect(
        reelSection.getByRole('heading', { name: 'Homepage Reel', exact: true })
      ).toBeVisible({ timeout: 30_000 });
      await reelSection.scrollIntoViewIfNeeded();
      await expect
        .poll(
          () =>
            reelSection.evaluate((section) => {
              const images = Array.from(section.querySelectorAll('img'));
              for (const image of images) {
                if (image instanceof HTMLImageElement && image.loading !== 'eager') {
                  image.loading = 'eager';
                }
              }
              if (images.length > 0) {
                return images.every(
                  (image) =>
                    image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0
                );
              }
              return (section.textContent ?? '').includes(
                'No frames yet. Choose public Gallery photos or upload one below; until then the built-in photo leads.'
              );
            }),
          {
            timeout: 30_000,
            message:
              'Homepage Reel did not finish loading its images or show its genuine empty state.',
          }
        )
        .toBe(true);
      expectAdminImageOrigins(
        await collectRenderedImageUrls(page),
        smoke.adminUrl,
        'Admin settings Site tab'
      );
      const logoSummary = await sameOriginGet(page, smoke.adminUrl, '/media/site-logo');
      expectAdminMediaSummary(logoSummary, 'Admin site-logo media', publicLogoUrl === '');
      if (publicLogoUrl !== '') {
        const logoImage = page.locator('img[alt$=" logo"]').first();
        await expect(logoImage).toBeVisible();
        const logoSrc = await logoImage.getAttribute('src');
        expect(
          typeof logoSrc === 'string' &&
            sameOriginMediaSelector(logoSrc, smoke.adminUrl, '/media/site-logo'),
          'the Admin Site logo preview must be an Admin-origin /media/site-logo URL.'
        ).toBe(true);
      }
      if (publicHomeReelFrameId !== '') {
        const reelMedia = await sameOriginGet(
          page,
          smoke.adminUrl,
          `/media/home-reel-frame/${publicHomeReelFrameId}`
        );
        expectAdminMediaSummary(reelMedia, 'Admin home-reel-frame media');
      }

      const invalidAdminMedia = [
        {
          label: 'admin media object-key query',
          path: '/media/site-logo?key=foreign',
          status: 400,
          error: 'Invalid request payload.',
        },
        {
          label: 'admin media invalid package id',
          path: '/media/package-cover/not-a-uuid',
          status: 400,
          error: 'Invalid request payload.',
        },
        {
          label: 'admin media missing package cover',
          path: `/media/package-cover/${SYNTHETIC_UUID}`,
          status: 404,
          error: 'Media not found.',
        },
      ];
      for (const probe of invalidAdminMedia) {
        const summary = await sameOriginGet(page, smoke.adminUrl, probe.path);
        expect(
          summary.status === probe.status &&
            summary.contentType.toLowerCase().includes('application/json') &&
            summary.jsonError === probe.error,
          `${probe.label}: unexpected status or JSON error envelope.`
        ).toBe(true);
        expectSummaryPrivateNoStore(summary, probe.label);
      }

      expect(
        cacheTracker.sharedViolations() === 0,
        'Admin SSR/server-fn responses must not carry shared-cache directives; missing Cache-Control/cf-cache-status requires operator deployed cache proof.'
      ).toBe(true);
      annotateUnprovenAdminCache(
        testInfo,
        'staff Admin CMS/media pages',
        cacheTracker.unprovenResponses()
      );
    });
  });

  test('no PostHog analytics traffic; only expected private Sentry session transport on normal reads; metrics stay off', async ({
    browser,
    request,
  }) => {
    const config = currentConfig();
    const smoke = config.smoke;
    const access = accessConfigFor(config, smoke.allowedOrigins);

    await withAccessContext(browser, access, async (context) => {
      const page = await context.newPage();
      const observed = observeRequests(
        page,
        smoke.allowedOrigins,
        config.inventory.sentry,
        smoke.environment
      );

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
      expectNoUnexpectedTraffic(observed, 'Landing home and Admin login');
    });

    await withRoleSessionContext(browser, config, access, 'staff', async (context) => {
      const page = await context.newPage();
      const observed = observeRequests(
        page,
        smoke.allowedOrigins,
        config.inventory.sentry,
        smoke.environment
      );
      const dashboard = await gotoApproved(
        page,
        request,
        access,
        `${smoke.adminUrl}/`,
        'staff dashboard analytics check'
      );
      expect(dashboard.status(), 'staff dashboard must answer 200.').toBe(200);
      await expect(page.getByRole('heading', { name: 'Analytics', exact: true })).toBeVisible();
      await expect(page.getByText('Analytics source not configured.').first()).toBeVisible();
      expectNoUnexpectedTraffic(observed, 'staff dashboard');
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

  test('direct password-reset POST/GET guards and zero deliveries in the deployed environment', async () => {
    /* Side-effect-prone auth guard checks require separate approval; automated smoke only checks page copy/form state. */
  });

  test('Sentry per-environment error reporting identity, controlled event/read and correlation evidence', async () => {
    /* Automated smoke validates only pinned session-envelope transport and rejects unexpected/error traffic; real project/event correlation is manual. */
  });

  test('upload presign origin, actual PUT origin/CORS and direct public-media/r2.dev denials with approved test objects', async () => {
    /* Requires session-scoped presign/approved object under a separate grant; automated smoke keeps session state on the Admin origin only. */
  });

  test('Admin SSR/server-function deployed cache proof when Cache-Control or cf-cache-status is absent', async () => {
    /* Automated smoke rejects explicit shared-cache directives; operator captures deployed headers/cf-cache-status read-only evidence for unproven responses. */
  });

  test('Task 2 both-theme and narrow-layout walkthrough including booking confirmation, disabled recovery and login', async () => {
    /* Manual visual walkthrough; confirmation requires an approved booking record under separate authority. */
  });

  test('Admin logo/package-cover/home-reel rendered-origin visual check when catalog content is absent', async () => {
    /* Automated smoke checks rendered Admin media origins and routes when content exists; operator records manual content evidence otherwise. */
  });
});
