import { adminHomeReelSchema, galleryPhotoSchema } from '@sevendays/types';
import { describe, expect, it } from 'vitest';
// biome-ignore lint/performance/noNamespaceImport: the plan pins the `seam.*` handle (house light-entity-state pattern)
import * as seam from './home-reel-state';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const galleryId = uuid(1);
const STAMP = '2026-08-31T00:00:00.000Z';

const emptyReel = adminHomeReelSchema.parse({ rotationEnabled: false, frames: [] });
const savedReel = adminHomeReelSchema.parse({
  rotationEnabled: false,
  frames: [
    {
      id: uuid(10),
      photoUrl: 'https://pub-test.r2.dev/gallery/1.jpg',
      title: 'Golden-hour wedding portrait',
      galleryPhotoId: galleryId,
      isPublic: true,
    },
  ],
});
const retainedNonpublicRead = adminHomeReelSchema.parse({
  rotationEnabled: false,
  frames: [
    {
      id: uuid(11),
      photoUrl: 'https://pub-test.r2.dev/gallery/2.jpg',
      title: 'Family session outdoors',
      galleryPhotoId: galleryId,
      isPublic: false,
    },
  ],
});

function photo(overrides: Record<string, unknown> = {}) {
  return galleryPhotoSchema.parse({
    id: uuid(1),
    title: 'Window-light portrait',
    caption: null,
    categoryId: uuid(90),
    position: 1,
    isActive: true,
    photoUrl: 'https://pub-test.r2.dev/gallery/1.jpg',
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  });
}

const publicPhoto = photo({ id: uuid(1), isActive: true, categoryId: uuid(90) });
const inactivePhoto = photo({ id: uuid(2), isActive: false, categoryId: uuid(90) });
const uncategorizedPhoto = photo({ id: uuid(3), isActive: true, categoryId: null });

describe('homeReelDraftFromRead (read → draft id)', () => {
  it('empty reel → null draft (built-in leads)', () => {
    expect(seam.homeReelDraftFromRead(emptyReel)).toBeNull();
  });

  it('saved public frame → its galleryPhotoId', () => {
    expect(seam.homeReelDraftFromRead(savedReel)).toBe(galleryId);
  });

  it('retained nonpublic frame → its galleryPhotoId (the draft seeds to the saved pick)', () => {
    expect(seam.homeReelDraftFromRead(retainedNonpublicRead)).toBe(galleryId);
  });
});

describe('buildHomeReelSavePayload (draft → SaveHomeReelInput)', () => {
  it('a pick → one-element galleryPhotoIds', () => {
    expect(seam.buildHomeReelSavePayload(galleryId)).toEqual({ galleryPhotoIds: [galleryId] });
  });

  it('null (cleared) → empty galleryPhotoIds', () => {
    expect(seam.buildHomeReelSavePayload(null)).toEqual({ galleryPhotoIds: [] });
  });
});

describe('eligibleHomeReelPhotos (the Gallery strip source)', () => {
  it('keeps only actively categorized (public) photos, in order', () => {
    expect(seam.eligibleHomeReelPhotos([publicPhoto, inactivePhoto, uncategorizedPhoto])).toEqual([
      publicPhoto,
    ]);
  });
});
