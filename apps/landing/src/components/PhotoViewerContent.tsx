import { useEffect, useState } from 'react';
import type { Slide } from 'yet-another-react-lightbox';
import Lightbox from 'yet-another-react-lightbox';
import Captions from 'yet-another-react-lightbox/plugins/captions';
import Counter from 'yet-another-react-lightbox/plugins/counter';
import Zoom from 'yet-another-react-lightbox/plugins/zoom';
import {
  COVER_CAROUSEL,
  COVER_RENDER,
  MOSAIC_CAROUSEL,
  MOSAIC_CONTROLLER,
  VIEWER_LABELS,
} from '../lib/viewer';

// The viewer composition (#336 D2/D6/D7): one Lightbox over the seam's
// option vocabulary, in two variants, the mosaic walls (arrows + counter +
// captions, the carousel loops) and (#340) the lone-image cover (zoom only,
// finite, no arrows, no counter, D4). The two laws the library does NOT
// carry live here for BOTH variants, the live-index track (a re-render
// while open must re-sync to the CURRENT slide, never snap the carousel
// back to the opening photo) and the focus-restore (the library moves
// focus IN on open but never back) lives in the closed shell that renders
// this chunk on intent. This module is the only runtime importer of YARL
// and its plugins; its stylesheet is loaded/retried by viewer-load.ts.
export function PhotoViewerContent({
  slides,
  index,
  onClose,
  variant = 'mosaic',
}: {
  /** The mapped slides (the lib seam), pass a STABLE reference (memoized at the surface). */
  slides: Slide[];
  /** null = closed; a number opens AT that photo (the clicked one). */
  index: number | null;
  onClose: () => void;
  /** The mosaic walls (default) or the package-detail lone-image cover (D4). */
  variant?: 'mosaic' | 'cover';
}) {
  const open = index !== null;
  // D6: `live` tracks navigation (on.view) so the surface's `index` sets
  // only the OPENING slide; while open, the Lightbox re-syncs to `live`.
  // On the cover variant there is nothing to navigate, `live` stays null
  // and the single slide is the only view.
  const [live, setLive] = useState<number | null>(null);

  useEffect(() => {
    if (!open) setLive(null); // closing resets: reopening starts at the clicked photo (D6)
  }, [open]);

  // D4: the cover variant zooms a LONE image, plugins shrink to Zoom only
  // (no Counter, no Captions: a lone image has no caption law), the
  // carousel cannot loop, and the arrows are hidden by the render slots.
  // The controller and labels are shared (D5's "the shared labels strings").
  const cover = variant === 'cover';

  return (
    <Lightbox
      open={open}
      close={onClose}
      index={live ?? index ?? 0}
      on={{ view: ({ index: current }) => setLive(current) }}
      slides={slides}
      plugins={cover ? [Zoom] : [Captions, Counter, Zoom]}
      carousel={cover ? COVER_CAROUSEL : MOSAIC_CAROUSEL}
      controller={MOSAIC_CONTROLLER}
      labels={VIEWER_LABELS}
      render={cover ? COVER_RENDER : undefined}
    />
  );
}
