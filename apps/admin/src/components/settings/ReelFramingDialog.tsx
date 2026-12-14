// #383: the Home Reel per-photo framing editor. It stages ONE canonical
// source focus (x/y normalized from the top left, zoom in 0.05 ticks) and
// previews it in ONE hero shape at a time (Phone 390x844 or Desktop
// 1280x720, both fitted with the hero's 82vh minimum height reference).
// The prominent Phone/Desktop switcher re-projects the SAME canonical value
// into the other shape, so switching can never seed, drift or reset it.
// Only the card mutates the draft; Apply hands the staged value back.
import type { HomeReelFraming, Point, Size } from '@sevendays/types';
import { focusAfterPan, projectCover } from '@sevendays/types';
import { Badge } from '@sevendays/ui/components/badge';
import { Button } from '@sevendays/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@sevendays/ui/components/dialog';
import { Check, Monitor, RotateCcw, Smartphone } from 'lucide-react';
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';
import Cropper from 'react-easy-crop';
import type { ReelFramingMode } from '#/lib/home-reel-state';

// The shipped hero reference: Phone 390x844 and Desktop 1280x720 viewports
// with the hero's 82vh minimum height. Previews keep these ASPECT RATIOS
// fitted into the measured box; they are a reference, not a fixed promise.
const HERO_MIN_VH = 0.82;
const SHAPES: Record<PreviewShape, Size> = {
  phone: { width: 390, height: 844 * HERO_MIN_VH },
  desktop: { width: 1280, height: 720 * HERO_MIN_VH },
};
const DEVICES = [
  { id: 'phone', name: 'Phone', dimensions: '390×844', icon: Smartphone },
  { id: 'desktop', name: 'Desktop', dimensions: '1280×720', icon: Monitor },
] as const;

const PREVIEW_LABEL: Record<ReelFramingMode, string> = {
  static: 'Static preview',
  rotating: 'Rotating preview',
  inactive: 'Inactive',
};

// The shipped default placement per mode: static leads use right center
// (100% / 50%); rotating frames (and an inactive/hidden preview, which is
// shown at the rotating default) use 50% / 20%.
const ALIGNMENT: Record<ReelFramingMode, Point> = {
  static: { x: 1, y: 0.5 },
  rotating: { x: 0.5, y: 0.2 },
  inactive: { x: 0.5, y: 0.2 },
};

export type PreviewShape = 'phone' | 'desktop';

