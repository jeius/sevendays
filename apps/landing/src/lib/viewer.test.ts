import type { PublicGalleryPhoto } from '@sevendays/types';
import { describe, expect, it } from 'vitest';
import {
  COVER_CAROUSEL,
  COVER_RENDER,
  coverSlides,
  GALLERY_ALT_FALLBACK,
  MOSAIC_CAROUSEL,
  MOSAIC_CONTROLLER,
  photoSlides,
  slideAttrs,
  VIEWER_LABELS,
} from './viewer';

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

describe('photoSlides', () => {
  it('maps every photo to one slide, payload order and count preserved, src = photoUrl', () => {
    const photos = [photo(), photo(), photo()];
    const slides = photoSlides(photos);
    expect(slides).toHaveLength(3);
    expect(slides.map((s) => s.src)).toEqual(photos.map((p) => p.photoUrl));
  });

  it("title → alt verbatim (the wall's alt law); a null title falls back to 'Studio gallery photograph'", () => {
    const slides = photoSlides([photo({ title: 'The last frame' }), photo({ title: null })]);
    expect(slides[0]?.alt).toBe('The last frame');
    expect(slides[1]?.alt).toBe(GALLERY_ALT_FALLBACK);
    expect(GALLERY_ALT_FALLBACK).toBe('Studio gallery photograph');
  });

  it('empty photos → empty slides', () => {
    expect(photoSlides([])).toEqual([]);
  });

  it('captions: true + a non-null caption → description carries it', () => {
    const slides = photoSlides([photo({ caption: 'The first look, 2026' })], { captions: true });
    expect(slides[0]?.description).toBe('The first look, 2026');
  });

  it('captions: true + a null caption → description absent (the plugin renders no line)', () => {
    const slides = photoSlides([photo({ caption: null })], { captions: true });
    expect('description' in (slides[0] ?? {})).toBe(false);
  });

  it('captions: false → description never set, even when the photo carries one (the home law)', () => {
    const slides = photoSlides([photo({ caption: 'The first look, 2026' })]);
    expect('description' in (slides[0] ?? {})).toBe(false);
  });
});

describe('the pinned option vocabulary (#336 D5/D6)', () => {
  it('MOSAIC_CONTROLLER: backdrop-close ON (upstream defaults false, set explicitly), Esc ON, both pull-closes OFF', () => {
    expect(MOSAIC_CONTROLLER).toEqual({
      closeOnEscape: true,
      closeOnBackdropClick: true,
      closeOnPullUp: false,
      closeOnPullDown: false,
    });
  });

  it('MOSAIC_CAROUSEL: the wall loops (finite false) on the library defaults, preload 2, 16px padding, 30% spacing, contain', () => {
    expect(MOSAIC_CAROUSEL).toStrictEqual({
      finite: false,
      preload: 2,
      padding: '16px',
      spacing: '30%',
      imageFit: 'contain',
    });
  });

  it('VIEWER_LABELS: the three chrome strings', () => {
    expect(VIEWER_LABELS).toEqual({
      Previous: 'Previous photo',
      Next: 'Next photo',
      Close: 'Close photo viewer',
    });
  });
});

describe('coverSlides (the lone-image law, #336 D4/D5)', () => {
  it('a covered package maps to exactly one slide, src = coverImageUrl, alt = the package name, no title', () => {
    const slides = coverSlides({
      name: 'The Wedding Package',
      coverImageUrl: 'https://pub-test.r2.dev/covers/pkg.jpg',
    });
    expect(slides).toHaveLength(1);
    expect(slides[0]?.src).toBe('https://pub-test.r2.dev/covers/pkg.jpg');
    expect(slides[0]?.alt).toBe('The Wedding Package');
    expect('title' in (slides[0] ?? {})).toBe(false);
  });

  it('a null cover maps to ZERO slides, the placeholder is not a photograph (D4)', () => {
    expect(coverSlides({ name: 'The Wedding Package', coverImageUrl: null })).toEqual([]);
  });

  it('the cover slide never carries a description (the lone image has no caption law)', () => {
    const slides = coverSlides({
      name: 'The Wedding Package',
      coverImageUrl: 'https://pub-test.r2.dev/covers/pkg.jpg',
    });
    expect('description' in (slides[0] ?? {})).toBe(false);
  });

  it('cover zoom receives all widths', () => {
    const originalUrl = 'https://pub-test.r2.dev/covers/pkg-original.jpg';
    const u800 = 'https://pub-test.r2.dev/covers/pkg-800.webp';
    const u1600 = 'https://pub-test.r2.dev/covers/pkg-1600.webp';
    const u2048 = 'https://pub-test.r2.dev/covers/pkg-2048.webp';
    const slides = coverSlides({
      name: 'The Wedding Package',
      coverImageUrl: originalUrl,
      coverImage: {
        src: u1600,
        width: 1600,
        height: 1200,
        srcset: [
          { src: u800, width: 800, height: 600 },
          { src: u1600, width: 1600, height: 1200 },
          { src: u2048, width: 2048, height: 1536 },
        ],
      },
    });
    expect(slides).toHaveLength(1);
    const slide = slides[0];
    if (!slide) throw new Error('expected one cover slide');
    expect(slide.srcSet?.map((candidate) => candidate.width)).toEqual([800, 1600, 2048]);
    expect(slide.srcSet?.every((candidate) => candidate.width > 0 && candidate.height > 0)).toBe(
      true
    );
    expect(slide.width).toBe(2048);
    expect(slide.height).toBe(1536);
    expect(slide.src).toBe(u2048);
    expect(slide.alt).toBe('The Wedding Package');
    expect(slide.src).not.toBe(originalUrl);
    expect(slide.srcSet?.some((candidate) => candidate.src === originalUrl) ?? false).toBe(false);
    expect('title' in slide).toBe(false);
    expect('description' in slide).toBe(false);

    expect(coverSlides({ name: 'Empty package', coverImageUrl: null, coverImage: null })).toEqual(
      []
    );
  });
});

describe('the cover variant constants (#336 D4)', () => {
  it('COVER_CAROUSEL: the lone image cannot loop (finite true) on the shared defaults', () => {
    expect(COVER_CAROUSEL).toStrictEqual({
      finite: true,
      preload: 2,
      padding: '16px',
      spacing: '30%',
      imageFit: 'contain',
    });
  });

  it('COVER_RENDER: both arrows render null, the library’s named hide (no arrows at all)', () => {
    expect(COVER_RENDER.buttonPrev?.()).toBe(null);
    expect(COVER_RENDER.buttonNext?.()).toBe(null);
  });
});

// Task 1's candidate values, replayed through the viewer adapter (#410
// task 3): the library gets a candidate ARRAY, never an HTML srcset string
// or a sizes string (it derives viewer sizes itself).
const set = {
  src: '/a.webp',
  sizes: '(max-width: 600px) 100vw, 50vw',
  candidates: [
    { src: '/a.webp', width: 400, height: 300 },
    { src: '/b.webp', width: 800, height: 600 },
  ],
} as const;

describe('slideAttrs (the shared image policy, adapted for the library)', () => {
  it('plain slides reuse the wall URL; no false dimensions', () => {
    expect(slideAttrs({ src: '/cms.jpg' })).toStrictEqual({ src: '/cms.jpg' });
    expect(coverSlides({ name: 'Studio', coverImageUrl: null })).toEqual([]);
  });

  it('viewer gets a candidate array, not an HTML srcset or sizes', () => {
    expect(slideAttrs(set)).toStrictEqual({
      src: '/a.webp',
      width: 400,
      height: 300,
      srcSet: set.candidates,
    });
  });
});
