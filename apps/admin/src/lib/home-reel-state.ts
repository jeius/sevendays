import type {
  AdminHomeReel,
  GalleryPhoto,
  HomeReelSaveFrame,
  SaveHomeReelInput,
} from '@sevendays/types';
import { isGalleryPhotoPublic } from '@sevendays/types';

// The Home Reel editor seam (#381 slice 2, mixed uploads #382): the draft
// behind the card IS the Save payload (toggle + 0–5 ordered frames of any
// source). Hidden retained Gallery picks keep their slots in the draft
// exactly as saved; reel-only frames ride by id with an editable alt;
// a fresh reel-upload rides by staging key. Transient upload state (the
// file, its preview, presign/upload progress) never enters this shape.

export type HomeReelDraft = SaveHomeReelInput;

/** The stable, source-prefixed editor row id for one draft frame: the
 * dnd-kit identity and the reorder currency. The prefix keeps the three
 * source namespaces from ever colliding in one list. */
export function homeReelFrameRowId(frame: HomeReelSaveFrame): string {
  switch (frame.source) {
    case 'gallery':
      return `gallery:${frame.galleryPhotoId}`;
    case 'reel-upload':
      return `reel-upload:${frame.stagingKey}`;
    case 'reel-only':
      return `reel-only:${frame.frameId}`;
  }
}

/** `#381 seam: read → draft`. Frames in read order (= position order),
 * hidden middle picks included; the saved toggle rides along. A saved
 * reel-only frame's id/title map to `frameId`/`alt`. */
export function draftFromReel(reel: AdminHomeReel): HomeReelDraft {
  return {
    rotationEnabled: reel.rotationEnabled,
    removedReelOnlyFrameIds: [],
    frames: reel.frames.map(
      (frame): HomeReelSaveFrame =>
        frame.source === 'gallery'
          ? { source: 'gallery', galleryPhotoId: frame.galleryPhotoId }
          : { source: 'reel-only', frameId: frame.id, alt: frame.title }
    ),
  };
}

/** `#381 seam: local reorder by row identity` (the package-editor law):
 * moves the frame named by either source-prefixed row id onto the other,
 * immutable; unknown or equal ids no-op. */
export function reorderHomeReelDraft(
  draft: HomeReelDraft,
  activeId: string,
  overId: string
): HomeReelDraft {
  if (activeId === overId) {
    return draft;
  }
  const from = draft.frames.findIndex((frame) => homeReelFrameRowId(frame) === activeId);
  const to = draft.frames.findIndex((frame) => homeReelFrameRowId(frame) === overId);
  if (from < 0 || to < 0) {
    return draft;
  }
  const frames = [...draft.frames];
  const [moved] = frames.splice(from, 1);
  frames.splice(to, 0, moved as HomeReelSaveFrame);
  return { ...draft, frames };
}

function frameEquals(a: HomeReelSaveFrame, b: HomeReelSaveFrame): boolean {
  if (a.source !== b.source) {
    return false;
  }
  switch (a.source) {
    case 'gallery':
      return b.source === 'gallery' && a.galleryPhotoId === b.galleryPhotoId;
    case 'reel-upload':
      return b.source === 'reel-upload' && a.stagingKey === b.stagingKey && a.alt === b.alt;
    case 'reel-only':
      return b.source === 'reel-only' && a.frameId === b.frameId && a.alt === b.alt;
  }
}

/** `#381 seam: draft vs saved`. Toggle-only, order-only, membership,
 * alt-only and removal-acknowledgement edits are dirty; an equal
 * snapshot is clean. */
export function isHomeReelDraftDirty(draft: HomeReelDraft, saved: HomeReelDraft): boolean {
  if (draft.rotationEnabled !== saved.rotationEnabled) {
    return true;
  }
  if (draft.frames.length !== saved.frames.length) {
    return true;
  }
  if (draft.removedReelOnlyFrameIds.length !== saved.removedReelOnlyFrameIds.length) {
    return true;
  }
  if (
    draft.removedReelOnlyFrameIds.some((id, index) => id !== saved.removedReelOnlyFrameIds[index])
  ) {
    return true;
  }
  return draft.frames.some((frame, index) => {
    const other = saved.frames[index];
    return other === undefined || !frameEquals(frame, other);
  });
}

/** `#382 seam: the Lead`: the editor row id of the first draft frame that
 * would lead — a Gallery frame only while its photo is currently public
 * (the shared Gallery predicate; a hidden/absent Gallery row never
 * leads), a reel-only or reel-upload frame always (it publishes exactly
 * as saved). Null when none are eligible. The API remains the final
 * eligibility authority at Save. */
export function firstEligibleReelPick(
  draft: HomeReelDraft,
  photos: readonly Pick<GalleryPhoto, 'id' | 'isActive' | 'categoryId'>[]
): string | null {
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  for (const frame of draft.frames) {
    if (frame.source !== 'gallery') {
      return homeReelFrameRowId(frame);
    }
    const photo = byId.get(frame.galleryPhotoId);
    if (photo && isGalleryPhotoPublic(photo)) {
      return homeReelFrameRowId(frame);
    }
  }
  return null;
}
