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
// requests and R2 PUTs receive no service credentials. API and visual fetch
// helpers disable redirect following whenever headers are attached. Browser
// context routing cannot intercept browser-followed redirects (Playwright
// does not invoke route handlers for them), so a cross-origin redirect from an
// allowed host can still carry headers attached to the original request; use
// only hosts that do not redirect to foreign origins. A separate
// credential-free context remains available for denial checks.
type AccessConfig = {
  allowedOrigins: string[];
  accessClientId?: string;
  accessClientSecret?: string;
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

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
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
  if (request.method === 'PUT' && /(?:^|\.)r2\.cloudflarestorage\.com$/i.test(url.hostname)) {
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

export async function attachAccessServiceToken(
  context: BrowserContext,
  config: AccessConfig
): Promise<void> {
  if (!config?.accessClientId || !config.accessClientSecret) return;
  await context.route('**/*', async (route: Route, request: PlaywrightRequest) => {
    const headers = accessHeadersForRequest(
      {
        url: request.url(),
        method: request.method(),
        headers: request.headers(),
      },
      config
    );
    if (!headers) {
      await route.continue();
      return;
    }
    await route.continue({ headers });
  });
}

export function createCredentialFreeContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext();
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
