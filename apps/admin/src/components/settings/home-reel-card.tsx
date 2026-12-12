// The Home Reel card (#380 slice 1, Variant B): the independent
// curatorial card in Settings → Site, a SIBLING of <SiteTab /> with its
// own read, draft, and Save — neither Save touches the other, and nothing
// publishes until this card's Save succeeds. One static lead: pick an
// eligible public Gallery photo from the always-visible strip (or Clear)
// to change the DRAFT only, then Save. A retained pick that stopped being
// public stays saved (marked Not public, absent from the strip) and leads
// again automatically if it becomes public; the built-in studio photo
// leads while nothing eligible is saved.
import type { GalleryPhoto, SaveHomeReelInput } from '@sevendays/types';
import { Badge } from '@sevendays/ui/components/badge';
import { Button } from '@sevendays/ui/components/button';
import { Card, CardContent } from '@sevendays/ui/components/card';
import { Skeleton } from '@sevendays/ui/components/skeleton';
import { toast } from '@sevendays/ui/components/sonner';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ImageIcon } from 'lucide-react';
import { useState } from 'react';
import { PendingSpinner, QUERY_ERROR_LINE, QueryErrorState } from '#/components/cms/shared';
import { saveAdminHomeReel } from '#/lib/admin.functions';
import { adminGalleryQueries, adminHomeReelQuery } from '#/lib/cms-queries';
import { thumbUrl } from '#/lib/gallery-thumbs';
import {
  buildHomeReelSavePayload,
  eligibleHomeReelPhotos,
  homeReelDraftFromRead,
} from '#/lib/home-reel-state';
import { SAVING_LABEL } from '#/lib/save-contract';
import {
  fieldErrorsFromDetails,
  SITE_TAB_CARD_CLASSES,
  SITE_TAB_CARD_CONTENT_CLASSES,
} from '#/lib/site-settings-state';

const BUILT_IN_TITLE = 'Built-in studio photo';
const BUILT_IN_CATEGORY = "The studio's own photo";

function photoLabel(photo: GalleryPhoto): string {
  return photo.title ?? photo.caption ?? 'Untitled photo';
}

