// #445 Task 2: the Admin same-origin media proxy. The browser asks this app
// for /media/...; the route forwards the validated selector through the
// session-scoped typed client (API service binding) and streams the binary
// response. requireSession on the API remains the only staff auth gate; a
// missing cookie is a 401 here. Every arm answers private, no-store.
import { ApiClientError } from '@sevendays/api-client';
import { type MediaRead, mediaReadSchema } from '@sevendays/types';
import { createFileRoute } from '@tanstack/react-router';
import { getSessionScopedApiClient, SessionMissingError } from '#/lib/api.server';

const CACHE_CONTROL = 'private, no-store';

function errorResponse(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': CACHE_CONTROL },
  });
}

function selectorFromUrl(
  url: URL
): { ok: true; selector: MediaRead } | { ok: false; status: number } {
  const prefix = '/media/';
  if (!url.pathname.startsWith(prefix)) return { ok: false, status: 404 };
  const segments = url.pathname.slice(prefix.length).split('/');
  const keys = [...url.searchParams.keys()];
  if (segments.length === 1 && segments[0] === 'site-logo') {
    if (keys.length > 0) return { ok: false, status: 400 };
    return { ok: true, selector: { kind: 'site-logo' } };
  }
  if (segments.length !== 2) return { ok: false, status: 400 };
  const [kind, id] = segments;
  if (!kind || !id) return { ok: false, status: 400 };
  if (keys.some((key) => key !== 'width')) return { ok: false, status: 400 };
  const widthRaw = url.searchParams.get('width');
  let width: number | undefined;
  if (widthRaw !== null) {
    if (!/^[1-9][0-9]{0,8}$/.test(widthRaw)) return { ok: false, status: 400 };
    width = Number(widthRaw);
  }
  const parsed = mediaReadSchema.safeParse({
    kind,
    id,
    ...(width !== undefined ? { width } : {}),
  });
  if (!parsed.success) return { ok: false, status: 400 };
  return { ok: true, selector: parsed.data };
}

export const Route = createFileRoute('/media/$')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const parsed = selectorFromUrl(new URL(request.url));
        if (!parsed.ok) {
          return errorResponse(
            parsed.status,
            parsed.status === 404 ? 'Not found.' : 'Invalid request payload.'
          );
        }
        try {
          const client = getSessionScopedApiClient(request.headers.get('cookie'));
          const upstream = await client.admin.media.mediaResponse(parsed.selector);
          return new Response(upstream.body, {
            status: upstream.status,
            headers: {
              'content-type': upstream.headers.get('content-type') ?? 'application/octet-stream',
              'cache-control': CACHE_CONTROL,
            },
          });
        } catch (error) {
          if (error instanceof ApiClientError) {
            const envelope = error.details as { error?: unknown } | undefined;
            return errorResponse(
              error.status,
              typeof envelope?.error === 'string' ? envelope.error : error.message
            );
          }
          if (error instanceof SessionMissingError) {
            return errorResponse(401, 'Authentication required.');
          }
          return errorResponse(502, 'Internal server error.');
        }
      },
    },
  },
});
