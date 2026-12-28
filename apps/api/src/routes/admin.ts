import { Hono } from 'hono';
import { requireSession } from '../services/auth.js';
import type { ApiEnv } from '../services/db.js';
import { MEDIA_READ_CACHE_CONTROL } from '../services/media.js';
import { adminEvictPublicReads } from '../services/read-cache.js';
import { adminAddonServices } from './admin-addon-services.js';
import { adminAttires } from './admin-attires.js';
import { adminBranches } from './admin-branches.js';
import { adminGalleryCategories } from './admin-gallery-categories.js';
import { adminHomeReel } from './admin-home-reel.js';
import { adminMedia } from './admin-media.js';
import { adminPrintSizes } from './admin-print-sizes.js';
import { adminServicePackages } from './admin-service-packages.js';
import { adminSiteSettings } from './admin-site-settings.js';
import { adminStudioServices } from './admin-studio-services.js';
import { adminTestimonialSubmissions } from './admin-testimonial-submissions.js';
import { adminTestimonials } from './admin-testimonials.js';
import { galleryPhotos } from './gallery-photos.js';
import { adminMediaReadRoutes } from './media-read.js';

// The gated admin sub-app (M5 § Route topology): ONE requireSession at this
// root, so the uniform 401 envelope precedes every child route's validation
// (the M4 ordering precedent). #136 seeded the root with the media routes;
// #137 extends this same sub-app with the entity routers, no re-mount, no
// second gate. Chained registration (ADR-0006 Hono RPC): see
// routes/branches.ts, a statement-style registration would silently drop
// the subtree from AppType.
export const admin = new Hono<ApiEnv>()
  .use('*', async (c, next) => {
    await next();
    c.header('cache-control', MEDIA_READ_CACHE_CONTROL);
  })
  .use('*', requireSession)
  .use('*', adminEvictPublicReads)
  .route('/media', adminMediaReadRoutes)
  .route('/media', adminMedia)
  .route('/branches', adminBranches)
  .route('/print-sizes', adminPrintSizes)
  .route('/gallery-photos', galleryPhotos)
  .route('/attires', adminAttires)
  .route('/addon-services', adminAddonServices)
  .route('/studio-services', adminStudioServices)
  .route('/service-packages', adminServicePackages)
  .route('/gallery-categories', adminGalleryCategories)
  .route('/testimonials', adminTestimonials)
  .route('/site-settings', adminSiteSettings)
  .route('/home-reel', adminHomeReel)
  .route('/testimonial-submissions', adminTestimonialSubmissions);
