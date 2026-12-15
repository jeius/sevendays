import { adminHomeReelSchema, galleryPhotoSchema, type HomeReelFraming } from '@sevendays/types';
import { describe, expect, it } from 'vitest';
// biome-ignore lint/performance/noNamespaceImport: the plan pins the `seam.*` handle (house light-entity-state pattern)
import * as seam from './home-reel-state';
import { reelUploadControls } from './reel-upload';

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

describe('discardReelEdits (confirmed Discard restores the newest saved reel)', () => {
  it('Discard restores the newest reel, not edited order', () => {
    const latest = adminHomeReelSchema.parse({
      rotationEnabled: false,
      frames: [
        { ...galleryFrame(3, idC, true), framing: { x: 0.25, y: 0.4, zoom: 1.5 } },
        { ...reelOnlyFrame(), framing: { x: 0.8, y: 0.2, zoom: 2 } },
        { ...galleryFrame(1, idA, true), framing: { x: 0.5, y: 0.5, zoom: 1 } },
      ],
    });
    const reset = seam.discardReelEdits(latest);
    expect(reset.draft).toEqual(seam.draftFromReel(latest));
    expect(reset.pending).toHaveLength(0);
    expect(Object.keys(reset.previews)).toHaveLength(0);

    // Re-saving an unrelated edit after Discard compares against the
    // restored baseline and must not emit phantom framing changes.
    const toggled = seam.setReelRotationEnabled(reset.draft, true);
    expect(
      seam.reelSaveInput(toggled, reset.draft).frames.every((frame) => !('framing' in frame))
    ).toBe(true);
    const reordered = seam.reorderHomeReelDraft(
      reset.draft,
      rowId(reset.draft.frames[2] as seam.HomeReelDraft['frames'][number]),
      rowId(reset.draft.frames[0] as seam.HomeReelDraft['frames'][number])
    );
    expect(
      seam.reelSaveInput(reordered, reset.draft).frames.every((frame) => !('framing' in frame))
    ).toBe(true);
  });

  it('a fresh empty reel discards to an empty editor state', () => {
    expect(seam.discardReelEdits(emptyReel)).toEqual({
      draft: seam.draftFromReel(emptyReel),
      pending: [],
      previews: {},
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

  it('#394 upload reservation: a transfer reserves once and a bound frame replaces it', () => {
    const four: seam.HomeReelDraft = {
      rotationEnabled: false,
      removedReelOnlyFrameIds: [],
      frames: [galFrame(idA), galFrame(idB), galFrame(idC), galFrame(uuid(4))],
    };
    const pending: seam.PendingReelUpload = {
      id: 'upload-1',
      alt: 'New portrait',
      status: { phase: 'uploading', sent: 1, total: 2 },
    };
    const transferring: seam.ReelEditorState = { draft: four, pending: [pending], previews: {} };
    expect(
      reelUploadControls(transferring.draft.frames.length, 'transferring', pending.alt, false)
    ).toEqual({ slotsUsed: 5, canAdd: false, blocksSave: true });
    expect(seam.pendingReelReservationCount(transferring.pending)).toBe(1);

    const failed: seam.ReelEditorState = {
      ...transferring,
      pending: [{ ...pending, status: { phase: 'failed', message: 'Upload failed: 500' } }],
    };
    expect(reelUploadControls(failed.draft.frames.length, 'failed', pending.alt, false)).toEqual({
      slotsUsed: 4,
      canAdd: true,
      blocksSave: true,
    });
    expect(seam.pendingReelReservationCount(failed.pending)).toBe(0);
    expect(
      reelUploadControls(transferring.draft.frames.length, 'transferring', pending.alt, false)
        .slotsUsed
    ).toBe(5);

    const bound = seam.bindReelUpload(transferring, {
      pendingId: 'upload-1',
      stagingKey: STAGING,
      alt: 'New portrait',
      previewUrl: 'blob:bound-preview',
    });
    expect(bound.outcome).toBe('bound');
    expect(bound.state.draft.frames).toHaveLength(5);
    expect(bound.state.pending).toHaveLength(0);
    expect(reelUploadControls(bound.state.draft.frames.length, 'idle', '', false)).toEqual({
      slotsUsed: 5,
      canAdd: false,
      blocksSave: false,
    });
  });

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
        saved: savedB,
      })
    ).toEqual(savedB);
    // Still pending: no replay. Dirty draft: no replay. Nothing deferred: null.
    expect(
      seam.takeDeferredReseed({
        draft: savedA,
        prevSaved: savedA,
        deferred: savedB,
        pendingCount: 1,
        saved: savedB,
      })
    ).toBeNull();
    expect(
      seam.takeDeferredReseed({
        draft: dirtyDraft,
        prevSaved: savedA,
        deferred: savedB,
        pendingCount: 0,
        saved: savedB,
      })
    ).toBeNull();
    expect(
      seam.takeDeferredReseed({
        draft: savedA,
        prevSaved: savedA,
        deferred: null,
        pendingCount: 0,
        saved: savedB,
      })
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
        saved: savedB,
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
        saved: savedB,
      })
    ).toEqual(savedB);
  });
});

