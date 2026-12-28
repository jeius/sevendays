import type {
  APIRequestContext,
  APIResponse,
  Browser,
  BrowserContext,
  Request as PlaywrightRequest,
  Route,
} from '@playwright/test';

// Access service-token attachment limited to the exact allowed HTTPS hosts.
// Credentials are never installed as global extraHTTPHeaders: third-party
// requests and R2 PUTs receive no service credentials. Browser routing does
// not ask Playwright to follow redirects: each hop is requested with
// maxRedirects: 0, its Location is validated against the exact allowed HTTPS
// origin, and cross-origin redirects are aborted before any second request so
// credentials, cookies, request bodies and Access headers are never replayed
// to another origin, even another approved application origin. Configured
// required direct document navigations such as Admin /login abort on any
// redirect, even same-origin, so redirected content cannot be fulfilled under
// the original browser URL. Other proven safe same-origin redirects are
// followed with standard redirect method/body semantics, and the response is
// fulfilled or aborted. Session cookies stay in
// the browser context cookie jar and are never attached to unapproved hosts.
// A separate credential-free context remains available for denial checks, and
// service workers are blocked so they cannot bypass route interception.
type AccessConfig = {
  allowedOrigins: string[];
  accessClientId?: string;
  accessClientSecret?: string;
  directDocumentUrls?: readonly string[];
};

type AccessRequest = {
  url: string;
  method: string;
  headers?: Record<string, string>;
};

type AccessFetchOptions = Omit<RequestInit, 'headers'> & {
  headers?: Record<string, string>;
};

type PlaywrightFetchOptions = NonNullable<Parameters<APIRequestContext['fetch']>[1]>;

const MAX_REDIRECT_HOPS = 10;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const HOP_BY_HOP_HEADERS = new Set([
  'host',
  'connection',
  'content-length',
  'cookie',
  'transfer-encoding',
]);

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function responseHeaderValue(headers: Record<string, string>, name: string): string | null {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return value;
  }
  return null;
}

function isRedirectStatus(status: number): boolean {
  return REDIRECT_STATUSES.has(status);
}

function methodAllowsBody(method: string): boolean {
  return method !== 'GET' && method !== 'HEAD';
}

function redirectedMethod(status: number, method: string): string {
  if (status === 303 && method !== 'HEAD') return 'GET';
  if ((status === 301 || status === 302) && method === 'POST') return 'GET';
  return method;
}

function sanitizedRequestHeaders(
  headers: Record<string, string> | undefined
): Record<string, string> {
  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers ?? {})) {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower)) continue;
    if (lower === 'accept-encoding') continue;
    if (lower === 'cf-access-client-id' || lower === 'cf-access-client-secret') continue;
    sanitized[key] = value;
  }
  return sanitized;
}

function withoutBodyHeaders(headers: Record<string, string>): Record<string, string> {
  const filtered: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (lower === 'content-type' || lower === 'content-length') continue;
    filtered[key] = value;
  }
  return filtered;
}

function sanitizedFulfillHeaders(headers: Record<string, string>): Record<string, string> {
  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (
      lower === 'content-encoding' ||
      lower === 'content-length' ||
      lower === 'transfer-encoding' ||
      lower === 'connection'
    ) {
      continue;
    }
    sanitized[key] = value;
  }
  return sanitized;
}

export function resolveApprovedRedirect(
  location: string | null | undefined,
  currentUrl: string,
  allowedOrigins: readonly string[]
): URL | null {
  if (!location) return null;
  let resolved: URL;
  try {
    resolved = new URL(location, currentUrl);
  } catch {
    return null;
  }
  if (resolved.protocol !== 'https:') return null;
  if (resolved.username !== '' || resolved.password !== '') return null;
  if (!Array.isArray(allowedOrigins) || !allowedOrigins.includes(resolved.origin)) {
    return null;
  }
  return resolved;
}

