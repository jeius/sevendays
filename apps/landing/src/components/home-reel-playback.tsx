import { projectCover } from '@sevendays/types';
import { cn } from 'cn';
import { Pause, Play } from 'lucide-react';
import type { RefObject } from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { HomeReelHeroImage, ResolvedHomeReel } from '../lib/home-reel';
import {
  advance,
  anchorLocal,
  canZoom,
  type Hold,
  pause,
  resume,
  scaleFor,
} from '../lib/home-reel-motion';
import { imageForUrl } from '../lib/landing-image';
import { LandingImage } from './landing-image';

const usePlaybackEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

// Keep the frame clock off React's render path. React owns placement and
// origin (including resize); the clock writes only the image's hold scale.
function useHoldScale(
  imgRef: RefObject<HTMLImageElement | null>,
  imageId: string,
  hold: Hold,
  enabled: boolean
) {
  const elapsed = useRef(hold.elapsedMs);
  // A preference switch stops painting but isn't a new hold.
  usePlaybackEffect(() => {
    elapsed.current = hold.elapsedMs;
  }, [hold]);

  usePlaybackEffect(() => {
    const img = imgRef.current;
    if (!img || !enabled) return;
    const start = performance.now() - elapsed.current;
    let frame = 0;
    const paint = () => {
      if (hold.running) elapsed.current = performance.now() - start;
      img.style.setProperty('--reel-scale', String(scaleFor(hold.direction, elapsed.current)));
      if (hold.running && elapsed.current < 5000) frame = requestAnimationFrame(paint);
    };
    paint();
    return () => {
      cancelAnimationFrame(frame);
      img.style.removeProperty('--reel-scale');
    };
  }, [imgRef, imageId, hold, enabled]);

  return elapsed;
}

