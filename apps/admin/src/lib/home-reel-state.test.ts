import { adminHomeReelSchema, galleryPhotoSchema } from '@sevendays/types';
import { describe, expect, it } from 'vitest';
// biome-ignore lint/performance/noNamespaceImport: the plan pins the `seam.*` handle (house light-entity-state pattern)
import * as seam from './home-reel-state';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const idA = uuid(1);
const idB = uuid(2);
const idC = uuid(3);
const STAGING = 'tmp/00000000-0000-4000-8000-000000000101.jpg';
const STAMP = '2026-08-31T00:00:00.000Z';

function galleryFrame(n: number, galleryPhotoId: string, isPublic: boolean) {
  return {
    id: uuid(10 + n),
    photoUrl: `https://pub-test.r2.dev/gallery/${n}.jpg`,
    title: `Frame ${n}`,
    galleryPhotoId,
    isPublic,
    source: 'gallery' as const,
  };
}

const reelOnlyId = uuid(13);
function reelOnlyFrame() {
  return {
    id: reelOnlyId,
    photoUrl: 'https://pub-test.r2.dev/home-reel/00000000-0000-4000-8000-0000000000aa.jpg',
    title: 'Studio portrait',
    source: 'reel-only' as const,
    isPublic: true as const,
  };
}

const reelABC = adminHomeReelSchema.parse({
  rotationEnabled: true,
  frames: [galleryFrame(1, idA, true), galleryFrame(2, idB, false), galleryFrame(3, idC, true)],
});
const mixedReel = adminHomeReelSchema.parse({
  rotationEnabled: true,
  frames: [galleryFrame(1, idA, true), reelOnlyFrame(), galleryFrame(3, idC, true)],
});
const emptyReel = adminHomeReelSchema.parse({ rotationEnabled: false, frames: [] });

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

const publicA = photo({ id: idA, isActive: true, categoryId: uuid(90) });
const publicB = photo({ id: idB, isActive: true, categoryId: uuid(90) });
const hiddenB = photo({ id: idB, isActive: false, categoryId: uuid(90) });
const publicC = photo({ id: idC, isActive: true, categoryId: uuid(90) });

const galFrame = (galleryPhotoId: string): seam.HomeReelDraft['frames'][number] => ({
  source: 'gallery',
  galleryPhotoId,
});
const rowId = (frame: seam.HomeReelDraft['frames'][number]): string =>
  seam.homeReelFrameRowId(frame);

describe('draftFromReel (read → draft)', () => {
  it('keeps a hidden middle pick and the saved flag, in order', () => {
    expect(seam.draftFromReel(reelABC)).toEqual({
      rotationEnabled: true,
      removedReelOnlyFrameIds: [],
      frames: [galFrame(idA), galFrame(idB), galFrame(idC)],
    });
  });

  it('preserves RPC and editor source identity: mixed order/alt survive read → draft', () => {
    expect(seam.draftFromReel(mixedReel).frames).toEqual([
      galFrame(idA),
      { source: 'reel-only', frameId: reelOnlyId, alt: 'Studio portrait' },
      galFrame(idC),
    ]);
  });

  it('empty reel → off with no frames', () => {
    expect(seam.draftFromReel(emptyReel)).toEqual({
      rotationEnabled: false,
      removedReelOnlyFrameIds: [],
      frames: [],
    });
  });
});

describe('reorderHomeReelDraft (namespaced row ids)', () => {
  const draft: seam.HomeReelDraft = {
    rotationEnabled: true,
    removedReelOnlyFrameIds: [],
    frames: [galFrame(idA), galFrame(idB), galFrame(idC)],
  };

  it('moving C onto A yields [C, A, B] and keeps the toggle', () => {
    expect(seam.reorderHomeReelDraft(draft, rowId(galFrame(idC)), rowId(galFrame(idA)))).toEqual({
      rotationEnabled: true,
      removedReelOnlyFrameIds: [],
      frames: [galFrame(idC), galFrame(idA), galFrame(idB)],
    });
  });

  it('namespaced reorder does not mutate input', () => {
    const mixed: seam.HomeReelDraft = {
      rotationEnabled: false,
      removedReelOnlyFrameIds: [],
      frames: [
        galFrame(idA),
        { source: 'reel-upload', stagingKey: STAGING, alt: 'New upload' },
        { source: 'reel-only', frameId: reelOnlyId, alt: 'Studio portrait' },
      ],
    };
    const before = structuredClone(mixed);
    const moved = seam.reorderHomeReelDraft(
      mixed,
      rowId({ source: 'reel-only', frameId: reelOnlyId, alt: 'Studio portrait' }),
      rowId(galFrame(idA))
    );
    expect(mixed).toEqual(before);
    expect(moved.frames.map(rowId)).toEqual([
      `reel-only:${reelOnlyId}`,
      `gallery:${idA}`,
      `reel-upload:${STAGING}`,
    ]);
    seam.reorderHomeReelDraft(draft, rowId(galFrame(idC)), rowId(galFrame(idA)));
    expect(draft).toEqual({
      rotationEnabled: true,
      removedReelOnlyFrameIds: [],
      frames: [galFrame(idA), galFrame(idB), galFrame(idC)],
    });
  });

  it('is a no-op for equal ids', () => {
    expect(seam.reorderHomeReelDraft(draft, rowId(galFrame(idA)), rowId(galFrame(idA)))).toEqual(
      draft
    );
  });

  it('is a no-op for unknown ids and raw (unprefixed) ids', () => {
    expect(seam.reorderHomeReelDraft(draft, uuid(99), rowId(galFrame(idA)))).toEqual(draft);
    expect(seam.reorderHomeReelDraft(draft, idC, idA)).toEqual(draft);
  });
});

