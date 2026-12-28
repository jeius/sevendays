import type { Database } from '@sevendays/db';
import {
  branches,
  galleryPhotos,
  homeReelFrames,
  images,
  servicePackages,
  siteSettings,
  studioServices,
} from '@sevendays/db';
import { type MediaRead, isGalleryPhotoPublic } from '@sevendays/types';
import { eq, getTableColumns } from 'drizzle-orm';
import type { Env } from '../env.js';
import { MEDIA_READ_CACHE_CONTROL } from './media.js';
import { resolvePackageCoverObjectKey } from './package-cover.js';

type MediaReadEnv = Pick<Env, 'MEDIA_BUCKET'>;
export type MediaReadScope = 'public' | 'staff';

async function resolveStoredKey(
  db: Database,
  selector: MediaRead,
  scope: MediaReadScope
): Promise<string | null> {
  switch (selector.kind) {
    case 'site-logo': {
      const [row] = await db
        .select({ logoImageKey: siteSettings.logoImageKey })
        .from(siteSettings)
        .limit(1);
      return row?.logoImageKey ?? null;
    }
    case 'gallery-photo': {
      const [row] = await db
        .select({
          id: galleryPhotos.id,
          r2Key: galleryPhotos.r2Key,
          isActive: galleryPhotos.isActive,
          categoryId: galleryPhotos.categoryId,
        })
        .from(galleryPhotos)
        .where(eq(galleryPhotos.id, selector.id))
        .limit(1);
      if (!row) return null;
      if (scope === 'public' && !isGalleryPhotoPublic(row)) return null;
      return row.r2Key;
    }
    case 'branch-cover': {
      const [row] = await db
        .select({
          id: branches.id,
          coverImageKey: branches.coverImageKey,
          isActive: branches.isActive,
        })
        .from(branches)
        .where(eq(branches.id, selector.id))
        .limit(1);
      if (!row || row.coverImageKey === null) return null;
      if (scope === 'public' && !row.isActive) return null;
      return row.coverImageKey;
    }
    case 'service-cover': {
      const [row] = await db
        .select({
          id: studioServices.id,
          coverImageKey: studioServices.coverImageKey,
          isActive: studioServices.isActive,
        })
        .from(studioServices)
        .where(eq(studioServices.id, selector.id))
        .limit(1);
      if (!row || row.coverImageKey === null) return null;
      if (scope === 'public' && !row.isActive) return null;
      return row.coverImageKey;
    }
    case 'home-reel-frame': {
      const [row] = await db
        .select({
          id: homeReelFrames.id,
          galleryPhotoId: homeReelFrames.galleryPhotoId,
          reelPhotoKey: homeReelFrames.reelPhotoKey,
          r2Key: galleryPhotos.r2Key,
          isActive: galleryPhotos.isActive,
          categoryId: galleryPhotos.categoryId,
        })
        .from(homeReelFrames)
        .leftJoin(galleryPhotos, eq(homeReelFrames.galleryPhotoId, galleryPhotos.id))
        .where(eq(homeReelFrames.id, selector.id))
        .limit(1);
      if (!row) return null;
      if (row.galleryPhotoId !== null) {
        if (!row.r2Key) return null;
        if (
          scope === 'public' &&
          !isGalleryPhotoPublic({
            isActive: row.isActive ?? false,
            categoryId: row.categoryId ?? null,
          })
        ) {
          return null;
        }
        return row.r2Key;
      }
      return row.reelPhotoKey ?? null;
    }
    case 'package-cover': {
      const [row] = await db
        .select({ package: getTableColumns(servicePackages), image: getTableColumns(images) })
        .from(servicePackages)
        .leftJoin(images, eq(images.imageKey, servicePackages.coverImageKey))
        .where(eq(servicePackages.id, selector.id))
        .limit(1);
      if (!row || row.package.coverImageKey === null) return null;
      if (scope === 'public' && !row.package.isActive) return null;
      const image = row.image?.imageKey ? row.image : null;
      return resolvePackageCoverObjectKey(row.package.coverImageKey, image, selector.width);
    }
  }
}

/**
 * Resolve the CURRENT eligible entity to its stored object inside the API and
 * stream the unchanged bytes with private, no-store caching (#445). Public
 * callers use the existing read eligibility rules; staff callers pass the
 * staff-session route (an Access OTP is not a staff session).
 */
export async function serveMediaRead(
  db: Database,
  env: MediaReadEnv,
  selector: MediaRead,
  scope: MediaReadScope
): Promise<Response | null> {
  const key = await resolveStoredKey(db, selector, scope);
  if (!key) return null;
  const object = await env.MEDIA_BUCKET.get(key);
  if (!object) return null;
  return new Response(object.body, {
    status: 200,
    headers: {
      'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'cache-control': MEDIA_READ_CACHE_CONTROL,
    },
  });
}
