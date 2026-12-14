// #383: the Home Reel per-photo framing editor. It stages ONE canonical
// source focus (x/y normalized from the top left, zoom in 0.05 ticks) and
// previews it in ONE hero shape at a time (Phone 390x844 or Desktop
// 1280x720, both fitted with the hero's 82vh minimum height reference).
// The prominent Phone/Desktop switcher re-projects the SAME canonical value
// into the other shape, so switching can never seed, drift or reset it.
// Only the card mutates the draft; Apply hands the staged value back.
import type { HomeReelFraming, Point, Size } from '@sevendays/types';
import { focusAfterPan, projectCover } from '@sevendays/types';
import { Button } from '@sevendays/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@sevendays/ui/components/dialog';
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

// The shipped default placement per mode: static leads use right center
// (100% / 50%); rotating frames (and an inactive/hidden preview, which is
// shown at the rotating default) use 50% / 20%.
const ALIGNMENT: Record<ReelFramingMode, Point> = {
  static: { x: 1, y: 0.5 },
  rotating: { x: 0.5, y: 0.2 },
  inactive: { x: 0.5, y: 0.2 },
};

export type PreviewShape = 'phone' | 'desktop';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const roundTick = (zoom: number) => clamp(Math.round(zoom * 20) / 20, 1, 3);

export type ReelFramingDialogProps = {
  src: string;
  alt: string;
  initial: HomeReelFraming | null;
  mode: ReelFramingMode;
  onApply: (value: HomeReelFraming | null) => void;
  onCancel: () => void;
};

