import { cn } from 'cn';
import { Pause, Play } from 'lucide-react';
import type { RefObject } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { HomeReelHeroImage, ResolvedHomeReel } from '../lib/home-reel';

// The curated homepage reel playback (#381 slice 2, restoring #369's
// shipped behavior): the rotating list is the API's eligible frames in
// staff order — the built-in hero is never injected into it. Static mode
// (failed read, Off, 0/1 frames) renders one image with no controls. Any
// active-image error switches to the built-in static still for this page
// visit and tears playback/controls down (no retry, no loop when the
// built-in itself fails). The drift wrapper keeps the composition's
// scroll-linked heroBgRef; controls sit above the gradient overlays at
// #369's positions with pointer-events re-enabled.
export function HomeReelPlayback({
  reel,
  fallback,
  backgroundRef,
}: {
  reel: ResolvedHomeReel;
  fallback: HomeReelHeroImage;
  backgroundRef: RefObject<HTMLDivElement | null>;
}) {
  const rotating = reel.mode === 'rotating' ? reel : null;
  const frames = rotating?.frames ?? [];
  const frameCount = frames.length;

  const [reelIndex, setReelIndex] = useState(0);
  const [reelPaused, setReelPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  // 5,000 ms wraparound. Segment selection jumps without resetting the
  // interval (index is deliberately not a dependency); Pause clears it,
  // Resume starts a fresh interval. Reduced motion never auto-advances.
  useEffect(() => {
    if (failed || frameCount <= 1 || reelPaused || reducedMotion) return;
    const id = window.setInterval(() => {
      setReelIndex((prev) => (prev + 1) % frameCount);
    }, 5000);
    return () => window.clearInterval(id);
  }, [frameCount, reelPaused, reducedMotion, failed]);

  const safeReelIndex = Math.min(reelIndex, Math.max(0, frameCount - 1));
  const active =
    !failed && rotating
      ? (frames[safeReelIndex] ?? frames[0] ?? fallback)
      : !failed && reel.mode === 'static'
        ? reel.lead
        : fallback;
  const isBuiltin = active.id === fallback.id && active.src === fallback.src;
  const showControls = !failed && rotating !== null && frameCount > 1;

  // An SSR image whose 404 completes before hydration never fires
  // React's onError. On attach (and each active change), latch the same
  // `failed` state when the mounted image is already complete-but-broken;
  // the built-in is guarded exactly as onError guards it (no flip-flop).
  const imgRef = useRef<HTMLImageElement | null>(null);
  const activeSrc = active.src;
  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;
    if (img.complete && img.naturalWidth === 0 && activeSrc !== fallback.src) {
      setFailed(true);
    }
  }, [activeSrc, fallback.src]);

  return (
    <>
      <div
        ref={backgroundRef}
        className='pointer-events-none absolute inset-0 will-change-transform'
      >
        <img
          ref={imgRef}
          key={active.id}
          src={active.src}
          alt={active.alt}
          onError={() => {
            // Only a curated failure transitions; a built-in failure
            // leaves the built-in in place (no flip-flop loop).
            if (active.src !== fallback.src) setFailed(true);
          }}
          className={cn(
            'size-full object-cover opacity-65',
            isBuiltin || reel.mode === 'static'
              ? 'animate-rack-focus object-right'
              : 'animate-plate-dissolve object-[50%_20%]'
          )}
        />
      </div>

      {showControls && (
        <>
          {/* Top synchronized reel progress strip, below the header */}
          <div className='pointer-events-auto absolute top-20 left-1/2 z-10 flex w-64 -translate-x-1/2 gap-1.5 md:top-24 md:w-[28rem]'>
            {frames.map((frame, i) => (
              <button
                key={frame.id}
                type='button'
                onClick={() => setReelIndex(i)}
                aria-label={`Show studio frame ${i + 1}`}
                className='relative z-10 h-1 flex-1 overflow-hidden rounded-full bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-focus-ring'
              >
                <span
                  key={`${frame.id}-${i === safeReelIndex ? 'active' : 'idle'}-${reelPaused ? 'paused' : 'play'}`}
                  className={cn(
                    'block h-full w-full rounded-full bg-white',
                    i < safeReelIndex && 'scale-x-100',
                    i > safeReelIndex && 'scale-x-0',
                    i === safeReelIndex &&
                      (reelPaused ? 'scale-x-100 opacity-80' : 'animate-reel-progress')
                  )}
                />
              </button>
            ))}
          </div>

          {/* Counter + pause, bottom-right clear of the bottom-left copy block */}
          <div className='pointer-events-auto absolute right-6 bottom-4 z-10 flex items-center gap-3 md:right-12 md:bottom-6'>
            <span className='font-mono text-xs text-white/85'>
              {`${String(safeReelIndex + 1).padStart(2, '0')} / ${String(frameCount).padStart(2, '0')}`}
            </span>
            <button
              type='button'
              onClick={() => setReelPaused((p) => !p)}
              aria-label={reelPaused ? 'Resume studio reel' : 'Pause studio reel'}
              className='inline-flex size-9 items-center justify-center rounded-full border border-white/25 bg-brand-ink/75 text-white backdrop-blur-sm transition-colors hover:bg-brand-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring'
            >
              {reelPaused ? (
                <Play className='size-3.5' aria-hidden='true' />
              ) : (
                <Pause className='size-3.5' aria-hidden='true' />
              )}
            </button>
          </div>
        </>
      )}
    </>
  );
}
