import type { PublicGalleryPhoto } from '@sevendays/types';
import { GALLERY_ALT_FALLBACK } from './viewer';

// The hero studio reel's frame model (#366): the hero photograph leads,
// then up to the first four live gallery photos in payload order. The alt
// law is the wall's own (title verbatim, the shared fallback otherwise),
// so the reel never invents copy the gallery doesn't carry.
export interface HomeReelFrame {
  id: string;
  src: string;
  alt: string;
}

export function buildHomeReelFrames(
  photos: readonly PublicGalleryPhoto[],
  hero: { src: string; alt: string }
): HomeReelFrame[] {
  return [
    { id: 'reel-hero', src: hero.src, alt: hero.alt },
    ...photos.slice(0, 4).map((p) => ({
      id: p.id,
      src: p.photoUrl,
      alt: p.title ?? GALLERY_ALT_FALLBACK,
    })),
  ];
}
