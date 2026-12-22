// The browser-facing landing image contract (#410, task 1): one <img>,
// policy-owned attributes, no invented URLs, no preload reliance. Markup
// tests render through React DOM server rendering in the Node runner and
// pin ONLY the isolated <img> start tag, so a React 19 hoisted preload
// <link> can never satisfy an image assertion.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { imageForUrl, responsiveImageAttrs } from '../lib/landing-image';
import { HERO_PHOTO } from './home-copy';
import { LandingImage, type LandingImageProps } from './landing-image';

const set = {
  src: '/a.webp',
  sizes: '(max-width: 600px) 100vw, 50vw',
  candidates: [
    { src: '/a.webp', width: 400, height: 300 },
    { src: '/b.webp', width: 800, height: 600 },
  ],
} as const;

function parseImgTag(html: string): Record<string, string> {
  const match = /<img\b[^>]*>/i.exec(html);
  if (!match) throw new Error(`no <img> start tag in markup: ${html}`);
  const inner = match[0].replace(/^<\s*img\b/i, '').replace(/\/?>$/, '');
  const attrs: Record<string, string> = {};
  const attrPattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;
  for (const attrMatch of inner.matchAll(attrPattern)) {
    const name = attrMatch[1]?.toLowerCase();
    if (!name) continue;
    attrs[name] = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? '';
  }
  return attrs;
}

function renderLandingImage(props: LandingImageProps): {
  html: string;
  img: Record<string, string>;
} {
  const html = renderToStaticMarkup(createElement(LandingImage, props));
  return { html, img: parseImgTag(html) };
}

