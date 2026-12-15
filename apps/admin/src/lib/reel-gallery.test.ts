import { galleryPhotoSchema, type GalleryPhoto, type GalleryPhotoPage } from '@sevendays/types';
import { describe, expect, it } from 'vitest';
import { reelGalleryView } from './reel-gallery';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STAMP = '2026-08-31T00:00:00.000Z';

function photo(n: number): GalleryPhoto {
  return galleryPhotoSchema.parse({
    id: uuid(n),
    title: `Gallery photo ${n}`,
    caption: null,
    categoryId: uuid(900),
    position: n,
    isActive: true,
    photoUrl: `https://pub-test.r2.dev/gallery/${n}.jpg`,
    createdAt: STAMP,
    updatedAt: STAMP,
  });
}

function pageOf(items: GalleryPhoto[], page: number, total: number): GalleryPhotoPage {
  return { items, page, pageSize: 12, total };
}

describe('reelGalleryView', () => {
  it('full collection starts with the inline picks', () => {
    const first = pageOf(
      Array.from({ length: 12 }, (_, index) => photo(index + 1)),
      1,
      25
    );
    const second = pageOf(
      Array.from({ length: 12 }, (_, index) => photo(index + 13)),
      2,
      25
    );
    const third = pageOf([photo(25)], 3, 25);

    const view = reelGalleryView([first, second, third]);
    expect(view.inline).toEqual(first.items.slice(0, 6));
    expect(view.loaded.slice(0, 12)).toEqual(first.items);
    expect(view.loaded).toHaveLength(25);
    expect(view.total).toBe(25);

    // Replaying a page (scroll/focus races can re-deliver one) never
    // duplicates its photos and keeps server order.
    const replayed = reelGalleryView([first, second, third, second]);
    expect(replayed.loaded).toHaveLength(25);
    expect(new Set(replayed.loaded.map((item) => item.id)).size).toBe(25);
    expect(replayed.loaded.map((item) => item.id)).toEqual(
      [...first.items, ...second.items, ...third.items].map((item) => item.id)
    );
    expect(replayed.total).toBe(25);
  });

  it('caps the inline preview at six for 0, 6 and 7 photo collections', () => {
    const empty = reelGalleryView([pageOf([], 1, 0)]);
    expect(empty.inline).toHaveLength(0);
    expect(empty.loaded).toHaveLength(0);
    expect(empty.total).toBe(0);

    const sixItems = Array.from({ length: 6 }, (_, index) => photo(index + 1));
    const six = reelGalleryView([pageOf(sixItems, 1, 6)]);
    expect(six.inline).toHaveLength(6);
    expect(six.inline).toEqual(sixItems);
    expect(six.loaded).toHaveLength(6);
    expect(six.total).toBe(6);

    const sevenItems = Array.from({ length: 7 }, (_, index) => photo(index + 1));
    const seven = reelGalleryView([pageOf(sevenItems, 1, 7)]);
    expect(seven.inline).toHaveLength(6);
    expect(seven.inline).toEqual(sevenItems.slice(0, 6));
    expect(seven.loaded).toHaveLength(7);
    expect(seven.total).toBe(7);
  });

  it('an absent page list is an empty collection', () => {
    expect(reelGalleryView([])).toEqual({ inline: [], loaded: [], total: 0 });
  });

  it('deduplicates within a page and keeps the first occurrence in server order', () => {
    const first = photo(1);
    const second = photo(2);
    const third = photo(3);
    const view = reelGalleryView([
      pageOf([first, second, first], 1, 3),
      pageOf([third, second], 2, 3),
    ]);
    expect(view.loaded.map((item) => item.id)).toEqual([first.id, second.id, third.id]);
    expect(view.inline).toEqual([first, second, third]);
    expect(view.total).toBe(3);
  });
});
