// #445 Task 2: the Admin same-origin media proxy. The browser asks this app
// for /media/...; the route forwards the validated selector through the
// session-scoped typed client (API service binding) and streams the binary
// response. requireSession on the API remains the only staff auth gate; a
// missing cookie is a 401 here. Every arm answers private, no-store.
import {
  ApiClientError,
  mediaProxyClientErrorResponse,
  mediaProxyErrorResponse,
  mediaProxyStreamResponse,
} from '@sevendays/api-client';
import { mediaReadFromUrl } from '@sevendays/types';
import { createFileRoute } from '@tanstack/react-router';
import { getSessionScopedApiClient, SessionMissingError } from '#/lib/api.server';

export const Route = createFileRoute('/media/$')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const parsed = mediaReadFromUrl(new URL(request.url));
        if (!parsed.ok) {
          return mediaProxyErrorResponse(
            parsed.status,
            parsed.status === 404 ? 'Not found.' : 'Invalid request payload.'
          );
        }
        try {
          const client = getSessionScopedApiClient(request.headers.get('cookie'));
          const upstream = await client.admin.media.mediaResponse(parsed.selector);
          return mediaProxyStreamResponse(upstream);
        } catch (error) {
          if (error instanceof ApiClientError) {
            return mediaProxyClientErrorResponse(error);
          }
          if (error instanceof SessionMissingError) {
            return mediaProxyErrorResponse(401, 'Authentication required.');
          }
          return mediaProxyErrorResponse(502, 'Internal server error.');
        }
      },
    },
  },
});
