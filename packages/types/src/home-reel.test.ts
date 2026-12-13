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

describe('saveHomeReelSchema (slice 2: toggle + ordered picks, strict, bounded)', () => {
  const pickIds = [
    galleryId,
    otherId,
    '33333333-3333-4333-8333-333333333333',
    '44444444-4444-4444-8444-444444444444',
    '55555555-5555-4555-8555-555555555555',
    '66666666-6666-4666-8666-666666666666',
  ];

  it('accepts zero through five unique UUIDs and a strict boolean toggle', () => {
    for (let n = 0; n <= 5; n += 1) {
      for (const rotationEnabled of [false, true]) {
        const body = { rotationEnabled, galleryPhotoIds: pickIds.slice(0, n) };
        expect(saveHomeReelSchema.parse(body)).toEqual(body);
      }
    }
  });

  it('accepts uppercase UUIDs and normalizes them to lowercase', () => {
    const letterId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const upper = letterId.toUpperCase();
    expect(upper).not.toBe(letterId);
    expect(saveHomeReelSchema.parse({ rotationEnabled: true, galleryPhotoIds: [upper] })).toEqual({
      rotationEnabled: true,
      galleryPhotoIds: [letterId],
    });
  });

  it('rejects missing and non-boolean toggles, duplicates, malformed IDs, and six picks', () => {
    const bodies: unknown[] = [
      { galleryPhotoIds: [] },
      { rotationEnabled: 'true', galleryPhotoIds: [] },
      { rotationEnabled: 1, galleryPhotoIds: [] },
      { rotationEnabled: null, galleryPhotoIds: [] },
      { rotationEnabled: true, galleryPhotoIds: [galleryId, galleryId] },
      // Case-variant duplicates: canonicalized before the uniqueness check.
      {
        rotationEnabled: true,
        galleryPhotoIds: [
          'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA',
        ],
      },
      { rotationEnabled: true, galleryPhotoIds: ['invalid'] },
      { rotationEnabled: false, galleryPhotoIds: pickIds },
      { rotationEnabled: true, galleryPhotoIds: [], extra: true },
      { rotationEnabled: true },
    ];
    for (const body of bodies) {
      expect(saveHomeReelSchema.safeParse(body).success).toBe(false);
    }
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
