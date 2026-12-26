// Read-only source snapshot for the v1 media copy tool (Task 3): the
// carried-row projection across the media-bearing scope tables. SQL stays in
// packages/db (standing law); the caller supplies an already-guarded
// read-only source client and this module never opens a connection or writes.
import type { ImageMediaRowInput } from './v1-db-migration-plan.js';

export type V1MediaSourceQueryClient = {
  unsafe(statement: string, params?: unknown[]): Promise<Record<string, unknown>[]>;
};

export type V1GalleryPhotoMediaRow = {
  readonly id: string;
  readonly r2Key: string;
};

export type V1HomeReelFrameMediaRow = {
  readonly galleryPhotoId: string | null;
  readonly reelPhotoKey: string | null;
};

export type V1CarriedMediaSourceRows = {
  readonly galleryPhotos: readonly V1GalleryPhotoMediaRow[];
  readonly homeReelFrames: readonly V1HomeReelFrameMediaRow[];
  readonly siteSettings: readonly { readonly logoImageKey: string | null }[];
  readonly branches: readonly { readonly coverImageKey: string | null }[];
  readonly studioServices: readonly { readonly coverImageKey: string | null }[];
  readonly servicePackages: readonly { readonly coverImageKey: string | null }[];
  readonly images: readonly ImageMediaRowInput[];
};

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`invalid media source row: ${field}`);
  }
  return value;
}

export async function readV1CarriedMediaRows(
  client: V1MediaSourceQueryClient
): Promise<V1CarriedMediaSourceRows> {
  const galleryPhotoRows = await client.unsafe(
    'select id::text as id, r2_key::text as r2_key from gallery_photos order by id'
  );
  const homeReelFrameRows = await client.unsafe(
    'select gallery_photo_id::text as gallery_photo_id, reel_photo_key::text as reel_photo_key from home_reel_frames order by id'
  );
  const siteSettingsRows = await client.unsafe(
    'select logo_image_key::text as logo_image_key from site_settings order by id'
  );
  const branchRows = await client.unsafe(
    'select cover_image_key::text as cover_image_key from branches order by id'
  );
  const studioServiceRows = await client.unsafe(
    'select cover_image_key::text as cover_image_key from studio_services order by id'
  );
  const servicePackageRows = await client.unsafe(
    'select cover_image_key::text as cover_image_key from service_packages order by id'
  );
  const imageRows = await client.unsafe(
    'select image_key::text as image_key, purpose::text as purpose, status::text as status, original_key::text as original_key, renditions from images order by image_key'
  );

  return {
    galleryPhotos: galleryPhotoRows.map((row) => ({
      id: requiredString(row.id, 'gallery_photos.id'),
      r2Key: requiredString(row.r2_key, 'gallery_photos.r2_key'),
    })),
    homeReelFrames: homeReelFrameRows.map((row) => ({
      galleryPhotoId: stringOrNull(row.gallery_photo_id),
      reelPhotoKey: stringOrNull(row.reel_photo_key),
    })),
    siteSettings: siteSettingsRows.map((row) => ({
      logoImageKey: stringOrNull(row.logo_image_key),
    })),
    branches: branchRows.map((row) => ({
      coverImageKey: stringOrNull(row.cover_image_key),
    })),
    studioServices: studioServiceRows.map((row) => ({
      coverImageKey: stringOrNull(row.cover_image_key),
    })),
    servicePackages: servicePackageRows.map((row) => ({
      coverImageKey: stringOrNull(row.cover_image_key),
    })),
    images: imageRows.map((row) => ({
      imageKey: requiredString(row.image_key, 'images.image_key'),
      purpose: requiredString(row.purpose, 'images.purpose'),
      status: requiredString(row.status, 'images.status'),
      originalKey: stringOrNull(row.original_key),
      renditions: row.renditions,
    })),
  };
}
