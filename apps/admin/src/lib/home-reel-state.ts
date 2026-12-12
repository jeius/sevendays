import type { AdminHomeReel, GalleryPhoto, SaveHomeReelInput } from '@sevendays/types';
import { isGalleryPhotoPublic } from '@sevendays/types';

// The Home Reel editor seam (#380 slice 1): one static Gallery-backed lead,
// seeded from the staff read (a retained nonpublic pick still seeds the
// draft to its id), saved as the one-element (or empty) SaveHomeReelInput.
// The strip source is the Gallery list filtered to currently public
// photos (active AND categorized) — the retained pick drops out of the
// strip while it stays saved, per the pick rule in packages/types.

/** `#380 seam: read → draft id`. No frames → null (built-in leads); the
 * first frame's galleryPhotoId otherwise, public or retained. */
export function homeReelDraftFromRead(read: AdminHomeReel): string | null {
  return read.frames[0]?.galleryPhotoId ?? null;
}

/** `#380 seam: draft → the Save payload`. A pick sets position 1; null clears. */
export function buildHomeReelSavePayload(draftId: string | null): SaveHomeReelInput {
  return { galleryPhotoIds: draftId === null ? [] : [draftId] };
}

/** `#380 seam: the strip's eligible photos` — currently public only, order kept. */
export function eligibleHomeReelPhotos(photos: GalleryPhoto[]): GalleryPhoto[] {
  return photos.filter(isGalleryPhotoPublic);
}
