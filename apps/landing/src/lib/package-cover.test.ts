import type { CoverImageRead } from '@sevendays/types';
import { describe, expect, it } from 'vitest';
import { responsiveImageAttrs } from './landing-image';
import { packageCoverImage } from './package-cover';

// Task 1's converted wire shape: a 2048x1536 source with 800/1600/2048
// WebP candidates and the capped 1600 candidate as the default `src`
// (coverImageUrl stays the legacy-compatible field, carrying the same URL).
const originalUrl = 'https://media.example.test/covers/pkg-original.jpg';
const u800 = 'https://media.example.test/covers/pkg-800.webp';
const u1600 = 'https://media.example.test/covers/pkg-1600.webp';
const u2048 = 'https://media.example.test/covers/pkg-2048.webp';

const coverImage: CoverImageRead = {
  src: u1600,
  width: 1600,
  height: 1200,
  srcset: [
    { src: u800, width: 800, height: 600 },
    { src: u1600, width: 1600, height: 1200 },
    { src: u2048, width: 2048, height: 1536 },
  ],
};

const converted = { coverImageUrl: u1600, coverImage };

function requireCover(
  pkg: Parameters<typeof packageCoverImage>[0],
  slot: Parameters<typeof packageCoverImage>[1]
) {
  const image = packageCoverImage(pkg, slot);
  if (!image) throw new Error(`expected a cover for ${slot}`);
  return image;
}

describe('packageCoverImage (#411 responsive Service Package covers)', () => {
  it('uses real candidate geometry for each slot', () => {
    const expectedSrcSet = `${u800} 800w, ${u1600} 1600w, ${u2048} 2048w`;

    const catalog = responsiveImageAttrs(requireCover(converted, 'catalog'));
    expect(catalog.srcSet).toBe(expectedSrcSet);
    expect(catalog.src).toBe(u1600);
    expect(catalog.loading).toBe('lazy');
    expect(catalog.width).toBe(1600);
    expect(catalog.height).toBe(1200);
    expect(catalog.sizes).toBe(
      '(min-width: 1024px) 476px, (min-width: 640px) calc(50vw - 36px), calc(100vw - 48px)'
    );
    expect(catalog.srcSet).not.toContain(originalUrl);
    expect(catalog.src).not.toBe(originalUrl);

    const detail = responsiveImageAttrs(requireCover(converted, 'detail'));
    expect(detail.srcSet).toBe(expectedSrcSet);
    expect(detail.src).toBe(u1600);
    expect(detail.loading).toBe('lazy');
    expect(detail.width).toBe(1600);
    expect(detail.height).toBe(1200);
    expect(detail.sizes).toBe(
      '(min-width: 1024px) 586px, (min-width: 768px) calc(60vw - 29px), calc(100vw - 48px)'
    );

    const home = responsiveImageAttrs(requireCover(converted, 'home'));
    expect(home.srcSet).toBe(expectedSrcSet);
    expect(home.src).toBe(u1600);
    expect(home.loading).toBe('lazy');
    expect(home.width).toBe(1600);
    expect(home.height).toBe(1200);
    expect(home.sizes).toBe(
      '(min-width: 1152px) 720px, (min-width: 1024px) calc(66.67vw - 48px), calc(100vw - 48px)'
    );

    const viewer = responsiveImageAttrs(requireCover(converted, 'viewer'));
    expect(viewer.srcSet).toBe(expectedSrcSet);
    expect(viewer.src).toBe(u1600);
    expect(viewer.loading).toBe('lazy');
    expect(viewer.width).toBe(1600);
    expect(viewer.height).toBe(1200);
    expect(viewer.sizes).toBe('100vw');

    // D10: a converted cover never renders its Original URL even when the
    // compatibility field still points at it.
    const withLegacyUrl = responsiveImageAttrs(
      requireCover({ coverImageUrl: originalUrl, coverImage }, 'catalog')
    );
    expect(withLegacyUrl.srcSet).toBe(expectedSrcSet);
    expect(withLegacyUrl.src).toBe(u1600);
    expect(withLegacyUrl.srcSet).not.toContain(originalUrl);
    expect(withLegacyUrl.src).not.toBe(originalUrl);
  });

  it('URL-only and empty covers still render', () => {
    const legacy = packageCoverImage({ coverImageUrl: originalUrl }, 'catalog');
    expect(legacy).toEqual({ src: originalUrl });
    if (!legacy) throw new Error('expected a legacy cover');
    const attrs = responsiveImageAttrs(legacy);
    expect(attrs).toMatchObject({ src: originalUrl, loading: 'lazy' });
    expect(attrs).not.toHaveProperty('width');
    expect(attrs).not.toHaveProperty('height');
    expect(attrs).not.toHaveProperty('srcSet');
    expect(attrs).not.toHaveProperty('sizes');

    expect(packageCoverImage({ coverImageUrl: originalUrl, coverImage: null }, 'detail')).toEqual({
      src: originalUrl,
    });
    expect(packageCoverImage({ coverImageUrl: originalUrl, coverImage: null }, 'home')).toEqual({
      src: originalUrl,
    });
    expect(packageCoverImage({ coverImageUrl: originalUrl, coverImage: null }, 'viewer')).toEqual({
      src: originalUrl,
    });

    expect(packageCoverImage({ coverImageUrl: null, coverImage: null }, 'catalog')).toBeNull();
    expect(packageCoverImage({ coverImageUrl: null }, 'catalog')).toBeNull();
    expect(packageCoverImage({ coverImageUrl: '', coverImage: null }, 'detail')).toBeNull();
    expect(packageCoverImage({ coverImageUrl: null, coverImage: null }, 'viewer')).toBeNull();
  });
});

describe('packageCoverImage private media selector URLs (#445 Task 2)', () => {
  const site = 'https://sevendays-dev-landing.sevendays-nonprod.workers.dev';
  const id = '00000000-0000-4000-8000-000000000000';
  const mediaUrl = (width: number) => `${site}/media/package-cover/${id}?width=${width}`;
  const privateCover: CoverImageRead = {
    src: mediaUrl(1600),
    width: 1600,
    height: 1200,
    srcset: [
      { src: mediaUrl(800), width: 800, height: 600 },
      { src: mediaUrl(1600), width: 1600, height: 1200 },
      { src: mediaUrl(2048), width: 2048, height: 1536 },
    ],
  };

  it('preserves the exact query-bearing candidate URLs, selected default and every width', () => {
    const image = requireCover(
      { coverImageUrl: mediaUrl(1600), coverImage: privateCover },
      'detail'
    );
    const attrs = responsiveImageAttrs(image);
    expect(attrs.src).toBe(mediaUrl(1600));
    expect(attrs.srcSet).toBe(
      `${mediaUrl(800)} 800w, ${mediaUrl(1600)} 1600w, ${mediaUrl(2048)} 2048w`
    );
    expect(attrs.width).toBe(1600);
    expect(attrs.height).toBe(1200);
    expect(attrs.sizes).toBe(
      '(min-width: 1024px) 586px, (min-width: 768px) calc(60vw - 29px), calc(100vw - 48px)'
    );
  });

  it('keeps a legacy private media URL (no candidates) and null (missing original) intact', () => {
    expect(packageCoverImage({ coverImageUrl: mediaUrl(1600) }, 'catalog')).toEqual({
      src: mediaUrl(1600),
    });
    expect(packageCoverImage({ coverImageUrl: null, coverImage: null }, 'catalog')).toBeNull();
  });
});