describe('targeted correction: interleaved editor transitions (Important 1)', () => {
  const publishedId = uuid(21);
  const savedOn: seam.HomeReelDraft = {
    rotationEnabled: true,
    removedReelOnlyFrameIds: [],
    frames: [
      { source: 'reel-only', frameId: publishedId, alt: 'Published portrait' },
      galFrame(idB),
    ],
  };
  const pendingOne: seam.PendingReelUpload = {
    id: 'upload-1',
    alt: 'New upload',
    status: { phase: 'uploading', sent: 1, total: 2 },
  };
  const initial: seam.ReelEditorState = {
    draft: savedOn,
    pending: [pendingOne],
    previews: {},
  };
  const bound = (state: seam.ReelEditorState) =>
    seam.bindReelUpload(state, {
      pendingId: 'upload-1',
      stagingKey: STAGING,
      alt: 'New upload',
      previewUrl: 'blob:upload-preview',
    });

  it('upload completion then an alt edit keeps both the bound row and the edit', () => {
    const afterBind = bound(initial);
    expect(afterBind.outcome).toBe('bound');
    const afterEdit = seam.applyReelDraftEdit(afterBind.state.draft, (current) =>
      seam.editReelFrameAlt(current, 0, 'Edited after bind')
    );
    expect(
      afterEdit.frames.map((f) => (f.source === 'gallery' ? f.galleryPhotoId : f.alt))
    ).toEqual(['Edited after bind', idB, 'New upload']);
    expect(afterEdit.frames[0]).toEqual({
      source: 'reel-only',
      frameId: publishedId,
      alt: 'Edited after bind',
    });
    expect(afterBind.state.pending).toEqual([]);
    expect(afterBind.state.previews[STAGING]).toBe('blob:upload-preview');
  });

  it('an alt edit then upload completion keeps both the edit and the bound row', () => {
    const edited = seam.applyReelDraftEdit(initial.draft, (current) =>
      seam.editReelFrameAlt(current, 0, 'Edited before bind')
    );
    const afterBind = bound({ ...initial, draft: edited });
    expect(afterBind.outcome).toBe('bound');
    expect(
      afterBind.state.draft.frames.map((f) => (f.source === 'gallery' ? f.galleryPhotoId : f.alt))
    ).toEqual(['Edited before bind', idB, 'New upload']);
    expect(afterBind.state.pending).toEqual([]);
    expect(afterBind.state.previews[STAGING]).toBe('blob:upload-preview');
  });

  it('upload completion then a rotation change keeps both (same transition law)', () => {
    const afterBind = bound(initial);
    const afterToggle = seam.applyReelDraftEdit(afterBind.state.draft, (current) =>
      seam.setReelRotationEnabled(current, false)
    );
    expect(afterToggle.rotationEnabled).toBe(false);
    expect(afterToggle.frames).toHaveLength(3);
    expect(afterToggle.frames[2]).toEqual({
      source: 'reel-upload',
      stagingKey: STAGING,
      alt: 'New upload',
    });
    const toggledFirst = seam.applyReelDraftEdit(initial.draft, (current) =>
      seam.setReelRotationEnabled(current, false)
    );
    const bindAfterToggle = bound({ ...initial, draft: toggledFirst });
    expect(bindAfterToggle.state.draft.rotationEnabled).toBe(false);
    expect(bindAfterToggle.state.draft.frames).toHaveLength(3);
  });

  it('a whole-draft replacement computed from a stale render base is what the update law forbids', () => {
    // The card only mutates through applyReelDraftEdit(current => next):
    // a handler rebased on a captured render draft would drop the bound
    // row. Pin both directions through the law the card actually uses.
    const afterBind = bound(initial);
    const staleBase = initial.draft;
    const throughLaw = seam.applyReelDraftEdit(afterBind.state.draft, (current) =>
      seam.editReelFrameAlt(current, 1, 'Second row edited')
    );
    expect(throughLaw.frames).toHaveLength(3);
    expect(throughLaw.frames[1]).toEqual({ source: 'gallery', galleryPhotoId: idB });
    // And the stale-base shape demonstrably loses the bound row, which is
    // why the law takes `current`, never a captured draft.
    const staleShape = {
      ...staleBase,
      frames: staleBase.frames.map((f, i) => (i === 1 && f.source === 'gallery' ? { ...f } : f)),
    };
    expect(staleShape.frames).toHaveLength(2);
    expect(throughLaw.frames).not.toEqual(staleShape.frames);
  });

  it('at capacity the completed upload stays a recoverable row with preview and message, rest unchanged', () => {
    const fullDraft: seam.HomeReelDraft = {
      rotationEnabled: false,
      removedReelOnlyFrameIds: [uuid(77)],
      frames: [galFrame(idA), galFrame(idB), galFrame(idC), galFrame(uuid(4)), galFrame(uuid(5))],
    };
    const full: seam.ReelEditorState = { draft: fullDraft, pending: [pendingOne], previews: {} };
    const overflow = bound(full);
    expect(overflow.outcome).toBe('overflow');
    // Draft, acknowledgement list and previews untouched (rest unchanged).
    expect(overflow.state.draft).toEqual(fullDraft);
    expect(overflow.state.previews).toEqual({});
    // The row stays visible/removable with its preview and a clear message.
    expect(overflow.state.pending).toHaveLength(1);
    expect(overflow.state.pending[0]).toMatchObject({
      id: 'upload-1',
      alt: 'New upload',
      previewUrl: 'blob:upload-preview',
    });
    const status = overflow.state.pending[0]?.status;
    if (status?.phase !== 'failed') throw new Error('expected a failed overflow status');
    expect(status.message).toContain('Reel is full');
    expect(
      seam.appendReelUploadFrame(fullDraft, {
        source: 'reel-upload',
        stagingKey: STAGING,
        alt: 'x',
      })
    ).toBeNull();
  });

  it('bindReelUpload never mutates its input state', () => {
    const before = structuredClone(initial);
    bound(initial);
    bound({
      draft: {
        rotationEnabled: false,
        removedReelOnlyFrameIds: [],
        frames: [galFrame(idA), galFrame(idB), galFrame(idC), galFrame(uuid(4)), galFrame(uuid(5))],
      },
      pending: [pendingOne],
      previews: {},
    });
    expect(initial).toEqual(before);
  });
});

