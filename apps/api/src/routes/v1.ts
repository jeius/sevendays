import { Hono } from 'hono';
import { parseEnv } from '../env.js';
import { type ApiEnv, createApiDb } from '../services/db.js';
import { publicReadCache } from '../services/read-cache.js';
import { addonServices } from './addon-services.js';
import { admin } from './admin.js';
import { appointments } from './appointments.js';
import { branches } from './branches.js';
import { gallery } from './gallery.js';
import { homeReelRoutes } from './home-reel.js';
import { mediaReadRoutes } from './media-read.js';
import { servicePackages } from './service-packages.js';
import { siteSettingsRoutes } from './site-settings.js';
import { studioServices } from './studio-services.js';
import { testimonialSubmissionsRoutes } from './testimonial-submissions.js';
import { testimonials } from './testimonials.js';

// Acquisition middleware (candidate D): runs for every /api/v1 request,
// creates the per-request db handle and stores it in context. A missing
// DATABASE_URL throws here and is caught by the root onError as the uniform
// 500 JSON, the acquisition-inside-the-try ruling, now structural instead
// of a per-route comment. MUST be registered before the route mounts so it
// composes with every handler.
// The read cache (ADR-0025) registers BEFORE this, a cache hit returns
// without constructing the client at all.
export const acquireDb = async (c: import('hono').Context<ApiEnv>, next: () => Promise<void>) => {
  c.set('db', createApiDb(parseEnv(c.env).DATABASE_URL));
  await next();
};

// Chained registration (ADR-0006 Hono RPC): each .route() return value feeds
// the next, the sub-tree lands in v1's schema only through the chain.
export const v1 = new Hono<ApiEnv>()
  .use('*', publicReadCache)
  .use('*', acquireDb)
  .route('/branches', branches)
  .route('/appointments', appointments)
  .route('/service-packages', servicePackages)
  .route('/studio-services', studioServices)
  .route('/addon-services', addonServices)
  .route('/gallery', gallery)
  .route('/testimonials', testimonials)
  .route('/site-settings', siteSettingsRoutes)
  .route('/home-reel', homeReelRoutes)
  .route('/media', mediaReadRoutes)
  .route('/testimonial-submissions', testimonialSubmissionsRoutes)
  .route('/admin', admin);
