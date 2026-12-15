// #394: the Home Reel Gallery picker. Six inline eligible thumbnails and a
// resumable, focus-contained dialog that pages the eligible Gallery twelve
// rows at a time. The picker owns browsing only; the card owns the draft
// (positions, picked metadata, removal path and Save). Toggling a tile is
// the same draft transition as the strip: add appends once, a selected tile
// removes the draft frame (never deletes the Gallery photo).
import type { GalleryPhoto } from '@sevendays/types';
import { Badge } from '@sevendays/ui/components/badge';
import { Button } from '@sevendays/ui/components/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@sevendays/ui/components/dialog';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Check, ChevronRight, Plus, X } from 'lucide-react';
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';
import { adminGalleryQueries } from '#/lib/cms-queries';
import { thumbUrl } from '#/lib/gallery-thumbs';
import { HOME_REEL_MAX_FRAMES } from '#/lib/home-reel-state';
import { reelGalleryView } from '#/lib/reel-gallery';

export type ReelGalleryPickerProps = {
  /** Gallery photo ID → one-based reel position (all frames count). */
  positions: ReadonlyMap<string, number>;
  slotsUsed: number;
  saving: boolean;
  onToggle: (photo: GalleryPhoto) => void;
};

function photoLabel(photo: GalleryPhoto): string {
  return photo.title ?? photo.caption ?? 'Untitled photo';
}

