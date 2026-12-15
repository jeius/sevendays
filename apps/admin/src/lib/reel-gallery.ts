import type { GalleryPhoto, GalleryPhotoPage } from '@sevendays/types';

// #394: the eligible Gallery collection served as 12-row pages. Projection
// only: first six for the inline preview, every loaded unique photo in
// server order for the dialog, and the eligible total for counts/paging.
export type ReelGalleryView = {
  inline: GalleryPhoto[];
  loaded: GalleryPhoto[];
  total: number;
};

export function reelGalleryView(pages: readonly GalleryPhotoPage[]): ReelGalleryView {
  const total = pages.length > 0 ? (pages[pages.length - 1]?.total ?? 0) : 0;
  const seen = new Set<string>();
  const loaded: GalleryPhoto[] = [];
  for (const page of pages) {
    for (const photo of page.items) {
      if (seen.has(photo.id)) {
        continue;
      }
      seen.add(photo.id);
      loaded.push(photo);
    }
  }
  return { inline: loaded.slice(0, 6), loaded, total };
}
