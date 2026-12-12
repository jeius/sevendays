import type { HomeReel } from '@sevendays/types';
import { homeReelSchema } from '@sevendays/types';
import type { RpcClient } from '../client.js';
import { unwrap } from '../unwrap.js';

/** Home-reel wrappers: GET /api/v1/home-reel (the public homepage lead read, #380). */
export function homeReelRoutes(raw: RpcClient) {
  return {
    /** GET /api/v1/home-reel, publishable frames only (id + resolved photoUrl + title; raw keys never present). */
    async get(): Promise<HomeReel> {
      const res = await raw.api.v1['home-reel'].$get();
      return unwrap(res, homeReelSchema);
    },
  };
}
