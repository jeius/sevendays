// The Home Reel card (#381 slice 2): the independent curatorial card in
// Settings → Site, a SIBLING of <SiteTab /> with its own read, draft, and
// Save: neither Save touches the other, and nothing publishes until this
// card's Save succeeds. The draft is the whole Save payload (rotation
// toggle + 0–5 ordered Gallery picks). Rows drag by a dedicated grip (or
// the Move up/down buttons) over one local order; hidden retained picks
// keep their numbered slots, are never the Lead, and return automatically
// if public again. Only currently public Gallery photos can be newly
// picked; the Lead is the first eligible draft frame.
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { GalleryPhoto, SaveHomeReelInput } from '@sevendays/types';
import { isGalleryPhotoPublic } from '@sevendays/types';
import { Badge } from '@sevendays/ui/components/badge';
import { Button } from '@sevendays/ui/components/button';
import { Card, CardContent } from '@sevendays/ui/components/card';
import { Checkbox } from '@sevendays/ui/components/checkbox';
import { Skeleton } from '@sevendays/ui/components/skeleton';
import { toast } from '@sevendays/ui/components/sonner';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, ChevronUp, GripVertical, ImageIcon, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { PendingSpinner, QUERY_ERROR_LINE, QueryErrorState } from '#/components/cms/shared';
import { saveAdminHomeReel } from '#/lib/admin.functions';
import { adminGalleryQueries, adminHomeReelQuery } from '#/lib/cms-queries';
import { thumbUrl } from '#/lib/gallery-thumbs';
import {
  draftFromReel,
  firstEligibleReelPick,
  type HomeReelDraft,
  isHomeReelDraftDirty,
  reorderHomeReelDraft,
} from '#/lib/home-reel-state';
import { SAVING_LABEL } from '#/lib/save-contract';
import {
  fieldErrorsFromDetails,
  SITE_TAB_CARD_CLASSES,
  SITE_TAB_CARD_CONTENT_CLASSES,
} from '#/lib/site-settings-state';

const BUILT_IN_TITLE = 'Built-in studio photo';
const BUILT_IN_CATEGORY = "The studio's own photo";
const MAX_FRAMES = 5;

function photoLabel(photo: GalleryPhoto): string {
  return photo.title ?? photo.caption ?? 'Untitled photo';
}

// The reel's alt/title law is title-first (the landing lead's law): the
// staff frame's title, else the chosen photo's title, else the untitled
// fallback, never the caption-first strip label above.
function reelTitle(title: string | null | undefined): string {
  return title ?? 'Untitled photo';
}

