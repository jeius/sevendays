import type { MediaRead } from '@sevendays/types';
import type { RpcClient } from '../client.js';
import type { ApiClientError } from '../error.js';
import { unwrapError } from '../unwrap.js';

type MediaSubtree = RpcClient['api']['v1']['media'] | RpcClient['api']['v1']['admin']['media'];

// #445 Task 2 binary media-read seam: the RPC path is inferred from AppType,
// 2xx returns the raw Response untouched (thumbnail convention), non-2xx
// throws the parsed API envelope via unwrapError.
export async function mediaResponse(
  mediaSubtree: MediaSubtree,
  input: MediaRead
): Promise<Response> {
  let res: Response;
  if (input.kind === 'site-logo') {
    res = await mediaSubtree['site-logo'].$get();
  } else if (input.kind === 'package-cover' && input.width !== undefined) {
    res = await mediaSubtree[':kind'][':id'].$get({
      param: { kind: input.kind, id: input.id },
      query: { width: String(input.width) },
    });
  } else {
    res = await mediaSubtree[':kind'][':id'].$get({
      param: { kind: input.kind, id: input.id },
      query: {},
    });
  }
  if (!res.ok) {
    await unwrapError(res);
  }
  return res;
}

export function mediaRoutes(raw: RpcClient) {
  return {
    /** GET /api/v1/media/{site-logo|<kind>/<id>[?width=N]}, the public same-origin read. */
    async mediaResponse(input: MediaRead): Promise<Response> {
      return mediaResponse(raw.api.v1.media, input);
    },
  };
}

export const MEDIA_PROXY_CACHE_CONTROL = 'private, no-store';

export function mediaProxyErrorResponse(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': MEDIA_PROXY_CACHE_CONTROL },
  });
}

export function mediaProxyClientErrorResponse(error: ApiClientError): Response {
  const envelope = error.details as { error?: unknown } | undefined;
  return mediaProxyErrorResponse(
    error.status,
    typeof envelope?.error === 'string' ? envelope.error : error.message
  );
}

export function mediaProxyStreamResponse(upstream: Response): Response {
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      'content-type': upstream.headers.get('content-type') ?? 'application/octet-stream',
      'cache-control': MEDIA_PROXY_CACHE_CONTROL,
    },
  });
}