describe('targeted correction: two-tab exact-match baseline (Important)', () => {
  const off: seam.HomeReelDraft = {
    rotationEnabled: false,
    removedReelOnlyFrameIds: [],
    frames: [galFrame(idA)],
  };
  const on: seam.HomeReelDraft = { ...off, rotationEnabled: true };

  it('an exact whole-draft match against the latest save returns reseed when idle', () => {
    // Both tabs turned On; B saved On; A refetched an exact match. The
    // decision must be exactly `reseed` (not merely anything but defer:
    // `none` would leave the stale baseline in place).
    expect(seam.planHomeReelReseed({ saved: on, prevSaved: off, draft: on, pendingCount: 0 })).toBe(
      'reseed'
    );
    // Adopting the baseline makes A clean: the same saved snapshot now
    // reports no change, so A's next Off edit stays local.
    expect(seam.planHomeReelReseed({ saved: on, prevSaved: on, draft: on, pendingCount: 0 })).toBe(
      'none'
    );
  });

  it('A then turns Off: the local edit survives and is not reseeded away', () => {
    const draftAfterAOff = seam.applyReelDraftEdit(on, (current) =>
      seam.setReelRotationEnabled(current, false)
    );
    // Q1 decision: the last Off edit REMAINS dirty against the adopted
    // baseline (not merely "no reseed"), so Save is still offered.
    expect(draftAfterAOff.rotationEnabled).toBe(false);
    expect(seam.isHomeReelDraftDirty(draftAfterAOff, on)).toBe(true);
    expect(seam.isHomeReelDraftDirty(on, on)).toBe(false);
    expect(
      seam.planHomeReelReseed({ saved: on, prevSaved: on, draft: draftAfterAOff, pendingCount: 0 })
    ).toBe('none');
    expect(
      seam.takeDeferredReseed({
        draft: draftAfterAOff,
        prevSaved: on,
        deferred: null,
        pendingCount: 0,
        saved: on,
      })
    ).toBeNull();
    // A genuinely differing dirty draft is still deferred, never overwritten.
    const differing: seam.HomeReelDraft = {
      ...off,
      rotationEnabled: true,
      frames: [galFrame(idB)],
    };
    expect(
      seam.planHomeReelReseed({ saved: on, prevSaved: off, draft: differing, pendingCount: 0 })
    ).toBe('defer');
  });

  it('replays only the latest saved snapshot: a superseded deferral cannot erase a deliberate On', () => {
    // The card's decisions in order: render-time plan while pending, then
    // the pending-end replay effect, then the next render.
    // 1. A starts an upload with rotation Off; B saves On; A defers On.
    let saved: seam.HomeReelDraft = on;
    const prevSaved: seam.HomeReelDraft = off;
    let deferred: seam.HomeReelDraft | null = on;
    expect(seam.planHomeReelReseed({ saved, prevSaved, draft: off, pendingCount: 1 })).toBe(
      'defer'
    );
    // 2. B saves Off again; A refetches while still pending. The latest
    // save is back at the baseline, so there is nothing to reseed now,
    // but the remembered On snapshot is now superseded.
    saved = off;
    expect(seam.planHomeReelReseed({ saved, prevSaved, draft: off, pendingCount: 1 })).toBe('none');
    deferred = on;
    // 3. A deliberately selects On, then abandons the last upload.
    const draftAfterAOn = seam.applyReelDraftEdit(off, (current) =>
      seam.setReelRotationEnabled(current, true)
    );
    expect(
      seam.takeDeferredReseed({
        draft: draftAfterAOn,
        prevSaved,
        deferred,
        pendingCount: 0,
        saved,
      })
    ).toBeNull();
    // 4. The render after abandonment evaluates against the latest save:
    // A's On must survive as dirty against Off, not be reseeded over.
    expect(
      seam.planHomeReelReseed({ saved, prevSaved, draft: draftAfterAOn, pendingCount: 0 })
    ).toBe('none');
    expect(draftAfterAOn.rotationEnabled).toBe(true);
    expect(seam.isHomeReelDraftDirty(draftAfterAOn, saved)).toBe(true);
    // Control: an untouched editor stays clean Off through the same steps.
    expect(
      seam.takeDeferredReseed({
        draft: off,
        prevSaved,
        deferred,
        pendingCount: 0,
        saved,
      })
    ).toBeNull();
    expect(seam.planHomeReelReseed({ saved, prevSaved, draft: off, pendingCount: 0 })).toBe('none');
    expect(seam.isHomeReelDraftDirty(off, saved)).toBe(false);
  });

  it('a deferred snapshot that now equals the draft is adopted, not discarded', () => {
    expect(
      seam.takeDeferredReseed({
        draft: on,
        prevSaved: off,
        deferred: on,
        pendingCount: 0,
        saved: on,
      })
    ).toEqual(on);
  });

  it('pending deferral, last-abandon replay, bound-then-removed replay and local edits hold', () => {
    expect(
      seam.planHomeReelReseed({ saved: on, prevSaved: off, draft: off, pendingCount: 1 })
    ).toBe('defer');
    expect(
      seam.takeDeferredReseed({
        draft: off,
        prevSaved: off,
        deferred: on,
        pendingCount: 0,
        saved: on,
      })
    ).toEqual(on);
    const diffs: seam.HomeReelDraft = { ...off, frames: [galFrame(idA), galFrame(idB)] };
    expect(
      seam.takeDeferredReseed({
        draft: diffs,
        prevSaved: off,
        deferred: on,
        pendingCount: 0,
        saved: on,
      })
    ).toBeNull();
    const boundDraft: seam.HomeReelDraft = {
      ...off,
      frames: [...off.frames, { source: 'reel-upload', stagingKey: STAGING, alt: 'Bound' }],
    };
    expect(
      seam.takeDeferredReseed({
        draft: boundDraft,
        prevSaved: off,
        deferred: on,
        pendingCount: 0,
        saved: on,
      })
    ).toBeNull();
    const unbound: seam.HomeReelDraft = { ...off, frames: off.frames.slice() };
    expect(
      seam.takeDeferredReseed({
        draft: unbound,
        prevSaved: off,
        deferred: on,
        pendingCount: 0,
        saved: on,
      })
    ).toEqual(on);
  });
});

