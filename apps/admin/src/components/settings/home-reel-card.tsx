// The Home Reel card (#381 slice 2, reel-only uploads #382): the
// independent curatorial card in Settings → Site, a SIBLING of <SiteTab />
// with its own read, draft, and Save: neither Save touches the other, and
// nothing publishes until this card's Save succeeds; an upload is staged
// only (its row rides the draft by staging key) until Save promotes it.
// The draft is the whole Save payload (rotation toggle + 0–5 ordered
// frames: Gallery picks, retained reel-only frames, fresh uploads). Rows
// drag by a dedicated grip (or the Move up/down buttons) over one local
// order; hidden retained Gallery picks keep their numbered slots, are
// never the Lead, and return automatically if public again. Only
// currently public Gallery photos can be newly picked; the Lead is the
// first eligible draft frame.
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
import type {
  GalleryPhoto,
  HomeReelFraming,
  HomeReelSaveFrame,
  MediaPresignRequest,
  SaveHomeReelInput,
} from '@sevendays/types';
import { Badge } from '@sevendays/ui/components/badge';
import { Button } from '@sevendays/ui/components/button';
import { Card, CardContent } from '@sevendays/ui/components/card';
import { Checkbox } from '@sevendays/ui/components/checkbox';
import { Input } from '@sevendays/ui/components/input';
import { Label } from '@sevendays/ui/components/label';
import { Skeleton } from '@sevendays/ui/components/skeleton';
import { toast } from '@sevendays/ui/components/sonner';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Crop, GripVertical, ImageIcon, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { QUERY_ERROR_LINE, QueryErrorState } from '#/components/cms/shared';
import { FramedReelImage, ReelFramingDialog } from '#/components/settings/ReelFramingDialog';
import { ReelGalleryPicker } from '#/components/settings/ReelGalleryPicker';
import { ReelUpload } from '#/components/settings/ReelUpload';
import { SECTION_FEEDBACK_ID, SectionActions } from '#/components/settings/SectionActions';
import { presignAdminCoverUpload, saveAdminHomeReel } from '#/lib/admin.functions';
import { adminGalleryQueries, adminHomeReelQuery } from '#/lib/cms-queries';
import { type CoverUploadStatus, uploadCover } from '#/lib/cover-upload';
import { thumbUrl } from '#/lib/gallery-thumbs';
import {
  applyReelDraftEdit,
  applyReelFraming,
  bindReelUpload,
  captureReelOnlyRemoval,
  clearReelFramingMemory,
  discardReelEdits,
  draftFromReel,
  editReelFrameAlt,
  effectiveReelGalleryRead,
  firstEligibleReelPick,
  HOME_REEL_MAX_FRAMES,
  type HomeReelDraft,
  homeReelFrameRowId,
  isHomeReelDraftDirty,
  mergeReelGalleryEvidence,
  openReelFramingSession,
  type PendingReelUpload,
  pendingReelReservationCount,
  planHomeReelReseedWithFramingSession,
  type ReelFramingSession,
  type ReelGalleryEvidence,
  reelFramingMode,
  reelGalleryBlockerIds,
  reelGalleryPhotoRead,
  reelGalleryPositions,
  reelGalleryRetryableIds,
  reelSaveInput,
  reinstateRemovedReelFrame,
  rememberedReelFraming,
  rememberReelFraming,
  reorderHomeReelDraft,
  resolveReelGallerySelection,
  retainFramingRowId,
  setReelRotationEnabled,
  takeDeferredReseed,
} from '#/lib/home-reel-state';
import { type ReelUploadPhase, reelFileError, reelUploadControls } from '#/lib/reel-upload';
import {
  fieldErrorsFromDetails,
  SITE_TAB_CARD_CLASSES,
  SITE_TAB_CARD_CONTENT_CLASSES,
} from '#/lib/site-settings-state';

const BUILT_IN_TITLE = 'Built-in studio photo';
const REEL_FEEDBACK_ID = SECTION_FEEDBACK_ID['Homepage Reel'];
const CLEANUP_WARNING = 'The reel was updated, but photo cleanup couldn’t be confirmed.';
const REMOVAL_WARNING =
  'If you save this removal, you’ll need to upload this photo again to add it back to the reel.';

type PendingUpload = PendingReelUpload;

type RemovedReelRow = {
  frame: Extract<HomeReelSaveFrame, { source: 'reel-only' }>;
  previewUrl: string | null;
  prevRowId: string | null;
  nextRowId: string | null;
  /** Index in the DRAFT at removal time (wave 2 Important 2 fallback). */
  draftIndex: number;
};
const BUILT_IN_CATEGORY = "The studio's own photo";
const MAX_FRAMES = HOME_REEL_MAX_FRAMES;

// The reel's alt/title law is title-first (the landing lead's law): the
// staff frame's title, else the chosen photo's title, else the untitled
// fallback, never the caption-first strip label above.
function reelTitle(title: string | null | undefined): string {
  return title ?? 'Untitled photo';
}

// The offending-row line for a staging 400: the first detail pathed at
// `frames/<i>/stagingKey` names the draft row (its alt identifies it to
// staff); anything else yields null and the generic field error stands.
function stagingRowError(details: unknown, draft: HomeReelDraft): string | null {
  if (!Array.isArray(details)) {
    return null;
  }
  for (const detail of details) {
    if (
      detail &&
      typeof detail === 'object' &&
      'path' in detail &&
      'message' in detail &&
      Array.isArray(detail.path) &&
      detail.path[0] === 'frames' &&
      detail.path[2] === 'stagingKey' &&
      typeof detail.message === 'string'
    ) {
      const index = Number(detail.path[1]);
      const frame = draft.frames[index];
      const label =
        frame && frame.source !== 'gallery' && frame.alt.trim()
          ? `row ${index + 1} (“${frame.alt.trim()}”)`
          : `row ${index + 1}`;
      return `${detail.message}, ${label}. Remove or replace that upload, then save again.`;
    }
  }
  return null;
}