export function ReelFramingDialog({
  src,
  alt,
  initial,
  mode,
  onApply,
  onCancel,
}: ReelFramingDialogProps) {
  const boxObserverRef = useRef<ResizeObserver | null>(null);
  const interactingRef = useRef(false);
  // The canonical focus is the source of truth; `crop` is only the
  // library's pixel translation for the ACTIVE box.
  const focusRef = useRef<Point | null>(initial ? { x: initial.x, y: initial.y } : null);
  const [focus, setFocus] = useState<Point | null>(focusRef.current);
  const [zoom, setZoom] = useState(initial?.zoom ?? 1);
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [media, setMedia] = useState<Size | null>(null);
  const [box, setBox] = useState<Size>({ width: 0, height: 0 });
  const [shape, setShape] = useState<PreviewShape>('phone');
  // The cropper is client-only: never rendered during SSR/hydration.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const alignment = ALIGNMENT[mode];
  const framing = focus ? { x: focus.x, y: focus.y, zoom } : null;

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
      setCrop(
        projectCover(media, box, current ? { x: current.x, y: current.y, zoom } : null, alignment)
          .offset
      );
    };
    apply();
    const raf = requestAnimationFrame(apply);
    return () => cancelAnimationFrame(raf);
  }, [media, box.width, box.height, shape, zoom, mode]);

  /** Seed a canonical focus from the ACTIVE preview's visible center when
   * the first real input leaves the shipped default. */
  const seedFromVisibleCenter = (): Point => {
    if (!media || box.width === 0) {
      return { x: 0.5, y: 0.5 };
    }
    const projected = projectCover(media, box, null, alignment);
    return {
      x: clamp(0.5 - projected.offset.x / projected.size.width, 0, 1),
      y: clamp(0.5 - projected.offset.y / projected.size.height, 0, 1),
    };
  };

  const handleCropChange = (next: Point) => {
    setCrop(next);
    // Only genuine user input updates the canonical focus: mount,
    // measurement, resize and layout-switch callbacks are ignored, so
    // repeated switches at an edge can never drift the value.
    if (!interactingRef.current || !media || box.width === 0) {
      return;
    }
    const projected = projectCover(media, box, framing, alignment);
    const previous = focusRef.current ?? seedFromVisibleCenter();
    const moved = focusAfterPan(previous, projected.size, projected.offset, next);
    const nextFocus = { x: clamp(moved.x, 0, 1), y: clamp(moved.y, 0, 1) };
    focusRef.current = nextFocus;
    setFocus(nextFocus);
  };

  /** The stepped slider is the zoom authority: emit exact k/20 ticks, keep
   * the existing focus (or seed it once from the visible center). */
  const applyZoom = (raw: number) => {
    const tick = roundTick(raw);
    if (tick === zoom) {
      return;
    }
    if (!focusRef.current) {
      focusRef.current = seedFromVisibleCenter();
      setFocus(focusRef.current);
    }
    setZoom(tick);
  };

  const reset = () => {
    focusRef.current = null;
    setFocus(null);
    setZoom(1);
    if (media && box.width > 0) {
      setCrop(projectCover(media, box, null, alignment).offset);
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

  const activeShape = SHAPES[shape];
  const maxWidth = shape === 'phone' ? 260 : 520;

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
        className='reel-framing-dialog flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col gap-3 overflow-hidden p-4 duration-100 data-closed:zoom-out-100 data-open:zoom-in-100 motion-reduce:animate-none sm:max-w-2xl sm:p-5'
      >
        {/* Scoped only to this dialog: a fade-only open/close (no scale) and
            no motion at all under reduced motion; the shared primitive is
            untouched. */}
        <style>{`
          [data-testid='reel-framing-dialog'][data-open] { --tw-enter-scale: 1 !important; }
          [data-testid='reel-framing-dialog'][data-closed] { --tw-exit-scale: 1 !important; }
          @media (prefers-reduced-motion: reduce) {
            [data-testid='reel-framing-dialog'] { animation: none !important; }
          }
        `}</style>
        <DialogHeader>
          <DialogTitle>Adjust framing</DialogTitle>
          <DialogDescription>
            Drag or use the arrow keys to move the photo, and the zoom slider to scale it. One
            setting is shared by both screen sizes; Reset returns to the shipped default.
          </DialogDescription>
        </DialogHeader>

        <div
          role='tablist'
          aria-label='Preview screen size'
          className='grid grid-cols-2 gap-1 rounded-lg bg-muted p-1'
        >
          {(['phone', 'desktop'] as const).map((option) => (
            <button
              key={option}
              type='button'
              role='tab'
              aria-selected={shape === option}
              data-testid={`reel-framing-shape-${option}`}
              onClick={() => setShape(option)}
              className={`rounded-md px-3 py-2 font-semibold text-[13px] transition-colors ${
                shape === option
                  ? 'bg-background text-foreground shadow-sm ring-1 ring-foreground/10'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {option === 'phone' ? 'Phone 390×844' : 'Desktop 1280×720'}
            </button>
          ))}
        </div>

        <div className='min-h-0 flex-1 overflow-y-auto'>
          <div
            style={{ aspectRatio: `${activeShape.width} / ${activeShape.height}`, maxWidth }}
            className='relative mx-auto w-full overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/10'
          >
            <div ref={measureBox} data-testid='reel-framing-box' className='relative size-full'>
              {mounted && box.width > 0 && box.height > 0 ? (
                <Cropper
                  image={src}
                  crop={crop}
                  zoom={zoom}
                  aspect={box.width / box.height}
                  objectFit='cover'
                  minZoom={1}
                  maxZoom={3}
                  zoomWithScroll={false}
                  keyboardStep={8}
                  onCropChange={handleCropChange}
                  onZoomChange={(next) => {
                    if (interactingRef.current) {
                      applyZoom(next);
                    }
                  }}
                  onMediaLoaded={(mediaSize) =>
                    setMedia({ width: mediaSize.naturalWidth, height: mediaSize.naturalHeight })
                  }
                  onInteractionStart={() => {
                    interactingRef.current = true;
                  }}
                  onInteractionEnd={() => {
                    interactingRef.current = false;
                  }}
                  mediaProps={{ alt }}
                  cropperProps={{
                    id: 'reel-framing-cropper',
                    'aria-label': 'Framing photo. Use the arrow keys to move it.',
                    role: 'application',
                  }}
                />
              ) : null}
              {/* Approximate landing hero copy/button placement; never
                  interactive, so it can never steal a cropper gesture. */}
              <div aria-hidden='true' className='pointer-events-none absolute inset-0'>
                <div className='absolute inset-0 bg-gradient-to-r from-black/70 via-black/30 to-transparent' />
                <div className='absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/70 to-transparent' />
                <div className='absolute bottom-[9%] left-[8%] flex max-w-[72%] flex-col gap-1.5'>
                  <span className='h-2.5 w-24 max-w-full rounded-sm bg-white/80' />
                  <span className='h-2.5 w-16 max-w-full rounded-sm bg-white/70' />
                  <span className='mt-0.5 h-1 w-32 max-w-full rounded-sm bg-white/45' />
                  <span className='flex gap-1.5 pt-1'>
                    <span className='h-4 w-12 rounded bg-white/80' />
                    <span className='h-4 w-10 rounded border border-white/70' />
                  </span>
                </div>
              </div>
            </div>
          </div>
          <p className='mx-auto mt-2 max-w-[520px] text-[12px] text-muted-foreground'>
            {mode === 'inactive'
              ? 'This photo is not public right now, so it will not appear on the homepage. The preview shows the rotating default; its slot is kept.'
              : `Previewing ${shape === 'phone' ? 'Phone 390×844' : 'Desktop 1280×720'}. Switch screen size to check the other hero; visible edges differ by screen, and nothing publishes until Save.`}
          </p>
        </div>

        <div className='flex items-center gap-3'>
          <label htmlFor='reel-framing-zoom' className='text-[13px]'>
            Zoom
          </label>
          <input
            id='reel-framing-zoom'
            data-testid='reel-framing-zoom'
            aria-label='Zoom'
            type='range'
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            className='min-w-0 flex-1 accent-primary'
            onChange={(event) => applyZoom(Number(event.target.value))}
          />
          <output
            data-testid='reel-framing-zoom-value'
            className='w-12 shrink-0 text-right text-[13px] tabular-nums'
          >
            {zoom.toFixed(2)}×
          </output>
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

        <DialogFooter className='shrink-0 border-border border-t pt-3'>
          <Button type='button' variant='ghost' size='sm' onClick={reset}>
            Reset
          </Button>
          <Button type='button' variant='outline' size='sm' onClick={onCancel}>
            Cancel
          </Button>
          <Button type='button' size='sm' onClick={() => onApply(framing)}>
            Apply framing
          </Button>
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
