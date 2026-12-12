import { Hono } from 'hono';
import type { ApiEnv } from '../services/db.js';
import { readHomeReel } from '../services/home-reel.js';

// The public homepage-reel read (#380): the dedicated ordered collection,
// resolved URLs only, no raw keys. Chained registration (ADR-0006).
export const homeReelRoutes = new Hono<ApiEnv>().get('/', async (c) => {
  return c.json(await readHomeReel(c.get('db'), c.env));
});
