// The hero marker contract (Checkpoint 1): the home hero carries an inert
// data-hero marker so later e2e selectors can pin `section[data-hero]`.
// Rendered through React DOM server rendering in the Node runner and pinned
// only on the first <section> start tag.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HomeFrame } from './home-composition';

describe('HomeFrame hero marker', () => {
  it('marks only the hero section with data-hero', () => {
    const html = renderToStaticMarkup(
      createElement(HomeFrame, {
        background: null,
        heading: 'H',
        copy: 'C',
        actions: null,
        featured: null,
        gallery: null,
        services: null,
        testimonials: null,
      })
    );

    const section = /<section\b[^>]*>/.exec(html)?.[0] ?? '';
    expect(section).toContain('data-hero=');
    expect(section).not.toContain('data-strip=');
    expect(html.match(/data-hero=/g)).toHaveLength(1);
  });
});
