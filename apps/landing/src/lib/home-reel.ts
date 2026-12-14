import type { HomeReel, HomeReelFraming } from '@sevendays/types';
import { GALLERY_ALT_FALLBACK } from './viewer';

// The homepage reel (#380 slice 1, #381 slice 2): the tolerant read keeps
// slice 1's degrade-to-null contract; the resolver is the roll-forward law:
// rotation On with 2+ eligible frames rotates in the API's staff order,
// every other case (failed read, Off, 0/1 frames) leads statically with
// the first frame or the built-in hero. Nothing pads, sorts, or injects
// the built-in photo into the rotating list; the source frames are never
// mutated. The alt law is the gallery's own (title verbatim, the shared
// fallback otherwise).
export async function loadHomeReel(read: () => Promise<HomeReel>): Promise<HomeReel | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

export type HomeReelHeroImage = {
  id: string;
  src: string;
  alt: string;
  framing?: HomeReelFraming;
};

export type ResolvedHomeReel =
  | { mode: 'static'; lead: HomeReelHeroImage }
  | { mode: 'rotating'; frames: readonly HomeReelHeroImage[] };

export function resolveHomeReel(
  reel: HomeReel | null,
  fallback: HomeReelHeroImage
): ResolvedHomeReel {
  const frames = (reel?.frames ?? []).map((frame) => ({
    id: frame.id,
    src: frame.photoUrl,
    alt: frame.title ?? GALLERY_ALT_FALLBACK,
    // #383: the saved focus rides along only when set, so an unframed
    // frame keeps #382's exact shape. The frame object is never mutated.
    ...(frame.framing === undefined ? {} : { framing: frame.framing }),
  }));
  if (reel?.rotationEnabled && frames.length >= 2) {
    return { mode: 'rotating', frames };
  }
  return { mode: 'static', lead: frames[0] ?? fallback };
}