describe('framing draft transitions (#383)', () => {
  const FA: HomeReelFraming = { x: 0.9, y: 0.2, zoom: 1.25 };
  const FB: HomeReelFraming = { x: 0, y: 1, zoom: 3 };
  const framed = (
    frame: seam.HomeReelDraft['frames'][number],
    framing: HomeReelFraming | null
  ): seam.HomeReelDraft['frames'][number] => ({ ...frame, framing });
  const framedReel = adminHomeReelSchema.parse({
    rotationEnabled: true,
    frames: [
      { ...galleryFrame(1, idA, true), framing: FA },
      { ...reelOnlyFrame(), framing: FB },
    ],
  });
  const base: seam.HomeReelDraft = {
    rotationEnabled: true,
    removedReelOnlyFrameIds: [],
    frames: [galFrame(idA), { source: 'reel-only', frameId: reelOnlyId, alt: 'Studio portrait' }],
  };

  it('draftFromReel carries the saved framing by source identity', () => {
    const draft = seam.draftFromReel(framedReel);
    expect(draft.frames[0]).toEqual({ ...galFrame(idA), framing: FA });
    expect(draft.frames[1]).toEqual({
      source: 'reel-only',
      frameId: reelOnlyId,
      alt: 'Studio portrait',
      framing: FB,
    });
    // An unframed frame adds no key: absent stays absent (default).
    expect(seam.draftFromReel(reelABC).frames[0]).toEqual(galFrame(idA));
    expect(seam.draftFromReel(reelABC).frames[0]).not.toHaveProperty('framing');
  });

  it('marks only effective framing changes dirty', () => {
    // Equal copied values are clean.
    const equal = {
      ...base,
      frames: [
        framed(galFrame(idA), { ...FA }),
        base.frames[1] as seam.HomeReelDraft['frames'][number],
      ],
    };
    expect(
      seam.isHomeReelDraftDirty(equal, {
        ...base,
        frames: [framed(galFrame(idA), FA), base.frames[1] as seam.HomeReelDraft['frames'][number]],
      })
    ).toBe(false);
    // Setting then resetting an originally default photo is clean.
    expect(
      seam.isHomeReelDraftDirty(
        {
          ...base,
          frames: [
            framed(galFrame(idA), null),
            base.frames[1] as seam.HomeReelDraft['frames'][number],
          ],
        },
        base
      )
    ).toBe(false);
    // A changed focal point alone is dirty.
    expect(
      seam.isHomeReelDraftDirty(
        {
          ...base,
          frames: [
            framed(galFrame(idA), { ...FA, x: 0.4 }),
            base.frames[1] as seam.HomeReelDraft['frames'][number],
          ],
        },
        {
          ...base,
          frames: [
            framed(galFrame(idA), FA),
            base.frames[1] as seam.HomeReelDraft['frames'][number],
          ],
        }
      )
    ).toBe(true);
    // Resetting a saved framing is dirty.
    expect(
      seam.isHomeReelDraftDirty(
        {
          ...base,
          frames: [
            framed(galFrame(idA), null),
            base.frames[1] as seam.HomeReelDraft['frames'][number],
          ],
        },
        {
          ...base,
          frames: [
            framed(galFrame(idA), FA),
            base.frames[1] as seam.HomeReelDraft['frames'][number],
          ],
        }
      )
    ).toBe(true);
  });

  it('applyReelFraming mutates by row identity, immutably, and no-ops unknown ids', () => {
    const before = structuredClone(base);
    const applied = seam.applyReelFraming(base, `gallery:${idA}`, FA);
    expect(base).toEqual(before);
    expect(applied.frames[0]).toEqual(framed(galFrame(idA), FA));
    // Identity survives a reorder: the framing follows the row, not the index.
    const reordered = seam.reorderHomeReelDraft(
      applied,
      `gallery:${idA}`,
      `reel-only:${reelOnlyId}`
    );
    expect(reordered.frames[1]).toEqual(framed(galFrame(idA), FA));
    const reset = seam.applyReelFraming(applied, `gallery:${idA}`, null);
    expect(reset.frames[0]).toEqual(framed(galFrame(idA), null));
    expect(seam.applyReelFraming(base, 'gallery:missing', FA)).toEqual(base);
  });

  it('reelSaveInput emits only framing differences by source identity', () => {
    const baseline: seam.HomeReelDraft = {
      ...base,
      frames: [
        framed(galFrame(idA), FA),
        framed({ source: 'reel-upload', stagingKey: STAGING, alt: 'New' }, FB),
      ],
    };
    // Unchanged retained frames omit the key even after a reorder.
    const reordered = seam.reorderHomeReelDraft(
      baseline,
      `gallery:${idA}`,
      `reel-upload:${STAGING}`
    );
    expect(seam.reelSaveInput(reordered, baseline).frames).toEqual([
      { source: 'reel-upload', stagingKey: STAGING, alt: 'New' },
      { source: 'gallery', galleryPhotoId: idA },
    ]);
    // Edited and new frames send the object.
    const edited = seam.applyReelFraming(baseline, `gallery:${idA}`, { ...FA, y: 1 });
    const withNew = seam.applyReelFraming(
      {
        ...edited,
        frames: [
          ...edited.frames,
          { source: 'reel-only', frameId: reelOnlyId, alt: 'Studio portrait' },
        ],
      },
      `reel-only:${reelOnlyId}`,
      FB
    );
    const out = seam.reelSaveInput(withNew, baseline);
    expect(out.frames[0]).toEqual({
      source: 'gallery',
      galleryPhotoId: idA,
      framing: { ...FA, y: 1 },
    });
    expect(out.frames[2]).toEqual({
      source: 'reel-only',
      frameId: reelOnlyId,
      alt: 'Studio portrait',
      framing: FB,
    });
    // Resetting a saved frame sends null; resetting an originally default frame omits.
    const reset = seam.applyReelFraming(baseline, `gallery:${idA}`, null);
    expect(seam.reelSaveInput(reset, baseline).frames[0]).toEqual({
      source: 'gallery',
      galleryPhotoId: idA,
      framing: null,
    });
    expect(
      seam.reelSaveInput(seam.applyReelFraming(base, `gallery:${idA}`, null), base).frames[0]
    ).toEqual({ source: 'gallery', galleryPhotoId: idA });
    // Removal acknowledgements survive and the rest of the Save stays complete.
    const withRemoval = { ...baseline, removedReelOnlyFrameIds: [uuid(77)] };
    expect(seam.reelSaveInput(withRemoval, baseline)).toEqual({
      rotationEnabled: true,
      removedReelOnlyFrameIds: [uuid(77)],
      frames: [
        { source: 'gallery', galleryPhotoId: idA },
        { source: 'reel-upload', stagingKey: STAGING, alt: 'New' },
      ],
    });
  });

  it('restores removed Gallery framing by photo id until the memory is cleared', () => {
    let memory = seam.rememberReelFraming({}, framed(galFrame(idA), FA));
    expect(seam.rememberedReelFraming(memory, `gallery:${idA}`)).toEqual(FA);
    // New upload with identical bytes rides a different namespace: no framing.
    expect(seam.rememberedReelFraming(memory, `reel-upload:${STAGING}`)).toBeUndefined();
    // A committed reseed clears the remembered value.
    memory = seam.clearReelFramingMemory();
    expect(seam.rememberedReelFraming(memory, `gallery:${idA}`)).toBeUndefined();
  });

  it('reel-only Undo restores the full edited row including framing', () => {
    const draft: seam.HomeReelDraft = {
      rotationEnabled: false,
      removedReelOnlyFrameIds: [],
      frames: [framed({ source: 'reel-only', frameId: reelOnlyId, alt: 'Edited alt' }, FA)],
    };
    const captured = seam.captureReelOnlyRemoval(draft, reelOnlyId);
    if (!captured) throw new Error('capture failed');
    const restored = seam.reinstateRemovedReelFrame(captured.draft, captured.removed);
    expect(restored?.frames[0]).toEqual({
      source: 'reel-only',
      frameId: reelOnlyId,
      alt: 'Edited alt',
      framing: FA,
    });
  });

  it('resolves the preview mode from rotation and eligibility', () => {
    const oneEligible: seam.HomeReelDraft = {
      rotationEnabled: true,
      removedReelOnlyFrameIds: [],
      frames: [galFrame(idA)],
    };
    expect(seam.reelFramingMode(oneEligible, [publicA], `gallery:${idA}`)).toBe('static');
    const twoEligible: seam.HomeReelDraft = {
      ...oneEligible,
      frames: [galFrame(idA), galFrame(idC)],
    };
    expect(seam.reelFramingMode(twoEligible, [publicA, publicC], `gallery:${idA}`)).toBe(
      'rotating'
    );
    expect(
      seam.reelFramingMode(
        { ...twoEligible, rotationEnabled: false },
        [publicA, publicC],
        `gallery:${idA}`
      )
    ).toBe('static');
    // A hidden retained row keeps its slot but previews as inactive.
    expect(seam.reelFramingMode(twoEligible, [hiddenB, publicA], `gallery:${idB}`)).toBe(
      'inactive'
    );
  });
});