// One draft row: the grip is the only drag activator (pointer scrolling
// outside it stays native; the grip owns touch-none), and the same order
// is reachable through the Move up/down buttons and grip keyboard drag.
function SortableReelRow({
  id,
  disabled,
  dragLabel,
  children,
}: {
  id: string;
  disabled: boolean;
  dragLabel: string;
  children: ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled });
  return (
    <div
      ref={setNodeRef}
      data-reel-row={id}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex min-w-0 items-start gap-1.5 rounded-lg px-1.5 py-2 ${
        isDragging ? 'relative z-10 bg-card shadow-sm' : ''
      }`}
    >
      <button
        type='button'
        ref={setActivatorNodeRef}
        disabled={disabled}
        data-focus-target='grip'
        aria-label={dragLabel}
        className='mt-0.5 shrink-0 cursor-grab touch-none rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-50'
        {...attributes}
        {...listeners}
      >
        <GripVertical aria-hidden='true' className='size-4' />
      </button>
      <div className='flex min-w-0 flex-1 items-start gap-2.5'>{children}</div>
    </div>
  );
}

export function HomeReelCard() {
  const queryClient = useQueryClient();
  const {
    data: reel,
    isPending: reelPending,
    isError: reelError,
    refetch: refetchReel,
  } = useQuery(adminHomeReelQuery.all());
  // #380 final fix: this card explicitly revalidates its Gallery read on
  // mount/focus too (the reel factory pins 'always' itself), so a draft's
  // eligibility and the strip never ride the 5-minute staleness window.
  const {
    data: photos,
    isPending: photosPending,
    isError: photosError,
    refetch: refetchPhotos,
  } = useQuery({
    ...adminGalleryQueries.photos(),
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  });
  const { data: categories } = useQuery(adminGalleryQueries.categories());

  const savedDraft = reel ? draftFromReel(reel) : null;

  // The draft, seeded from the read once it lands. A background refetch
  // reseeds ONLY a clean draft (render-phase adjustment, the Site tab's
  // seed-during-render precedent): a dirty draft is staff work in flight
  // and is never overwritten by a refetch.
  const [draft, setDraft] = useState<HomeReelDraft>({
    rotationEnabled: false,
    galleryPhotoIds: [],
  });
  const [isSeeded, setIsSeeded] = useState(false);
  const [prevSaved, setPrevSaved] = useState<HomeReelDraft | null>(null);
  if (savedDraft) {
    if (!isSeeded) {
      setDraft(savedDraft);
      setIsSeeded(true);
      setPrevSaved(savedDraft);
    } else if (prevSaved && isHomeReelDraftDirty(prevSaved, savedDraft)) {
      setPrevSaved(savedDraft);
      if (!isHomeReelDraftDirty(draft, prevSaved)) {
        setDraft(savedDraft);
      }
    }
  }

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // Focus restoration after a button-driven reorder/removal (#381 fix):
  // the clicked direction button can become disabled/unmounted by its own
  // activation, which would drop keyboard focus to <body>. The handler
  // records where focus should land; the effect below, running after the
  // draft commit, puts it on a still-enabled control in the resulting row
  // (or the order heading when the list empties).
  type PendingFocus = { rowId: string; target: 'grip' | 'up' | 'down' } | { heading: true };
  const pendingFocusRef = useRef<PendingFocus | null>(null);
  const orderHeadingRef = useRef<HTMLHeadingElement | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed to the draft COMMIT (post-render DOM), not to reading `draft` in the body
  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) {
      return;
    }
    pendingFocusRef.current = null;
    if ('heading' in pending) {
      orderHeadingRef.current?.focus();
      return;
    }
    const row = document.querySelector(`[data-reel-row="${pending.rowId}"]`);
    for (const target of [pending.target, 'up', 'down', 'grip', 'remove']) {
      const control = row?.querySelector<HTMLElement>(
        `[data-focus-target="${target}"]:not([disabled])`
      );
      if (control) {
        control.focus();
        return;
      }
    }
  }, [draft]);

  const save = useMutation({
    mutationFn: (payload: SaveHomeReelInput) => saveAdminHomeReel({ data: payload }),
    onSuccess: async (result) => {
      if (result.ok) {
        toast.success('Saved.');
        // Cancel any outstanding reel read BEFORE installing the Save
        // response, so an older in-flight GET cannot overwrite it.
        await queryClient.cancelQueries({ queryKey: adminHomeReelQuery.all().queryKey });
        queryClient.setQueryData(adminHomeReelQuery.all().queryKey, result.data);
        // Reseed the draft from the refreshed read; the committed snapshot
        // moves only here, on success.
        const next = draftFromReel(result.data);
        setDraft(next);
        setPrevSaved(next);
        setIsSeeded(true);
        setFieldErrors({});
      } else {
        // Failure preserves the draft and the committed snapshot alike.
        setFieldErrors(fieldErrorsFromDetails(result.details));
        toast.error(result.message);
      }
    },
    onError: (error) => {
      toast.error(error.message);
    },
  });

  const categoryName = (photo: GalleryPhoto): string =>
    categories?.find((category) => category.id === photo.categoryId)?.name ?? 'Gallery';

  if (reelError || photosError) {
    return (
      <Card className={SITE_TAB_CARD_CLASSES}>
        <CardContent className={SITE_TAB_CARD_CONTENT_CLASSES}>
          <QueryErrorState
            line={QUERY_ERROR_LINE}
            onRetry={() => {
              if (reelError) void refetchReel();
              if (photosError) void refetchPhotos();
            }}
          />
        </CardContent>
      </Card>
    );
  }

  if (reelPending || photosPending || !isSeeded || !savedDraft) {
    return (
      <Card className={SITE_TAB_CARD_CLASSES} aria-busy='true'>
        <CardContent className={SITE_TAB_CARD_CONTENT_CLASSES}>
          <Skeleton className='h-32 w-full' />
        </CardContent>
      </Card>
    );
  }

  const allPhotos = photos ?? [];
  const eligible = allPhotos.filter(isGalleryPhotoPublic);
  const photoById = new Map(allPhotos.map((photo) => [photo.id, photo]));
  const savedFrameByGalleryId = new Map(
    (reel?.frames ?? []).map((frame) => [frame.galleryPhotoId, frame])
  );
  // Current public-ness from the Gallery read; a photo the Gallery list no
  // longer carries falls back to its saved staff frame for display/lead.
  const isCurrentlyPublic = (id: string): boolean => {
    const photo = photoById.get(id);
    if (photo) {
      return isGalleryPhotoPublic(photo);
    }
    return savedFrameByGalleryId.get(id)?.isPublic ?? false;
  };

  const dirty = isHomeReelDraftDirty(draft, savedDraft);
  const saving = save.isPending;
  const leadId = firstEligibleReelPick(draft, allPhotos);
  const eligibleInDraft = draft.galleryPhotoIds.filter(isCurrentlyPublic).length;
  // A NEWLY added pick that stopped being public blocks this draft; an
  // already-saved retained (hidden) row never blocks retaining it. The
  // API remains the final authority either way.
  const blockerIds = draft.galleryPhotoIds.filter(
    (id) => !savedDraft.galleryPhotoIds.includes(id) && !isCurrentlyPublic(id)
  );
  const hasBlocker = blockerIds.length > 0;
  const atCap = draft.galleryPhotoIds.length >= MAX_FRAMES;
  const draftPosition = new Map(draft.galleryPhotoIds.map((id, index) => [id, index + 1]));

  const leadPhoto = leadId ? photoById.get(leadId) : undefined;
  const leadFrame = leadId ? savedFrameByGalleryId.get(leadId) : undefined;
  const leadSrc = leadPhoto?.photoUrl ?? leadFrame?.photoUrl ?? null;
  const leadTitle = leadId ? reelTitle(leadPhoto?.title ?? leadFrame?.title) : BUILT_IN_TITLE;
  const leadCategory = leadPhoto ? categoryName(leadPhoto) : BUILT_IN_CATEGORY;
  const leadEyebrow = hasBlocker
    ? 'Draft: a new pick cannot publish'
    : dirty
      ? 'Would lead after Save'
      : leadId
        ? 'Leading now'
        : 'Built-in photo';

  const headerBadge = hasBlocker ? 'Draft cannot save' : dirty ? 'Unsaved changes' : 'Saved';

  const rotationExplanation = !draft.rotationEnabled
    ? 'Off keeps the list exactly as ordered here; the first eligible frame leads.'
    : eligibleInDraft === 0
      ? 'On with no eligible frames uses the built-in still.'
      : eligibleInDraft === 1
        ? 'Rotation starts at two eligible frames. With one eligible frame, that frame stays on screen.'
        : 'On with two or more eligible frames, the reel rotates in staff order.';

  const updateDraft = (next: HomeReelDraft) => {
    setDraft(next);
    setFieldErrors({});
  };

  const moveBy = (id: string, delta: number) => {
    const index = draft.galleryPhotoIds.indexOf(id);
    const target = draft.galleryPhotoIds[index + delta];
    if (index < 0 || target === undefined) {
      return;
    }
    const newIndex = index + delta;
    // Land on the opposite direction button when the moved row reaches an
    // edge (its clicked direction is about to become disabled).
    pendingFocusRef.current = {
      rowId: id,
      target:
        delta < 0
          ? newIndex === 0
            ? 'down'
            : 'up'
          : newIndex === draft.galleryPhotoIds.length - 1
            ? 'up'
            : 'down',
    };
    updateDraft(reorderHomeReelDraft(draft, id, target));
  };

  const removeRow = (id: string, index: number) => {
    const remaining = draft.galleryPhotoIds.filter((candidate) => candidate !== id);
    const targetId = remaining[index] ?? remaining[index - 1];
    pendingFocusRef.current = targetId ? { rowId: targetId, target: 'grip' } : { heading: true };
    updateDraft({ ...draft, galleryPhotoIds: remaining });
  };

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (saving || !over || active.id === over.id) {
      return;
    }
    updateDraft(reorderHomeReelDraft(draft, String(active.id), String(over.id)));
  };

  return (
    <Card className={SITE_TAB_CARD_CLASSES}>
      <CardContent className='min-w-0 px-4 sm:px-(--card-spacing)'>
        {/* Site-tab card inset, own rhythm */}
        <div className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2'>
          <h2 className='font-semibold text-sm'>Home Reel</h2>
          <Badge variant='outline'>
            <span
              aria-hidden='true'
              className={`size-1.5 rounded-full ${dirty ? 'bg-primary' : 'bg-muted-foreground'}`}
            />
            {headerBadge}
          </Badge>
          <span className='text-muted-foreground text-xs'>
            {draft.galleryPhotoIds.length} of {MAX_FRAMES}
          </span>
        </div>
        <p className='mt-1.5 max-w-xl text-[13px] text-muted-foreground'>
          Order the photos that rotate on the homepage. The same reel serves both editions of the
          site.
        </p>

        <div className='mt-4 flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start'>
          <div
            className={`relative aspect-video w-full shrink-0 overflow-hidden rounded-xl bg-muted ring-1 ring-foreground/10 sm:aspect-[4/3] sm:w-[168px] ${
              dirty ? 'shadow-[0_0_0_2px_var(--card),0_0_0_4px_var(--primary)]' : ''
            }`}
          >
            {leadSrc ? (
              <img src={leadSrc} alt={leadTitle} className='size-full object-cover object-right' />
            ) : (
              <div
                className='grid size-full place-items-center text-muted-foreground'
                aria-hidden='true'
              >
                <span className='flex flex-col items-center gap-1.5'>
                  <ImageIcon className='size-6' />
                  <span className='font-semibold text-xs tracking-wide'>SD</span>
                </span>
              </div>
            )}
            <Badge
              aria-hidden='true'
              variant={dirty ? 'default' : 'secondary'}
              className={`absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate ${
                dirty ? '' : 'bg-black/55 text-white backdrop-blur-sm'
              }`}
            >
              {leadId ? 'Lead' : 'Built-in'}
            </Badge>
          </div>
          <div className='min-w-0 flex-1 pt-0.5'>
            <p className='font-semibold text-[11px] text-muted-foreground uppercase tracking-[0.06em]'>
              {leadEyebrow}
            </p>
            <p className='mt-0.5 break-words font-semibold text-[15px]'>{leadTitle}</p>
            <p className='text-muted-foreground text-xs'>{leadCategory}</p>
            <p className='mt-2 max-w-[480px] text-[13px]'>
              {hasBlocker ? (
                <>
                  <strong>
                    A newly added pick is no longer public, so this draft cannot be saved.
                  </strong>{' '}
                  Remove it or pick another. Saved frames that stopped being public keep their slots
                  and never block saving.
                </>
              ) : dirty ? (
                <>Draft change: nothing publishes until you Save.</>
              ) : leadId ? (
                <>
                  “{leadTitle}” is the first eligible frame and leads the homepage on both editions.
                </>
              ) : (
                'No eligible Gallery frame is saved, so the studio’s built-in photo leads the homepage.'
              )}
            </p>
          </div>
        </div>

        <div className='mt-[18px] min-w-0 border-border border-t pt-4'>
          <label
            htmlFor='homeReelRotation-input'
            className='flex items-center gap-2 font-medium text-[13px]'
          >
            <Checkbox
              id='homeReelRotation-input'
              checked={draft.rotationEnabled}
              disabled={saving}
              onCheckedChange={(checked) =>
                updateDraft({ ...draft, rotationEnabled: checked === true })
              }
            />
            Rotate the reel on the homepage
          </label>
          <p className='mt-1.5 max-w-xl text-[13px] text-muted-foreground'>{rotationExplanation}</p>
        </div>

        <div className='mt-[18px] min-w-0 border-border border-t pt-4'>
          <div className='flex min-w-0 flex-col items-start gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3'>
            <h3
              ref={orderHeadingRef}
              tabIndex={-1}
              className='font-semibold text-[13px] outline-none'
            >
              Reel order
            </h3>
            <p className='min-w-0 text-muted-foreground text-xs'>
              {draft.galleryPhotoIds.length} of {MAX_FRAMES} frames
              {atCap ? ' · remove a frame to free a slot' : ''}
            </p>
          </div>

          {draft.galleryPhotoIds.length === 0 ? (
            <p className='mt-3 text-[13px] text-muted-foreground'>
              No frames yet. Add public Gallery photos below; until then the built-in photo leads.
            </p>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={draft.galleryPhotoIds} strategy={verticalListSortingStrategy}>
                <div className='mt-2 divide-y divide-border rounded-xl ring-1 ring-foreground/10'>
                  {draft.galleryPhotoIds.map((id, index) => {
                    const photo = photoById.get(id);
                    const frame = savedFrameByGalleryId.get(id);
                    const title = reelTitle(photo?.title ?? frame?.title);
                    const src = photo ? thumbUrl(photo) : (frame?.photoUrl ?? null);
                    const isPublic = isCurrentlyPublic(id);
                    const isLead = id === leadId;
                    const isSaved = savedDraft.galleryPhotoIds.includes(id);
                    const isBlocker = blockerIds.includes(id);
                    const atTop = index === 0;
                    const atBottom = index === draft.galleryPhotoIds.length - 1;
                    return (
                      <SortableReelRow
                        key={id}
                        id={id}
                        disabled={saving}
                        dragLabel={`Drag to reorder ${title}`}
                      >
                        <span className='mt-0.5 w-5 shrink-0 text-center font-semibold text-muted-foreground text-xs tabular-nums'>
                          {index + 1}
                          <span className='sr-only'> of {draft.galleryPhotoIds.length}</span>
                        </span>
                        <span className='relative block aspect-[4/3] w-16 shrink-0 overflow-hidden rounded-[8px] bg-muted ring-1 ring-foreground/10'>
                          {src ? (
                            <img
                              src={src}
                              alt=''
                              loading='lazy'
                              decoding='async'
                              className={`size-full object-cover ${!isPublic ? 'brightness-[0.72] saturate-[0.45]' : ''}`}
                            />
                          ) : (
                            <span
                              className='grid size-full place-items-center text-muted-foreground'
                              aria-hidden='true'
                            >
                              <ImageIcon className='size-5' />
                            </span>
                          )}
                        </span>
                        <div className='min-w-0 flex-1'>
                          <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1'>
                            <span className='min-w-0 truncate font-medium text-[13px]'>
                              {title}
                            </span>
                            {isLead ? <Badge>Lead</Badge> : null}
                            {!isPublic ? <Badge variant='secondary'>Not public</Badge> : null}
                          </div>
                          <p className='truncate text-[11px] text-muted-foreground'>
                            {photo ? categoryName(photo) : 'Gallery'}
                          </p>
                          {!isPublic ? (
                            <p className='mt-0.5 text-[11px] text-muted-foreground'>
                              {isBlocker
                                ? 'This pick is no longer public; remove it — it cannot be saved.'
                                : isSaved
                                  ? 'Not public — keeps its numbered slot and returns automatically if public again.'
                                  : 'Not public — keeps its numbered slot.'}
                            </p>
                          ) : null}
                        </div>
                        <div className='flex shrink-0 items-center gap-0.5'>
                          <Button
                            variant='ghost'
                            size='icon-sm'
                            type='button'
                            disabled={saving || atTop}
                            data-focus-target='up'
                            aria-label={`Move ${title} up`}
                            onClick={() => moveBy(id, -1)}
                          >
                            <ChevronUp aria-hidden='true' />
                          </Button>
                          <Button
                            variant='ghost'
                            size='icon-sm'
                            type='button'
                            disabled={saving || atBottom}
                            data-focus-target='down'
                            aria-label={`Move ${title} down`}
                            onClick={() => moveBy(id, 1)}
                          >
                            <ChevronDown aria-hidden='true' />
                          </Button>
                          <Button
                            variant='ghost'
                            size='icon-sm'
                            type='button'
                            disabled={saving}
                            data-focus-target='remove'
                            aria-label={`Remove ${title} from the reel`}
                            onClick={() => removeRow(id, index)}
                          >
                            <X aria-hidden='true' />
                          </Button>
                        </div>
                      </SortableReelRow>
                    );
                  })}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </div>

        <div className='mt-[18px] min-w-0 border-border border-t pt-4'>
          <div className='flex min-w-0 flex-col items-start gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3'>
            <h3 className='font-semibold text-[13px]'>Add from Gallery</h3>
            <p className='min-w-0 text-muted-foreground text-xs'>
              Public photos only{atCap ? ' · reel is full (5 of 5)' : ''}
            </p>
          </div>

          {eligible.length === 0 ? (
            <p className='mt-3 text-[13px] text-muted-foreground'>
              No public Gallery photos to choose from yet.
            </p>
          ) : (
            <div
              className={`mt-2.5 grid min-w-0 grid-cols-3 gap-x-2.5 gap-y-3 sm:grid-cols-6 ${saving ? 'pointer-events-none opacity-60' : ''}`}
            >
              {eligible.map((photo) => {
                const position = draftPosition.get(photo.id);
                const inDraft = position !== undefined;
                const label = photoLabel(photo);
                const category = categoryName(photo);
                return (
                  <button
                    key={photo.id}
                    type='button'
                    aria-pressed={inDraft}
                    aria-label={`${label}, ${category}${
                      inDraft ? `, In reel at position ${position}` : `, Add to reel`
                    }`}
                    disabled={saving || inDraft || atCap}
                    onClick={() => {
                      if (inDraft || draft.galleryPhotoIds.length >= MAX_FRAMES) {
                        return;
                      }
                      updateDraft({
                        ...draft,
                        galleryPhotoIds: [...draft.galleryPhotoIds, photo.id],
                      });
                    }}
                    className='block w-full min-w-0 text-left disabled:cursor-not-allowed'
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
                        <Badge className='absolute top-2 left-2 max-w-[calc(100%-2rem)] truncate text-[11px]'>
                          <Check aria-hidden='true' />#{position}
                        </Badge>
                      ) : null}
                    </span>
                    <span className='block min-w-0 px-0.5 pt-1.5'>
                      <span className='block truncate font-medium text-xs'>{label}</span>
                      <span className='block truncate text-[11px] text-muted-foreground'>
                        {category}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className='mt-3 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-xs'>
            <span className='inline-flex items-center gap-1.5'>
              <span aria-hidden='true' className='inline-block h-3 w-[18px] rounded bg-primary' />
              In reel · position shown
            </span>
            <span className='min-w-0 sm:ml-auto'>
              {eligible.length} public {eligible.length === 1 ? 'photo' : 'photos'} · first eligible
              frame leads
            </span>
          </div>
        </div>

        {hasBlocker ? (
          <p role='alert' className='mt-3 text-destructive text-xs'>
            A newly added pick is no longer public. Remove it before saving.
          </p>
        ) : null}
        {fieldErrors.galleryPhotoIds ? (
          <p role='alert' className='mt-3 text-destructive text-xs'>
            {fieldErrors.galleryPhotoIds}
          </p>
        ) : null}
        {fieldErrors.rotationEnabled ? (
          <p role='alert' className='mt-3 text-destructive text-xs'>
            {fieldErrors.rotationEnabled}
          </p>
        ) : null}

        <div className='mt-4 flex min-w-0 flex-col gap-3 border-border border-t pt-4 sm:flex-row sm:items-center sm:justify-between'>
          <p className='min-w-0 text-muted-foreground text-xs'>
            {dirty
              ? 'Nothing publishes until you Save · Saves separately from Site settings'
              : 'Saves separately from Site settings above · neither Save touches the other'}
          </p>
          <div className='flex shrink-0 items-center justify-end gap-2'>
            <Button
              type='button'
              disabled={!dirty || saving || hasBlocker}
              aria-busy={saving}
              onClick={() => {
                setFieldErrors({});
                save.mutate(draft);
              }}
            >
              {saving ? <PendingSpinner /> : null}
              {saving ? SAVING_LABEL : 'Save'}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