// One draft row: the grip is the only drag activator (pointer scrolling
// outside it stays native; the grip owns touch-none), and the same order
// is reachable through the Move up/down buttons and grip keyboard drag.
function SortableReelRow({
  id,
  disabled,
  dragLabel,
  summary,
  details,
  actions,
}: {
  id: string;
  disabled: boolean;
  dragLabel: string;
  summary: ReactNode;
  details: ReactNode;
  actions: ReactNode;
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
      <div className='flex min-w-0 flex-1 flex-wrap items-start gap-x-2.5 gap-y-2'>
        {summary}
        {details}
        {actions}
      </div>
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
  const { data: categories } = useQuery(adminGalleryQueries.categories());

  const [pendingUploads, setPendingUploads] = useState<PendingUpload[]>([]);
  const pendingUploadsRef = useRef<PendingUpload[]>([]);
  const [removedRows, setRemovedRows] = useState<RemovedReelRow[]>([]);
  // #383: the row whose framing dialog is open (mounted by CURRENT row
  // identity), and draft-only memory that restores a removed Gallery
  // pick's framing if the SAME photo is re-added before a committed reseed.
  const [framingRowId, setFramingRowId] = useState<string | null>(null);
  // The open dialog's opening identity/value: a refetch must never reseed the
  // draft under it, and its Apply is staged against what it opened with.
  const framingSessionRef = useRef<ReelFramingSession | null>(null);
  const openFraming = (rowId: string) => {
    const session = openReelFramingSession(draftRef.current, rowId);
    if (!session) {
      return;
    }
    framingSessionRef.current = session;
    setFramingRowId(rowId);
  };
  const closeFraming = () => {
    framingSessionRef.current = null;
    setFramingRowId(null);
  };
  const rememberedFramingRef = useRef<Record<string, HomeReelFraming | null>>({});
  const uploadControllersRef = useRef(new Map<string, AbortController>());
  const uploadGenerationsRef = useRef(new Map<string, number>());
  const uploadGenerationSeqRef = useRef(0);

  const savedDraft = reel ? draftFromReel(reel) : null;

  // The draft, seeded from the read once it lands. A background refetch
  // reseeds ONLY a clean draft (render-phase adjustment, the Site tab's
  // seed-during-render precedent): a dirty draft is staff work in flight
  // and is never overwritten by a refetch.
  const [draft, setDraft] = useState<HomeReelDraft>({
    rotationEnabled: false,
    removedReelOnlyFrameIds: [],
    frames: [],
  });
  // #394: picked Gallery DTOs retained by ID so an off-page pic still has
  // its title/thumbnail/category while the independent by-ID read refreshes.
  const [pickedPhotos, setPickedPhotos] = useState<Record<string, GalleryPhoto>>({});
  const pickedPhotosRef = useRef<Record<string, GalleryPhoto>>({});
  const rememberPickedPhoto = (photo: GalleryPhoto) => {
    pickedPhotosRef.current = { ...pickedPhotosRef.current, [photo.id]: photo };
    setPickedPhotos(pickedPhotosRef.current);
  };
  const draftGalleryIds = draft.frames.flatMap((frame) =>
    frame.source === 'gallery' ? [frame.galleryPhotoId] : []
  );
  const selectedGalleryIds = [...new Set(draftGalleryIds)];
  // #394: only selected Gallery IDs are refreshed by ID (at most five),
  // with the card's established mount/focus revalidation posture.
  const selectedPhotoQueries = useQueries({
    queries: selectedGalleryIds.map((id) => ({
      ...adminGalleryQueries.photo(id),
      refetchOnMount: 'always' as const,
      refetchOnWindowFocus: 'always' as const,
      retry: false,
    })),
  });
  // #394 final review I3: latest confirmed evidence survives later
  // failed/unconfirmed refreshes; draft-only metadata resets on reseed/Discard.
  const [galleryEvidence, setGalleryEvidence] = useState<Record<string, ReelGalleryEvidence>>({});
  const selectedReads = new Map(
    selectedGalleryIds.map(
      (id, index) => [id, reelGalleryPhotoRead(selectedPhotoQueries[index])] as const
    )
  );
  const mergedEvidence = mergeReelGalleryEvidence(galleryEvidence, selectedReads);
  if (mergedEvidence !== galleryEvidence) {
    setGalleryEvidence(mergedEvidence);
  }
  const [isSeeded, setIsSeeded] = useState(false);
  const [prevSaved, setPrevSaved] = useState<HomeReelDraft | null>(null);
  // Wave 2: ref mirrors updated SYNCHRONOUSLY at every mutation site
  // (applyDraft/applyPending below), so render-phase reseeding and async
  // upload callbacks always read CURRENT pending/draft state, never a
  // ref that only catches up in a post-render effect.
  const draftRef = useRef(draft);
  const prevSavedRef = useRef<HomeReelDraft | null>(null);
  const deferredSavedRef = useRef<HomeReelDraft | null>(null);
  // Declared before the render-phase reseed plan below so a live preview or
  // transfer defers background refetches just like a pending upload.
  const uploadPhaseRef = useRef<ReelUploadPhase>('idle');
  const applyDraft = (next: HomeReelDraft) => {
    draftRef.current = next;
    setDraft(next);
  };
  const applyPending = (next: PendingUpload[]) => {
    pendingUploadsRef.current = next;
    setPendingUploads(next);
  };
  const advanceBaseline = (next: HomeReelDraft) => {
    prevSavedRef.current = next;
    setPrevSaved(next);
  };
  const resetGalleryDraftMetadata = () => {
    pickedPhotosRef.current = {};
    setPickedPhotos({});
    setGalleryEvidence({});
  };
  if (savedDraft) {
    if (!isSeeded) {
      applyDraft(savedDraft);
      setIsSeeded(true);
      advanceBaseline(savedDraft);
    } else if (prevSaved) {
      // The baseline advances ONLY together with a reseed (wave 2 New
      // Important): while an upload is pending the refetch is deferred
      // (remembered, baseline untouched) and replayed when pending ends
      // and the draft is still clean, abandoning an upload can never
      // leave a stale clean draft behind the baseline.
      const plan = planHomeReelReseedWithFramingSession({
        saved: savedDraft,
        prevSaved,
        draft,
        pendingCount:
          uploadPhaseRef.current !== 'idle' || pendingUploadsRef.current.length > 0
            ? Math.max(1, pendingUploadsRef.current.length)
            : 0,
        session: framingRowId ? framingSessionRef.current : null,
      });
      if (plan === 'reseed') {
        applyDraft(savedDraft);
        advanceBaseline(savedDraft);
        deferredSavedRef.current = null;
        rememberedFramingRef.current = clearReelFramingMemory();
        resetGalleryDraftMetadata();
      } else if (plan === 'defer') {
        deferredSavedRef.current = savedDraft;
      } else if (
        deferredSavedRef.current &&
        isHomeReelDraftDirty(deferredSavedRef.current, savedDraft)
      ) {
        // The latest save moved again since the deferral, so the
        // remembered snapshot is superseded; only the latest saved state
        // may ever be replayed.
        deferredSavedRef.current = null;
      }
    }
  }

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // Transient upload state (#382): pending rows reserve a slot and block
  // Save; bound staging previews are display-only (the draft carries the
  // staging key, never the preview). Neither rides the Save payload
  // beyond the frame it becomes.
  const [uploadAlt, setUploadAlt] = useState('');
  const uploadAltRef = useRef('');
  // #394 Task 4: the card owns the chosen file, its local URL, alt and the
  // upload generation. Previews/failures reserve no slot; only the live
  // transfer phase counts one.
  const [uploadPhase, setUploadPhase] = useState<ReelUploadPhase>('idle');
  const setUploadPhaseSync = (next: ReelUploadPhase) => {
    uploadPhaseRef.current = next;
    setUploadPhase(next);
  };
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const selectedFileRef = useRef<File | null>(null);
  const [uploadPreviewUrl, setUploadPreviewUrl] = useState<string | null>(null);
  const uploadPreviewUrlRef = useRef<string | null>(null);
  const [previewDecoded, setPreviewDecoded] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<string | null>(null);
  const [uploadFeedbackIsError, setUploadFeedbackIsError] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<CoverUploadStatus | null>(null);
  const [boundPreviews, setBoundPreviews] = useState<Record<string, string>>({});
  const boundPreviewsRef = useRef<Record<string, string>>({});
  const [cleanupWarning, setCleanupWarning] = useState(false);
  const [stagingError, setStagingError] = useState<string | null>(null);

  const revokeAllBoundPreviews = () => {
    for (const url of Object.values(boundPreviewsRef.current)) {
      URL.revokeObjectURL(url);
    }
    boundPreviewsRef.current = {};
    setBoundPreviews({});
  };
  const revokeBoundPreview = (stagingKey: string) => {
    const url = boundPreviewsRef.current[stagingKey];
    if (url) {
      URL.revokeObjectURL(url);
      const next = { ...boundPreviewsRef.current };
      delete next[stagingKey];
      boundPreviewsRef.current = next;
      setBoundPreviews(next);
    }
  };
  const revokeSelectionPreview = () => {
    if (uploadPreviewUrlRef.current) {
      URL.revokeObjectURL(uploadPreviewUrlRef.current);
      uploadPreviewUrlRef.current = null;
    }
    setUploadPreviewUrl(null);
  };
  const resetUploadSelection = () => {
    revokeSelectionPreview();
    setPreviewDecoded(false);
    selectedFileRef.current = null;
    setSelectedFile(null);
    uploadAltRef.current = '';
    setUploadAlt('');
    setUploadStatus(null);
    setUploadFeedback(null);
    setUploadFeedbackIsError(false);
  };
  // #394 final review I5: Add stays unavailable until the blob preview
  // actually decodes. URL identity is the selection generation: late
  // load/error callbacks from a replaced/cancelled preview are ignored.
  const handlePreviewReady = (url: string) => {
    if (uploadPreviewUrlRef.current !== url || uploadPhaseRef.current !== 'preview') {
      return;
    }
    setPreviewDecoded(true);
  };
  const handlePreviewError = (url: string) => {
    if (uploadPreviewUrlRef.current !== url || uploadPhaseRef.current !== 'preview') {
      return;
    }
    resetUploadSelection();
    setUploadPhaseSync('idle');
    setUploadFeedback('This file couldn’t be decoded as a JPG. Choose a different photo.');
    setUploadFeedbackIsError(true);
  };
  const abortUploads = () => {
    // Invalidate generations BEFORE aborting so late callbacks can never
    // bind, resurrect or leak a preview.
    uploadGenerationsRef.current.clear();
    for (const controller of uploadControllersRef.current.values()) {
      controller.abort();
    }
    uploadControllersRef.current.clear();
  };
  const revokePendingPreviews = () => {
    for (const pending of pendingUploadsRef.current) {
      if (pending.previewUrl) {
        URL.revokeObjectURL(pending.previewUrl);
      }
    }
  };
  const activeReservedSlots = () => pendingReelReservationCount(pendingUploadsRef.current);
  useEffect(() => {
    return () => {
      for (const url of Object.values(boundPreviewsRef.current)) {
        URL.revokeObjectURL(url);
      }
      if (uploadPreviewUrlRef.current) {
        URL.revokeObjectURL(uploadPreviewUrlRef.current);
      }
      for (const pending of pendingUploadsRef.current) {
        if (pending.previewUrl) {
          URL.revokeObjectURL(pending.previewUrl);
        }
      }
      uploadGenerationsRef.current.clear();
      for (const controller of uploadControllersRef.current.values()) {
        controller.abort();
      }
      uploadControllersRef.current.clear();
    };
  }, []);
  useEffect(() => {
    pendingUploadsRef.current = pendingUploads;
  }, [pendingUploads]);
  // Ref mirror for async upload callbacks (backup for render-phase adjustments; event paths update synchronously via applyDraft).
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  // Replay a deferred refetch when the last pending upload ends (abandon
  // or bound-then-removed) and the draft is still clean vs the baseline
  // that was deliberately NOT advanced while pending (wave 2). Keyed to
  // draft + pending commits: bound-then-removed restores cleanliness
  // after pending already ended, which must replay too (fixer Minor).
  // biome-ignore lint/correctness/useExhaustiveDependencies: state is read through the synchronous refs
  useEffect(() => {
    // An open framing session owns the draft until it closes: never replay a
    // deferred refetch under it (that would discard its opening value).
    if (framingRowId || pendingUploads.length > 0 || uploadPhase !== 'idle' || !savedDraft) {
      return;
    }
    const deferred = takeDeferredReseed({
      draft: draftRef.current,
      prevSaved: prevSavedRef.current,
      deferred: deferredSavedRef.current,
      pendingCount: pendingUploadsRef.current.length + (uploadPhaseRef.current === 'idle' ? 0 : 1),
      saved: savedDraft,
    });
    if (deferred) {
      deferredSavedRef.current = null;
      applyDraft(deferred);
      advanceBaseline(deferred);
      rememberedFramingRef.current = clearReelFramingMemory();
      resetGalleryDraftMetadata();
    }
  }, [pendingUploads, draft, savedDraft, framingRowId, uploadPhase]);

  // An open framing session is bound to its row identity: if that row is
  // genuinely gone from the draft, clear the target instead of reopening on
  // a later refetch (a reorder keeps it).
  useEffect(() => {
    if (framingRowId && !retainFramingRowId(framingRowId, draft)) {
      framingSessionRef.current = null;
      setFramingRowId(null);
    }
  }, [framingRowId, draft]);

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

  const saveRequestedRef = useRef(false);
  const save = useMutation({
    mutationFn: (payload: SaveHomeReelInput) => saveAdminHomeReel({ data: payload }),
    onSuccess: async (result) => {
      if (result.ok) {
        // Both committed outcomes reseed from the returned snapshot; only
        // `complete` earns the normal confirmation; `unconfirmed` shows
        // the cleanup warning instead and is never resubmitted.
        const { photoCleanup, ...reelData } = result.data;
        if (photoCleanup === 'complete') {
          toast.success('Saved.', { id: REEL_FEEDBACK_ID });
        } else {
          toast.warning(CLEANUP_WARNING, { id: REEL_FEEDBACK_ID });
        }
        setCleanupWarning(photoCleanup === 'unconfirmed');
        // Cancel any outstanding reel read BEFORE installing the Save
        // response, so an older in-flight GET cannot overwrite it.
        await queryClient.cancelQueries({ queryKey: adminHomeReelQuery.all().queryKey });
        queryClient.setQueryData(adminHomeReelQuery.all().queryKey, reelData);
        // Reseed the draft from the refreshed read; the committed snapshot
        // moves only here, on success.
        const next = draftFromReel(reelData);
        applyDraft(next);
        advanceBaseline(next);
        deferredSavedRef.current = null;
        rememberedFramingRef.current = clearReelFramingMemory();
        resetGalleryDraftMetadata();
        closeFraming();
        setIsSeeded(true);
        setFieldErrors({});
        setStagingError(null);
        abortUploads();
        revokePendingPreviews();
        applyPending([]);
        setRemovedRows([]);
        resetUploadSelection();
        setUploadPhaseSync('idle');
        revokeAllBoundPreviews();
      } else {
        // Failure preserves the draft and the committed snapshot alike.
        setFieldErrors(fieldErrorsFromDetails(result.details));
        // Name the offending row for a staging failure (#382 review
        // Important 3), not just the generic frames bucket: the detail
        // path carries the draft index whose alt identifies the row.
        setStagingError(stagingRowError(result.details, draftRef.current));
        toast.error(result.message, { id: REEL_FEEDBACK_ID });
      }
    },
    onError: (error) => {
      toast.error(error.message, { id: REEL_FEEDBACK_ID });
    },
    onSettled: () => {
      saveRequestedRef.current = false;
    },
  });

  const categoryName = (photo: GalleryPhoto): string =>
    categories?.find((category) => category.id === photo.categoryId)?.name ?? 'Gallery';

  if (reelError && !isSeeded && !reel) {
    return (
      <Card className={SITE_TAB_CARD_CLASSES}>
        <CardContent className={SITE_TAB_CARD_CONTENT_CLASSES}>
          <QueryErrorState
            line={QUERY_ERROR_LINE}
            onRetry={() => {
              if (reelError) void refetchReel();
            }}
          />
        </CardContent>
      </Card>
    );
  }

  if (reelPending || !isSeeded || !savedDraft || !reel) {
    return (
      <Card className={SITE_TAB_CARD_CLASSES} aria-busy='true'>
        <CardContent className={SITE_TAB_CARD_CONTENT_CLASSES}>
          <Skeleton className='h-32 w-full' />
        </CardContent>
      </Card>
    );
  }

  const allSavedFrames = reel?.frames ?? [];
  const savedFrameByGalleryId = new Map(
    allSavedFrames.flatMap((frame) =>
      frame.source === 'gallery' ? [[frame.galleryPhotoId, frame] as const] : []
    )
  );
  const savedReelOnlyById = new Map(
    allSavedFrames.flatMap((frame) =>
      frame.source === 'reel-only' ? [[frame.id, frame] as const] : []
    )
  );
  const savedGalleryIds = savedDraft.frames.flatMap((frame) =>
    frame.source === 'gallery' ? [frame.galleryPhotoId] : []
  );
  const selectedQueryById = new Map(
    selectedGalleryIds.map((id, index) => [id, selectedPhotoQueries[index]] as const)
  );
  const effectiveReads = new Map(
    selectedGalleryIds.map(
      (id) =>
        [
          id,
          effectiveReelGalleryRead(
            selectedReads.get(id) ?? { status: 'unconfirmed' as const },
            galleryEvidence[id]
          ),
        ] as const
    )
  );
  const selectedResolutions = new Map(
    selectedGalleryIds.map((id) => {
      const read = effectiveReads.get(id) ?? { status: 'unconfirmed' as const };
      const saved = savedFrameByGalleryId.get(id);
      return [
        id,
        resolveReelGallerySelection({
          id,
          read,
          retained: pickedPhotos[id],
          ...(saved ? { saved: { isPublic: saved.isPublic } } : {}),
        }),
      ] as const;
    })
  );
  const photoById = new Map<string, GalleryPhoto>();
  for (const [id, resolved] of selectedResolutions) {
    if (resolved.photo) {
      photoById.set(id, resolved.photo);
    }
  }
  const isCurrentlyPublic = (id: string): boolean => selectedResolutions.get(id)?.isPublic ?? false;
  const eligibilityPhotos: Pick<GalleryPhoto, 'id' | 'isActive' | 'categoryId'>[] = [];
  for (const resolved of selectedResolutions.values()) {
    if (resolved.eligibility) {
      eligibilityPhotos.push(resolved.eligibility);
    }
  }

  // #394: dirty compares against the edit baseline, never the newest
  // successful read (a deferred read must not turn a dirty draft clean or
  // make Save compare framing against the wrong snapshot). A live preview,
  // transfer or retryable failure is unfinished work Discard must cancel.
  const baselineDraft = prevSaved ?? savedDraft;
  const saving = save.isPending;
  const uploadControls = reelUploadControls(
    draft.frames.length,
    uploadPhase,
    uploadAlt,
    saving,
    previewDecoded
  );
  const dirty =
    isHomeReelDraftDirty(draft, baselineDraft) ||
    pendingUploads.length > 0 ||
    uploadPhase !== 'idle';
  // #394 upload capacity: every draft frame counts, plus one ONLY while a
  // transfer is live; previews and failed rows reserve nothing.
  const slotsUsed = uploadControls.slotsUsed;
  const leadRowId = firstEligibleReelPick(draft, eligibilityPhotos);
  const leadDraftFrame = leadRowId
    ? draft.frames.find((f) => homeReelFrameRowId(f) === leadRowId)
    : undefined;
  const eligibleInDraft = draft.frames.filter(
    (f) => f.source !== 'gallery' || isCurrentlyPublic(f.galleryPhotoId)
  ).length;
  // A NEWLY added pick whose independent by-ID read confirms 404 or
  // non-public blocks this draft; a cache miss/pending/transport error is
  // not proof of removal, and an already-saved retained (hidden) row never
  // blocks retaining it. The API remains the final authority either way.
  const blockerIds = reelGalleryBlockerIds({
    draftGalleryIds,
    savedGalleryIds,
    reads: effectiveReads,
  });
  const hasBlocker = blockerIds.length > 0;
  const retryableSelectedIds = reelGalleryRetryableIds({
    selectedIds: selectedGalleryIds,
    reads: selectedQueryById,
  });
  const hasBlankAlt = draft.frames.some((f) => f.source !== 'gallery' && !f.alt.trim());
  const atCap = slotsUsed >= MAX_FRAMES;
  const draftPosition = reelGalleryPositions(draft.frames);
  const uploadProgress =
    uploadPhase === 'transferring'
      ? uploadStatus?.phase === 'uploading' && uploadStatus.total > 0
        ? Math.round((uploadStatus.sent / uploadStatus.total) * 100)
        : 0
      : null;
  let uploadFeedbackText: string | null = uploadFeedback;
  let uploadFeedbackError = uploadFeedbackIsError;
  if (!uploadFeedbackText) {
    if (uploadPhase === 'failed') {
      const message = uploadStatus?.phase === 'failed' ? uploadStatus.message : '';
      uploadFeedbackText = `${message ? `${message} ` : 'Upload failed. '}Retry or cancel the upload before you save.`;
      uploadFeedbackError = true;
    } else if (uploadPhase === 'preview') {
      uploadFeedbackText =
        draft.frames.length >= MAX_FRAMES
          ? 'Remove a reel photo to add this JPG, or cancel the preview to save.'
          : 'Add the photo or cancel the preview before you save.';
      uploadFeedbackError = false;
    } else if (uploadPhase === 'transferring') {
      uploadFeedbackText = `Uploading… ${uploadProgress ?? 0}%. Wait for it to finish or cancel before you save.`;
      uploadFeedbackError = false;
    }
  }

  const leadMode = leadRowId ? reelFramingMode(draft, eligibilityPhotos, leadRowId) : 'static';
  const leadGalleryId = leadDraftFrame?.source === 'gallery' ? leadDraftFrame.galleryPhotoId : null;
  const leadPhoto = leadGalleryId ? photoById.get(leadGalleryId) : undefined;
  const leadSavedGallery = leadGalleryId ? savedFrameByGalleryId.get(leadGalleryId) : undefined;
  const leadSrc =
    leadDraftFrame?.source === 'gallery'
      ? (leadPhoto?.photoUrl ?? leadSavedGallery?.photoUrl ?? null)
      : leadDraftFrame?.source === 'reel-only'
        ? (savedReelOnlyById.get(leadDraftFrame.frameId)?.photoUrl ?? null)
        : leadDraftFrame?.source === 'reel-upload'
          ? (boundPreviews[leadDraftFrame.stagingKey] ?? null)
          : null;
  const leadTitle = leadDraftFrame
    ? leadDraftFrame.source === 'gallery'
      ? reelTitle(leadPhoto?.title ?? leadSavedGallery?.title)
      : leadDraftFrame.alt
    : BUILT_IN_TITLE;
  const leadCategory =
    leadDraftFrame?.source === 'gallery'
      ? leadPhoto
        ? categoryName(leadPhoto)
        : 'Gallery'
      : leadPhoto
        ? categoryName(leadPhoto)
        : leadDraftFrame?.source === 'reel-only'
          ? 'Reel photo'
          : leadDraftFrame?.source === 'reel-upload'
            ? 'New reel upload'
            : BUILT_IN_CATEGORY;
  const leadEyebrow = hasBlocker
    ? 'Draft: a new pick cannot publish'
    : dirty
      ? 'Would lead after Save'
      : leadDraftFrame
        ? 'Leading now'
        : 'Built-in photo';

  // The framing dialog mounts by CURRENT row identity: if that row leaves
  // the draft while it is open, the dialog unmounts instead of ever
  // applying its staged value to a replacement row.
  const activeFramingRowId = retainFramingRowId(framingRowId, draft);
  const framingFrame = activeFramingRowId
    ? draft.frames.find((frame) => homeReelFrameRowId(frame) === activeFramingRowId)
    : undefined;
  const framingGalleryId = framingFrame?.source === 'gallery' ? framingFrame.galleryPhotoId : null;
  const framingPhoto = framingGalleryId ? photoById.get(framingGalleryId) : undefined;
  const framingSavedGallery = framingGalleryId
    ? savedFrameByGalleryId.get(framingGalleryId)
    : undefined;
  const framingSrc = framingFrame
    ? framingFrame.source === 'gallery'
      ? (framingPhoto?.photoUrl ?? framingSavedGallery?.photoUrl ?? null)
      : framingFrame.source === 'reel-only'
        ? (savedReelOnlyById.get(framingFrame.frameId)?.photoUrl ?? null)
        : (boundPreviews[framingFrame.stagingKey] ?? null)
    : null;
  const framingTitle = framingFrame
    ? framingFrame.source === 'gallery'
      ? reelTitle(framingPhoto?.title ?? framingSavedGallery?.title)
      : framingFrame.alt
    : '';

  const rotationExplanation = !draft.rotationEnabled
    ? 'Off keeps the list exactly as ordered here; the first eligible frame leads.'
    : eligibleInDraft === 0
      ? 'On with no eligible frames uses the built-in still.'
      : eligibleInDraft === 1
        ? 'Rotation starts at two eligible frames. With one eligible frame, that frame stays on screen.'
        : 'On with two or more eligible frames, the reel rotates in staff order.';

  // The ONE draft-mutation law: every competing edit is applied to the
  // CURRENT draft (applyReelDraftEdit), never a captured render snapshot,
  // so an upload binding asynchronously between render and click cannot
  // be erased by a stale whole-draft replacement.
  const updateDraft = (edit: (current: HomeReelDraft) => HomeReelDraft) => {
    applyDraft(applyReelDraftEdit(draftRef.current, edit));
    setFieldErrors({});
    setCleanupWarning(false);
    setStagingError(null);
  };

  const canSave =
    !hasBlocker && !hasBlankAlt && !uploadControls.blocksSave && pendingUploads.length === 0;

  const handleSave = () => {
    // A double click can beat the disabled render: the synchronous guard
    // keeps one form submit to one PUT. Only framing DIFFERENCES ride the
    // Save, compared against the SEEDED baseline (not the latest refetch).
    if (saveRequestedRef.current || save.isPending || !canSave || !dirty) {
      return;
    }
    saveRequestedRef.current = true;
    setFieldErrors({});
    save.mutate(reelSaveInput(draftRef.current, prevSavedRef.current ?? baselineDraft));
  };

  const handleDiscard = () => {
    // Invalidate every upload generation BEFORE aborting, so a late bound
    // or failed callback can neither resurrect the discarded row nor leak
    // its local preview (handlePendingStatus revokes a late bound URL).
    abortUploads();
    revokePendingPreviews();
    revokeAllBoundPreviews();
    applyPending([]);
    setRemovedRows([]);
    rememberedFramingRef.current = clearReelFramingMemory();
    resetUploadSelection();
    setUploadPhaseSync('idle');
    setCleanupWarning(false);
    setStagingError(null);
    setFieldErrors({});
    closeFraming();
    pendingFocusRef.current = null;
    // Restore draft and baseline together from the newest accepted saved
    // read, keep its saved framing, and consume the deferred snapshot once:
    // no PUT, no object deletion, no Site interaction.
    const reset = discardReelEdits(reel);
    applyDraft(reset.draft);
    advanceBaseline(reset.draft);
    deferredSavedRef.current = null;
    resetGalleryDraftMetadata();
  };

  const moveBy = (id: string, delta: number) => {
    const current = draftRef.current;
    const rowIds = current.frames.map(homeReelFrameRowId);
    const index = rowIds.indexOf(id);
    const target = rowIds[index + delta];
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
          : newIndex === draft.frames.length - 1
            ? 'up'
            : 'down',
    };
    updateDraft((draft) => reorderHomeReelDraft(draft, id, target));
  };

  const removeRow = (id: string, index: number, options?: { focusStrip?: boolean }) => {
    const current = draftRef.current;
    const removed = current.frames.find((f) => homeReelFrameRowId(f) === id);
    if (removed?.source === 'reel-upload') {
      revokeBoundPreview(removed.stagingKey);
    }
    // #383: keep a removed Gallery pick's staged framing by Photo ID so
    // re-adding the SAME photo before a committed reseed restores it.
    if (removed?.source === 'gallery') {
      rememberedFramingRef.current = rememberReelFraming(rememberedFramingRef.current, removed);
    }
    const remaining = current.frames.filter((f) => homeReelFrameRowId(f) !== id);
    const target = remaining[index] ?? remaining[index - 1];
    if (options?.focusStrip !== false) {
      pendingFocusRef.current = target
        ? { rowId: homeReelFrameRowId(target), target: 'grip' }
        : { heading: true };
    }
    if (removed?.source === 'reel-only') {
      // Capture the FULL row (edited alt, preview, draft neighbours AND
      // draft index) for Undo, and acknowledge the removal explicitly so
      // the Save payload names every published reel-only frame it drops
      // (#382 review Critical + wave 2 Important 2). One transition on
      // the current (ref) draft; Undo reverses both halves.
      const captured = captureReelOnlyRemoval(draftRef.current, removed.frameId);
      if (captured) {
        const entry: RemovedReelRow = {
          frame: captured.removed.frame,
          previewUrl: savedReelOnlyById.get(removed.frameId)?.photoUrl ?? null,
          prevRowId: captured.removed.prevRowId,
          nextRowId: captured.removed.nextRowId,
          draftIndex: captured.removed.draftIndex,
        };
        setRemovedRows((prev) => [
          ...prev.filter((e) => e.frame.frameId !== removed.frameId),
          entry,
        ]);
        updateDraft(
          (current) => captureReelOnlyRemoval(current, removed.frameId)?.draft ?? current
        );
        return;
      }
    }
    updateDraft((draft) => ({
      ...draft,
      frames: draft.frames.filter((f) => homeReelFrameRowId(f) !== id),
    }));
  };

  // #394: toggles from the Gallery picker use the same draft paths as the
  // strip: a selected tile removes via removeRow (never deletes Gallery),
  // an unselected tile appends once and restores remembered framing.
  const toggleGalleryPhoto = (photo: GalleryPhoto) => {
    const current = draftRef.current;
    const existingIndex = current.frames.findIndex(
      (frame) => frame.source === 'gallery' && frame.galleryPhotoId === photo.id
    );
    if (existingIndex >= 0) {
      const existing = current.frames[existingIndex];
      if (existing) {
        removeRow(homeReelFrameRowId(existing), existingIndex, { focusStrip: false });
      }
      return;
    }
    if (current.frames.length + activeReservedSlots() >= MAX_FRAMES) {
      return;
    }
    rememberPickedPhoto(photo);
    const remembered = rememberedReelFraming(rememberedFramingRef.current, `gallery:${photo.id}`);
    updateDraft((draft) => {
      if (
        draft.frames.length + activeReservedSlots() >= MAX_FRAMES ||
        draft.frames.some(
          (frame) => frame.source === 'gallery' && frame.galleryPhotoId === photo.id
        )
      ) {
        return draft;
      }
      return {
        ...draft,
        frames: [
          ...draft.frames,
          {
            source: 'gallery',
            galleryPhotoId: photo.id,
            ...(remembered !== undefined ? { framing: remembered } : {}),
          },
        ],
      };
    });
  };

  const updateFrameAlt = (index: number, alt: string) => {
    updateDraft((draft) => editReelFrameAlt(draft, index, alt));
  };

  const retrySelectedPhotos = () => {
    for (let index = 0; index < selectedGalleryIds.length; index += 1) {
      const id = selectedGalleryIds[index];
      if (id && retryableSelectedIds.includes(id)) {
        void selectedPhotoQueries[index]?.refetch();
      }
    }
  };

  // Undo a draft-only removal of a published reel-only frame: reinserts
  // the captured row (with its edited alt) before its old next neighbour,
  // else after its old previous neighbour, else at the clamped draft
  // removal index, so undoing removals in any order restores the exact order.
  // The acknowledgement entry leaves with it, and the cap is never crossed.
  const undoRemovedRow = (entry: RemovedReelRow) => {
    // One transition on the current (ref) draft; the fallback index is
    // the DRAFT index at removal (wave 2 Important 2). At cap the entry
    // is kept so Undo remains available once a slot frees.
    if (draftRef.current.frames.length + activeReservedSlots() >= MAX_FRAMES) {
      return;
    }
    const next = reinstateRemovedReelFrame(draftRef.current, {
      frame: entry.frame,
      prevRowId: entry.prevRowId,
      nextRowId: entry.nextRowId,
      draftIndex: entry.draftIndex,
    });
    if (!next) {
      return;
    }
    setRemovedRows((prev) => prev.filter((e) => e.frame.frameId !== entry.frame.frameId));
    applyDraft(next);
    setFieldErrors({});
    setCleanupWarning(false);
  };

  // --- The upload loop (#382, preview-gated #394): local preview → Add →
  // presign → XHR PUT → bound draft frame ---
  // The staged row is NOT published by the upload; it rides the next Save
  // (the only publication point) as a reel-upload frame.

  const presignReelUpload = async (req: MediaPresignRequest) => {
    const result = await presignAdminCoverUpload({ data: req });
    if (!result.ok) {
      throw new Error(result.message);
    }
    return result.data;
  };

  // Late callbacks from an abandoned upload are ignored by generation
  // token: abandoning deletes the token before aborting, so a bound or
  // progress event racing the abort can neither resurrect the row nor
  // leak its preview (revoked on sight below).
  const handlePendingStatus = (
    id: string,
    generation: number,
    alt: string,
    next: CoverUploadStatus
  ) => {
    if (uploadGenerationsRef.current.get(id) !== generation) {
      if (next.phase === 'bound') {
        URL.revokeObjectURL(next.previewUrl);
      }
      return;
    }
    if (next.phase === 'bound') {
      uploadGenerationsRef.current.delete(id);
      uploadControllersRef.current.delete(id);
      // Binding is ONE pure transition over the CURRENT editor state
      // (draft + pending + previews), so an intervening alt/rotation edit
      // is composed, never replaced, and a full reel keeps a recoverable
      // overflow row with its preview instead of dropping the upload.
      const bound = bindReelUpload(
        {
          draft: draftRef.current,
          pending: pendingUploadsRef.current,
          previews: boundPreviewsRef.current,
        },
        {
          pendingId: id,
          stagingKey: next.stagingKey,
          alt,
          previewUrl: next.previewUrl,
        }
      );
      if (bound.outcome === 'bound') {
        boundPreviewsRef.current = bound.state.previews;
        setBoundPreviews(bound.state.previews);
        applyDraft(bound.state.draft);
        applyPending(bound.state.pending);
        // The bound frame now owns its staged preview; the local selection
        // preview and alt belong to the completed transfer.
        resetUploadSelection();
        setUploadPhaseSync('idle');
      } else {
        // Defensive overflow: keep the local preview + alt retryable, drop
        // the bound URL so it cannot leak, and release the reservation.
        URL.revokeObjectURL(next.previewUrl);
        applyPending(
          bound.state.pending.map((pending) => ({
            id: pending.id,
            alt: pending.alt,
            status: pending.status,
          }))
        );
        const failure = bound.state.pending.find((pending) => pending.id === id)?.status;
        setUploadStatus(
          failure && failure.phase === 'failed'
            ? failure
            : {
                phase: 'failed',
                message: 'Reel is full: remove a frame, then remove this upload and try again.',
              }
        );
        setUploadPhaseSync('failed');
      }
      setFieldErrors({});
      return;
    }
    if (next.phase === 'failed' || next.phase === 'idle') {
      uploadGenerationsRef.current.delete(id);
      uploadControllersRef.current.delete(id);
    }
    applyPending(
      pendingUploadsRef.current.map((pending) =>
        pending.id === id ? { ...pending, status: next } : pending
      )
    );
    setUploadStatus(next);
    if (next.phase === 'failed') {
      setUploadPhaseSync('failed');
    }
  };

  // The single-file drop/chooser check runs before any preview or presign;
  // an invalid selection leaves the current preview/alt untouched and shows
  // plain feedback. An empty chooser cancellation is a no-op.
  const handleFiles = (files: readonly File[]) => {
    if (
      files.length === 0 ||
      uploadPhaseRef.current !== 'idle' ||
      save.isPending ||
      saveRequestedRef.current ||
      draftRef.current.frames.length + activeReservedSlots() >= MAX_FRAMES
    ) {
      return;
    }
    const error = reelFileError(files);
    if (error) {
      setUploadFeedback(error);
      setUploadFeedbackIsError(true);
      return;
    }
    const file = files[0] as File;
    // Replacement invalidates any stale generation/pending row first.
    abortUploads();
    revokePendingPreviews();
    applyPending([]);
    resetUploadSelection();
    const previewUrl = URL.createObjectURL(file);
    uploadPreviewUrlRef.current = previewUrl;
    setUploadPreviewUrl(previewUrl);
    selectedFileRef.current = file;
    setSelectedFile(file);
    setPreviewDecoded(false);
    setUploadPhaseSync('preview');
  };

  const handleAltChange = (alt: string) => {
    uploadAltRef.current = alt;
    setUploadAlt(alt);
  };

  const handleAdd = () => {
    if (uploadPhaseRef.current === 'transferring' || uploadControllersRef.current.size > 0) {
      return;
    }
    if (uploadPhaseRef.current !== 'preview' && uploadPhaseRef.current !== 'failed') {
      return;
    }
    const controls = reelUploadControls(
      draftRef.current.frames.length,
      uploadPhaseRef.current,
      uploadAltRef.current,
      save.isPending || saveRequestedRef.current,
      previewDecoded
    );
    const alt = uploadAltRef.current.trim();
    if (
      !controls.canAdd ||
      !alt ||
      !selectedFileRef.current ||
      draftRef.current.frames.length + activeReservedSlots() >= MAX_FRAMES
    ) {
      return;
    }
    // Retry replaces the failed row; never keep stale pending preview state.
    revokePendingPreviews();
    const file = selectedFileRef.current;
    const id = crypto.randomUUID();
    const generation = ++uploadGenerationSeqRef.current;
    const controller = new AbortController();
    uploadGenerationsRef.current.set(id, generation);
    uploadControllersRef.current.set(id, controller);
    applyPending([{ id, alt, status: { phase: 'presigning' } }]);
    setUploadStatus({ phase: 'presigning' });
    setUploadFeedback(null);
    setUploadFeedbackIsError(false);
    setUploadPhaseSync('transferring');
    void uploadCover(
      file,
      presignReelUpload,
      (status) => handlePendingStatus(id, generation, alt, status),
      'home-reel-photo',
      controller.signal
    ).catch(() => {
      // The failed status already landed on the pending row/selection.
    });
  };

  // Abandon any pending upload: in-flight (aborts the XHR), failed, or
  // overflowed, revoking an overflow preview if it has one. The rest of
  // the draft is untouched.
  const removePendingUpload = (id: string) => {
    uploadGenerationsRef.current.delete(id);
    uploadControllersRef.current.get(id)?.abort();
    uploadControllersRef.current.delete(id);
    const pending = pendingUploadsRef.current.find((p) => p.id === id);
    if (pending?.previewUrl) {
      URL.revokeObjectURL(pending.previewUrl);
    }
    applyPending(pendingUploadsRef.current.filter((p) => p.id !== id));
  };

  const handleCancelUpload = () => {
    if (uploadPhaseRef.current === 'idle') {
      return;
    }
    for (const pending of [...pendingUploadsRef.current]) {
      removePendingUpload(pending.id);
    }
    uploadGenerationsRef.current.clear();
    for (const controller of uploadControllersRef.current.values()) {
      controller.abort();
    }
    uploadControllersRef.current.clear();
    applyPending([]);
    resetUploadSelection();
    setUploadPhaseSync('idle');
  };

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (saving || !over || active.id === over.id) {
      return;
    }
    updateDraft((draft) => reorderHomeReelDraft(draft, String(active.id), String(over.id)));
  };

  return (
    <section data-settings-section='homepage-reel' aria-labelledby='homepage-reel-section-heading'>
      <SectionActions
        title='Homepage Reel'
        dirty={dirty}
        canSave={canSave}
        saving={saving}
        onSave={handleSave}
        onDiscard={handleDiscard}
      />
      <Card className={SITE_TAB_CARD_CLASSES}>
        <CardContent className='min-w-0 px-4 sm:px-(--card-spacing)'>
          {reelError ? (
            <p
              role='alert'
              className='mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-muted px-3 py-2 text-[13px] text-muted-foreground'
            >
              {QUERY_ERROR_LINE} The framing dialog keeps your unsaved work.
              <Button
                variant='outline'
                size='sm'
                type='button'
                onClick={() => {
                  if (reelError) void refetchReel();
                }}
              >
                Retry
              </Button>
            </p>
          ) : null}
          {/* Site-tab card inset, own rhythm */}
          <p className='max-w-xl text-[13px] text-muted-foreground'>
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
                <FramedReelImage
                  src={leadSrc}
                  alt={leadTitle}
                  framing={leadDraftFrame?.framing}
                  mode={leadMode}
                  className='size-full'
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
                {leadRowId ? 'Lead' : 'Built-in'}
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
                    Remove it or pick another. Saved frames that stopped being public keep their
                    slots and never block saving.
                  </>
                ) : dirty ? (
                  <>Draft change: nothing publishes until you Save.</>
                ) : leadDraftFrame ? (
                  <>
                    “{leadTitle}” is the first eligible frame and leads the homepage on both
                    editions.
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
                  updateDraft((draft) => setReelRotationEnabled(draft, checked === true))
                }
              />
              Rotate the reel on the homepage
            </label>
            <p className='mt-1.5 max-w-xl text-[13px] text-muted-foreground'>
              {rotationExplanation}
            </p>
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
                {slotsUsed} of {MAX_FRAMES} frames
                {atCap ? ' · remove a frame to free a slot' : ''}
              </p>
            </div>

            {draft.frames.length === 0 ? (
              <p className='mt-3 text-[13px] text-muted-foreground'>
                No frames yet. Choose public Gallery photos or upload one below; until then the
                built-in photo leads.
              </p>
            ) : (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={onDragEnd}
              >
                <SortableContext
                  items={draft.frames.map(homeReelFrameRowId)}
                  strategy={verticalListSortingStrategy}
                >
                  <div className='mt-2 divide-y divide-border rounded-xl ring-1 ring-foreground/10'>
                    {draft.frames.map((frame, index) => {
                      const rowId = homeReelFrameRowId(frame);
                      const isGalleryFrame = frame.source === 'gallery';
                      const galleryId = isGalleryFrame ? frame.galleryPhotoId : null;
                      const photo = galleryId ? photoById.get(galleryId) : undefined;
                      const savedGalleryFrame = galleryId
                        ? savedFrameByGalleryId.get(galleryId)
                        : undefined;
                      const title = isGalleryFrame
                        ? reelTitle(photo?.title ?? savedGalleryFrame?.title)
                        : frame.alt;
                      const src = isGalleryFrame
                        ? photo
                          ? thumbUrl(photo)
                          : (savedGalleryFrame?.photoUrl ?? null)
                        : frame.source === 'reel-only'
                          ? (savedReelOnlyById.get(frame.frameId)?.photoUrl ?? null)
                          : (boundPreviews[frame.stagingKey] ?? null);
                      const isPublic = isGalleryFrame ? isCurrentlyPublic(galleryId ?? '') : true;
                      const isLead = rowId === leadRowId;
                      const isSaved = isGalleryFrame
                        ? savedGalleryIds.includes(galleryId ?? '')
                        : frame.source === 'reel-only';
                      const isBlocker = isGalleryFrame && blockerIds.includes(galleryId ?? '');
                      const rowMode = reelFramingMode(draft, eligibilityPhotos, rowId);
                      const atTop = index === 0;
                      const atBottom = index === draft.frames.length - 1;
                      return (
                        <SortableReelRow
                          key={rowId}
                          id={rowId}
                          disabled={saving}
                          dragLabel={`Drag to reorder ${title}`}
                          summary={
                            <>
                              <span className='order-1 mt-0.5 w-5 shrink-0 text-center font-semibold text-muted-foreground text-xs tabular-nums'>
                                {index + 1}
                                <span className='sr-only'> of {draft.frames.length}</span>
                              </span>
                              {src ? (
                                <FramedReelImage
                                  src={src}
                                  alt=''
                                  framing={frame.framing}
                                  mode={rowMode}
                                  className={`order-2 mt-0.5 aspect-[4/3] w-14 shrink-0 rounded-[8px] bg-muted ring-1 ring-foreground/10 sm:w-16 ${
                                    !isPublic ? 'brightness-[0.72] saturate-[0.45]' : ''
                                  }`}
                                />
                              ) : (
                                <span className='order-2 mt-0.5 relative block aspect-[4/3] w-14 shrink-0 overflow-hidden rounded-[8px] bg-muted ring-1 ring-foreground/10 sm:w-16'>
                                  <span
                                    className='grid size-full place-items-center text-muted-foreground'
                                    aria-hidden='true'
                                  >
                                    <ImageIcon className='size-5' />
                                  </span>
                                </span>
                              )}
                              <div data-reel-summary className='order-3 min-w-0 flex-1'>
                                <span
                                  data-reel-title
                                  className='block min-w-0 truncate font-medium text-[13px]'
                                >
                                  {title}
                                </span>
                                <div className='mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1'>
                                  {isLead ? <Badge>Lead</Badge> : null}
                                  {!isGalleryFrame ? (
                                    <Badge variant='secondary'>
                                      {frame.source === 'reel-upload' ? 'New' : 'Reel photo'}
                                    </Badge>
                                  ) : null}
                                  {!isPublic ? <Badge variant='secondary'>Not public</Badge> : null}
                                </div>
                                <p className='truncate text-[11px] text-muted-foreground'>
                                  {isGalleryFrame
                                    ? photo
                                      ? categoryName(photo)
                                      : 'Gallery'
                                    : frame.source === 'reel-only'
                                      ? 'Reel photo'
                                      : 'New upload: not published until Save'}
                                </p>
                                {!isPublic ? (
                                  <p className='mt-0.5 text-[11px] text-muted-foreground'>
                                    {isBlocker
                                      ? 'This pick is no longer public; remove it: it cannot be saved.'
                                      : isSaved
                                        ? 'Not public: keeps its numbered slot and returns automatically if public again.'
                                        : 'Not public: keeps its numbered slot.'}
                                  </p>
                                ) : null}
                              </div>
                            </>
                          }
                          details={
                            <div
                              data-reel-details
                              className='order-4 flex min-w-0 basis-full flex-wrap items-center gap-x-2 gap-y-1.5 sm:order-5'
                            >
                              {!isGalleryFrame ? (
                                <div className='w-full min-w-0 sm:max-w-xs'>
                                  <Label htmlFor={`reelAlt-${index}`} className='sr-only'>
                                    Alt description
                                  </Label>
                                  <Input
                                    id={`reelAlt-${index}`}
                                    value={frame.alt}
                                    disabled={saving}
                                    placeholder='Alt description'
                                    className='h-8 text-xs'
                                    onChange={(event) => updateFrameAlt(index, event.target.value)}
                                  />
                                  {!frame.alt.trim() ? (
                                    <p className='mt-1 text-[11px] text-destructive'>
                                      Alt description is required.
                                    </p>
                                  ) : null}
                                </div>
                              ) : null}
                              {/* Outside the drag grip: framing is a separate
                                keyboard/pointer action from reordering. */}
                              <div className='flex flex-wrap items-center gap-2'>
                                <Button
                                  variant='outline'
                                  size='sm'
                                  type='button'
                                  data-focus-target='framing'
                                  disabled={saving || uploadPhase === 'transferring' || !src}
                                  aria-label={`Adjust framing for ${title}`}
                                  onClick={() => openFraming(rowId)}
                                >
                                  <Crop aria-hidden='true' className='size-3.5' />
                                  Adjust framing
                                </Button>
                                {frame.framing ? (
                                  <span className='text-[11px] text-muted-foreground'>
                                    Custom framing
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          }
                          actions={
                            <div
                              data-reel-actions
                              className='order-5 flex shrink-0 basis-full items-center justify-end gap-0.5 sm:order-4 sm:ml-auto sm:basis-auto sm:justify-start'
                            >
                              <Button
                                variant='ghost'
                                size='icon-sm'
                                type='button'
                                disabled={saving || atTop}
                                data-focus-target='up'
                                aria-label={`Move ${title} up`}
                                onClick={() => moveBy(rowId, -1)}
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
                                onClick={() => moveBy(rowId, 1)}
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
                                onClick={() => removeRow(rowId, index)}
                              >
                                <X aria-hidden='true' />
                              </Button>
                            </div>
                          }
                        />
                      );
                    })}
                  </div>
                </SortableContext>
              </DndContext>
            )}
          </div>

          {removedRows.length > 0 ? (
            <div className='mt-3 flex flex-col gap-2'>
              {removedRows.map((entry) => (
                <div
                  key={entry.frame.frameId}
                  className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg px-3 py-2 ring-1 ring-foreground/10'
                >
                  {entry.previewUrl ? (
                    <img
                      src={entry.previewUrl}
                      alt=''
                      loading='lazy'
                      decoding='async'
                      className='aspect-[4/3] w-14 shrink-0 rounded-[8px] object-cover ring-1 ring-foreground/10'
                    />
                  ) : (
                    <span
                      className='grid aspect-[4/3] w-14 shrink-0 place-items-center rounded-[8px] bg-muted text-muted-foreground ring-1 ring-foreground/10'
                      aria-hidden='true'
                    >
                      <ImageIcon className='size-5' />
                    </span>
                  )}
                  <div className='min-w-0 flex-1'>
                    <p className='min-w-0 text-[13px]'>{REMOVAL_WARNING}</p>
                    <p className='truncate text-[11px] text-muted-foreground'>
                      {entry.frame.alt || 'Untitled frame'}
                    </p>
                  </div>
                  <Button
                    variant='ghost'
                    size='sm'
                    type='button'
                    disabled={saving || atCap}
                    aria-label={`Undo removal of ${entry.frame.alt || 'Untitled frame'}`}
                    onClick={() => undoRemovedRow(entry)}
                  >
                    Undo removal
                  </Button>
                </div>
              ))}
            </div>
          ) : null}

          <div className='mt-[18px] min-w-0 border-border border-t pt-4'>
            <ReelUpload
              phase={uploadPhase}
              previewUrl={uploadPreviewUrl}
              fileName={selectedFile?.name ?? null}
              alt={uploadAlt}
              feedback={uploadFeedbackText}
              feedbackIsError={uploadFeedbackError}
              progress={uploadProgress}
              saving={saving}
              atCapacity={atCap}
              controls={uploadControls}
              onFiles={handleFiles}
              onAltChange={handleAltChange}
              onAdd={handleAdd}
              onCancel={handleCancelUpload}
              onPreviewReady={handlePreviewReady}
              onPreviewError={handlePreviewError}
            />
          </div>

          {retryableSelectedIds.length > 0 ? (
            <div className='mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-muted px-3 py-2'>
              <p role='alert' className='text-destructive text-xs'>
                Couldn’t check selected photos.
              </p>
              <Button type='button' variant='outline' size='sm' onClick={retrySelectedPhotos}>
                Retry selected photos
              </Button>
            </div>
          ) : null}

          <ReelGalleryPicker
            positions={draftPosition}
            slotsUsed={slotsUsed}
            saving={saving}
            onToggle={toggleGalleryPhoto}
          />

          {hasBlankAlt ? (
            <p role='alert' className='mt-3 text-destructive text-xs'>
              Alt description is required for every reel photo.
            </p>
          ) : null}
          {cleanupWarning ? (
            <p role='alert' className='mt-3 text-[13px]'>
              {CLEANUP_WARNING}
            </p>
          ) : null}
          {hasBlocker ? (
            <p role='alert' className='mt-3 text-destructive text-xs'>
              A newly added pick is no longer public. Remove it before saving.
            </p>
          ) : null}
          {stagingError ? (
            <p role='alert' className='mt-3 text-destructive text-xs'>
              {stagingError}
            </p>
          ) : null}
          {fieldErrors.frames ? (
            <p role='alert' className='mt-3 text-destructive text-xs'>
              {fieldErrors.frames}
            </p>
          ) : null}
          {fieldErrors.rotationEnabled ? (
            <p role='alert' className='mt-3 text-destructive text-xs'>
              {fieldErrors.rotationEnabled}
            </p>
          ) : null}

          {activeFramingRowId && framingFrame && framingSrc ? (
            <ReelFramingDialog
              key={activeFramingRowId}
              src={framingSrc}
              alt={framingTitle}
              initial={framingSessionRef.current?.initial ?? framingFrame.framing ?? null}
              mode={reelFramingMode(draft, eligibilityPhotos, activeFramingRowId)}
              inactiveReason={
                framingFrame.source !== 'gallery' || isCurrentlyPublic(framingGalleryId ?? '')
                  ? 'not-shown'
                  : 'hidden'
              }
              onApply={(next) => {
                updateDraft((current) => applyReelFraming(current, activeFramingRowId, next));
                closeFraming();
              }}
              onCancel={closeFraming}
            />
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
