import type { MediaRead } from '@sevendays/types';
import type { RpcClient } from '../client.js';
import { unwrapError } from '../unwrap.js';

// #445 Task 2 binary media-read seam: the RPC path is inferred from AppType,
// 2xx returns the raw Response untouched (thumbnail convention), non-2xx
// throws the parsed API envelope via unwrapError.
export function mediaRoutes(raw: RpcClient) {
  return {
    /** GET /api/v1/media/{site-logo|<kind>/<id>[?width=N]}, the public same-origin read. */
    async mediaResponse(input: MediaRead): Promise<Response> {
      let res: Response;
      if (input.kind === 'site-logo') {
        res = await raw.api.v1.media['site-logo'].$get();
      } else if (input.kind === 'package-cover' && input.width !== undefined) {
        res = await raw.api.v1.media[':kind'][':id'].$get({
          param: { kind: input.kind, id: input.id },
          query: { width: String(input.width) },
        });
      } else {
        res = await raw.api.v1.media[':kind'][':id'].$get({
          param: { kind: input.kind, id: input.id },
          query: {},
        });
      }
      if (!res.ok) {
        await unwrapError(res);
      }
      return res;
    },
  };
}

export async function adminMediaResponse(raw: RpcClient, input: MediaRead): Promise<Response> {
  let res: Response;
  if (input.kind === 'site-logo') {
    res = await raw.api.v1.admin.media['site-logo'].$get();
  } else if (input.kind === 'package-cover' && input.width !== undefined) {
    res = await raw.api.v1.admin.media[':kind'][':id'].$get({
      param: { kind: input.kind, id: input.id },
      query: { width: String(input.width) },
    });
  } else {
    res = await raw.api.v1.admin.media[':kind'][':id'].$get({
      param: { kind: input.kind, id: input.id },
      query: {},
    });
  }
  if (!res.ok) {
    await unwrapError(res);
  }
  return res;
}
