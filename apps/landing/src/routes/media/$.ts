// #445 Task 2: the Landing same-origin media proxy. The browser asks this
// app for /media/...; the route forwards the validated selector through the
// typed public client (API service binding) and streams the binary response.
// Every arm answers private, no-store; no redirect and no shared HTML can
// reveal protected bytes.
import {
  ApiClientError,
  mediaProxyClientErrorResponse,
  mediaProxyErrorResponse,
  mediaProxyStreamResponse,
} from '@sevendays/api-client';
import { mediaReadFromUrl } from '@sevendays/types';
import { createFileRoute } from '@tanstack/react-router';
import { getApiClient } from '../../lib/api.server';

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
          const upstream = await getApiClient().media.mediaResponse(parsed.selector);
          return mediaProxyStreamResponse(upstream);
        } catch (error) {
          if (error instanceof ApiClientError) {
            return mediaProxyClientErrorResponse(error);
          }
          return mediaProxyErrorResponse(502, 'Internal server error.');
        }
      },
    },
  },
});
