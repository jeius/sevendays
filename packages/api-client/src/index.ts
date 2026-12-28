import { hc } from 'hono/client';
import type { AppType, CreateApiClientOptions, RpcClient } from './client.js';
import { addonServicesRoutes } from './routes/addon-services.js';
import { adminRoutes } from './routes/admin.js';
import { appointmentsRoutes } from './routes/appointments.js';
import { branchesRoutes } from './routes/branches.js';
import { galleryRoutes } from './routes/gallery.js';
import { homeReelRoutes } from './routes/home-reel.js';
import { mediaRoutes } from './routes/media-read.js';
import { servicePackagesRoutes } from './routes/service-packages.js';
import { siteSettingsRoutes } from './routes/site-settings.js';
import { studioServicesRoutes } from './routes/studio-services.js';
import { testimonialSubmissionsRoutes } from './routes/testimonial-submissions.js';
import { testimonialsRoutes } from './routes/testimonials.js';

/** The full client surface: raw RPC + one route-tree group per resource. */
export interface ApiClient {
  raw: RpcClient;
  branches: ReturnType<typeof branchesRoutes>;
  gallery: ReturnType<typeof galleryRoutes>;
  testimonials: ReturnType<typeof testimonialsRoutes>;
  testimonialSubmissions: ReturnType<typeof testimonialSubmissionsRoutes>;
  siteSettings: ReturnType<typeof siteSettingsRoutes>;
  homeReel: ReturnType<typeof homeReelRoutes>;
  media: ReturnType<typeof mediaRoutes>;
  servicePackages: ReturnType<typeof servicePackagesRoutes>;
  addonServices: ReturnType<typeof addonServicesRoutes>;
  appointments: ReturnType<typeof appointmentsRoutes>;
  studioServices: ReturnType<typeof studioServicesRoutes>;
  admin: ReturnType<typeof adminRoutes>;
}

/**
 * Build the shared API client (ADR-0006). Fails loudly when baseUrl is
 * missing, a misconfigured deployment never silently calls localhost.
 * The route groups are thin wrappers over `raw` (the pre-plan surface
 * ruling): each delegates to the RPC client so paths/params/types stay
 * inferred from AppType, and each runs its response through unwrap().
 */
export function createApiClient(options: CreateApiClientOptions): ApiClient {
  if (!options || typeof options.baseUrl !== 'string' || options.baseUrl.trim() === '') {
    throw new Error('createApiClient: baseUrl is required (an absolute http(s) URL)');
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(options.baseUrl);
  } catch {
    throw new Error('createApiClient: baseUrl must be an absolute http(s) URL');
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('createApiClient: baseUrl must be an absolute http(s) URL');
  }
  const raw: RpcClient = hc<AppType>(options.baseUrl, { fetch: options.fetch });
  return {
    raw,
    branches: branchesRoutes(raw),
    gallery: galleryRoutes(raw),
    testimonials: testimonialsRoutes(raw),
    testimonialSubmissions: testimonialSubmissionsRoutes(raw),
    siteSettings: siteSettingsRoutes(raw),
    homeReel: homeReelRoutes(raw),
    media: mediaRoutes(raw),
    servicePackages: servicePackagesRoutes(raw),
    addonServices: addonServicesRoutes(raw),
    appointments: appointmentsRoutes(raw),
    studioServices: studioServicesRoutes(raw),
    admin: adminRoutes(raw),
  };
}

export type { AppType, CreateApiClientOptions, RpcClient } from './client.js';
export { ApiClientError } from './error.js';
export { toLoopbackFetch } from './loopback.js';
export type {
  CreateAddonArgs,
  CreateAttireArgs,
  CreateGalleryCategoryArgs,
  CreateGalleryPhotoArgs,
  CreatePrintSizeArgs,
  CreateServicePackageArgs,
  CreateTestimonialArgs,
  GalleryCategoryOrderArgs,
  GalleryPhotoOrderArgs,
  GetGalleryPhotoThumbArgs,
  GetServicePackageThumbArgs,
  PresignArgs,
  SetAddonMatrixArgs,
  SetBranchMatrixArgs,
  TestimonialOrderArgs,
  UpdateAddonArgs,
  UpdateAttireArgs,
  UpdateGalleryCategoryArgs,
  UpdateGalleryPhotoArgs,
  UpdatePrintSizeArgs,
  UpdateServicePackageArgs,
  UpdateTestimonialArgs,
} from './routes/admin.js';
export type { CreateAppointmentArgs } from './routes/appointments.js';
export {
  mediaProxyClientErrorResponse,
  mediaProxyErrorResponse,
  mediaProxyStreamResponse,
} from './routes/media-read.js';
export type { CreateTestimonialSubmissionArgs } from './routes/testimonial-submissions.js';
