import type { AdminHomeReel, GalleryPhoto, SaveHomeReelInput } from '@sevendays/types';
import { isGalleryPhotoPublic } from '@sevendays/types';

// The Home Reel editor seam (#381 slice 2): the ordered draft behind the
// card. The draft IS the Save payload (toggle + 0–5 ordered Gallery ids);
// hidden retained picks keep their slots in the draft exactly as saved.

export type HomeReelDraft = SaveHomeReelInput;

/** `#381 seam: read → draft`. Frames in read order (= position order),
 * hidden middle picks included; the saved toggle rides along. */
export function draftFromReel(reel: AdminHomeReel): HomeReelDraft {
  return {
    rotationEnabled: reel.rotationEnabled,
    galleryPhotoIds: reel.frames.map((frame) => frame.galleryPhotoId),
  };
}

/** `#381 seam: local reorder by row identity` (the package-editor law):
 * arrayMove over the draft ids, immutable; unknown or equal ids no-op. */
export function reorderHomeReelDraft(
  draft: HomeReelDraft,
  activeId: string,
  overId: string
): HomeReelDraft {
  if (activeId === overId) {
    return draft;
  }
  const from = draft.galleryPhotoIds.indexOf(activeId);
  const to = draft.galleryPhotoIds.indexOf(overId);
  if (from < 0 || to < 0) {
    return draft;
  }
  const galleryPhotoIds = [...draft.galleryPhotoIds];
  const [moved] = galleryPhotoIds.splice(from, 1);
  galleryPhotoIds.splice(to, 0, moved as string);
  return { ...draft, galleryPhotoIds };
}

/** `#381 seam: draft vs saved`. Toggle-only and order-only edits are dirty;
 * an equal snapshot is clean. */
export function isHomeReelDraftDirty(draft: HomeReelDraft, saved: HomeReelDraft): boolean {
  if (draft.rotationEnabled !== saved.rotationEnabled) {
    return true;
  }
  if (draft.galleryPhotoIds.length !== saved.galleryPhotoIds.length) {
    return true;
  }
  return draft.galleryPhotoIds.some((id, index) => id !== saved.galleryPhotoIds[index]);
}

/** `#381 seam: the Lead` — the first draft id whose Gallery photo is
 * currently public (the shared Gallery predicate). Hidden/absent ids are
 * skipped, never the Lead; null when none are eligible. The API remains
 * the final eligibility authority at Save. */
export function firstEligibleReelPick(
  draft: HomeReelDraft,
  photos: readonly Pick<GalleryPhoto, 'id' | 'isActive' | 'categoryId'>[]
): string | null {
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  for (const id of draft.galleryPhotoIds) {
    const photo = byId.get(id);
    if (photo && isGalleryPhotoPublic(photo)) {
      return id;
    }
  }
  return null;
}