describe('final review: framing session protection and rotation-off previews (#383)', () => {
  const FA: HomeReelFraming = { x: 0.9, y: 0.2, zoom: 1.25 };
  const FB: HomeReelFraming = { x: 0.1, y: 0.7, zoom: 2 };
  const framed = (
    frame: seam.HomeReelDraft['frames'][number],
    framing: HomeReelFraming | null
  ): seam.HomeReelDraft['frames'][number] => ({ ...frame, framing });
  const savedA: seam.HomeReelDraft = {
    rotationEnabled: false,
    removedReelOnlyFrameIds: [],
    frames: [framed(galFrame(idA), FA)],
  };

  it('an open framing session defers a compatible reseed until closure', () => {
    const savedB: seam.HomeReelDraft = {
      ...savedA,
      frames: [framed(galFrame(idA), FB)],
    };
    const session = seam.openReelFramingSession(savedA, `gallery:${idA}`);
    // The session preserves the opening identity and value, even after the
    // server (and the draft behind the dialog) moved on.
    expect(session).toEqual({ rowId: `gallery:${idA}`, initial: FA });
    expect(seam.openReelFramingSession(savedA, `gallery:${idB}`)).toBeNull();
    expect(
      seam.planHomeReelReseedWithFramingSession({
        saved: savedB,
        prevSaved: savedA,
        draft: savedA,
        pendingCount: 0,
        session,
      })
    ).toBe('defer');
    // Closure releases the deferred reseed.
    expect(
      seam.planHomeReelReseedWithFramingSession({
        saved: savedB,
        prevSaved: savedA,
        draft: savedA,
        pendingCount: 0,
        session: null,
      })
    ).toBe('reseed');
    // No server change: nothing to defer.
    expect(
      seam.planHomeReelReseedWithFramingSession({
        saved: savedA,
        prevSaved: savedA,
        draft: savedA,
        pendingCount: 0,
        session,
      })
    ).toBe('none');
  });

  it('clears the framing target only when the row genuinely disappears', () => {
    expect(seam.retainFramingRowId(`gallery:${idA}`, savedA)).toBe(`gallery:${idA}`);
    // A reorder still carries the row.
    expect(
      seam.retainFramingRowId(`gallery:${idA}`, {
        ...savedA,
        frames: [galFrame(idC), savedA.frames[0] as seam.HomeReelDraft['frames'][number]],
      })
    ).toBe(`gallery:${idA}`);
    expect(
      seam.retainFramingRowId(`gallery:${idA}`, { ...savedA, frames: [galFrame(idC)] })
    ).toBeNull();
    expect(seam.retainFramingRowId(null, savedA)).toBeNull();
  });

  it('Rotation Off gives only the first eligible row the static-lead preview', () => {
    const off: seam.HomeReelDraft = {
      rotationEnabled: false,
      removedReelOnlyFrameIds: [],
      frames: [
        galFrame(idA),
        galFrame(idC),
        { source: 'reel-only', frameId: reelOnlyId, alt: 'Studio portrait' },
      ],
    };
    expect(seam.reelFramingMode(off, [publicA, publicC], `gallery:${idA}`)).toBe('static');
    // The second eligible Gallery photo is public but not currently shown:
    // it previews at the rotating default instead of the static lead.
    expect(seam.reelFramingMode(off, [publicA, publicC], `gallery:${idC}`)).toBe('inactive');
    expect(seam.reelFramingMode(off, [publicA, publicC], `reel-only:${reelOnlyId}`)).toBe(
      'inactive'
    );
    // Lead by identity, not by source: a reel-only row first in the list is
    // the static lead and the Gallery rows behind it are inactive.
    const reelOnlyFirst: seam.HomeReelDraft = {
      ...off,
      frames: [
        { source: 'reel-only', frameId: reelOnlyId, alt: 'Studio portrait' },
        galFrame(idA),
        galFrame(idC),
      ],
    };
    expect(seam.reelFramingMode(reelOnlyFirst, [publicA, publicC], `reel-only:${reelOnlyId}`)).toBe(
      'static'
    );
    expect(seam.reelFramingMode(reelOnlyFirst, [publicA, publicC], `gallery:${idA}`)).toBe(
      'inactive'
    );
    // Rotation On with two or more eligible frames restores rotating for all
    // eligible rows (the inactive reason is rotation, not publicness).
    expect(
      seam.reelFramingMode({ ...off, rotationEnabled: true }, [publicA, publicC], `gallery:${idC}`)
    ).toBe('rotating');
    // A hidden Gallery row stays inactive even as the only eligible-looking row.
    expect(seam.reelFramingMode(off, [hiddenB], `gallery:${idB}`)).toBe('inactive');
  });
});

