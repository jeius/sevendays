import { describe, expect, it } from 'vitest';
import { ABOUT_ANCHOR_IDS, ABOUT_ANCHOR_SCROLL_MARGIN } from './about-anchors';

describe('About anchor vocabulary', () => {
  it('pins the two shareable About fragments without hash prefixes', () => {
    expect(ABOUT_ANCHOR_IDS).toEqual({ gallery: 'gallery', testimonials: 'testimonials' });
  });

  it('pins the 60px mobile and 56px desktop scroll margins', () => {
    expect(ABOUT_ANCHOR_SCROLL_MARGIN).toBe('scroll-mt-15 md:scroll-mt-14');
  });
});