// The reel's alt/title law is title-first (the landing lead's law): the
// staff frame's title, else the chosen photo's title, else the untitled
// fallback — never the caption-first strip label above.
function reelTitle(title: string | null): string {
  return title ?? 'Untitled photo';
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

  const savedId = reel ? homeReelDraftFromRead(reel) : null;
  const savedFrame = reel?.frames[0] ?? null;
  const isRetained = savedFrame !== null && !savedFrame.isPublic;

  // The draft, seeded from the read once it lands. A background refetch
  // reseeds ONLY a clean draft (render-phase adjustment, the Site tab's
  // seed-during-render precedent): a dirty draft is staff work in flight
  // and is never overwritten by a refetch.
  const [draftId, setDraftId] = useState<string | null>(null);
  const [isSeeded, setIsSeeded] = useState(false);
  const [prevSavedId, setPrevSavedId] = useState<string | null | undefined>(undefined);
  if (reel) {
    if (!isSeeded) {
      setDraftId(savedId);
      setIsSeeded(true);
      setPrevSavedId(savedId);
    } else if (prevSavedId !== savedId) {
      setPrevSavedId(savedId);
      if (draftId === prevSavedId) {
        setDraftId(savedId);
      }
    }
  }

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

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
        const nextId = homeReelDraftFromRead(result.data);
        setDraftId(nextId);
        setPrevSavedId(nextId);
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

  if (reelPending || photosPending || !isSeeded) {
    return (
      <Card className={SITE_TAB_CARD_CLASSES} aria-busy='true'>
        <CardContent className={SITE_TAB_CARD_CONTENT_CLASSES}>
          <Skeleton className='h-32 w-full' />
        </CardContent>
      </Card>
    );
  }

  const allPhotos = photos ?? [];
  const eligible = eligibleHomeReelPhotos(allPhotos);
  const dirty = draftId !== savedId;
  const saving = save.isPending;

  const draftPhoto =
    draftId === null ? null : (allPhotos.find((photo) => photo.id === draftId) ?? null);
  const savedPhoto =
    savedId === null ? null : (allPhotos.find((photo) => photo.id === savedId) ?? null);
  // Committed state renders from the STAFF REEL response (its own photoUrl,
  // title, isPublic), never from the Gallery list — the two reads can
  // disagree, and the Gallery list is only for draft choices/strip tiles.
  const savedTitle = savedFrame ? reelTitle(savedFrame.title) : null;

  // A refresh can make a non-saved draft ineligible (or absent from the
  // Gallery list): the draft is preserved, but it cannot publish.
  const draftIneligible =
    draftId !== null && draftId !== savedId && !eligible.some((photo) => photo.id === draftId);

  // The lead row shows the photo that leads (or would lead) after Save:
  // null draft → built-in; draft === saved → the staff reel frame
  // (including a retained Not-public pick); otherwise the draft's Gallery
  // photo (kept visible even when ineligible, with the warning below).
  const lead: { src: string; title: string; category: string } | null =
    draftId === null
      ? null
      : draftId === savedId && savedFrame
        ? {
            src: savedFrame.photoUrl,
            title: reelTitle(savedFrame.title),
            category: savedPhoto ? categoryName(savedPhoto) : 'Gallery',
          }
        : draftPhoto
          ? {
              src: draftPhoto.photoUrl,
              title: reelTitle(draftPhoto.title),
              category: categoryName(draftPhoto),
            }
          : null;
  const leadTitle = lead ? lead.title : BUILT_IN_TITLE;
  const leadCategory = lead ? lead.category : BUILT_IN_CATEGORY;
  const leadEyebrow = draftIneligible
    ? 'Draft pick — cannot publish'
    : dirty
      ? 'Would lead after Save'
      : isRetained
        ? 'Saved pick — not public'
        : savedId === null
          ? 'Built-in photo'
          : 'Leading now';
  const leadBadge = draftIneligible
    ? 'Not public'
    : dirty
      ? 'Would lead'
      : isRetained
        ? 'Not public'
        : savedId === null
          ? 'Built-in'
          : 'Lead';
  const stillLive =
    savedId === null || isRetained
      ? 'the built-in studio photo'
      : `“${savedTitle ?? 'Untitled photo'}”`;

  const headerBadge = dirty
    ? 'Unsaved changes'
    : isRetained
      ? 'Saved · Not public'
      : savedId === null
        ? 'No pick saved'
        : 'Saved';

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
        </div>
        <p className='mt-1.5 max-w-xl text-[13px] text-muted-foreground'>
          Choose the one photo that leads the homepage. The same reel serves both editions of the
          site.
        </p>

        <div className='mt-4 flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start'>
          <div
            className={`relative aspect-video w-full shrink-0 overflow-hidden rounded-xl bg-muted ring-1 ring-foreground/10 sm:aspect-[4/3] sm:w-[168px] ${
              dirty ? 'shadow-[0_0_0_2px_var(--card),0_0_0_4px_var(--primary)]' : ''
            }`}
          >
            {lead ? (
              <img
                src={lead.src}
                alt={leadTitle}
                className={`size-full object-cover object-right ${!dirty && isRetained ? 'brightness-[0.72] saturate-[0.45]' : ''}`}
              />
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
              {leadBadge}
            </Badge>
          </div>
          <div className='min-w-0 flex-1 pt-0.5'>
            <p className='font-semibold text-[11px] text-muted-foreground uppercase tracking-[0.06em]'>
              {leadEyebrow}
            </p>
            <p className='mt-0.5 break-words font-semibold text-[15px]'>{leadTitle}</p>
            <p className='text-muted-foreground text-xs'>{leadCategory}</p>
            <p className='mt-2 max-w-[480px] text-[13px]'>
              {draftIneligible ? (
                <>
                  <strong>This pick is no longer public; choose another or clear</strong> — it is
                  kept as your draft but cannot be saved.{' '}
                  <span className='text-muted-foreground'>Still live now: {stillLive}.</span>
                </>
              ) : dirty ? (
                <>
                  {draftId === null ? 'Draft cleared' : 'Draft change'} — nothing publishes until
                  you Save.{' '}
                  <span className='text-muted-foreground'>Still live now: {stillLive}.</span>
                </>
              ) : isRetained ? (
                <>
                  “{savedTitle}” is saved but <strong>Not public</strong>, so it is hidden from the
                  homepage and the built-in photo leads instead. It keeps its place in the reel and
                  will lead again automatically if the photo becomes public.
                </>
              ) : savedId === null ? (
                'No Gallery photo is saved, so the studio’s built-in photo leads the homepage.'
              ) : (
                <>“{savedTitle}” is saved and leads the homepage on both editions.</>
              )}
            </p>
          </div>
        </div>

        <div className='mt-[18px] min-w-0 border-border border-t pt-4'>
          <div className='flex min-w-0 flex-col items-start gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3'>
            <h3 className='font-semibold text-[13px]'>Choose from Gallery</h3>
            <p className='min-w-0 text-muted-foreground text-xs'>
              {isRetained
                ? 'Saved pick is not public, so it is not in this list'
                : 'Public photos only · tap to change the draft lead'}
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
                const selected = draftId === photo.id;
                const inReel = savedId === photo.id;
                const label = photoLabel(photo);
                const category = categoryName(photo);
                return (
                  <button
                    key={photo.id}
                    type='button'
                    aria-pressed={selected}
                    aria-label={`${label}, ${category}${inReel ? ', In reel' : ''}`}
                    disabled={saving}
                    onClick={() => {
                      setDraftId(photo.id);
                      setFieldErrors({});
                    }}
                    className='block w-full min-w-0 text-left'
                  >
                    <span
                      className={`relative block aspect-[4/3] overflow-hidden rounded-[10px] bg-muted ring-1 ring-foreground/10 ${
                        selected ? 'shadow-[0_0_0_2px_var(--card),0_0_0_4px_var(--primary)]' : ''
                      }`}
                    >
                      <img
                        src={thumbUrl(photo)}
                        alt=''
                        loading='lazy'
                        decoding='async'
                        className='size-full object-cover'
                      />
                      {inReel ? (
                        <Badge className='absolute top-2 left-2 max-w-[calc(100%-2rem)] truncate text-[11px]'>
                          <Check aria-hidden='true' />
                          In reel
                        </Badge>
                      ) : null}
                      {selected ? (
                        <span
                          aria-hidden='true'
                          className='absolute top-2 right-2 grid size-[22px] place-items-center rounded-full bg-primary text-primary-foreground shadow'
                        >
                          <Check className='size-[13px]' />
                        </span>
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
              In reel — saved lead
            </span>
            <span className='inline-flex items-center gap-1.5'>
              <span
                aria-hidden='true'
                className='inline-block h-3 w-[18px] rounded bg-muted shadow-[0_0_0_2px_var(--card),0_0_0_4px_var(--primary)]'
              />
              Selected in this draft
            </span>
            <span className='min-w-0 sm:ml-auto'>
              {eligible.length} public {eligible.length === 1 ? 'photo' : 'photos'} · one pick at a
              time
            </span>
          </div>
        </div>

        {fieldErrors.galleryPhotoIds ? (
          <p role='alert' className='mt-3 text-destructive text-xs'>
            {fieldErrors.galleryPhotoIds}
          </p>
        ) : null}

        <div className='mt-4 flex min-w-0 flex-col gap-3 border-border border-t pt-4 sm:flex-row sm:items-center sm:justify-between'>
          <p className='min-w-0 text-muted-foreground text-xs'>
            {dirty
              ? 'Nothing publishes until you Save · Saves separately from Site settings'
              : 'Saves separately from Site settings above — neither Save touches the other'}
          </p>
          <div className='flex shrink-0 items-center justify-end gap-2'>
            {draftId !== null ? (
              <Button
                variant='ghost'
                type='button'
                disabled={saving}
                onClick={() => {
                  setDraftId(null);
                  setFieldErrors({});
                }}
              >
                Clear
              </Button>
            ) : null}
            <Button
              type='button'
              disabled={!dirty || saving || draftIneligible}
              aria-busy={saving}
              onClick={() => {
                setFieldErrors({});
                save.mutate(buildHomeReelSavePayload(draftId));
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
