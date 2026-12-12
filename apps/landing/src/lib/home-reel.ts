import type { HomeReel } from '@sevendays/types';
import { GALLERY_ALT_FALLBACK } from './viewer';

// The homepage lead (#380 slice 1): the first eligible frame of the shared
// CMS-curated reel leads statically; an empty or failed read degrades to
// the built-in hero fallback only, never to a thrown loader/Suspense read
// and never rewriting the saved reel. The alt law is the gallery's own
// (title verbatim, the shared fallback otherwise).
export async function loadHomeReel(read: () => Promise<HomeReel>): Promise<HomeReel | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

export function resolveHomeReelLead(
  reel: HomeReel | null,
  fallback: { src: string; alt: string }
): { src: string; alt: string } {
  const first = reel?.frames[0];
  if (!first) return fallback;
  return { src: first.photoUrl, alt: first.title ?? GALLERY_ALT_FALLBACK };
}

/**
 * The broken-image transition (#380 final fix): a cached reel URL can
 * outlive its Gallery object inside the ADR-0025 cache window, so a failed
 * CURATED load falls back to the built-in image AND its alt. A failure of
 * the built-in itself never loops back (srcs equal → unchanged).
 */
export function leadAfterImageError(
  lead: { src: string; alt: string },
  failedSrc: string | null,
  fallback: { src: string; alt: string }
): { src: string; alt: string } {
  return failedSrc !== null && lead.src === failedSrc && lead.src !== fallback.src
    ? fallback
    : lead;
}
