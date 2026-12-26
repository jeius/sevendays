import { buttonVariants } from '@sevendays/ui/components/button';
import { cn } from 'cn';
import { type ComponentType, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Slide } from 'yet-another-react-lightbox';
import { loadPhotoViewer, ViewerLoadError } from '../lib/viewer-load';

// The viewer shell (#336 D2/D6/D7, #415): the closed shell stays eager at
// the three surfaces but owns NO YARL runtime import. On intent (hover or
// keyboard focus) the surfaces warm the shared loader; activation opens
// this shell with an accessible pending/error surface, then mounts the
// lazy PhotoViewerContent once both its chunk and stylesheet are ready.
// The shell keeps the two hand-written laws: focus capture/restore from the
// actual opener before any await, and unmounting content on dismissal so
// the content's live-index resets for the next opening.

// Focus-restore capture must run BEFORE the library's focus-on-open,
// which registers as a PASSIVE effect in the shipped dist (verified
// 3.33.1: `React.useEffect(focusOnMount, …)` in the Controller), so every
// layout effect outruns it. SSR renders the closed viewer, where
// useLayoutEffect would warn, the isomorphic swap keeps the server on
// the passive hook (a no-op there: `index` is null before hydration).
const useRestoreEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type ViewerPhase = 'loading' | 'error' | 'ready';
type ViewerAsset = 'js' | 'css';

interface ViewerContentProps {
  slides: Slide[];
  index: number | null;
  onClose: () => void;
  variant?: 'mosaic' | 'cover';
}

export function PhotoViewer({
  slides,
  index,
  onClose,
  variant = 'mosaic',
  opener,
}: {
  /** The mapped slides (the lib seam), pass a STABLE reference (memoized at the surface). */
  slides: Slide[];
  /** null = closed; a number opens AT that photo (the clicked one). */
  index: number | null;
  onClose: () => void;
  /** The mosaic walls (default) or the package-detail lone-image cover (D4). */
  variant?: 'mosaic' | 'cover';
  /**
   * The activating trigger for the current selection. Surfaces capture it from
   * event.currentTarget on every activation so a second choice while loading
   * updates the opener too. When omitted, falls back to the active element on
   * the open edge.
   */
  opener?: HTMLElement | null;
}) {
  const open = index !== null;
  const triggerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  // D7: capture the trigger on the open edge (before the library's passive
  // focus-on-open runs) and before awaiting anything, restore it on the
  // close edge if the opener is still connected. The shell stays mounted
  // whether the opening succeeded, failed or was cancelled.
  useRestoreEffect(() => {
    if (open) {
      if (opener !== undefined) {
        triggerRef.current = opener;
      } else if (!wasOpenRef.current) {
        triggerRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }
      wasOpenRef.current = true;
      return;
    }
    wasOpenRef.current = false;
    const trigger = triggerRef.current;
    triggerRef.current = null;
    if (trigger?.isConnected) trigger.focus();
  }, [open, opener]);

  return open ? (
    <PhotoViewerOpening slides={slides} index={index} onClose={onClose} variant={variant} />
  ) : null;
}

function PhotoViewerOpening({
  slides,
  index,
  onClose,
  variant = 'mosaic',
}: ViewerContentProps & { index: number }) {
  const [phase, setPhase] = useState<ViewerPhase>('loading');
  const [errorAsset, setErrorAsset] = useState<ViewerAsset | null>(null);
  const [reloadOffered, setReloadOffered] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [Content, setContent] = useState<ComponentType<ViewerContentProps> | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const reloadingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setPhase('loading');
    setErrorAsset(null);
    loadPhotoViewer().then(
      (module) => {
        if (cancelled) return;
        setContent(() => module.PhotoViewerContent);
        setPhase('ready');
      },
      (error: unknown) => {
        if (cancelled) return;
        const asset: ViewerAsset = error instanceof ViewerLoadError ? error.asset : 'js';
        setErrorAsset(asset);
        setPhase('error');
        // Q11: only a failed EXPLICIT JavaScript retry unlocks Reload page.
        if (asset === 'js' && attempt > 0) setReloadOffered(true);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // Preserve keyboard dismissal while the viewer is pending or failed; the
  // ready Lightbox owns Escape itself (closeOnEscape is pinned true).
  useEffect(() => {
    if (phase === 'ready') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, onClose]);

  // Reachable actions without stranding focus: loading focuses Cancel, failure
  // focuses Retry, and the ready Lightbox focuses its own container on mount.
  useEffect(() => {
    if (phase === 'loading') cancelRef.current?.focus({ preventScroll: true });
    else if (phase === 'error') retryRef.current?.focus({ preventScroll: true });
  }, [phase]);

  const handleRetry = () => {
    if (phase === 'loading') return;
    setPhase('loading');
    setErrorAsset(null);
    setAttempt((count) => count + 1);
  };

  const handleReload = () => {
    if (reloadingRef.current) return;
    reloadingRef.current = true;
    window.location.reload();
  };

  if (phase === 'ready' && Content) {
    return <Content slides={slides} index={index} onClose={onClose} variant={variant} />;
  }

  if (typeof document === 'undefined') return null;

  const failed = phase === 'error';
  const showReload = failed && reloadOffered && errorAsset === 'js';

  return createPortal(
    <div
      data-photo-viewer-status={phase}
      className={cn(
        'fixed bottom-5 left-1/2 z-50 w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl border bg-card p-4 text-card-foreground shadow-xl',
        failed ? 'border-destructive/50' : 'border-line-soft'
      )}
    >
      <div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
        <div className='flex items-center gap-3'>
          {phase === 'loading' && (
            <span
              aria-hidden='true'
              className='size-4 shrink-0 animate-spin rounded-full border-2 border-foreground/25 border-t-foreground motion-reduce:animate-none'
            />
          )}
          <p
            role={failed ? 'alert' : 'status'}
            aria-live={failed ? 'assertive' : 'polite'}
            aria-atomic='true'
            className='text-foreground text-sm font-medium leading-snug'
          >
            {failed ? 'Couldn’t load the photo viewer.' : 'Loading photo…'}
          </p>
        </div>
        <div className='flex flex-wrap items-center justify-end gap-2'>
          {failed && (
            <button
              ref={retryRef}
              type='button'
              data-photo-viewer-action='retry'
              onClick={handleRetry}
              className={cn(buttonVariants({ variant: 'default', size: 'lg' }), 'h-11 px-4')}
            >
              Retry
            </button>
          )}
          <button
            ref={cancelRef}
            type='button'
            data-photo-viewer-action='cancel'
            onClick={onClose}
            className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'h-11 px-4')}
          >
            Cancel
          </button>
          {showReload && (
            <button
              type='button'
              data-photo-viewer-action='reload'
              onClick={handleReload}
              className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'h-11 px-3')}
            >
              Reload page
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
