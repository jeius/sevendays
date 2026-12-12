// The two shareable About fragments (#355): bare IDs, TanStack Link's
// `hash` prop supplies the `#`. One vocabulary consumed by the home CTAs
// and the About sections so the links and their targets cannot drift.
export const ABOUT_ANCHOR_IDS = {
  gallery: 'gallery',
  testimonials: 'testimonials',
} as const;

// Sticky-header compensation: 60px below md, 56px at md and up.
export const ABOUT_ANCHOR_SCROLL_MARGIN = 'scroll-mt-15 md:scroll-mt-14';