// The curated homepage reel playback (#381 slice 2, restoring #369's
// shipped behavior): the rotating list is the API's eligible frames in
// staff order; the built-in hero is never injected into it. Static mode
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
  const [failed, setFailed] = useState(false);
  const safeReelIndex = Math.min(reelIndex, Math.max(0, frameCount - 1));
  const active =
    !failed && rotating
      ? (frames[safeReelIndex] ?? frames[0] ?? fallback)
      : !failed && reel.mode === 'static'
        ? reel.lead
        : fallback;
  const isBuiltin = active.id === fallback.id && active.src === fallback.src;
  const showControls = !failed && rotating !== null && frameCount > 1;

  // A timer tick, a selection and a refreshed staff order all go through
  // the same boundary: the keyed photo changed, not necessarily its index.
  // Reconcile before commit so even a paused replacement paints its start.
  const imageId = showControls ? active.id : null;
  const [playback, setPlayback] = useState<{ imageId: string | null; hold: Hold }>({
    imageId,
    hold: { direction: 'in', elapsedMs: 0, running: true },
  });
  const { hold } = playback;
  if (playback.imageId !== imageId) {
    setPlayback({
      imageId,
      hold:
        playback.imageId !== null && imageId !== null
          ? advance(hold, playback.imageId, imageId)
          : hold,
    });
  }
  const reelPaused = !hold.running;
  // Do not start motion until the client's preference is known.
  const [reducedMotion, setReducedMotion] = useState(true);
  const zoom = canZoom(rotating !== null, frameCount, failed, reducedMotion);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const elapsed = useHoldScale(imgRef, active.id, hold, zoom);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  const showFrame = useCallback(
    (selection?: number) => {
      setReelIndex((current) => selection ?? (Math.min(current, frameCount - 1) + 1) % frameCount);
    },
    [frameCount]
  );

  const togglePause = () => {
    const elapsedMs = elapsed.current;
    setPlayback((current) => ({
      ...current,
      hold: current.hold.running ? pause(current.hold, elapsedMs) : resume(current.hold),
    }));
  };

  // 5,000 ms wraparound. Segment selection jumps without resetting the
  // interval (index is deliberately not a dependency); Pause clears it,
  // Resume starts a fresh interval. Reduced motion never auto-advances.
  useEffect(() => {
    if (!zoom || reelPaused) return;
    const id = window.setInterval(() => showFrame(), 5000);
    return () => window.clearInterval(id);
  }, [showFrame, reelPaused, zoom]);

  // An SSR image whose 404 completes before hydration never fires
  // React's onError. On attach (and each active change), latch the same
  // `failed` state when the mounted image is already complete-but-broken;
  // the built-in is guarded exactly as onError guards it (no flip-flop).
  const boxObserverRef = useRef<ResizeObserver | null>(null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const [natural, setNatural] = useState<{ src: string; width: number; height: number } | null>(
    null
  );
  const activeSrc = active.src;
  const activeFraming = active.framing;
  const framed = activeFraming !== undefined;
  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;
    if (img.complete && img.naturalWidth === 0 && activeSrc !== fallback.src) {
      setFailed(true);
    }
  }, [activeSrc, fallback.src]);

  // The untransformed visible hero box. ResizeObserver's contentRect ignores
  // the composition's scroll drift and entrance transforms, so placement is
  // computed in the box's own coordinates and the outer motion stays on top.
  // The callback ref follows each keyed wrapper (frame change), skips
  // zero-size boxes and disconnects on unmount.
  const measureBox = useCallback((element: HTMLDivElement | null) => {
    boxObserverRef.current?.disconnect();
    boxObserverRef.current = null;
    if (!element) {
      setBox(null);
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      setBox({ width: rect.width, height: rect.height });
    });
    observer.observe(element);
    boxObserverRef.current = observer;
  }, []);
  useEffect(() => () => boxObserverRef.current?.disconnect(), []);

  // Natural size on load, or immediately for an already-complete (cached)
  // mount, which never fires onLoad after hydration. Tagged by src so a stale
  // measurement from the previous frame can never place the next one.
  useEffect(() => {
    if (!framed) return;
    const img = imgRef.current;
    if (!img || img.getAttribute('src') !== activeSrc) return;
    if (img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      setNatural({ src: activeSrc, width: img.naturalWidth, height: img.naturalHeight });
    }
  }, [framed, activeSrc]);

  const onHeroLoad = () => {
    const img = imgRef.current;
    if (!img || img.naturalWidth <= 0 || img.naturalHeight <= 0) return;
    setNatural({ src: activeSrc, width: img.naturalWidth, height: img.naturalHeight });
  };

  const still = isBuiltin || reel.mode === 'static';
  const alignment = still ? { x: 1, y: 0.5 } : { x: 0.5, y: 0.2 };
  const naturalSize = natural?.src === activeSrc ? natural : null;
  const projected =
    activeFraming && box && naturalSize
      ? projectCover(naturalSize, box, activeFraming, alignment)
      : null;
  const focus = activeFraming ?? alignment;
  const anchor = projected && anchorLocal(projected.size, focus);
  const origin = anchor ? `${anchor.x}px ${anchor.y}px` : `${focus.x * 100}% ${focus.y * 100}%`;
  const placement = projected
    ? `translate(-50%, -50%) translate(${projected.offset.x}px, ${projected.offset.y}px)`
    : '';
  const transform = zoom ? `${placement} scale(var(--reel-scale, 1))` : placement;
  const motionClass = still ? 'animate-rack-focus' : 'animate-plate-dissolve';

  return (
    <>
      <div
        ref={backgroundRef}
        className='pointer-events-none absolute inset-0 will-change-transform'
      >
        {/* Keep the original entrance and base opacity on the clip, separate
            from both saved placement and hold motion on the image. */}
        <div
          key={active.id}
          ref={framed ? measureBox : undefined}
          className={cn('absolute inset-0 overflow-hidden opacity-65', motionClass)}
        >
          <LandingImage
            ref={imgRef}
            priority
            image={imageForUrl(active.src)}
            alt={active.alt}
            onLoad={framed ? onHeroLoad : undefined}
            onError={() => {
              // Only a curated failure transitions; a built-in failure
              // leaves the built-in in place (no flip-flop loop).
              if (active.src !== fallback.src) setFailed(true);
            }}
            className={
              projected
                ? 'absolute max-w-none'
                : cn(
                    'size-full object-cover',
                    !framed && (still ? 'object-right' : 'object-[50%_20%]')
                  )
            }
            style={{
              width: projected?.size.width,
              height: projected?.size.height,
              left: projected ? '50%' : undefined,
              top: projected ? '50%' : undefined,
              transform: transform || undefined,
              transformOrigin: zoom ? origin : undefined,
            }}
          />
        </div>
      </div>

      {showControls && (
        <>
          {/* Top synchronized reel progress strip, below the header */}
          <div className='pointer-events-auto absolute top-20 left-1/2 z-10 flex w-64 -translate-x-1/2 gap-1.5 md:top-24 md:w-[28rem]'>
            {frames.map((frame, i) => (
              <button
                key={frame.id}
                type='button'
                onClick={() => showFrame(i)}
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
              onClick={togglePause}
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