describe('isHomeReelDraftDirty', () => {
  const saved: seam.HomeReelDraft = {
    rotationEnabled: false,
    removedReelOnlyFrameIds: [],
    frames: [galFrame(idA), { source: 'reel-only', frameId: reelOnlyId, alt: 'Studio portrait' }],
  };

  it('equal snapshot → not dirty', () => {
    expect(
      seam.isHomeReelDraftDirty(saved, {
        rotationEnabled: false,
        removedReelOnlyFrameIds: [],
        frames: [
          galFrame(idA),
          { source: 'reel-only', frameId: reelOnlyId, alt: 'Studio portrait' },
        ],
      })
    ).toBe(false);
  });

  it('toggle-only edit → dirty', () => {
    expect(seam.isHomeReelDraftDirty({ ...saved, rotationEnabled: true }, saved)).toBe(true);
  });

  it('order-only edit → dirty', () => {
    expect(
      seam.isHomeReelDraftDirty(
        {
          rotationEnabled: false,
          removedReelOnlyFrameIds: [],
          frames: [...saved.frames].reverse(),
        },
        saved
      )
    ).toBe(true);
  });

  it('membership edit → dirty', () => {
    expect(
      seam.isHomeReelDraftDirty(
        { rotationEnabled: false, removedReelOnlyFrameIds: [], frames: [galFrame(idA)] },
        saved
      )
    ).toBe(true);
  });

  it('detects removal-acknowledgement-only changes', () => {
    expect(
      seam.isHomeReelDraftDirty({ ...saved, removedReelOnlyFrameIds: [reelOnlyId] }, saved)
    ).toBe(true);
  });

  it('detects alt-only changes', () => {
    expect(
      seam.isHomeReelDraftDirty(
        {
          rotationEnabled: false,
          removedReelOnlyFrameIds: [],
          frames: [galFrame(idA), { source: 'reel-only', frameId: reelOnlyId, alt: 'Edited alt' }],
        },
        saved
      )
    ).toBe(true);
    expect(
      seam.isHomeReelDraftDirty(
        {
          rotationEnabled: false,
          removedReelOnlyFrameIds: [],
          frames: [galFrame(idA), uploadFrameDraft('Edited alt')],
        },
        {
          rotationEnabled: false,
          removedReelOnlyFrameIds: [],
          frames: [galFrame(idA), uploadFrameDraft('Original alt')],
        }
      )
    ).toBe(true);
  });

  function uploadFrameDraft(alt: string): seam.HomeReelDraft['frames'][number] {
    return { source: 'reel-upload', stagingKey: STAGING, alt };
  }
});

describe('firstEligibleReelPick', () => {
  it('[hidden, publicA, publicB] → gallery:publicA (hidden Gallery rows remain ineligible)', () => {
    const draft: seam.HomeReelDraft = {
      rotationEnabled: true,
      removedReelOnlyFrameIds: [],
      frames: [galFrame(idB), galFrame(idA), galFrame(idC)],
    };
    expect(seam.firstEligibleReelPick(draft, [hiddenB, publicA, publicC])).toBe(`gallery:${idA}`);
  });

  it('returns null when none are eligible', () => {
    const draft: seam.HomeReelDraft = {
      rotationEnabled: true,
      removedReelOnlyFrameIds: [],
      frames: [galFrame(idB)],
    };
    expect(seam.firstEligibleReelPick(draft, [hiddenB])).toBeNull();
    expect(
      seam.firstEligibleReelPick(
        { rotationEnabled: true, removedReelOnlyFrameIds: [], frames: [] },
        []
      )
    ).toBeNull();
  });

  it('skips ids absent from the Gallery read', () => {
    const draft: seam.HomeReelDraft = {
      rotationEnabled: false,
      removedReelOnlyFrameIds: [],
      frames: [galFrame(uuid(42)), galFrame(idA)],
    };
    expect(seam.firstEligibleReelPick(draft, [publicA, publicB])).toBe(`gallery:${idA}`);
  });

  it('a reel-only or reel-upload frame leads ahead of a later public Gallery pick', () => {
    const retained: seam.HomeReelDraft = {
      rotationEnabled: true,
      removedReelOnlyFrameIds: [],
      frames: [{ source: 'reel-only', frameId: reelOnlyId, alt: 'Studio portrait' }, galFrame(idA)],
    };
    expect(seam.firstEligibleReelPick(retained, [publicA])).toBe(`reel-only:${reelOnlyId}`);
    const fresh: seam.HomeReelDraft = {
      rotationEnabled: true,
      removedReelOnlyFrameIds: [],
      frames: [{ source: 'reel-upload', stagingKey: STAGING, alt: 'New' }, galFrame(idA)],
    };
    expect(seam.firstEligibleReelPick(fresh, [publicA])).toBe(`reel-upload:${STAGING}`);
  });
});
