import { adminHomeReelSchema, galleryPhotoSchema } from '@sevendays/types';
import { describe, expect, it } from 'vitest';
// biome-ignore lint/performance/noNamespaceImport: the plan pins the `seam.*` handle (house light-entity-state pattern)
import * as seam from './home-reel-state';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const idA = uuid(1);
const idB = uuid(2);
const idC = uuid(3);
const STAMP = '2026-08-31T00:00:00.000Z';

function frame(n: number, galleryPhotoId: string, isPublic: boolean) {
  return {
    id: uuid(10 + n),
    photoUrl: `https://pub-test.r2.dev/gallery/${n}.jpg`,
    title: `Frame ${n}`,
    galleryPhotoId,
    isPublic,
  };
}

const reelABC = adminHomeReelSchema.parse({
  rotationEnabled: true,
  frames: [frame(1, idA, true), frame(2, idB, false), frame(3, idC, true)],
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

describe('draftFromReel (read → draft)', () => {
  it('keeps a hidden middle pick and the saved flag, in order', () => {
    expect(seam.draftFromReel(reelABC)).toEqual({
      rotationEnabled: true,
      galleryPhotoIds: [idA, idB, idC],
    });
  });

  it('empty reel → off with no ids', () => {
    expect(seam.draftFromReel(emptyReel)).toEqual({
      rotationEnabled: false,
      galleryPhotoIds: [],
    });
  });
});

describe('reorderHomeReelDraft', () => {
  const draft: seam.HomeReelDraft = {
    rotationEnabled: true,
    galleryPhotoIds: [idA, idB, idC],
  };

  it('moving C onto A yields [C, A, B] and keeps the toggle', () => {
    expect(seam.reorderHomeReelDraft(draft, idC, idA)).toEqual({
      rotationEnabled: true,
      galleryPhotoIds: [idC, idA, idB],
    });
  });

  it('leaves the incoming draft alone', () => {
    seam.reorderHomeReelDraft(draft, idC, idA);
    expect(draft).toEqual({ rotationEnabled: true, galleryPhotoIds: [idA, idB, idC] });
  });

  it('is a no-op for equal ids', () => {
    expect(seam.reorderHomeReelDraft(draft, idA, idA)).toEqual(draft);
  });

  it('is a no-op for unknown ids', () => {
    expect(seam.reorderHomeReelDraft(draft, uuid(99), idA)).toEqual(draft);
    expect(seam.reorderHomeReelDraft(draft, idA, uuid(99))).toEqual(draft);
  });
});

describe('isHomeReelDraftDirty', () => {
  const saved: seam.HomeReelDraft = { rotationEnabled: false, galleryPhotoIds: [idA, idB] };

  it('equal snapshot → not dirty', () => {
    expect(
      seam.isHomeReelDraftDirty(saved, { rotationEnabled: false, galleryPhotoIds: [idA, idB] })
    ).toBe(false);
  });

  it('toggle-only edit → dirty', () => {
    expect(
      seam.isHomeReelDraftDirty({ rotationEnabled: true, galleryPhotoIds: [idA, idB] }, saved)
    ).toBe(true);
  });

  it('order-only edit → dirty', () => {
    expect(
      seam.isHomeReelDraftDirty({ rotationEnabled: false, galleryPhotoIds: [idB, idA] }, saved)
    ).toBe(true);
  });

  it('membership edit → dirty', () => {
    expect(
      seam.isHomeReelDraftDirty({ rotationEnabled: false, galleryPhotoIds: [idA] }, saved)
    ).toBe(true);
  });
});

describe('firstEligibleReelPick', () => {
  it('[hidden, publicA, publicB] → publicA', () => {
    const draft: seam.HomeReelDraft = {
      rotationEnabled: true,
      galleryPhotoIds: [idB, idA, idC],
    };
    expect(seam.firstEligibleReelPick(draft, [hiddenB, publicA, publicC])).toBe(idA);
  });

  it('returns null when none are eligible', () => {
    const draft: seam.HomeReelDraft = {
      rotationEnabled: true,
      galleryPhotoIds: [idB],
    };
    expect(seam.firstEligibleReelPick(draft, [hiddenB])).toBeNull();
    expect(
      seam.firstEligibleReelPick({ rotationEnabled: true, galleryPhotoIds: [] }, [])
    ).toBeNull();
  });

  it('skips ids absent from the Gallery read', () => {
    const draft: seam.HomeReelDraft = {
      rotationEnabled: false,
      galleryPhotoIds: [uuid(42), idA],
    };
    expect(seam.firstEligibleReelPick(draft, [publicA, publicB])).toBe(idA);
  });
});