// Approximate the landing hero's copy and links in image space. The guides
// scale with the visible hero, never with the zoomed photo underneath.
function HeroGuides({ shape }: { shape: PreviewShape }) {
  return (
    <div aria-hidden='true' className='pointer-events-none absolute inset-0'>
      <div className='absolute inset-0 bg-linear-to-r from-brand-ink/65 via-brand-ink/20 to-transparent' />
      <div className='absolute inset-0 bg-linear-to-t from-brand-ink/65 via-transparent to-brand-ink/10' />
      <svg
        aria-hidden='true'
        viewBox='0 0 320 184'
        className={`absolute fill-white/80 ${
          shape === 'phone' ? 'bottom-[8%] left-[6%] w-[82%]' : 'bottom-[14%] left-[7%] w-[38%]'
        }`}
      >
        <rect width='274' height='22' rx='4' />
        <rect y='32' width='194' height='22' rx='4' />
        <g className='fill-white/50'>
          <rect y='78' width='316' height='8' rx='3' />
          <rect y='96' width='248' height='8' rx='3' />
        </g>
        <rect y='138' width='126' height='44' rx='8' />
        <rect
          x='139'
          y='139'
          width='104'
          height='42'
          rx='7'
          className='fill-none stroke-white/80'
          strokeWidth='2'
        />
      </svg>
    </div>
  );
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const roundTick = (zoom: number) => clamp(Math.round(zoom * 20) / 20, 1, 3);

export type ReelFramingDialogProps = {
  src: string;
  alt: string;
  initial: HomeReelFraming | null;
  mode: ReelFramingMode;
  /** Why an inactive row is inactive: hidden from the Gallery, or public
   * but not currently shown (rotation Off, another row leads). */
  inactiveReason?: 'hidden' | 'not-shown';
  onApply: (value: HomeReelFraming | null) => void;
  onCancel: () => void;
};

export function ReelFramingDialog({
  src,
  alt,
  initial,
  mode,
  inactiveReason = 'hidden',
  onApply,
  onCancel,
}: ReelFramingDialogProps) {
  const boxObserverRef = useRef<ResizeObserver | null>(null);
  const interactingRef = useRef(false);
  // Set when a second touch starts a pinch: the cropper's document
  // touch-move listener survives the refused second touch-start, so every
  // crop it emits for the rest of that gesture must be ignored.
  const multiTouchRef = useRef(false);
  // A gesture's final drag update is scheduled through requestAnimationFrame
  // and can land AFTER interaction end. Accept callbacks until our own
  // settlement frame (queued behind it) runs, then reconcile with the
  // canonical value so display and Apply agree.
  const settlingRef = useRef(false);
  const settleRafRef = useRef<number | null>(null);
  // The canonical focus is the source of truth; `crop` is only the
  // library's pixel translation for the ACTIVE box.
  const focusRef = useRef<Point | null>(initial ? { x: initial.x, y: initial.y } : null);
  const [focus, setFocus] = useState<Point | null>(focusRef.current);
  const [zoom, setZoom] = useState(initial?.zoom ?? 1);
  // Mirrors zoom synchronously: a crop callback in the same tick as a zoom
  // change must project with the NEW zoom, not the last render's value.
  const zoomRef = useRef(initial?.zoom ?? 1);
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  // Mirrors the displayed crop synchronously: the pan inverse compares
  // against what staff actually see, not a render behind.
  const cropRef = useRef<Point>({ x: 0, y: 0 });
  const [media, setMedia] = useState<Size | null>(null);
  // Loading is keyed by the ACTUAL editing source: a new src starts over,
  // a 404/decode failure can never be edited or applied blindly.
  const [imageSrc, setImageSrc] = useState(src);
  const [imageStatus, setImageStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [box, setBox] = useState<Size>({ width: 0, height: 0 });
  const [shape, setShape] = useState<PreviewShape>('phone');
  // The cropper is client-only: never rendered during SSR/hydration.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (imageSrc !== src) {
    // Render-phase reset: the previous image's measurement and error must
    // never describe the next source.
    setImageSrc(src);
    setImageStatus('loading');
    setMedia(null);
  }

  const ready = imageStatus === 'ready' && media !== null && media.width > 0 && media.height > 0;
  const alignment = ALIGNMENT[mode];

  // Measure the ACTIVE box through a callback ref: it fires exactly when the
  // node mounts, so the first measurement never races the dialog's layout.
  const measureBox = useCallback((node: HTMLDivElement | null) => {
    boxObserverRef.current?.disconnect();
    boxObserverRef.current = null;
    if (!node) {
      return;
    }
    const read = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBox((current) =>
          current.width === rect.width && current.height === rect.height
            ? current
            : { width: rect.width, height: rect.height }
        );
      }
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(node);
    boxObserverRef.current = observer;
  }, []);

  // Re-project the canonical focus into the ACTIVE box whenever the shape,
  // measured box or zoom changes. Deliberately NOT keyed on `focus`: a user
  // pan writes `crop` directly and must never be fought by this effect.
  // biome-ignore lint/correctness/useExhaustiveDependencies: focus is read through the ref, not a dependency
  useEffect(() => {
    if (!media || box.width === 0 || box.height === 0) {
      return;
    }
    // Re-project now AND on the next frame: the library's resize handler can
    // clamp its internal position one tick after the box changes, so a
    // single synchronous projection could lose the race. A genuine pan is
    // never overwritten (interaction is bracketed).
    const apply = () => {
      if (interactingRef.current) {
        return;
      }
      const current = focusRef.current;
      const next = projectCover(
        media,
        box,
        current ? { x: current.x, y: current.y, zoom } : null,
        alignment
      ).offset;
      cropRef.current = next;
      setCrop(next);
    };
    apply();
    const raf = requestAnimationFrame(apply);
    return () => cancelAnimationFrame(raf);
  }, [media, box.width, box.height, shape, zoom, mode]);

  /** Seed a canonical focus from the ACTIVE preview's visible center when
   * the first real input leaves the shipped default. Only a measured image
   * can seed: never fabricate a center from an early/absent zoom. */
  const seedFromVisibleCenter = (): Point | null => {
    if (!ready || !media || box.width === 0 || box.height === 0) {
      return null;
    }
    const projected = projectCover(media, box, null, alignment);
    return {
      x: clamp(0.5 - projected.offset.x / projected.size.width, 0, 1),
      y: clamp(0.5 - projected.offset.y / projected.size.height, 0, 1),
    };
  };

  const handleCropChange = (next: Point) => {
    // A multi-touch gesture is refused for its WHOLE duration: the
    // cropper's document listener outlives the refused second touch-start.
    if (multiTouchRef.current) {
      return;
    }
    // Automatic callbacks (mount, measure, resize, a late rAF from a
    // finished drag) are not authority: the projection effect owns the
    // displayed crop, and only bracketed user input may move the canonical
    // focus. Accepting them could change what staff see without changing
    // what Apply saves.
    if (!interactingRef.current && !settlingRef.current) {
      return;
    }
    if (!ready || !media || box.width === 0 || box.height === 0) {
      return;
    }
    const before = cropRef.current;
    cropRef.current = next;
    setCrop(next);
    const current = focusRef.current;
    const projected = projectCover(
      media,
      box,
      current ? { x: current.x, y: current.y, zoom: zoomRef.current } : null,
      alignment
    );
    const previous = current ?? seedFromVisibleCenter();
    if (!previous) {
      return;
    }
    const moved = focusAfterPan(previous, projected.size, before, next);
    // A blocked input (or sub-pixel clamp noise) never seeds a custom focus.
    if (!current && moved.x === previous.x && moved.y === previous.y) {
      return;
    }
    const nextFocus = { x: clamp(moved.x, 0, 1), y: clamp(moved.y, 0, 1) };
    focusRef.current = nextFocus;
    setFocus(nextFocus);
  };

  /** The stepped slider is the zoom authority: emit exact k/20 ticks, keep
   * the existing focus (or seed it once from the visible center). */
  const applyZoom = (raw: number) => {
    if (!ready) {
      return;
    }
    const tick = roundTick(raw);
    if (tick === zoomRef.current) {
      return;
    }
    if (!focusRef.current) {
      const seeded = seedFromVisibleCenter();
      if (!seeded) {
        return;
      }
      focusRef.current = seeded;
      setFocus(seeded);
    }
    zoomRef.current = tick;
    setZoom(tick);
  };

  const reset = () => {
    if (!ready) {
      return;
    }
    focusRef.current = null;
    setFocus(null);
    zoomRef.current = 1;
    setZoom(1);
    if (media && box.width > 0) {
      const next = projectCover(media, box, null, alignment).offset;
      cropRef.current = next;
      setCrop(next);
    }
  };

  // Explicit Tab wrap scoped to this dialog: Base UI's focus guards can hand
  // one Tab to the page behind before redirecting, so wrap from the last
  // control to the first (and back) deterministically.
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') {
      return;
    }
    const root = event.currentTarget;
    const focusables = [
      ...root.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ),
    ].filter((element) => element.offsetParent !== null);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!first || !last) {
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const ratio = SHAPES[shape].width / SHAPES[shape].height;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onCancel();
        }
      }}
    >
      <DialogContent
        data-testid='reel-framing-dialog'
        onKeyDown={handleKeyDown}
        showCloseButton
        className='reel-framing-dialog grid h-[min(48rem,calc(100dvh-2rem))] w-[calc(100%-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 overflow-hidden p-4 sm:max-w-[44rem] sm:p-5'
      >
        {/* Scale would distort the cropper's first bounding box. Override the
            primitive's keyframes locally, including the reverse transition. */}
        <style>{`
          @keyframes reel-framing-fade {
            from { opacity: 0; }
            to { opacity: 1; }
          }
          .reel-framing-dialog[data-open] { animation: reel-framing-fade 100ms ease-out; }
          .reel-framing-dialog[data-closed] { animation: reel-framing-fade 100ms ease-in reverse both; }
          @media (prefers-reduced-motion: reduce) {
            .reel-framing-dialog:is([data-open], [data-closed]),
            [data-slot='dialog-overlay']:has(~ .reel-framing-dialog) { animation: none; }
            .reel-framing-dialog button { transition: none; translate: none; }
          }
        `}</style>
        <DialogHeader className='pr-10'>
          <div className='flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1'>
            <DialogTitle>Adjust framing</DialogTitle>
            <Badge variant='outline'>{PREVIEW_LABEL[mode]}</Badge>
          </div>
          {mode === 'inactive' ? (
            <p className='text-[13px]'>
              {inactiveReason === 'not-shown'
                ? 'This photo isn’t currently shown on the homepage. Adjusting its framing saves for when it appears.'
                : 'This photo is not public. Adjusting it won’t make it visible.'}
            </p>
          ) : null}
        </DialogHeader>

        <div className='-mx-1 grid min-h-0 grid-rows-[auto_auto_minmax(10rem,1fr)_auto_auto] gap-3 overflow-y-auto overscroll-contain px-1'>
          <DialogDescription className='text-[13px]'>
            Check both screen sizes. They share one framing, but the visible edges differ.
          </DialogDescription>
          <div role='group' aria-label='Preview screen size' className='grid grid-cols-2 gap-2'>
            {DEVICES.map(({ id, name, dimensions, icon: Icon }) => (
              <button
                key={id}
                type='button'
                aria-pressed={shape === id}
                data-testid={`reel-framing-shape-${id}`}
                onClick={() => setShape(id)}
                className={`relative flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-xl border py-1.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover max-[400px]:pr-4 sm:gap-3 ${
                  shape === id
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-popover text-foreground hover:bg-muted'
                }`}
              >
                <Icon aria-hidden='true' className='size-5 sm:size-6' />
                <span>
                  <span className='block font-semibold'>{name}</span>
                  <span className='block text-xs tabular-nums'>{dimensions}</span>
                </span>
                {shape === id ? (
                  <Check
                    aria-hidden='true'
                    className='absolute right-1 size-3 min-[400px]:right-3 min-[400px]:size-4'
                  />
                ) : null}
              </button>
            ))}
          </div>

          {/* Fit the entire hero in the space left by the controls. Only the
              inner box changes size when staff switch the preview. */}
          <div className='grid place-items-center rounded-xl bg-muted/50 p-2 ring-1 ring-foreground/10 [container-type:size]'>
            <div
              ref={measureBox}
              data-testid='reel-framing-box'
              style={{ aspectRatio: ratio, width: `min(100cqw, calc(100cqh * ${ratio}))` }}
              className='relative overflow-hidden rounded-lg bg-brand-ink ring-1 ring-foreground/10 has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-popover'
            >
              {mounted && box.width > 0 && box.height > 0 && imageStatus !== 'error' ? (
                <Cropper
                  image={src}
                  crop={crop}
                  zoom={zoom}
                  aspect={box.width / box.height}
                  objectFit='cover'
                  minZoom={1}
                  maxZoom={3}
                  zoomWithScroll={false}
                  showGrid={false}
                  keyboardStep={8}
                  onCropChange={handleCropChange}
                  // The stepped slider is the ONLY zoom authority: no pinch
                  // (two-finger touch is refused below) and no wheel zoom.
                  // The library never gets to change zoom behind our back.
                  onTouchRequest={(event) => {
                    if (event.touches.length === 2) {
                      // Refuse pinch AND suppress the compatibility mouse
                      // events Chromium would otherwise turn into a drag.
                      // The first touch's document listener survives this
                      // refusal, so flag the WHOLE gesture for suppression.
                      multiTouchRef.current = true;
                      event.preventDefault();
                      return false;
                    }
                    return true;
                  }}
                  onMediaLoaded={(mediaSize) => {
                    if (mediaSize.naturalWidth > 0 && mediaSize.naturalHeight > 0) {
                      setMedia({
                        width: mediaSize.naturalWidth,
                        height: mediaSize.naturalHeight,
                      });
                      setImageStatus('ready');
                    } else {
                      setImageStatus('error');
                    }
                  }}
                  onInteractionStart={() => {
                    if (settleRafRef.current !== null) {
                      cancelAnimationFrame(settleRafRef.current);
                      settleRafRef.current = null;
                    }
                    settlingRef.current = false;
                    interactingRef.current = true;
                  }}
                  onInteractionEnd={() => {
                    interactingRef.current = false;
                    settlingRef.current = true;
                    const reproject = () => {
                      if (!ready || !media || box.width === 0) {
                        return;
                      }
                      const current = focusRef.current;
                      const next = projectCover(
                        media,
                        box,
                        current ? { x: current.x, y: current.y, zoom: zoomRef.current } : null,
                        alignment
                      ).offset;
                      cropRef.current = next;
                      setCrop(next);
                    };
                    // Re-project now, then once more after any drag update
                    // already queued for this gesture (rAF is FIFO: the
                    // library's frame runs before ours), so the final
                    // accepted drag is never dropped and a late callback
                    // can never leave display out of sync with Apply.
                    reproject();
                    settleRafRef.current = requestAnimationFrame(() => {
                      settleRafRef.current = null;
                      settlingRef.current = false;
                      multiTouchRef.current = false;
                      reproject();
                    });
                  }}
                  mediaProps={{
                    alt,
                    onError: () => setImageStatus('error'),
                  }}
                  cropperProps={{
                    id: 'reel-framing-cropper',
                    'aria-label': 'Framing photo. Use the arrow keys to move it.',
                    role: 'application',
                  }}
                />
              ) : null}
              {imageStatus === 'error' ? (
                <div
                  data-testid='reel-framing-unavailable'
                  role='alert'
                  className='absolute inset-0 grid place-items-center bg-brand-ink/85 p-4 text-center text-white text-xs'
                >
                  This photo can’t be displayed, so its framing can’t be edited. Your saved framing
                  is unchanged.
                </div>
              ) : null}
              {imageStatus === 'loading' ? (
                <div
                  data-testid='reel-framing-loading'
                  aria-hidden='true'
                  className='absolute inset-0 grid place-items-center bg-brand-ink/40 text-white text-xs'
                >
                  Loading photo…
                </div>
              ) : null}
              <HeroGuides shape={shape} />
            </div>
          </div>
          <p className='text-[13px] text-muted-foreground'>
            Drag or use arrow keys to move the photo. Guides show where text and buttons may appear.
          </p>

          <div className='flex items-center gap-3 font-medium text-[13px]'>
            <label htmlFor='reel-framing-zoom'>Zoom</label>
            <input
              id='reel-framing-zoom'
              data-testid='reel-framing-zoom'
              aria-label='Zoom'
              type='range'
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              disabled={!ready}
              className='h-8 min-w-0 flex-1 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50'
              onChange={(event) => applyZoom(Number(event.target.value))}
            />
            <output
              data-testid='reel-framing-zoom-value'
              className='w-12 shrink-0 text-right tabular-nums'
            >
              {zoom.toFixed(2)}×
            </output>
          </div>
        </div>

        <output
          data-testid='reel-framing-canonical'
          data-x={focus?.x ?? ''}
          data-y={focus?.y ?? ''}
          data-zoom={zoom}
          data-mode={mode}
          data-shape={shape}
          className='sr-only'
        >
          {focus
            ? `Focus ${focus.x.toFixed(3)}, ${focus.y.toFixed(3)} at ${zoom.toFixed(2)}×`
            : `Shipped default at ${zoom.toFixed(2)}×`}
        </output>

        <DialogFooter className='flex-col gap-4 border-border border-t pt-3 sm:flex-col sm:gap-2'>
          <p className='text-balance text-muted-foreground text-xs max-sm:order-last'>
            Apply updates the draft. Save in Home Reel to{' '}
            {mode === 'inactive' ? 'keep this framing.' : 'publish changes.'}
          </p>
          <div className='flex flex-wrap items-center gap-2'>
            <Button
              type='button'
              variant='ghost'
              className='min-h-10 px-2'
              disabled={!ready}
              onClick={reset}
            >
              <RotateCcw aria-hidden='true' />
              Reset
            </Button>
            <div className='ml-auto flex gap-2'>
              <Button type='button' variant='outline' className='min-h-10' onClick={onCancel}>
                Cancel
              </Button>
              <Button
                type='button'
                className='min-h-10'
                disabled={!ready}
                onClick={() => {
                  if (!ready) {
                    return;
                  }
                  // Read the canonical REFS, not the last render: a gesture's
                  // final accepted drag update may have landed between render
                  // and this click.
                  const current = focusRef.current;
                  onApply(current ? { x: current.x, y: current.y, zoom: zoomRef.current } : null);
                }}
              >
                Apply framing
              </Button>
            </div>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A small framed thumbnail that projects the draft's framing into a fixed
 * box, used by the card's lead and reel rows (never the Gallery picker). */