describe('LandingImage (#410, responsive image and priority contract)', () => {
  it('plain CMS image is lazy and honest', () => {
    const { html, img } = renderLandingImage({ image: { src: '/cms.jpg' }, alt: '' });
    expect(img).toMatchObject({ src: '/cms.jpg', alt: '', loading: 'lazy' });
    for (const key of ['width', 'height', 'srcset', 'sizes', 'fetchpriority']) {
      expect(img).not.toHaveProperty(key);
    }
    expect(html).not.toContain('rel="preload"');
  });

  it('priority is explicit', () => {
    const { img } = renderLandingImage({
      image: { src: '/cms.jpg' },
      alt: '',
      priority: true,
    });
    expect(img).toMatchObject({ loading: 'eager', fetchpriority: 'high' });
    expect(img).toMatchObject({ src: '/cms.jpg', alt: '' });
  });

  it('responsive default belongs to the set', () => {
    const { html, img } = renderLandingImage({ image: set, alt: 'Studio photograph' });
    expect(img).toMatchObject({
      src: '/a.webp',
      width: '400',
      height: '300',
      srcset: '/a.webp 400w, /b.webp 800w',
      sizes: '(max-width: 600px) 100vw, 50vw',
    });
    expect(html).not.toContain('/original.jpg');
    expect(() => responsiveImageAttrs({ ...set, src: '/original.jpg' })).toThrow();
    expect(() => responsiveImageAttrs({ ...set, sizes: ' ' })).toThrow();
    expect(() =>
      responsiveImageAttrs({ ...set, candidates: [set.candidates[0], set.candidates[0]] })
    ).toThrow();
  });

  it('responsive priority uses the matching candidate dimensions with eager loading', () => {
    const { img } = renderLandingImage({ image: set, alt: '', priority: true });
    expect(img).toMatchObject({
      src: '/a.webp',
      width: '400',
      height: '300',
      srcset: '/a.webp 400w, /b.webp 800w',
      sizes: '(max-width: 600px) 100vw, 50vw',
      loading: 'eager',
      fetchpriority: 'high',
    });
  });

  it('a responsive default matching a later candidate uses that candidate dimensions', () => {
    const attrs = responsiveImageAttrs({ ...set, src: '/b.webp' });
    expect(attrs).toMatchObject({
      src: '/b.webp',
      width: 800,
      height: 600,
      srcSet: '/a.webp 400w, /b.webp 800w',
      sizes: '(max-width: 600px) 100vw, 50vw',
      loading: 'lazy',
    });
    expect(attrs).not.toHaveProperty('fetchPriority');
  });

  it('an incomplete intrinsic pair on a plain URL renders neither dimension', () => {
    const widthOnly = renderLandingImage({ image: { src: '/cms.jpg', width: 400 }, alt: '' });
    expect(widthOnly.img).toMatchObject({ src: '/cms.jpg', loading: 'lazy' });
    expect(widthOnly.img).not.toHaveProperty('width');
    expect(widthOnly.img).not.toHaveProperty('height');

    const heightOnly = renderLandingImage({ image: { src: '/cms.jpg', height: 300 }, alt: '' });
    expect(heightOnly.img).not.toHaveProperty('width');
    expect(heightOnly.img).not.toHaveProperty('height');

    expect(responsiveImageAttrs({ src: '/cms.jpg', width: 400 })).not.toHaveProperty('width');
    expect(responsiveImageAttrs({ src: '/cms.jpg', width: 400 })).not.toHaveProperty('height');
  });

  it('a nonpositive intrinsic pair on a plain URL renders neither dimension', () => {
    const { img } = renderLandingImage({
      image: { src: '/cms.jpg', width: 400, height: 0 },
      alt: '',
    });
    expect(img).toMatchObject({ src: '/cms.jpg', loading: 'lazy' });
    expect(img).not.toHaveProperty('width');
    expect(img).not.toHaveProperty('height');

    expect(responsiveImageAttrs({ src: '/cms.jpg', width: 0, height: 300 })).not.toHaveProperty(
      'width'
    );
    expect(responsiveImageAttrs({ src: '/cms.jpg', width: -400, height: 300 })).not.toHaveProperty(
      'height'
    );
  });

  it('a complete intrinsic pair survives on a bare URL', () => {
    const { img } = renderLandingImage({
      image: { src: '/cms.jpg', width: 400, height: 300 },
      alt: '',
    });
    expect(img).toMatchObject({ src: '/cms.jpg', width: '400', height: '300', loading: 'lazy' });
    expect(img).not.toHaveProperty('srcset');
    expect(img).not.toHaveProperty('sizes');

    expect(responsiveImageAttrs({ src: '/cms.jpg', width: 400, height: 300 })).toMatchObject({
      src: '/cms.jpg',
      width: 400,
      height: 300,
      loading: 'lazy',
    });
  });

  it('a candidate with a zero dimension is invalid, not a plain URL', () => {
    expect(() =>
      responsiveImageAttrs({
        ...set,
        candidates: [{ src: '/a.webp', width: 0, height: 300 }, set.candidates[1]],
      })
    ).toThrow();
    expect(() =>
      responsiveImageAttrs({
        ...set,
        candidates: [{ src: '/a.webp', width: 400, height: 0 }, set.candidates[1]],
      })
    ).toThrow();
    expect(() =>
      responsiveImageAttrs({
        ...set,
        candidates: [set.candidates[0], { src: '/b.webp', width: 800, height: 0 }],
      })
    ).toThrow();
  });

  it('non-finite and non-integer candidate dimensions are invalid', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 400.5, -400]) {
      expect(() =>
        responsiveImageAttrs({
          ...set,
          candidates: [{ src: '/a.webp', width: bad, height: 300 }, set.candidates[1]],
        })
      ).toThrow();
    }
  });

  // #410 task 2: the six shipped local WebP fallbacks (plus the unchanged
  // logo) reserve their real intrinsic size by exact path; nothing else
  // gets invented dimensions.
  const knownLocalAssets = [
    ['/photos/cover_photo.webp', 2000, 1333],
    ['/photos/service-recovery.webp', 1600, 1063],
    ['/photos/service-framing.webp', 1600, 1067],
    ['/photos/service-id.webp', 1600, 2400],
    ['/photos/service-printing.webp', 1600, 1067],
    ['/photos/cover-portrait.webp', 1600, 2000],
    ['/photos/sd.png', 751, 492],
  ] as const;

  it('known local assets reserve their real size', () => {
    for (const [src, width, height] of knownLocalAssets) {
      expect(imageForUrl(src)).toEqual({ src, width, height });
    }
    expect(HERO_PHOTO).toBe('/photos/cover_photo.webp');
  });

  it('no basename guessing', () => {
    const remote = 'https://example.test/photos/service-id.webp';
    expect(imageForUrl(remote)).toEqual({ src: remote });
    expect(imageForUrl('/photos/service-id.jpg')).toEqual({ src: '/photos/service-id.jpg' });
    expect(imageForUrl('/photos/unknown.webp')).toEqual({ src: '/photos/unknown.webp' });
  });

  it('decorative logo', () => {
    const { img } = renderLandingImage({
      image: imageForUrl('/photos/sd.png'),
      alt: '',
      'aria-hidden': true,
    });
    expect(img).toMatchObject({
      alt: '',
      'aria-hidden': 'true',
      loading: 'lazy',
      width: '751',
      height: '492',
    });
  });

  it('renders one img without a wrapper', () => {
    const { html } = renderLandingImage({ image: { src: '/cms.jpg' }, alt: 'A photograph' });
    expect(html.match(/<img\b/gi)).toHaveLength(1);
    expect(html.trim().toLowerCase().startsWith('<img')).toBe(true);
  });
});
