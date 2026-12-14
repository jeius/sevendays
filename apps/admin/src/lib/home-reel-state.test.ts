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

describe('wave 2: bind / undo capture / deferred reseed decisions', () => {
  const reelOnly = (id: string, alt: string): seam.HomeReelDraft['frames'][number] => ({
    source: 'reel-only',
    frameId: id,
    alt,
  });
  const upload = (
    stagingKey: string,
    alt: string
  ): Extract<seam.HomeReelDraft['frames'][number], { source: 'reel-upload' }> => ({
    source: 'reel-upload',
    stagingKey,
    alt,
  });
  const frameIds = (d: seam.HomeReelDraft) =>
    d.frames.map((f) =>
      f.source === 'gallery'
        ? f.galleryPhotoId
        : f.source === 'reel-only'
          ? f.frameId
          : f.stagingKey
    );

  it('appendReelUploadFrame appends under cap and returns null at cap (never silently drops)', () => {
    const four: seam.HomeReelDraft = {
      rotationEnabled: false,
      removedReelOnlyFrameIds: [uuid(77)],
      frames: [galFrame(idA), galFrame(idB), galFrame(idC), galFrame(uuid(4))],
    };
    const bound = seam.appendReelUploadFrame(four, upload(STAGING, 'New'));
    expect(bound).not.toBeNull();
    expect(frameIds(bound as seam.HomeReelDraft)).toEqual([idA, idB, idC, uuid(4), STAGING]);
    expect((bound as seam.HomeReelDraft).removedReelOnlyFrameIds).toEqual([uuid(77)]);
    const five: seam.HomeReelDraft = {
      ...four,
      frames: [...four.frames, galFrame(uuid(5))],
    };
    expect(seam.appendReelUploadFrame(five, upload(STAGING, 'New'))).toBeNull();
    // Input untouched by either call.
    expect(four.frames).toHaveLength(4);
    expect(five.frames).toHaveLength(5);
  });

  it('reordered [B,C,A]: remove A then C, undo A then C restores [B,C,A] with edited alt (wave 2 Important 2)', () => {
    const saved: seam.HomeReelDraft = {
      rotationEnabled: false,
      removedReelOnlyFrameIds: [],
      frames: [
        reelOnly(uuid(21), 'Alpha'),
        reelOnly(uuid(22), 'Beta'),
        reelOnly(uuid(23), 'Gamma'),
      ],
    };
    // Reorder to [B, C, A] and edit A's alt before removal.
    let draft = seam.reorderHomeReelDraft(saved, `reel-only:${uuid(21)}`, `reel-only:${uuid(22)}`);
    draft = seam.reorderHomeReelDraft(draft, `reel-only:${uuid(21)}`, `reel-only:${uuid(23)}`);
    draft = {
      ...draft,
      frames: draft.frames.map((f) =>
        f.source === 'reel-only' && f.frameId === uuid(21) ? { ...f, alt: 'Alpha edited' } : f
      ),
    };
    expect(frameIds(draft)).toEqual([uuid(22), uuid(23), uuid(21)]);

    const remA = seam.captureReelOnlyRemoval(draft, uuid(21));
    expect(remA).not.toBeNull();
    if (!remA) throw new Error('capture A failed');
    expect(frameIds(remA.draft)).toEqual([uuid(22), uuid(23)]);
    expect(remA.removed.draftIndex).toBe(2);
    expect(remA.removed.prevRowId).toBe(`reel-only:${uuid(23)}`);
    expect(remA.removed.nextRowId).toBeNull();
    expect(remA.draft.removedReelOnlyFrameIds).toEqual([uuid(21)]);

    const remC = seam.captureReelOnlyRemoval(remA.draft, uuid(23));
    if (!remC) throw new Error('capture C failed');
    expect(frameIds(remC.draft)).toEqual([uuid(22)]);
    expect(remC.removed.draftIndex).toBe(1);
    expect(remC.draft.removedReelOnlyFrameIds).toEqual([uuid(21), uuid(23)]);

    const undoA = seam.reinstateRemovedReelFrame(remC.draft, remA.removed);
    if (!undoA) throw new Error('undo A failed');
    expect(frameIds(undoA)).toEqual([uuid(22), uuid(21)]);
    expect(undoA.removedReelOnlyFrameIds).toEqual([uuid(23)]);

    const undoC = seam.reinstateRemovedReelFrame(undoA, remC.removed);
    if (!undoC) throw new Error('undo C failed');
    expect(frameIds(undoC)).toEqual([uuid(22), uuid(23), uuid(21)]);
    expect(undoC.removedReelOnlyFrameIds).toEqual([]);
    expect(undoC.frames[2]).toEqual({
      source: 'reel-only',
      frameId: uuid(21),
      alt: 'Alpha edited',
    });
  });

  it('reinstate returns null at cap instead of crossing it', () => {
    const full: seam.HomeReelDraft = {
      rotationEnabled: false,
      removedReelOnlyFrameIds: [uuid(21)],
      frames: [galFrame(idA), galFrame(idB), galFrame(idC), galFrame(uuid(4)), galFrame(uuid(5))],
    };
    expect(
      seam.reinstateRemovedReelFrame(full, {
        frame: reelOnly(uuid(21), 'Alpha') as Extract<
          seam.HomeReelDraft['frames'][number],
          { source: 'reel-only' }
        >,
        prevRowId: null,
        nextRowId: null,
        draftIndex: 0,
      })
    ).toBeNull();
  });

  it('planHomeReelReseed defers while pending and takeDeferredReseed replays on abandon (wave 2 New Important)', () => {
    const savedA: seam.HomeReelDraft = {
      rotationEnabled: false,
      removedReelOnlyFrameIds: [],
      frames: [galFrame(idA)],
    };
    const savedB: seam.HomeReelDraft = {
      rotationEnabled: true,
      removedReelOnlyFrameIds: [],
      frames: [galFrame(idB), galFrame(idA)],
    };
    // Refetch B lands while an upload is pending and the draft is clean:
    // defer (baseline must NOT advance yet).
    expect(
      seam.planHomeReelReseed({ saved: savedB, prevSaved: savedA, draft: savedA, pendingCount: 1 })
    ).toBe('defer');
    // Same refetch with no pending and a clean draft: reseed now.
    expect(
      seam.planHomeReelReseed({ saved: savedB, prevSaved: savedA, draft: savedA, pendingCount: 0 })
    ).toBe('reseed');
    // A dirty draft is never reseeded over.
    const dirtyDraft: seam.HomeReelDraft = { ...savedA, rotationEnabled: true };
    expect(
      seam.planHomeReelReseed({
        saved: savedB,
        prevSaved: savedA,
        draft: dirtyDraft,
        pendingCount: 0,
      })
    ).toBe('defer');
    // No change vs baseline: nothing to do.
    expect(
      seam.planHomeReelReseed({ saved: savedA, prevSaved: savedA, draft: savedA, pendingCount: 0 })
    ).toBe('none');

    // Abandon replay: pending ended, draft still clean vs the OLD baseline.
    expect(
      seam.takeDeferredReseed({
        draft: savedA,
        prevSaved: savedA,
        deferred: savedB,
        pendingCount: 0,
      })
    ).toEqual(savedB);
    // Still pending: no replay. Dirty draft: no replay. Nothing deferred: null.
    expect(
      seam.takeDeferredReseed({
        draft: savedA,
        prevSaved: savedA,
        deferred: savedB,
        pendingCount: 1,
      })
    ).toBeNull();
    expect(
      seam.takeDeferredReseed({
        draft: dirtyDraft,
        prevSaved: savedA,
        deferred: savedB,
        pendingCount: 0,
      })
    ).toBeNull();
    expect(
      seam.takeDeferredReseed({ draft: savedA, prevSaved: savedA, deferred: null, pendingCount: 0 })
    ).toBeNull();
    // Bound-then-removed (fixer Minor): pending already ended when the
    // upload bound, leaving the draft dirty vs baseline; removing the
    // bound row restores cleanliness, and the deferred replay must then
    // fire (the card effect keys on draft+pending, gated by this law).
    const boundDraft: seam.HomeReelDraft = {
      ...savedA,
      frames: [...savedA.frames, upload(STAGING, 'Bound upload')],
    };
    expect(
      seam.takeDeferredReseed({
        draft: boundDraft,
        prevSaved: savedA,
        deferred: savedB,
        pendingCount: 0,
      })
    ).toBeNull();
    const unboundDraft: seam.HomeReelDraft = {
      ...boundDraft,
      frames: boundDraft.frames.slice(0, 1),
    };
    expect(
      seam.takeDeferredReseed({
        draft: unboundDraft,
        prevSaved: savedA,
        deferred: savedB,
        pendingCount: 0,
      })
    ).toEqual(savedB);
  });
});