export function FramedReelImage({
  src,
  alt,
  framing,
  mode,
  className,
}: {
  src: string;
  alt: string;
  framing: HomeReelFraming | null | undefined;
  mode: ReelFramingMode;
  className?: string;
}) {
  const boxRef = useRef<HTMLSpanElement | null>(null);
  const [box, setBox] = useState<Size>({ width: 0, height: 0 });
  // Tagged by src so a stale measurement can never place the next image.
  const [media, setMedia] = useState<(Size & { src: string }) | null>(null);
  const natural = media && media.src === src ? media : null;

  useEffect(() => {
    const node = boxRef.current;
    if (!node) {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setBox({ width: rect.width, height: rect.height });
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const projected =
    natural && box.width > 0 ? projectCover(natural, box, framing ?? null, ALIGNMENT[mode]) : null;
  const captureMedia = (image: HTMLImageElement | null) => {
    if (!image || !image.complete || image.naturalWidth === 0) {
      return;
    }
    setMedia((current) =>
      current?.src === src &&
      current.width === image.naturalWidth &&
      current.height === image.naturalHeight
        ? current
        : { src, width: image.naturalWidth, height: image.naturalHeight }
    );
  };

  return (
    <span ref={boxRef} className={`relative block overflow-hidden ${className ?? ''}`}>
      <img
        ref={captureMedia}
        src={src}
        alt={alt}
        loading='lazy'
        decoding='async'
        onLoad={(event) => captureMedia(event.currentTarget)}
        style={
          projected
            ? {
                position: 'absolute',
                width: projected.size.width,
                height: projected.size.height,
                maxWidth: 'none',
                left: (box.width - projected.size.width) / 2 + projected.offset.x,
                top: (box.height - projected.size.height) / 2 + projected.offset.y,
              }
            : undefined
        }
        className={projected ? '' : 'size-full object-cover object-right'}
      />
    </span>
  );
}
