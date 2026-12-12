import { describe, expect, it } from 'vitest';
import { isGalleryPhotoPublic } from './gallery.js';
import {
  adminHomeReelSchema,
  homeReelFrameSchema,
  homeReelSchema,
  saveHomeReelSchema,
} from './home-reel.js';

const galleryId = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';

const frame = (n: number) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  photoUrl: `https://pub-test.r2.dev/gallery/photo-${n}.jpg`,
  title: `Photo ${n}`,
});
const sixFrames = [1, 2, 3, 4, 5, 6].map(frame);
const fiveFrames = [1, 2, 3, 4, 5].map(frame);

describe('saveHomeReelSchema (slice 1: set or clear, strict, bounded)', () => {
  it('accepts empty clear and a single pick', () => {
    expect(saveHomeReelSchema.safeParse({ galleryPhotoIds: [] }).success).toBe(true);
    expect(saveHomeReelSchema.safeParse({ galleryPhotoIds: [galleryId] }).success).toBe(true);
  });

  it('rejects duplicates, multiple slots, invalid uuids, omitted field, and stray rotationEnabled', () => {
    expect(saveHomeReelSchema.safeParse({ galleryPhotoIds: [galleryId, galleryId] }).success).toBe(
      false
    );
    expect(saveHomeReelSchema.safeParse({ galleryPhotoIds: [galleryId, otherId] }).success).toBe(
      false
    );
    expect(saveHomeReelSchema.safeParse({ galleryPhotoIds: ['invalid'] }).success).toBe(false);
    expect(saveHomeReelSchema.safeParse({}).success).toBe(false);
    expect(
      saveHomeReelSchema.safeParse({ galleryPhotoIds: [], rotationEnabled: true }).success
    ).toBe(false);
  });
});

describe('homeReelSchema / adminHomeReelSchema', () => {
  it('bounds frames to five', () => {
    expect(homeReelSchema.safeParse({ rotationEnabled: false, frames: sixFrames }).success).toBe(
      false
    );
    expect(homeReelSchema.safeParse({ rotationEnabled: false, frames: fiveFrames }).success).toBe(
      true
    );
    expect(homeReelSchema.safeParse({ rotationEnabled: false, frames: [] }).success).toBe(true);
  });

  it('public frames carry only id/photoUrl/title (no galleryPhotoId, no keys, no position)', () => {
    expect(homeReelFrameSchema.safeParse({ ...frame(1), galleryPhotoId: galleryId }).success).toBe(
      false
    );
    expect(homeReelFrameSchema.safeParse({ ...frame(1), r2Key: 'gallery/x.jpg' }).success).toBe(
      false
    );
    expect(homeReelFrameSchema.safeParse({ ...frame(1), position: 1 }).success).toBe(false);
    expect(
      homeReelFrameSchema.safeParse({ id: frame(1).id, photoUrl: 'not-a-url', title: null }).success
    ).toBe(false);
  });

  it('admin frames add galleryPhotoId and isPublic, and stay strict', () => {
    const adminFrame = { ...frame(1), galleryPhotoId: galleryId, isPublic: true };
    expect(
      adminHomeReelSchema.safeParse({ rotationEnabled: false, frames: [adminFrame] }).success
    ).toBe(true);
    expect(
      adminHomeReelSchema.safeParse({
        rotationEnabled: false,
        frames: [{ ...adminFrame, isPublic: 'yes' }],
      }).success
    ).toBe(false);
    expect(
      adminHomeReelSchema.safeParse({ rotationEnabled: false, frames: [frame(1)] }).success
    ).toBe(false);
  });
});

describe('isGalleryPhotoPublic', () => {
  it('is active and categorized only (category activity is irrelevant)', () => {
    expect(isGalleryPhotoPublic({ isActive: true, categoryId: galleryId })).toBe(true);
    expect(isGalleryPhotoPublic({ isActive: false, categoryId: galleryId })).toBe(false);
    expect(isGalleryPhotoPublic({ isActive: true, categoryId: null })).toBe(false);
    expect(isGalleryPhotoPublic({ isActive: false, categoryId: null })).toBe(false);
  });
});