describe('#394 off-page Gallery selection and blockers', () => {
  const confirmed = (value: ReturnType<typeof photo>): seam.ReelGalleryPhotoRead => ({
    status: 'confirmed',
    photo: value,
  });
  const unconfirmed: seam.ReelGalleryPhotoRead = { status: 'unconfirmed' };
  const missing: seam.ReelGalleryPhotoRead = { status: 'missing' };

  it('numbers every frame, including hidden slots and reel-only rows', () => {
    const draft: seam.HomeReelDraft = {
      rotationEnabled: false,
      removedReelOnlyFrameIds: [],
      frames: [
        galFrame(idA),
        { source: 'reel-only', frameId: reelOnlyId, alt: 'Studio portrait' },
        galFrame(idB),
      ],
    };
    expect([...seam.reelGalleryPositions(draft.frames).entries()]).toEqual([
      [idA, 1],
      [idB, 3],
    ]);
  });

  it('keeps a retained off-page DTO while its by-ID read is pending', () => {
    expect(
      seam.resolveReelGallerySelection({ id: idA, read: unconfirmed, retained: publicA })
    ).toEqual({
      photo: publicA,
      isPublic: true,
      blocked: false,
      eligibility: publicA,
    });
  });

  it('a confirmed inactive or missing new pick blocks Save but keeps its retained image', () => {
    const inactive = seam.resolveReelGallerySelection({
      id: idB,
      read: confirmed(hiddenB),
      retained: publicB,
    });
    expect(inactive).toEqual({
      photo: hiddenB,
      isPublic: false,
      blocked: true,
      eligibility: hiddenB,
    });

    const gone = seam.resolveReelGallerySelection({
      id: idA,
      read: missing,
      retained: publicA,
    });
    expect(gone).toEqual({
      photo: publicA,
      isPublic: false,
      blocked: true,
      eligibility: { id: idA, isActive: false, categoryId: null },
    });
  });

  it('a saved hidden photo keeps its numbered slot and never blocks', () => {
    const draft: seam.HomeReelDraft = {
      rotationEnabled: false,
      removedReelOnlyFrameIds: [],
      frames: [galFrame(idB), { source: 'reel-only', frameId: reelOnlyId, alt: 'Studio portrait' }],
    };
    const pending = seam.resolveReelGallerySelection({
      id: idB,
      read: unconfirmed,
      saved: { isPublic: false },
    });
    expect(pending).toEqual({
      photo: null,
      isPublic: false,
      blocked: false,
      eligibility: { id: idB, isActive: false, categoryId: null },
    });
    const confirmedHidden = seam.resolveReelGallerySelection({
      id: idB,
      read: confirmed(hiddenB),
      saved: { isPublic: false },
    });
    expect(confirmedHidden.blocked).toBe(false);
    expect(confirmedHidden.isPublic).toBe(false);
    expect(seam.reelGalleryPositions(draft.frames).get(idB)).toBe(1);
    const eligibility = confirmedHidden.eligibility ? [confirmedHidden.eligibility] : [];
    expect(seam.firstEligibleReelPick(draft, eligibility)).toBe(`reel-only:${reelOnlyId}`);
    expect(seam.reelFramingMode(draft, eligibility, `gallery:${idB}`)).toBe('inactive');
  });

  it('maps by-ID query results and only confirmed non-public or 404 blocks new picks', () => {
    expect(seam.reelGalleryPhotoRead(undefined)).toEqual(unconfirmed);
    expect(seam.reelGalleryPhotoRead({ data: { ok: true, data: publicA } })).toEqual(
      confirmed(publicA)
    );
    expect(
      seam.reelGalleryPhotoRead({ data: { ok: false, status: 404, message: 'Photo not found.' } })
    ).toEqual(missing);
    expect(
      seam.reelGalleryPhotoRead({ data: { ok: false, status: 500, message: 'Server error.' } })
    ).toEqual(unconfirmed);
    expect(seam.reelGalleryPhotoRead({ data: { ok: true, data: publicA }, isError: true })).toEqual(
      unconfirmed
    );

    const reads = new Map<string, seam.ReelGalleryPhotoRead>([
      ['new-pending', unconfirmed],
      ['new-inactive', confirmed(hiddenB)],
      ['new-missing', missing],
      ['new-error', unconfirmed],
      ['saved-hidden', confirmed(hiddenB)],
      ['public-saved', confirmed(publicA)],
    ]);
    const blockerIds = seam.reelGalleryBlockerIds({
      draftGalleryIds: [
        'new-pending',
        'new-inactive',
        'new-missing',
        'new-error',
        'saved-hidden',
        'public-saved',
      ],
      savedGalleryIds: ['saved-hidden', 'public-saved'],
      reads,
    });
    expect(blockerIds).toEqual(['new-inactive', 'new-missing']);
    expect(blockerIds).not.toContain('new-pending');
    expect(blockerIds).not.toContain('saved-hidden');
  });

  it('keeps the latest confirmed eligibility across a failed refresh', () => {
    const evidence = seam.mergeReelGalleryEvidence({}, new Map([[idA, confirmed(publicA)]]));
    expect(evidence[idA]).toEqual(confirmed(publicA));
    const hiddenEvidence = seam.mergeReelGalleryEvidence(
      evidence,
      new Map([[idA, confirmed(hiddenB)]])
    );
    expect(hiddenEvidence[idA]).toEqual(confirmed(hiddenB));
    const afterFailure = seam.mergeReelGalleryEvidence(
      hiddenEvidence,
      new Map([[idA, unconfirmed]])
    );
    expect(afterFailure).toBe(hiddenEvidence);
    expect(afterFailure[idA]).toEqual(confirmed(hiddenB));
    const effective = seam.effectiveReelGalleryRead(unconfirmed, afterFailure[idA]);
    expect(effective).toEqual(confirmed(hiddenB));
    expect(
      seam.resolveReelGallerySelection({ id: idA, read: effective, retained: publicA })
    ).toEqual({
      photo: hiddenB,
      isPublic: false,
      blocked: true,
      eligibility: hiddenB,
    });
    // A confirmed 404 also survives a failed refresh and keeps blocking.
    const missingEvidence = seam.mergeReelGalleryEvidence(
      hiddenEvidence,
      new Map([[idA, missing]])
    );
    expect(missingEvidence[idA]).toEqual(missing);
    expect(seam.effectiveReelGalleryRead(unconfirmed, missingEvidence[idA])).toEqual(missing);
    const missingResolution = seam.resolveReelGallerySelection({
      id: idA,
      read: missing,
      retained: publicA,
    });
    expect(missingResolution.isPublic).toBe(false);
    expect(missingResolution.blocked).toBe(true);
    // A fresh public confirmation replaces the stored evidence.
    const publicAgain = seam.mergeReelGalleryEvidence(
      missingEvidence,
      new Map([[idA, confirmed(publicA)]])
    );
    expect(seam.effectiveReelGalleryRead(unconfirmed, publicAgain[idA])).toEqual(
      confirmed(publicA)
    );
    expect(
      seam.resolveReelGallerySelection({ id: idA, read: confirmed(publicA), retained: publicA })
        .blocked
    ).toBe(false);
  });

  it('prefers the saved frame isPublic fallback over retained metadata', () => {
    expect(
      seam.resolveReelGallerySelection({
        id: idA,
        read: unconfirmed,
        retained: publicA,
        saved: { isPublic: false },
      })
    ).toEqual({
      photo: publicA,
      isPublic: false,
      blocked: false,
      eligibility: { id: idA, isActive: false, categoryId: null },
    });
    const savedPublic = seam.resolveReelGallerySelection({
      id: idA,
      read: unconfirmed,
      retained: hiddenB,
      saved: { isPublic: true },
    });
    expect(savedPublic.isPublic).toBe(true);
    expect(savedPublic.eligibility).toEqual({ id: idA, isActive: true, categoryId: idA });
    const savedHiddenMissing = seam.resolveReelGallerySelection({
      id: idA,
      read: missing,
      retained: publicA,
      saved: { isPublic: false },
    });
    expect(savedHiddenMissing.isPublic).toBe(false);
    expect(savedHiddenMissing.blocked).toBe(false);
    expect(savedHiddenMissing.eligibility).toEqual({
      id: idA,
      isActive: false,
      categoryId: null,
    });
    // A saved frame whose Gallery photo is gone is missing, not public, and
    // still never blocks retaining its slot.
    const savedPublicNowMissing = seam.resolveReelGallerySelection({
      id: idA,
      read: missing,
      retained: publicA,
      saved: { isPublic: true },
    });
    expect(savedPublicNowMissing).toEqual({
      photo: publicA,
      isPublic: false,
      blocked: false,
      eligibility: { id: idA, isActive: false, categoryId: null },
    });
  });

  it('saved hidden wins over stale cached public in both Discard failure orderings', () => {
    const savedAt = 200;
    const savedHidden = seam.discardReelEdits(
      adminHomeReelSchema.parse({
        rotationEnabled: false,
        frames: [
          {
            ...galleryFrame(2, idB, false),
            framing: { x: 0.25, y: 0.5, zoom: 1.6 },
          },
        ],
      })
    ).draft;
    // Discard preserves the saved slot and crop.
    expect(savedHidden.frames).toEqual([
      {
        source: 'gallery',
        galleryPhotoId: idB,
        framing: { x: 0.25, y: 0.5, zoom: 1.6 },
      },
    ]);
    expect(seam.reelGalleryPositions(savedHidden.frames).get(idB)).toBe(1);
    const saved = { isPublic: false };
    const stalePublicCache: seam.ReelGalleryQueryRead = {
      data: { ok: true, data: publicB },
      dataUpdatedAt: 100,
    };
    const staleConfirmed: seam.ReelGalleryPhotoRead = {
      status: 'confirmed',
      photo: publicB,
      observedAt: 100,
    };

    // Ordering 1: the refresh failed before Discard, leaving prior public
    // evidence older than the newer saved hidden baseline.
    const failedBefore: seam.ReelGalleryQueryRead = {
      data: { ok: false, status: 500, message: 'Server error.' },
      dataUpdatedAt: 150,
    };
    const failedBeforeRead = seam.reelGalleryPhotoRead(failedBefore, { freshAfter: savedAt });
    expect(failedBeforeRead).toEqual(unconfirmed);
    const effectiveBefore = seam.effectiveReelGalleryRead(failedBeforeRead, staleConfirmed, {
      freshAfter: savedAt,
    });
    expect(effectiveBefore).toEqual(unconfirmed);
    expect(seam.resolveReelGallerySelection({ id: idB, read: effectiveBefore, saved })).toEqual({
      photo: null,
      isPublic: false,
      blocked: false,
      eligibility: { id: idB, isActive: false, categoryId: null },
    });

    // Ordering 2: Discard happened while the stale cached public DTO was
    // still the query's success data; the refresh fails afterwards.
    const staleRead = seam.reelGalleryPhotoRead(stalePublicCache, { freshAfter: savedAt });
    expect(staleRead).toEqual(unconfirmed);
    const staleMerged = seam.mergeReelGalleryEvidence({}, new Map([[idB, staleRead]]));
    expect(staleMerged).toEqual({});
    const failedAfter: seam.ReelGalleryQueryRead = {
      data: { ok: false, status: 500, message: 'Server error.' },
      dataUpdatedAt: 250,
    };
    const failedAfterRead = seam.reelGalleryPhotoRead(failedAfter, { freshAfter: savedAt });
    expect(failedAfterRead).toEqual(unconfirmed);
    const effectiveAfter = seam.effectiveReelGalleryRead(failedAfterRead, staleMerged[idB], {
      freshAfter: savedAt,
    });
    expect(effectiveAfter).toEqual(unconfirmed);
    const afterResolution = seam.resolveReelGallerySelection({
      id: idB,
      read: effectiveAfter,
      saved,
    });
    expect(afterResolution.isPublic).toBe(false);
    expect(afterResolution.blocked).toBe(false);
    expect(afterResolution.eligibility).toEqual({
      id: idB,
      isActive: false,
      categoryId: null,
    });
  });

  it('a fresh public confirmation clears retained hidden state while prior evidence survives failure', () => {
    const savedAt = 200;
    const freshPublic = seam.reelGalleryPhotoRead(
      { data: { ok: true, data: publicB }, dataUpdatedAt: 300 },
      { freshAfter: savedAt }
    );
    expect(freshPublic).toEqual({
      status: 'confirmed',
      photo: publicB,
      observedAt: 300,
    });
    expect(
      seam.resolveReelGallerySelection({
        id: idB,
        read: freshPublic,
        saved: { isPublic: false },
      })
    ).toEqual({
      photo: publicB,
      isPublic: true,
      blocked: false,
      eligibility: publicB,
    });
    const evidence = seam.mergeReelGalleryEvidence({}, new Map([[idB, freshPublic]]));
    expect(evidence[idB]).toEqual(freshPublic);
    const failed = seam.reelGalleryPhotoRead(
      { data: { ok: false, status: 500, message: 'Server error.' }, dataUpdatedAt: 400 },
      { freshAfter: savedAt }
    );
    expect(failed).toEqual(unconfirmed);
    expect(seam.effectiveReelGalleryRead(failed, evidence[idB], { freshAfter: savedAt })).toEqual(
      freshPublic
    );
  });

  it('only a confirmed hidden/missing new pick blocks; unconfirmed stays unblocked and retryable', () => {
    const savedAt = 200;
    const failedQuery: seam.ReelGalleryQueryRead = {
      data: { ok: false, status: 500, message: 'Server error.' },
      dataUpdatedAt: 250,
    };
    const failedRead = seam.reelGalleryPhotoRead(failedQuery, { freshAfter: savedAt });
    expect(failedRead).toEqual(unconfirmed);
    expect(
      seam.reelGalleryBlockerIds({
        draftGalleryIds: [idB],
        savedGalleryIds: [],
        reads: new Map([[idB, failedRead]]),
      })
    ).toEqual([]);
    expect(
      seam.reelGalleryRetryableIds({
        selectedIds: [idB],
        reads: new Map([[idB, failedQuery]]),
      })
    ).toEqual([idB]);

    const confirmedHidden = seam.reelGalleryPhotoRead(
      { data: { ok: true, data: hiddenB }, dataUpdatedAt: 300 },
      { freshAfter: savedAt }
    );
    expect(confirmedHidden).toEqual({
      status: 'confirmed',
      photo: hiddenB,
      observedAt: 300,
    });
    expect(
      seam.reelGalleryBlockerIds({
        draftGalleryIds: [idB],
        savedGalleryIds: [],
        reads: new Map([[idB, confirmedHidden]]),
      })
    ).toEqual([idB]);
    const confirmedMissing = seam.reelGalleryPhotoRead(
      { data: { ok: false, status: 404, message: 'Photo not found.' }, dataUpdatedAt: 300 },
      { freshAfter: savedAt }
    );
    expect(confirmedMissing).toEqual({ status: 'missing', observedAt: 300 });
    expect(
      seam.reelGalleryBlockerIds({
        draftGalleryIds: [idB],
        savedGalleryIds: [],
        reads: new Map([[idB, confirmedMissing]]),
      })
    ).toEqual([idB]);
  });

  it('preserves fresh confirmed hidden evidence across a failed refresh', () => {
    const savedAt = 200;
    const freshHidden = seam.reelGalleryPhotoRead(
      { data: { ok: true, data: hiddenB }, dataUpdatedAt: 300 },
      { freshAfter: savedAt }
    );
    const evidence = seam.mergeReelGalleryEvidence({}, new Map([[idB, freshHidden]]));
    const failed = seam.reelGalleryPhotoRead(
      { data: { ok: false, status: 500, message: 'Server error.' }, dataUpdatedAt: 400 },
      { freshAfter: savedAt }
    );
    const afterFailure = seam.mergeReelGalleryEvidence(evidence, new Map([[idB, failed]]));
    expect(afterFailure).toBe(evidence);
    expect(
      seam.effectiveReelGalleryRead(failed, afterFailure[idB], { freshAfter: savedAt })
    ).toEqual(freshHidden);
    expect(
      seam.reelGalleryBlockerIds({
        draftGalleryIds: [idB],
        savedGalleryIds: [],
        reads: new Map([[idB, freshHidden]]),
      })
    ).toEqual([idB]);
  });

  it('keeps last-known display metadata while saved eligibility uses saved state', () => {
    const savedAt = 300;
    const staleRead = seam.reelGalleryPhotoRead(
      { data: { ok: true, data: publicB }, dataUpdatedAt: 100 },
      { freshAfter: savedAt, persistedIds: new Set([idB]), id: idB }
    );
    expect(staleRead).toEqual(unconfirmed);
    const resolved = seam.resolveReelGallerySelection({
      id: idB,
      read: staleRead,
      display: publicB,
      saved: { isPublic: true },
    });
    expect(resolved.photo).toEqual(publicB);
    expect(resolved.isPublic).toBe(true);
    expect(resolved.blocked).toBe(false);
    expect(resolved.eligibility).toEqual({ id: idB, isActive: true, categoryId: idB });
    const hiddenSaved = seam.resolveReelGallerySelection({
      id: idB,
      read: staleRead,
      display: publicB,
      saved: { isPublic: false },
    });
    expect(hiddenSaved.photo).toEqual(publicB);
    expect(hiddenSaved.isPublic).toBe(false);
    expect(hiddenSaved.blocked).toBe(false);
    expect(hiddenSaved.eligibility).toEqual({ id: idB, isActive: false, categoryId: null });
    // Display metadata never changes fresh eligibility or a new-pick blocker.
    const hiddenPick = seam.resolveReelGallerySelection({
      id: idB,
      read: confirmed(hiddenB),
      display: publicB,
    });
    expect(hiddenPick.photo).toEqual(hiddenB);
    expect(hiddenPick.isPublic).toBe(false);
    expect(hiddenPick.blocked).toBe(true);
  });

  it('reads display metadata from cached query or evidence regardless of freshness', () => {
    const staleQuery: seam.ReelGalleryQueryRead = {
      data: { ok: true, data: publicB },
      dataUpdatedAt: 100,
    };
    expect(seam.reelGalleryDisplayPhoto(staleQuery)).toEqual(publicB);
    expect(
      seam.reelGalleryDisplayPhoto(
        { data: { ok: false, status: 500, message: 'Server error.' }, dataUpdatedAt: 300 },
        { status: 'confirmed', photo: publicB, observedAt: 100 }
      )
    ).toEqual(publicB);
    expect(
      seam.reelGalleryDisplayPhoto(
        { data: { ok: false, status: 404, message: 'Photo not found.' }, dataUpdatedAt: 300 },
        { status: 'missing', observedAt: 300 }
      )
    ).toBeNull();
  });

  it('scopes freshness to persisted IDs so cached inactive/404 blocks an unsaved re-pick after failure', () => {
    const savedAt = 300;
    const persistedIds = new Set([idA]);
    const cases: {
      query: seam.ReelGalleryQueryRead;
      expected: seam.ReelGalleryPhotoRead;
    }[] = [
      {
        query: { data: { ok: true, data: hiddenB }, dataUpdatedAt: 100 },
        expected: { status: 'confirmed', photo: hiddenB, observedAt: 100 },
      },
      {
        query: {
          data: { ok: false, status: 404, message: 'Photo not found.' },
          dataUpdatedAt: 100,
        },
        expected: { status: 'missing', observedAt: 100 },
      },
    ];
    for (const { query, expected } of cases) {
      const freshness = { freshAfter: savedAt, persistedIds, id: idB };
      const cached = seam.reelGalleryPhotoRead(query, freshness);
      expect(cached).toEqual(expected);
      const evidence = seam.mergeReelGalleryEvidence({}, new Map([[idB, cached]]));
      const failedQuery: seam.ReelGalleryQueryRead = {
        data: { ok: false, status: 500, message: 'Server error.' },
        dataUpdatedAt: 400,
      };
      const failedRead = seam.reelGalleryPhotoRead(failedQuery, freshness);
      expect(failedRead).toEqual(unconfirmed);
      const effective = seam.effectiveReelGalleryRead(failedRead, evidence[idB], freshness);
      expect(effective).toEqual(expected);
      const resolution = seam.resolveReelGallerySelection({
        id: idB,
        read: effective,
        retained: publicB,
      });
      expect(resolution.isPublic).toBe(false);
      expect(resolution.blocked).toBe(true);
      expect(
        seam.reelGalleryBlockerIds({
          draftGalleryIds: [idB],
          savedGalleryIds: [idA],
          reads: new Map([[idB, effective]]),
        })
      ).toEqual([idB]);
      expect(
        seam.reelGalleryRetryableIds({
          selectedIds: [idB],
          reads: new Map([[idB, failedQuery]]),
        })
      ).toEqual([idB]);
      // A transport failure also keeps the cached confirmation as evidence.
      const transportRead = seam.reelGalleryPhotoRead(
        { data: query?.data, isError: true, dataUpdatedAt: 500 },
        freshness
      );
      expect(transportRead).toEqual(unconfirmed);
      expect(seam.effectiveReelGalleryRead(transportRead, evidence[idB], freshness)).toEqual(
        expected
      );
    }
    // Persisted IDs still honor the cutoff: stale cached public cannot win.
    const persistedFreshness = { freshAfter: savedAt, persistedIds: new Set([idB]), id: idB };
    expect(
      seam.reelGalleryPhotoRead(
        { data: { ok: true, data: publicB }, dataUpdatedAt: 100 },
        persistedFreshness
      )
    ).toEqual(unconfirmed);
    expect(
      seam.effectiveReelGalleryRead(
        unconfirmed,
        { status: 'confirmed', photo: publicB, observedAt: 100 },
        persistedFreshness
      )
    ).toEqual(unconfirmed);
  });

  it('rejects mismatched stale display metadata but keeps matching display and fresh confirmation', () => {
    const replacedB = photo({
      id: idB,
      title: 'Replacement portrait',
      photoUrl: 'https://pub-test.r2.dev/gallery/b.jpg',
      updatedAt: '2026-09-01T00:00:00.000Z',
    });
    const savedB = { isPublic: true, photoUrl: replacedB.photoUrl };
    const mismatched = seam.resolveReelGallerySelection({
      id: idB,
      read: unconfirmed,
      retained: publicB,
      display: publicB,
      saved: savedB,
    });
    expect(mismatched).toEqual({
      photo: null,
      isPublic: true,
      blocked: false,
      eligibility: { id: idB, isActive: true, categoryId: idB },
    });
    // A matching saved URL still accepts the cached display metadata.
    const matching = seam.resolveReelGallerySelection({
      id: idB,
      read: unconfirmed,
      retained: publicB,
      display: publicB,
      saved: { isPublic: true, photoUrl: publicB.photoUrl },
    });
    expect(matching.photo).toEqual(publicB);
    expect(matching.isPublic).toBe(true);
    // An unsaved new pick keeps retained metadata without a saved URL to compare.
    const unsaved = seam.resolveReelGallerySelection({
      id: idB,
      read: unconfirmed,
      retained: publicB,
    });
    expect(unsaved.photo).toEqual(publicB);
    // A genuinely newer confirmed DTO wins despite its URL differing.
    const fresh = seam.resolveReelGallerySelection({
      id: idB,
      read: confirmed(replacedB),
      retained: publicB,
      display: publicB,
      saved: savedB,
    });
    expect(fresh.photo).toEqual(replacedB);
    expect(fresh.isPublic).toBe(true);
    expect(fresh.blocked).toBe(false);
    expect(fresh.eligibility).toEqual(replacedB);
    // Saved hidden eligibility is unchanged when stale display is rejected.
    const hiddenMismatch = seam.resolveReelGallerySelection({
      id: idB,
      read: unconfirmed,
      display: publicB,
      saved: { isPublic: false, photoUrl: replacedB.photoUrl },
    });
    expect(hiddenMismatch.photo).toBeNull();
    expect(hiddenMismatch.isPublic).toBe(false);
    expect(hiddenMismatch.blocked).toBe(false);
    expect(hiddenMismatch.eligibility).toEqual({ id: idB, isActive: false, categoryId: null });
  });

  it('offers retry only for failed reads, never for a confirmed 404 or pending read', () => {
    const reads = new Map<string, seam.ReelGalleryQueryRead>([
      ['transport', { isError: true }],
      ['server-error', { data: { ok: false, status: 500, message: 'Server error.' } }],
      ['not-found', { data: { ok: false, status: 404, message: 'Photo not found.' } }],
      ['confirmed', { data: { ok: true, data: publicA } }],
      ['pending', undefined],
    ]);
    expect(
      seam.reelGalleryRetryableIds({
        selectedIds: ['transport', 'server-error', 'not-found', 'confirmed', 'pending'],
        reads,
      })
    ).toEqual(['transport', 'server-error']);
  });
});
