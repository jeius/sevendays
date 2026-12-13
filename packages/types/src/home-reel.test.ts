import { describe, expect, it } from 'vitest';
import { isGalleryPhotoPublic } from './gallery.js';
import {
  adminHomeReelSaveResultSchema,
  adminHomeReelSchema,
  homeReelFrameSchema,
  homeReelSchema,
  saveHomeReelSchema,
} from './home-reel.js';

const galleryId = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';
const frameId = '33333333-3333-4333-8333-333333333333';

const frame = (n: number) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  photoUrl: `https://pub-test.r2.dev/gallery/photo-${n}.jpg`,
  title: `Photo ${n}`,
});
const sixFrames = [1, 2, 3, 4, 5, 6].map(frame);
const fiveFrames = [1, 2, 3, 4, 5].map(frame);

describe('saveHomeReelSchema (mixed frames: toggle + ordered sources, strict, bounded)', () => {
  const gallery = { source: 'gallery', galleryPhotoId: galleryId };
  const upload = {
    source: 'reel-upload',
    stagingKey: 'tmp/11111111-1111-4111-8111-111111111111.jpg',
    alt: '  Studio portrait  ',
  };
  const retained = { source: 'reel-only', frameId, alt: 'Retained portrait' };

  it('parses mixed Home Reel writes', () => {
    const parsed = saveHomeReelSchema.parse({
      rotationEnabled: false,
      frames: [gallery, { ...upload, alt: '  Studio portrait  ' }, retained],
    });
    expect(parsed.frames).toEqual([gallery, { ...upload, alt: 'Studio portrait' }, retained]);
    expect(saveHomeReelSchema.parse({ rotationEnabled: true, frames: [] })).toEqual({
      rotationEnabled: true,
      frames: [],
    });
    // Uppercase UUIDs canonicalize to lowercase (Postgres form) before
    // the uniqueness check and the API's map lookup.
    const letterId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    expect(
      saveHomeReelSchema.parse({
        rotationEnabled: false,
        frames: [{ source: 'gallery', galleryPhotoId: letterId.toUpperCase() }],
      }).frames
    ).toEqual([{ source: 'gallery', galleryPhotoId: letterId }]);
  });

  it('rejects six frames, repeated references of each source, blank/missing alt, a final key as stagingKey, an extra key, and a non-boolean flag', () => {
    const bodies: unknown[] = [
      // Six frames.
      { rotationEnabled: false, frames: [gallery, gallery, gallery, gallery, gallery, gallery] },
      // Repeated Gallery ID (second occurrence's field is the issue).
      { rotationEnabled: false, frames: [gallery, { ...gallery }] },
      {
        rotationEnabled: false,
        frames: [
          { source: 'gallery', galleryPhotoId: galleryId.toUpperCase() },
          { source: 'gallery', galleryPhotoId: galleryId },
        ],
      },
      // Repeated staging key.
      {
        rotationEnabled: false,
        frames: [
          { ...upload, alt: 'One' },
          { ...upload, alt: 'Two' },
        ],
      },
      // Repeated saved reel-only ID.
      {
        rotationEnabled: false,
        frames: [{ ...retained }, { source: 'reel-only', frameId, alt: 'Other alt' }],
      },
      // Blank / whitespace-only alt, each source that carries one.
      { rotationEnabled: false, frames: [{ ...upload, alt: '   ' }] },
      { rotationEnabled: false, frames: [{ source: 'reel-only', frameId, alt: '' }] },
      { rotationEnabled: false, frames: [{ source: 'reel-only', frameId, alt: '  ' }] },
      // Missing alt.
      {
        rotationEnabled: false,
        frames: [{ source: 'reel-upload', stagingKey: upload.stagingKey }],
      },
      { rotationEnabled: false, frames: [{ source: 'reel-only', frameId }] },
      // A final key passed as stagingKey.
      {
        rotationEnabled: false,
        frames: [
          {
            source: 'reel-upload',
            stagingKey: 'home-reel/11111111-1111-4111-8111-111111111111.jpg',
            alt: 'Studio portrait',
          },
        ],
      },
      // Extra keys, frame-level and top-level.
      { rotationEnabled: false, frames: [{ ...gallery, extra: true }] },
      { rotationEnabled: false, frames: [], galleryPhotoIds: [] },
      { rotationEnabled: false, frames: [], extra: true },
      // Non-boolean / missing toggle.
      { rotationEnabled: 'true', frames: [] },
      { rotationEnabled: 1, frames: [] },
      { frames: [] },
      // Malformed ids / staging keys, unknown source.
      { rotationEnabled: false, frames: [{ source: 'gallery', galleryPhotoId: 'invalid' }] },
      { rotationEnabled: false, frames: [{ source: 'reel-only', frameId: 'nope', alt: 'Alt' }] },
      {
        rotationEnabled: false,
        frames: [{ source: 'reel-upload', stagingKey: 'tmp/not-a-uuid.jpg', alt: 'Alt' }],
      },
      { rotationEnabled: false, frames: [{ source: 'elsewhere', galleryPhotoId: galleryId }] },
      // The old Gallery-only write shape is gone.
      { rotationEnabled: false, galleryPhotoIds: [galleryId] },
    ];
    for (const body of bodies) {
      expect(saveHomeReelSchema.safeParse(body).success).toBe(false);
    }
    // The duplicate issue lands on the SECOND occurrence's field.
    const dup = saveHomeReelSchema.safeParse({
      rotationEnabled: false,
      frames: [gallery, gallery],
    });
    expect(dup.success).toBe(false);
    if (!dup.success) {
      expect(dup.error.issues.map((i) => i.path)).toContainEqual(['frames', '1', 'galleryPhotoId']);
    }
    const dupStaging = saveHomeReelSchema.safeParse({
      rotationEnabled: false,
      frames: [
        { ...upload, alt: 'One' },
        { ...upload, alt: 'Two' },
      ],
    });
    if (!dupStaging.success) {
      expect(dupStaging.error.issues.map((i) => i.path)).toContainEqual([
        'frames',
        '1',
        'stagingKey',
      ]);
    }
    const dupRetained = saveHomeReelSchema.safeParse({
      rotationEnabled: false,
      frames: [retained, { source: 'reel-only', frameId, alt: 'Other' }],
    });
    if (!dupRetained.success) {
      expect(dupRetained.error.issues.map((i) => i.path)).toContainEqual([
        'frames',
        '1',
        'frameId',
      ]);
    }
    expect(otherId).toBeTruthy();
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

  it('public frames carry only id/photoUrl/title (no source, no galleryPhotoId, no keys, no position)', () => {
    expect(homeReelFrameSchema.safeParse({ ...frame(1), galleryPhotoId: galleryId }).success).toBe(
      false
    );
    expect(homeReelFrameSchema.safeParse({ ...frame(1), r2Key: 'gallery/x.jpg' }).success).toBe(
      false
    );
    expect(homeReelFrameSchema.safeParse({ ...frame(1), position: 1 }).success).toBe(false);
    expect(homeReelFrameSchema.safeParse({ ...frame(1), source: 'reel-only' }).success).toBe(false);
    expect(
      homeReelFrameSchema.safeParse({ id: frame(1).id, photoUrl: 'not-a-url', title: null }).success
    ).toBe(false);
  });

  it('admin Gallery frames carry source gallery plus galleryPhotoId/isPublic, and stay strict', () => {
    const adminFrame = {
      ...frame(1),
      galleryPhotoId: galleryId,
      isPublic: true,
      source: 'gallery',
    };
    expect(
      adminHomeReelSchema.safeParse({ rotationEnabled: false, frames: [adminFrame] }).success
    ).toBe(true);
    expect(
      adminHomeReelSchema.safeParse({
        rotationEnabled: false,
        frames: [{ ...adminFrame, isPublic: 'yes' }],
      }).success
    ).toBe(false);
    // No source discriminator: not a staff frame.
    expect(
      adminHomeReelSchema.safeParse({
        rotationEnabled: false,
        frames: [{ ...frame(1), galleryPhotoId: galleryId, isPublic: true }],
      }).success
    ).toBe(false);
    expect(
      adminHomeReelSchema.safeParse({ rotationEnabled: false, frames: [frame(1)] }).success
    ).toBe(false);
    // A Gallery frame may carry a null title; a reel-only frame may not.
    expect(
      adminHomeReelSchema.safeParse({
        rotationEnabled: false,
        frames: [{ ...adminFrame, title: null }],
      }).success
    ).toBe(true);
  });

  it('admin reel-only frames carry source reel-only, a string title (the saved alt), and isPublic true', () => {
    const reelOnly = {
      id: frame(2).id,
      photoUrl: 'https://pub-test.r2.dev/home-reel/22222222-2222-4222-8222-222222222222.jpg',
      title: 'Studio portrait',
      source: 'reel-only',
      isPublic: true,
    };
    expect(
      adminHomeReelSchema.safeParse({ rotationEnabled: true, frames: [reelOnly] }).success
    ).toBe(true);
    expect(
      adminHomeReelSchema.safeParse({
        rotationEnabled: true,
        frames: [{ ...reelOnly, isPublic: false }],
      }).success
    ).toBe(false);
    expect(
      adminHomeReelSchema.safeParse({
        rotationEnabled: true,
        frames: [{ ...reelOnly, title: null }],
      }).success
    ).toBe(false);
    expect(
      adminHomeReelSchema.safeParse({
        rotationEnabled: true,
        frames: [{ ...reelOnly, reelPhotoKey: 'home-reel/secret.jpg' }],
      }).success
    ).toBe(false);
    expect(
      adminHomeReelSchema.safeParse({
        rotationEnabled: true,
        frames: [{ ...reelOnly, galleryPhotoId: galleryId }],
      }).success
    ).toBe(false);
  });

  it('the save result extends the staff read with photoCleanup (complete | unconfirmed only)', () => {
    const base = { rotationEnabled: false, frames: [] };
    expect(
      adminHomeReelSaveResultSchema.safeParse({ ...base, photoCleanup: 'complete' }).success
    ).toBe(true);
    expect(
      adminHomeReelSaveResultSchema.safeParse({ ...base, photoCleanup: 'unconfirmed' }).success
    ).toBe(true);
    expect(adminHomeReelSaveResultSchema.safeParse(base).success).toBe(false);
    expect(
      adminHomeReelSaveResultSchema.safeParse({ ...base, photoCleanup: 'sometimes' }).success
    ).toBe(false);
    expect(
      adminHomeReelSaveResultSchema.safeParse({ ...base, photoCleanup: 'complete', extra: 1 })
        .success
    ).toBe(false);
    // GET reads never carry the cleanup outcome.
    expect(adminHomeReelSchema.safeParse({ ...base, photoCleanup: 'complete' }).success).toBe(
      false
    );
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