export function accessHeadersForRequest(
  request: AccessRequest,
  config: AccessConfig
): Record<string, string> | null {
  if (!config?.accessClientId || !config.accessClientSecret) return null;
  const url = parseUrl(request.url);
  if (!url) return null;
  if (url.protocol !== 'https:') return null;
  if (!Array.isArray(config.allowedOrigins) || !config.allowedOrigins.includes(url.origin)) {
    return null;
  }
  if (
    request.method.toUpperCase() === 'PUT' &&
    /(?:^|\.)r2\.cloudflarestorage\.com$/i.test(url.hostname)
  ) {
    return null;
  }
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(request.headers ?? {})) {
    if (/^cf-access-client-(?:id|secret)$/i.test(key)) continue;
    headers[key] = value;
  }
  headers['CF-Access-Client-Id'] = config.accessClientId;
  headers['CF-Access-Client-Secret'] = config.accessClientSecret;
  return headers;
}

export function createAccessRouteHandler(
  config: AccessConfig,
  requestContext: Pick<APIRequestContext, 'fetch'>
): (route: Route, request: PlaywrightRequest) => Promise<void> {
  return async (route, request) => {
    const initialMethod = request.method().toUpperCase();
    const initialHeaders = sanitizedRequestHeaders(request.headers());
    const initialBody =
      typeof request.postDataBuffer === 'function' ? request.postDataBuffer() : null;
    const initialQualifies =
      accessHeadersForRequest(
        { url: request.url(), method: initialMethod, headers: initialHeaders },
        config
      ) !== null;
    if (!initialQualifies) {
      await route.continue();
      return;
    }

    const initialParsedUrl = parseUrl(request.url());
    const initialIsRequiredDirectDocument =
      initialParsedUrl !== null &&
      typeof request.isNavigationRequest === 'function' &&
      request.isNavigationRequest() &&
      Array.isArray(config.directDocumentUrls) &&
      config.directDocumentUrls.some((directUrl) => {
        const required = parseUrl(directUrl);
        return (
          required !== null &&
          required.protocol === 'https:' &&
          required.origin === initialParsedUrl.origin &&
          required.pathname === initialParsedUrl.pathname &&
          required.search === initialParsedUrl.search
        );
      });

    let currentUrl = request.url();
    let currentMethod = initialMethod;
    let currentHeaders = initialHeaders;
    let currentBody = methodAllowsBody(initialMethod) ? initialBody : null;
    const visited = new Set<string>();

    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      const parsed = parseUrl(currentUrl);
      if (!parsed) {
        await route.abort('blockedbyclient');
        return;
      }
      if (
        parsed.protocol !== 'https:' ||
        parsed.username !== '' ||
        parsed.password !== '' ||
        !config.allowedOrigins.includes(parsed.origin)
      ) {
        await route.abort('blockedbyclient');
        return;
      }
      const visitKey = `${parsed.origin}${parsed.pathname}${parsed.search}`;
      if (visited.has(visitKey)) {
        await route.abort('blockedbyclient');
        return;
      }
      visited.add(visitKey);

      const headers = accessHeadersForRequest(
        { url: currentUrl, method: currentMethod, headers: currentHeaders },
        config
      );
      if (!headers) {
        await route.abort('blockedbyclient');
        return;
      }
      const fetchOptions: PlaywrightFetchOptions = {
        method: currentMethod,
        headers,
        maxRedirects: 0,
      };
      if (currentBody !== null && methodAllowsBody(currentMethod)) {
        fetchOptions.data = currentBody;
      }

      let response: APIResponse;
      try {
        response = await requestContext.fetch(currentUrl, fetchOptions);
      } catch {
        await route.abort('failed');
        return;
      }

      const status = response.status();
      const location = responseHeaderValue(response.headers(), 'location');
      if (status >= 300 && status < 400 && (isRedirectStatus(status) || location !== null)) {
        if (initialIsRequiredDirectDocument) {
          await route.abort('blockedbyclient');
          return;
        }
        const next = resolveApprovedRedirect(location, currentUrl, config.allowedOrigins);
        if (!next || next.origin !== parsed.origin) {
          await route.abort('blockedbyclient');
          return;
        }
        if (hop === MAX_REDIRECT_HOPS) {
          await route.abort('blockedbyclient');
          return;
        }
        const nextMethod = redirectedMethod(status, currentMethod);
        if (nextMethod !== currentMethod) {
          currentHeaders = withoutBodyHeaders(currentHeaders);
          currentBody = null;
        }
        if (!methodAllowsBody(nextMethod)) {
          currentHeaders = withoutBodyHeaders(currentHeaders);
          currentBody = null;
        }
        currentMethod = nextMethod;
        next.hash = '';
        currentUrl = next.toString();
        continue;
      }

      await route.fulfill({
        response,
        headers: sanitizedFulfillHeaders(response.headers()),
      });
      return;
    }

    await route.abort('blockedbyclient');
  };
}

