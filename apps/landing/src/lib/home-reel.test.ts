import type { PublicGalleryPhoto } from '@sevendays/types';
import { describe, expect, it } from 'vitest';
import { buildHomeReelFrames } from './home-reel';
import { GALLERY_ALT_FALLBACK } from './viewer';

let n = 0;
function photo(overrides: Partial<PublicGalleryPhoto> = {}): PublicGalleryPhoto {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    photoUrl: `https://pub-test.r2.dev/gallery/${String(n).padStart(12, '0')}.jpg`,
    title: `Photo ${n}`,
    caption: null,
    categoryId: '00000000-0000-4000-8000-000000000001',
    ...overrides,
  };
}

const HERO = { src: 'https://pub-test.r2.dev/hero.jpg', alt: 'The studio hero' };

describe('buildHomeReelFrames (#366)', () => {
  it('the hero frame leads, with id reel-hero and the given src/alt', () => {
    const frames = buildHomeReelFrames([], HERO);
    expect(frames[0]).toEqual({ id: 'reel-hero', src: HERO.src, alt: HERO.alt });
  });

  it('up to four gallery photos follow in payload order, src = photoUrl, title → alt verbatim, null title → the shared fallback', () => {
    const photos = [photo({ title: 'The last frame' }), photo({ title: null }), photo()];
    const frames = buildHomeReelFrames(photos, HERO);
    expect(frames.slice(1).map((f) => f.id)).toEqual(photos.map((p) => p.id));
    expect(frames.slice(1).map((f) => f.src)).toEqual(photos.map((p) => p.photoUrl));
    expect(frames[1]?.alt).toBe('The last frame');
    expect(frames[2]?.alt).toBe(GALLERY_ALT_FALLBACK);
    expect(frames[3]?.alt).toBe(photos[2]?.title);
  });

  it('caps at four photos, and an empty gallery returns just the hero', () => {
    const photos = [photo(), photo(), photo(), photo(), photo(), photo()];
    expect(buildHomeReelFrames(photos, HERO)).toHaveLength(5);
    expect(buildHomeReelFrames([], HERO)).toEqual([
      { id: 'reel-hero', src: HERO.src, alt: HERO.alt },
    ]);
  });
});