export function ReelGalleryPicker({
  positions,
  slotsUsed,
  saving,
  onToggle,
}: ReelGalleryPickerProps) {
  const {
    data,
    isPending,
    isError,
    isFetchingNextPage,
    isFetchNextPageError,
    hasNextPage,
    fetchNextPage,
    refetch,
  } = useInfiniteQuery({
    ...adminGalleryQueries.eligible(),
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    retry: false,
  });
  // Same categories query as the card; the shared cache dedupes the read.
  const { data: categories } = useQuery(adminGalleryQueries.categories());
  const categoryName = (photo: GalleryPhoto): string =>
    categories?.find((category) => category.id === photo.categoryId)?.name ?? 'Gallery';

  const view = reelGalleryView(data?.pages ?? []);
  const total = view.total;
  const loaded = view.loaded;
  const inline = view.inline;
  const atCap = slotsUsed >= HOME_REEL_MAX_FRAMES;
  const showSeeMore = total > 6;
  const initialFailure = isError && loaded.length === 0 && !isFetchNextPageError;
  const pageFailed =
    loaded.length > 0 && (isFetchNextPageError || (isError && !isFetchNextPageError));
  const nextButtonLabel = isFetchingNextPage ? 'Loading…' : pageFailed ? 'Retry' : 'Load more';
  const showNextButton = hasNextPage || pageFailed;

  const [open, setOpen] = useState(false);
  const scrollTopRef = useRef(0);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  // Node state lets the observer/scroll effects re-run once the portal's
  // popup content actually mounts (Base UI mounts the portal async to the
  // open state), while refs keep scroll capture synchronous.
  const [gridNode, setGridNode] = useState<HTMLDivElement | null>(null);
  const [sentinelNode, setSentinelNode] = useState<HTMLDivElement | null>(null);
  const setGridRef = useCallback((node: HTMLDivElement | null) => {
    gridRef.current = node;
    setGridNode(node);
  }, []);
  const setSentinelRef = useCallback((node: HTMLDivElement | null) => {
    sentinelRef.current = node;
    setSentinelNode(node);
  }, []);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
  const loadButtonRef = useRef<HTMLButtonElement | null>(null);
  const loadFocusedRef = useRef(false);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const triggerFocusedRef = useRef(false);
  const inFlightRef = useRef(false);
  const pageErrorRef = useRef(pageFailed);
  const hasNextRef = useRef(hasNextPage);
  const fetchNextRef = useRef(fetchNextPage);
  pageErrorRef.current = pageFailed;
  hasNextRef.current = hasNextPage;
  fetchNextRef.current = fetchNextPage;

  // One next-page request at a time, shared by the end observer and the
  // keyboard/pointer Load more/Retry control.
  const loadNext = useCallback(() => {
    if (inFlightRef.current || !hasNextRef.current) {
      return;
    }
    inFlightRef.current = true;
    void fetchNextRef
      .current()
      .then((result) => {
        pageErrorRef.current = Boolean(result.isError);
      })
      .catch(() => {
        pageErrorRef.current = true;
      })
      .finally(() => {
        inFlightRef.current = false;
      });
  }, []);

  // Observe the end of the dialog grid only while the dialog is open; a
  // failed page suspends automatic retries until the explicit Retry.
  useEffect(() => {
    if (!open || !gridNode || !sentinelNode) {
      return;
    }
    if (typeof IntersectionObserver === 'undefined') {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !pageErrorRef.current) {
          loadNext();
        }
      },
      { root: gridNode, threshold: 0 }
    );
    observer.observe(sentinelNode);
    return () => observer.disconnect();
  }, [open, gridNode, sentinelNode, loadNext]);

  // Restore the dialog's scroll position on reopen within this Site visit;
  // a fresh mount starts at the top (scrollTopRef initial 0).
  useEffect(() => {
    if (!open || !gridNode) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      gridNode.scrollTop = scrollTopRef.current;
    });
    return () => cancelAnimationFrame(frame);
  }, [open, gridNode]);

  const captureScroll = () => {
    if (gridRef.current) {
      scrollTopRef.current = gridRef.current.scrollTop;
    }
  };

  const restoreFocusAfterClose = () => {
    const trigger = moreButtonRef.current;
    if (trigger?.isConnected && !trigger.disabled) {
      trigger.focus();
    } else {
      headingRef.current?.focus();
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setOpen(true);
      return;
    }
    captureScroll();
    setOpen(false);
  };

  // A refresh can remove See more (total back to six or fewer) while it held
  // focus: keep focus on the section heading rather than dropping to body.
  // While the dialog is open, its close handler owns the fallback instead.
  useEffect(() => {
    if (showSeeMore || open || !triggerFocusedRef.current) {
      return;
    }
    triggerFocusedRef.current = false;
    const active = document.activeElement;
    if (active === null || active === document.body) {
      headingRef.current?.focus();
    }
  }, [showSeeMore, open]);

  // #394 final review I6: the paging control stays focusable while a page is
  // loading (aria-disabled, not native disabled) and, on the final page when
  // it unmounts, hands focus to the dialog grid so keyboard focus never
  // escapes the dialog on completion.
  useEffect(() => {
    if (!open) {
      loadFocusedRef.current = false;
      return;
    }
    if (showNextButton || !loadFocusedRef.current) {
      return;
    }
    loadFocusedRef.current = false;
    const active = document.activeElement;
    const dialog = document.querySelector('[data-testid="reel-gallery-dialog"]');
    if (active === null || active === document.body || !dialog?.contains(active)) {
      gridRef.current?.focus();
    }
  }, [open, showNextButton]);

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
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

  const retryOrLoadMore = () => {
    if (isFetchingNextPage) {
      return;
    }
    if (isFetchNextPageError || (isError && loaded.length > 0)) {
      if (isFetchNextPageError) {
        loadNext();
      } else {
        void refetch();
      }
      return;
    }
    loadNext();
  };

  const renderTile = (photo: GalleryPhoto) => {
    const position = positions.get(photo.id);
    const inDraft = position !== undefined;
    const label = photoLabel(photo);
    const category = categoryName(photo);
    const disabled = saving || (!inDraft && atCap);
    const accessibleName = inDraft
      ? `${label}, ${category}, Remove from reel, position ${position}`
      : `${label}, ${category}, Add to reel`;
    return (
      <button
        key={photo.id}
        type='button'
        data-gallery-photo-id={photo.id}
        aria-pressed={inDraft}
        aria-label={accessibleName}
        disabled={disabled}
        onClick={() => onToggle(photo)}
        className='group block w-full min-w-0 rounded-[12px] text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-60'
      >
        <span
          className={`relative block aspect-[4/3] overflow-hidden rounded-[10px] bg-muted ring-1 ring-foreground/10 ${
            inDraft ? 'shadow-[0_0_0_2px_var(--card),0_0_0_4px_var(--primary)]' : ''
          }`}
        >
          <img
            src={thumbUrl(photo)}
            alt=''
            loading='lazy'
            decoding='async'
            className='size-full object-cover'
          />
          {inDraft ? (
            <Badge className='absolute top-2 left-2 max-w-[calc(100%-1rem)] truncate px-1.5 text-[11px]'>
              <Check aria-hidden='true' />#{position}
            </Badge>
          ) : (
            <span
              aria-hidden='true'
              className='absolute top-2 left-2 grid size-5 place-items-center rounded-full bg-background/90 text-foreground ring-1 ring-foreground/10'
            >
              <Plus className='size-3' />
            </span>
          )}
        </span>
        <span className='block min-w-0 px-0.5 pt-1.5'>
          <span className='block truncate font-medium text-xs'>{label}</span>
          <span className='block truncate text-[11px] text-muted-foreground'>{category}</span>
        </span>
      </button>
    );
  };

  const slotExplanation = atCap
    ? 'Select a numbered photo to remove it from the reel and free a slot.'
    : 'Select a public photo to add it, or a numbered one to remove it.';
  const dialogExplanation = atCap
    ? 'Select a numbered photo to remove it from the reel and free a slot.'
    : 'Select a photo to add it to the draft. Select it again to remove it.';

  return (
    <div
      data-testid='reel-gallery-picker'
      className='mt-[18px] min-w-0 border-border border-t pt-4'
    >
      <div className='flex min-w-0 flex-col items-start gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3'>
        <h3 ref={headingRef} tabIndex={-1} className='font-semibold text-[13px] outline-none'>
          Choose from Gallery
        </h3>
        {showSeeMore ? (
          <Button
            ref={moreButtonRef}
            type='button'
            variant='outline'
            size='sm'
            aria-haspopup='dialog'
            aria-expanded={open}
            disabled={saving}
            onFocus={() => {
              triggerFocusedRef.current = true;
            }}
            onBlur={(event) => {
              if (event.relatedTarget !== null) {
                triggerFocusedRef.current = false;
              }
            }}
            onClick={() => setOpen(true)}
          >
            See more
            <ChevronRight aria-hidden='true' />
          </Button>
        ) : null}
      </div>
      <p className='mt-1.5 max-w-xl text-[13px] text-muted-foreground'>
        <strong className='font-semibold text-foreground'>
          {slotsUsed}/{HOME_REEL_MAX_FRAMES}
        </strong>{' '}
        slots used. {slotExplanation}
      </p>

      {isPending && !data ? (
        <p className='mt-3 text-[13px] text-muted-foreground'>Loading Gallery photos…</p>
      ) : initialFailure ? (
        <div className='mt-3 flex flex-wrap items-center gap-2'>
          <p role='alert' className='text-destructive text-xs'>
            Couldn’t load Gallery photos.
          </p>
          <Button type='button' variant='outline' size='sm' onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : total === 0 ? (
        <p className='mt-3 text-[13px] text-muted-foreground'>
          No public Gallery photos to choose from yet.
        </p>
      ) : (
        <div
          data-testid='reel-gallery-inline'
          className={`mt-2.5 grid min-w-0 grid-cols-3 gap-x-2.5 gap-y-3 sm:grid-cols-6 ${
            saving ? 'opacity-60' : ''
          }`}
        >
          {inline.map(renderTile)}
        </div>
      )}

      <div className='mt-3 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-xs'>
        <span className='inline-flex items-center gap-1.5'>
          <span aria-hidden='true' className='inline-block h-3 w-[18px] rounded bg-primary' />
          In reel · position shown
        </span>
        <span className='min-w-0 sm:ml-auto'>
          {total} public {total === 1 ? 'photo' : 'photos'} · first eligible frame leads
        </span>
      </div>

      <Dialog
        open={open}
        onOpenChange={handleOpenChange}
        onOpenChangeComplete={(nextOpen) => {
          if (!nextOpen) {
            restoreFocusAfterClose();
          }
        }}
      >
        <DialogContent
          data-testid='reel-gallery-dialog'
          showCloseButton={false}
          onKeyDown={handleDialogKeyDown}
          className='grid h-[min(48rem,calc(100dvh-2rem))] w-[calc(100%-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 overflow-hidden p-4 sm:max-w-[56rem] sm:p-5'
        >
          <DialogHeader className='pr-10'>
            <DialogTitle>Choose from Gallery</DialogTitle>
            <DialogDescription aria-live='polite' className='text-[13px]'>
              {slotsUsed}/{HOME_REEL_MAX_FRAMES} slots used. {dialogExplanation}
            </DialogDescription>
          </DialogHeader>
          <DialogClose
            render={
              <Button
                type='button'
                variant='ghost'
                size='icon-sm'
                className='absolute top-4 right-4 bg-secondary'
                aria-label='Close Gallery'
              />
            }
          >
            <X aria-hidden='true' className='size-4' />
            <span className='sr-only'>Close Gallery</span>
          </DialogClose>

          <div
            ref={setGridRef}
            data-testid='reel-gallery-grid'
            // biome-ignore lint/a11y/noNoninteractiveTabindex: the scrollable photo grid is a keyboard-focusable region so Page/arrow keys scroll it; its tiles are the actual controls
            tabIndex={0}
            role='group'
            aria-label='Public Gallery photos'
            onScroll={captureScroll}
            className='-mx-1 grid min-h-0 grid-cols-3 content-start gap-x-2.5 gap-y-3 overflow-y-auto overscroll-contain px-1 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-6'
          >
            {loaded.map(renderTile)}
            <div ref={setSentinelRef} aria-hidden='true' className='col-span-full h-px' />
          </div>

          <div className='flex flex-wrap items-center justify-between gap-3 border-border border-t pt-3'>
            <div
              role='status'
              aria-live='polite'
              className='min-w-0 text-muted-foreground text-xs sm:text-[13px]'
            >
              <span data-testid='reel-gallery-progress'>
                {loaded.length} of {total} photos loaded
              </span>
              {pageFailed ? (
                <span className='block text-destructive'>Couldn’t load more photos.</span>
              ) : null}
            </div>
            {showNextButton ? (
              <Button
                ref={loadButtonRef}
                type='button'
                variant='outline'
                size='sm'
                data-testid='reel-gallery-next'
                className='min-h-9 aria-disabled:pointer-events-none aria-disabled:opacity-50'
                aria-disabled={isFetchingNextPage ? 'true' : undefined}
                aria-busy={isFetchingNextPage}
                onFocus={() => {
                  loadFocusedRef.current = true;
                }}
                onBlur={(event) => {
                  if (event.relatedTarget !== null) {
                    loadFocusedRef.current = false;
                  }
                }}
                onClick={retryOrLoadMore}
              >
                {nextButtonLabel}
              </Button>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