export async function attachAccessServiceToken(
  context: BrowserContext,
  config: AccessConfig
): Promise<void> {
  if (!config?.accessClientId || !config.accessClientSecret) return;
  await context.route('**/*', createAccessRouteHandler(config, context.request));
}

export function createCredentialFreeContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ serviceWorkers: 'block' });
}

export function accessFetchInit(
  url: string,
  config: AccessConfig,
  options: AccessFetchOptions = {}
): RequestInit {
  const method = options.method ?? 'GET';
  const headers = accessHeadersForRequest(
    {
      url,
      method,
      headers: options.headers ?? {},
    },
    config
  );
  if (!headers) return { ...options, method };
  return { ...options, method, headers, redirect: 'manual' };
}

export async function requestWithAccess(
  request: APIRequestContext,
  config: AccessConfig,
  url: string,
  options: PlaywrightFetchOptions = {}
): Promise<APIResponse> {
  const method = options.method ?? 'GET';
  const headers = accessHeadersForRequest(
    {
      url,
      method,
      headers: options.headers ?? {},
    },
    config
  );
  if (!headers) return request.fetch(url, { ...options, method });
  return request.fetch(url, { ...options, method, headers, maxRedirects: 0 });
}

export async function fetchWithAccess(
  url: string,
  config: AccessConfig,
  options: AccessFetchOptions = {},
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  return fetchImpl(url, accessFetchInit(url, config, options));
}

export async function guardApprovedNavigation(
  request: APIRequestContext,
  config: AccessConfig,
  url: string,
  label: string
): Promise<string> {
  let currentUrl = url;
  const visited = new Set<string>();
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    const parsed = parseUrl(currentUrl);
    if (!parsed) {
      throw new Error(`${label}: refusing to navigate outside the exact approved private origins.`);
    }
    if (
      parsed.protocol !== 'https:' ||
      parsed.username !== '' ||
      parsed.password !== '' ||
      !config.allowedOrigins.includes(parsed.origin)
    ) {
      throw new Error(`${label}: refusing to navigate outside the exact approved private origins.`);
    }
    const visitKey = `${parsed.origin}${parsed.pathname}${parsed.search}`;
    if (visited.has(visitKey)) {
      throw new Error(
        `${label}: approved host returned a redirect loop; refusing browser navigation.`
      );
    }
    visited.add(visitKey);

    let response: APIResponse;
    try {
      response = await requestWithAccess(request, config, currentUrl, { method: 'GET' });
    } catch {
      throw new Error(
        `${label}: approved private navigation preflight did not complete; refusing browser navigation.`
      );
    }
    const status = response.status();
    if (status >= 300 && status < 400) {
      const location = responseHeaderValue(response.headers(), 'location');
      const next = resolveApprovedRedirect(location, currentUrl, config.allowedOrigins);
      if (!next || next.origin !== parsed.origin) {
        throw new Error(
          `${label}: approved host returned an untrusted redirect; refusing browser navigation.`
        );
      }
      if (hop === MAX_REDIRECT_HOPS) {
        throw new Error(
          `${label}: approved host exceeded the redirect hop limit; refusing browser navigation.`
        );
      }
      currentUrl = next.toString();
      continue;
    }
    if (status === 401 || status === 403) {
      throw new Error(
        `${label}: the configured Access identity did not reach the approved private page.`
      );
    }
    if (status >= 500) {
      throw new Error(`${label}: approved private page answered with a server error.`);
    }
    return currentUrl;
  }
  throw new Error(
    `${label}: approved host exceeded the redirect hop limit; refusing browser navigation.`
  );
}
