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
// One framing value (#383): a normalized source focus near the top right.
const framing = { x: 0.9, y: 0.2, zoom: 1 };
const zoomTicks = Array.from({ length: 41 }, (_, index) => (20 + index) / 20);

describe('saveHomeReelSchema (mixed frames: toggle + ordered sources, strict, bounded)', () => {
  const gallery = { source: 'gallery', galleryPhotoId: galleryId };
  const upload = {
    source: 'reel-upload',
    stagingKey: 'tmp/11111111-1111-4111-8111-111111111111.jpg',
    alt: '  Studio portrait  ',
  };
  const retained = { source: 'reel-only', frameId, alt: 'Retained portrait' };
  const letterId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const saveBody = (
    frames: unknown[],
    removedReelOnlyFrameIds: string[] = [],
    rotationEnabled: unknown = false
  ) => ({ rotationEnabled, frames, removedReelOnlyFrameIds });
  const withFraming = <T extends object>(base: T, value: unknown) =>
    value === undefined ? base : { ...base, framing: value };

  it('round-trips framing on every source and all zoom ticks', () => {
    // Omitted preserves/defaults, an object sets, null resets: all three
    // round-trip per source on the write wire.
    for (const base of [gallery, { ...upload, alt: 'Studio portrait' }, retained]) {
      for (const value of [undefined, framing, null]) {
        const input = saveBody([withFraming(base, value)]);
        expect(saveHomeReelSchema.parse(input)).toEqual(input);
      }
    }
    // The normalized corner and each of the 41 zoom ticks are accepted.
    for (const zoom of zoomTicks) {
      const input = saveBody([{ ...gallery, framing: { x: 0, y: 1, zoom } }]);
      expect(saveHomeReelSchema.parse(input)).toEqual(input);
    }
  });

  it('parses mixed Home Reel writes', () => {
    const parsed = saveHomeReelSchema.parse({
      rotationEnabled: false,
      frames: [gallery, { ...upload, alt: '  Studio portrait  ' }, retained],
      removedReelOnlyFrameIds: [],
    });
    expect(parsed.frames).toEqual([gallery, { ...upload, alt: 'Studio portrait' }, retained]);
    expect(
      saveHomeReelSchema.parse({ rotationEnabled: true, frames: [], removedReelOnlyFrameIds: [] })
    ).toEqual({ rotationEnabled: true, frames: [], removedReelOnlyFrameIds: [] });
    // Uppercase UUIDs canonicalize to lowercase (Postgres form) before
    // the uniqueness check and the API's map lookup.
    expect(
      saveHomeReelSchema.parse({
        rotationEnabled: false,
        frames: [{ source: 'gallery', galleryPhotoId: letterId.toUpperCase() }],
        removedReelOnlyFrameIds: [letterId.toUpperCase()],
      }).removedReelOnlyFrameIds
    ).toEqual([letterId]);
  });

  it('rejects six frames, repeated references of each source, blank/missing alt, a final key as stagingKey, an extra key, and a non-boolean flag', () => {
    const sixDistinctFrames = [
      gal(galleryId),
      gal(otherId),
      {
        source: 'reel-upload',
        stagingKey: 'tmp/11111111-1111-4111-8111-111111111111.jpg',
        alt: 'One',
      },
      {
        source: 'reel-upload',
        stagingKey: 'tmp/22222222-2222-4222-8222-222222222222.jpg',
        alt: 'Two',
      },
      { source: 'reel-only', frameId, alt: 'Three' },
      { source: 'reel-only', frameId: '44444444-4444-4444-8444-444444444444', alt: 'Four' },
    ];
    function gal(galleryPhotoId: string) {
      return { source: 'gallery', galleryPhotoId };
    }
    const bodies: unknown[] = [
      // Six distinct valid frames (only the cap rejects).
      saveBody(sixDistinctFrames),
      // Repeated Gallery ID (second occurrence's field is the issue).
      saveBody([gallery, { ...gallery }]),
      saveBody([
        { source: 'gallery', galleryPhotoId: letterId.toUpperCase() },
        { source: 'gallery', galleryPhotoId: letterId },
      ]),
      // Repeated staging key.
      saveBody([
        { ...upload, alt: 'One' },
        { ...upload, alt: 'Two' },
      ]),
      // Repeated saved reel-only ID.
      saveBody([{ ...retained }, { source: 'reel-only', frameId, alt: 'Other alt' }]),
      // Blank / whitespace-only alt, each source that carries one.
      saveBody([{ ...upload, alt: '   ' }]),
      saveBody([{ source: 'reel-only', frameId, alt: '' }]),
      saveBody([{ source: 'reel-only', frameId, alt: '  ' }]),
      // Missing alt.
      saveBody([{ source: 'reel-upload', stagingKey: upload.stagingKey }]),
      saveBody([{ source: 'reel-only', frameId }]),
      // A final key passed as stagingKey.
      saveBody([
        {
          source: 'reel-upload',
          stagingKey: 'home-reel/11111111-1111-4111-8111-111111111111.jpg',
          alt: 'Studio portrait',
        },
      ]),
      // Extra keys, frame-level and top-level.
      saveBody([{ ...gallery, extra: true }]),
      { rotationEnabled: false, frames: [], removedReelOnlyFrameIds: [], galleryPhotoIds: [] },
      { rotationEnabled: false, frames: [], removedReelOnlyFrameIds: [], extra: true },
      // Non-boolean / missing toggle; missing removal acknowledgement.
      saveBody([], [], 'true'),
      saveBody([], [], 1),
      { frames: [], removedReelOnlyFrameIds: [] },
      { rotationEnabled: false, frames: [] },
      // Removed-list bounds: six ids, a duplicate, a contradiction.
      saveBody(
        [],
        [
          galleryId,
          otherId,
          frameId,
          letterId,
          '55555555-5555-4555-8555-555555555555',
          '66666666-6666-4666-8666-666666666666',
        ]
      ),
      saveBody([], [frameId, frameId]),
      saveBody([retained], [frameId]),
      // Malformed ids / staging keys, unknown source.
      saveBody([{ source: 'gallery', galleryPhotoId: 'invalid' }]),
      saveBody([{ source: 'reel-only', frameId: 'nope', alt: 'Alt' }]),
      saveBody([{ source: 'reel-upload', stagingKey: 'tmp/not-a-uuid.jpg', alt: 'Alt' }]),
      saveBody([{ source: 'elsewhere', galleryPhotoId: galleryId }]),
      // The old Gallery-only write shape is gone.
      { rotationEnabled: false, galleryPhotoIds: [galleryId] },
    ];
    for (const body of bodies) {
      expect(saveHomeReelSchema.safeParse(body).success).toBe(false);
    }
    // The duplicate issue lands on the SECOND occurrence's field.
    const dup = saveHomeReelSchema.safeParse(saveBody([gallery, gallery]));
    expect(dup.success).toBe(false);
    if (!dup.success) {
      expect(dup.error.issues.map((i) => i.path)).toContainEqual(['frames', '1', 'galleryPhotoId']);
    }
    const dupStaging = saveHomeReelSchema.safeParse(
      saveBody([
        { ...upload, alt: 'One' },
        { ...upload, alt: 'Two' },
      ])
    );
    expect(dupStaging.success).toBe(false);
    if (!dupStaging.success) {
      expect(dupStaging.error.issues.map((i) => i.path)).toContainEqual([
        'frames',
        '1',
        'stagingKey',
      ]);
    }
    const dupRetained = saveHomeReelSchema.safeParse(
      saveBody([retained, { source: 'reel-only', frameId, alt: 'Other' }])
    );
    expect(dupRetained.success).toBe(false);
    if (!dupRetained.success) {
      expect(dupRetained.error.issues.map((i) => i.path)).toContainEqual([
        'frames',
        '1',
        'frameId',
      ]);
    }
    const contradiction = saveHomeReelSchema.safeParse(saveBody([retained], [frameId]));
    expect(contradiction.success).toBe(false);
    if (!contradiction.success) {
      expect(contradiction.error.issues.map((i) => i.path)).toContainEqual([
        'removedReelOnlyFrameIds',
        '0',
      ]);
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

describe('home reel framing on reads', () => {
  const adminGallery = {
    ...frame(1),
    galleryPhotoId: galleryId,
    isPublic: true,
    source: 'gallery',
  };

  it('read frames accept missing or object framing and reject explicit null', () => {
    expect(homeReelFrameSchema.safeParse(frame(1)).success).toBe(true);
    expect(homeReelFrameSchema.safeParse({ ...frame(1), framing }).success).toBe(true);
    // Explicit null is a write-only reset, never a read value.
    expect(homeReelFrameSchema.safeParse({ ...frame(1), framing: null }).success).toBe(false);

    expect(
      adminHomeReelSchema.safeParse({ rotationEnabled: false, frames: [adminGallery] }).success
    ).toBe(true);
    expect(
      adminHomeReelSchema.safeParse({
        rotationEnabled: false,
        frames: [{ ...adminGallery, framing }],
      }).success
    ).toBe(true);
    expect(
      adminHomeReelSchema.safeParse({
        rotationEnabled: false,
        frames: [{ ...adminGallery, framing: null }],
      }).success
    ).toBe(false);

    // The Save result is the staff read plus cleanup, so it carries framing.
    expect(
      adminHomeReelSaveResultSchema.safeParse({
        rotationEnabled: false,
        frames: [{ ...adminGallery, framing }],
        photoCleanup: 'complete',
      }).success
    ).toBe(true);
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
