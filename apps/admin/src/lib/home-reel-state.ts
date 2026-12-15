import type {
  AdminHomeReel,
  GalleryPhoto,
  HomeReelFraming,
  HomeReelSaveFrame,
  SaveHomeReelInput,
} from '@sevendays/types';
import { isGalleryPhotoPublic } from '@sevendays/types';
import type { CoverUploadStatus } from './cover-upload';

// The Home Reel editor seam (#381 slice 2, mixed uploads #382): the draft
// behind the card IS the Save payload (toggle + 0–5 ordered frames of any
// source). Hidden retained Gallery picks keep their slots in the draft
// exactly as saved; reel-only frames ride by id with an editable alt;
// a fresh reel-upload rides by staging key. Transient upload state (the
// file, its preview, presign/upload progress) never enters this shape.

export type HomeReelDraft = SaveHomeReelInput;

/** The stable, source-prefixed editor row id for one draft frame: the
 * dnd-kit identity and the reorder currency. The prefix keeps the three
 * source namespaces from ever colliding in one list. */
export function homeReelFrameRowId(frame: HomeReelSaveFrame): string {
  switch (frame.source) {
    case 'gallery':
      return `gallery:${frame.galleryPhotoId}`;
    case 'reel-upload':
      return `reel-upload:${frame.stagingKey}`;
    case 'reel-only':
      return `reel-only:${frame.frameId}`;
  }
}

/** `#381 seam: read → draft`. Frames in read order (= position order),
 * hidden middle picks included; the saved toggle rides along. A saved
 * reel-only frame's id/title map to `frameId`/`alt`. */
export function draftFromReel(reel: AdminHomeReel): HomeReelDraft {
  return {
    rotationEnabled: reel.rotationEnabled,
    removedReelOnlyFrameIds: [],
    frames: reel.frames.map((frame): HomeReelSaveFrame => {
      // Absent framing stays absent: the draft's default is the shipped
      // default, never a fabricated coordinate. A saved focus rides along.
      const framing = frame.framing ? { framing: frame.framing } : {};
      return frame.source === 'gallery'
        ? { source: 'gallery', galleryPhotoId: frame.galleryPhotoId, ...framing }
        : { source: 'reel-only', frameId: frame.id, alt: frame.title, ...framing };
    }),
  };
}

/** `#381 seam: local reorder by row identity` (the package-editor law):
 * moves the frame named by either source-prefixed row id onto the other,
 * immutable; unknown or equal ids no-op. */
export function reorderHomeReelDraft(
  draft: HomeReelDraft,
  activeId: string,
  overId: string
): HomeReelDraft {
  if (activeId === overId) {
    return draft;
  }
  const from = draft.frames.findIndex((frame) => homeReelFrameRowId(frame) === activeId);
  const to = draft.frames.findIndex((frame) => homeReelFrameRowId(frame) === overId);
  if (from < 0 || to < 0) {
    return draft;
  }
  const frames = [...draft.frames];
  const [moved] = frames.splice(from, 1);
  frames.splice(to, 0, moved as HomeReelSaveFrame);
  return { ...draft, frames };
}

// #383: the draft's framing is compared by VALUE, and its two "default"
// spellings are one: absent (untouched) and null (explicit Reset) both mean
// the shipped default, so setting then resetting an originally default
// photo is clean. Only an effective change marks dirty.
export function framingValueEquals(
  a: HomeReelFraming | null | undefined,
  b: HomeReelFraming | null | undefined
): boolean {
  if (!a || !b) {
    return !a === !b;
  }
  return a.x === b.x && a.y === b.y && a.zoom === b.zoom;
}

function frameEquals(a: HomeReelSaveFrame, b: HomeReelSaveFrame): boolean {
  if (a.source !== b.source || !framingValueEquals(a.framing, b.framing)) {
    return false;
  }
  switch (a.source) {
    case 'gallery':
      return b.source === 'gallery' && a.galleryPhotoId === b.galleryPhotoId;
    case 'reel-upload':
      return b.source === 'reel-upload' && a.stagingKey === b.stagingKey && a.alt === b.alt;
    case 'reel-only':
      return b.source === 'reel-only' && a.frameId === b.frameId && a.alt === b.alt;
  }
}

/** `#381 seam: draft vs saved`. Toggle-only, order-only, membership,
 * alt-only and removal-acknowledgement edits are dirty; an equal
 * snapshot is clean. */
export function isHomeReelDraftDirty(draft: HomeReelDraft, saved: HomeReelDraft): boolean {
  if (draft.rotationEnabled !== saved.rotationEnabled) {
    return true;
  }
  if (draft.frames.length !== saved.frames.length) {
    return true;
  }
  if (draft.removedReelOnlyFrameIds.length !== saved.removedReelOnlyFrameIds.length) {
    return true;
  }
  if (
    draft.removedReelOnlyFrameIds.some((id, index) => id !== saved.removedReelOnlyFrameIds[index])
  ) {
    return true;
  }
  return draft.frames.some((frame, index) => {
    const other = saved.frames[index];
    return other === undefined || !frameEquals(frame, other);
  });
}

/** `#382 seam: the Lead`: the editor row id of the first draft frame that
 * would lead: a Gallery frame only while its photo is currently public
 * (the shared Gallery predicate; a hidden/absent Gallery row never
 * leads), a reel-only or reel-upload frame always (it publishes exactly
 * as saved). Null when none are eligible. The API remains the final
 * eligibility authority at Save. */
export function firstEligibleReelPick(
  draft: HomeReelDraft,
  photos: readonly Pick<GalleryPhoto, 'id' | 'isActive' | 'categoryId'>[]
): string | null {
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  for (const frame of draft.frames) {
    if (frame.source !== 'gallery') {
      return homeReelFrameRowId(frame);
    }
    const photo = byId.get(frame.galleryPhotoId);
    if (photo && isGalleryPhotoPublic(photo)) {
      return homeReelFrameRowId(frame);
    }
  }
  return null;
}

/** The shared five-slot cap (the card's MAX_FRAMES law, at the state seam). */
export const HOME_REEL_MAX_FRAMES = 5;

/**
 * Wave 2 Important 1: bind a completed upload into the draft as ONE
 * transition. Returns the next draft with the frame appended, or null
 * when the draft is already at cap, the caller keeps the pending row
 * visible as a recoverable overflow instead of ever silently dropping
 * a successful upload. Pure: the input draft is never mutated.
 */
export function appendReelUploadFrame(
  draft: HomeReelDraft,
  frame: Extract<HomeReelSaveFrame, { source: 'reel-upload' }>
): HomeReelDraft | null {
  if (draft.frames.length >= HOME_REEL_MAX_FRAMES) {
    return null;
  }
  return { ...draft, frames: [...draft.frames, frame] };
}

/** What Undo needs to restore a removed published reel-only row exactly:
 * the full draft frame (edited alt included), its draft neighbours, and
 * its index IN THE DRAFT at removal time (wave 2 Important 2). */
export type RemovedReelFrameInfo = {
  frame: Extract<HomeReelSaveFrame, { source: 'reel-only' }>;
  prevRowId: string | null;
  nextRowId: string | null;
  draftIndex: number;
};

/**
 * Capture + remove one published reel-only frame from the draft in one
 * transition: returns the draft without the frame and with its id
 * acknowledged in `removedReelOnlyFrameIds`, plus the Undo record.
 * Null when the id is not a retained reel-only frame in this draft.
 */
export function captureReelOnlyRemoval(
  draft: HomeReelDraft,
  frameId: string
): { draft: HomeReelDraft; removed: RemovedReelFrameInfo } | null {
  const index = draft.frames.findIndex(
    (frame) => frame.source === 'reel-only' && frame.frameId === frameId
  );
  if (index < 0) {
    return null;
  }
  const frame = draft.frames[index] as Extract<HomeReelSaveFrame, { source: 'reel-only' }>;
  const rowIds = draft.frames.map(homeReelFrameRowId);
  const removed: RemovedReelFrameInfo = {
    frame,
    prevRowId: index > 0 ? (rowIds[index - 1] ?? null) : null,
    nextRowId: rowIds[index + 1] ?? null,
    draftIndex: index,
  };
  return {
    removed,
    draft: {
      ...draft,
      frames: draft.frames.filter((_, i) => i !== index),
      removedReelOnlyFrameIds: draft.removedReelOnlyFrameIds.includes(frameId)
        ? draft.removedReelOnlyFrameIds
        : [...draft.removedReelOnlyFrameIds, frameId],
    },
  };
}

/**
 * Undo one captured removal: reinserts the frame before its draft next
 * neighbour, else after its draft previous neighbour, else at the
 * clamped DRAFT index captured at removal, and clears the removal
 * acknowledgement. Null at cap (never crosses it) or when the frame is
 * already back in the draft.
 */
export function reinstateRemovedReelFrame(
  draft: HomeReelDraft,
  removed: RemovedReelFrameInfo
): HomeReelDraft | null {
  if (draft.frames.length >= HOME_REEL_MAX_FRAMES) {
    return null;
  }
  if (
    draft.frames.some(
      (frame) => frame.source === 'reel-only' && frame.frameId === removed.frame.frameId
    )
  ) {
    return null;
  }
  const frames = [...draft.frames];
  const byRowId = (rowId: string) => frames.findIndex((f) => homeReelFrameRowId(f) === rowId);
  const nextIndex = removed.nextRowId ? byRowId(removed.nextRowId) : -1;
  const prevIndex = removed.prevRowId ? byRowId(removed.prevRowId) : -1;
  const at =
    nextIndex >= 0
      ? nextIndex
      : prevIndex >= 0
        ? prevIndex + 1
        : Math.min(Math.max(removed.draftIndex, 0), frames.length);
  frames.splice(at, 0, removed.frame);
  return {
    ...draft,
    frames,
    removedReelOnlyFrameIds: draft.removedReelOnlyFrameIds.filter(
      (id) => id !== removed.frame.frameId
    ),
  };
}

/**
 * Wave 2 New Important: decide a background-refetch reseed. The saved
 * baseline (`prevSaved`) advances ONLY together with a reseed; while
 * an upload is pending (or the draft is dirty) the refetch is reported
 * as 'defer' and the caller remembers it instead of advancing the
 * baseline past a clean draft that has not been reseeded.
 */
export function planHomeReelReseed(input: {
  saved: HomeReelDraft;
  prevSaved: HomeReelDraft;
  draft: HomeReelDraft;
  pendingCount: number;
}): 'reseed' | 'defer' | 'none' {
  if (!isHomeReelDraftDirty(input.prevSaved, input.saved)) {
    return 'none';
  }
  if (input.pendingCount > 0) {
    return 'defer';
  }
  // Clean against the old baseline reseeds; so does a draft that already
  // EXACTLY matches the latest save (targeted correction): both tabs made
  // the same edit, so advancing the baseline is lossless and stops the
  // stale baseline from reseeding a later local edit away.
  if (
    !isHomeReelDraftDirty(input.draft, input.prevSaved) ||
    !isHomeReelDraftDirty(input.draft, input.saved)
  ) {
    return 'reseed';
  }
  return 'defer';
}

/**
 * Replay a deferred refetch once pending uploads end: returns the
 * deferred snapshot when it is still the LATEST saved snapshot and the
 * draft is still clean against the (not yet advanced) baseline, else
 * null. Abandoning the last pending upload therefore reseeds instead of
 * leaving a stale clean draft that could overwrite another session's
 * Save, while a superseded snapshot (the latest save moved again since
 * the deferral) can never be replayed over a deliberate local edit.
 */
export function takeDeferredReseed(input: {
  draft: HomeReelDraft;
  prevSaved: HomeReelDraft | null;
  deferred: HomeReelDraft | null;
  pendingCount: number;
  saved: HomeReelDraft;
}): HomeReelDraft | null {
  if (!input.deferred || !input.prevSaved || input.pendingCount > 0) {
    return null;
  }
  if (!isHomeReelDraftDirty(input.prevSaved, input.deferred)) {
    return null;
  }
  // Only the latest saved snapshot may be replayed: a deferral from an
  // earlier save is obsolete once the server has moved again.
  if (isHomeReelDraftDirty(input.deferred, input.saved)) {
    return null;
  }
  // Adopt the deferred snapshot when the draft already equals it (the
  // exact whole-draft match is lossless); otherwise replay only a draft
  // still clean against the deliberately un-advanced baseline.
  if (!isHomeReelDraftDirty(input.draft, input.deferred)) {
    return input.deferred;
  }
  if (isHomeReelDraftDirty(input.draft, input.prevSaved)) {
    return null;
  }
  return input.deferred;
}

/**
 * The editor's whole transient state for binding (#382 targeted
 * correction): draft + pending rows + staging previews. Binding is ONE
 * pure transition over this state, so a completed upload and any
 * competing edit can never replace each other through a stale render.
 */
export type PendingReelUpload = {
  id: string;
  alt: string;
  status: CoverUploadStatus;
  /** Set only in the defensive overflow state (bound but no slot): the
   * staged preview stays visible until the row is removed. */
  previewUrl?: string;
};

/**
 * #394 upload reservation: only a live transfer (presigning/uploading)
 * reserves one slot. A failed row is retryable UI state, not a reservation;
 * the bound frame is appended to the draft as the pending row leaves, so a
 * completed upload replaces its reservation rather than adding a sixth.
 */
export function pendingReelReservationCount(pending: readonly PendingReelUpload[]): number {
  return pending.filter(
    (entry) => entry.status.phase === 'presigning' || entry.status.phase === 'uploading'
  ).length;
}

export type ReelEditorState = {
  draft: HomeReelDraft;
  pending: PendingReelUpload[];
  previews: Record<string, string>;
};

/**
 * #394: confirmed Discard rebuilds the whole editor state from the newest
 * accepted saved read: a fresh draft seeded from that read (saved framing
 * included), no pending upload rows and no local preview URLs. Keeping the
 * returned draft as the new baseline lets a later unrelated Save emit only
 * genuine differences (no phantom framing changes).
 */
export function discardReelEdits(latest: AdminHomeReel): ReelEditorState {
  return {
    draft: draftFromReel(latest),
    pending: [],
    previews: {},
  };
}

export type BindReelUploadInput = {
  pendingId: string;
  stagingKey: string;
  alt: string;
  previewUrl: string;
};

/**
 * Bind a completed upload into the current editor state. Under the cap:
 * append the frame, drop the pending row, register the preview (one
 * transition). At cap: keep the completed upload as a recoverable
 * overflow row with its preview and a clear message; draft/previews and
 * the rest of the state are untouched. Never mutates its input.
 */
export function bindReelUpload(
  state: ReelEditorState,
  input: BindReelUploadInput
): { state: ReelEditorState; outcome: 'bound' | 'overflow' } {
  const frame: Extract<HomeReelSaveFrame, { source: 'reel-upload' }> = {
    source: 'reel-upload',
    stagingKey: input.stagingKey,
    alt: input.alt.trim(),
  };
  const boundDraft = appendReelUploadFrame(state.draft, frame);
  if (!boundDraft) {
    return {
      outcome: 'overflow',
      state: {
        draft: state.draft,
        previews: state.previews,
        pending: state.pending.map((pending) =>
          pending.id === input.pendingId
            ? {
                ...pending,
                previewUrl: input.previewUrl,
                status: {
                  phase: 'failed',
                  message: 'Reel is full: remove a frame, then remove this upload and try again.',
                },
              }
            : pending
        ),
      },
    };
  }
  return {
    outcome: 'bound',
    state: {
      draft: boundDraft,
      previews: { ...state.previews, [input.stagingKey]: input.previewUrl },
      pending: state.pending.filter((pending) => pending.id !== input.pendingId),
    },
  };
}

/**
 * The ONE draft-mutation law the card uses for competing edits: the edit
 * is applied to the CURRENT draft, never a captured render snapshot, so
 * an upload binding between render and event cannot be erased.
 */
export function applyReelDraftEdit(
  current: HomeReelDraft,
  edit: (draft: HomeReelDraft) => HomeReelDraft
): HomeReelDraft {
  return edit(current);
}

/** Alt edit by draft index on the current draft (index positions are
 * stable under appends, which is where a bind lands). */
export function editReelFrameAlt(draft: HomeReelDraft, index: number, alt: string): HomeReelDraft {
  if (!draft.frames[index] || draft.frames[index]?.source === 'gallery') {
    return draft;
  }
  return {
    ...draft,
    frames: draft.frames.map((frame, i) =>
      i === index && frame.source !== 'gallery' ? { ...frame, alt } : frame
    ),
  };
}

/** Rotation toggle on the current draft. */
export function setReelRotationEnabled(
  draft: HomeReelDraft,
  rotationEnabled: boolean
): HomeReelDraft {
  return { ...draft, rotationEnabled };
}

// --- #383 framing: stage, remember, and emit only effective differences ---

/**
 * Apply one staged framing to a draft row by its source-prefixed identity
 * (never its index, so a reorder can never transfer a crop to a neighbour).
 * `null` is an explicit Reset. Unknown row ids and equal values are no-ops
 * (the same draft reference is returned).
 */
export function applyReelFraming(
  draft: HomeReelDraft,
  rowId: string,
  next: HomeReelFraming | null
): HomeReelDraft {
  let changed = false;
  const frames = draft.frames.map((frame): HomeReelSaveFrame => {
    if (homeReelFrameRowId(frame) !== rowId) {
      return frame;
    }
    if (framingValueEquals(frame.framing, next)) {
      return frame;
    }
    changed = true;
    return { ...frame, framing: next };
  });
  return changed ? { ...draft, frames } : draft;
}

/**
 * The Save payload: every non-framing field complete, plus a `framing` key
 * ONLY where the staged value differs from the seeded baseline, matched by
 * source-prefixed identity (not index). Unchanged retained frames omit the
 * key even on reorder; an edited or new frame sends its object; resetting a
 * saved frame sends `null`; resetting an originally default frame omits.
 */
export function reelSaveInput(draft: HomeReelDraft, baseline: HomeReelDraft): SaveHomeReelInput {
  const baselineByRowId = new Map(
    baseline.frames.map((frame) => [homeReelFrameRowId(frame), frame] as const)
  );
  return {
    rotationEnabled: draft.rotationEnabled,
    removedReelOnlyFrameIds: draft.removedReelOnlyFrameIds,
    frames: draft.frames.map((frame): HomeReelSaveFrame => {
      const { framing, ...rest } = frame;
      if (framing === undefined) {
        return rest;
      }
      const previous = baselineByRowId.get(homeReelFrameRowId(frame))?.framing;
      if (framing === null) {
        return previous ? { ...rest, framing: null } : rest;
      }
      return framingValueEquals(framing, previous) ? rest : { ...rest, framing };
    }),
  };
}

/**
 * Draft-only memory for removed Gallery rows: a removed pick's staged
 * framing is remembered by Photo ID so re-adding the SAME photo restores
 * it, while a new upload (another namespace) starts unframed. Cleared on a
 * committed reseed.
 */
export type ReelFramingMemory = Record<string, HomeReelFraming | null>;

export function rememberReelFraming(
  memory: ReelFramingMemory,
  frame: HomeReelSaveFrame
): ReelFramingMemory {
  if (frame.source !== 'gallery' || frame.framing === undefined) {
    return memory;
  }
  return { ...memory, [homeReelFrameRowId(frame)]: frame.framing };
}

export function rememberedReelFraming(
  memory: ReelFramingMemory,
  rowId: string
): HomeReelFraming | null | undefined {
  return memory[rowId];
}

export function clearReelFramingMemory(): ReelFramingMemory {
  return {};
}

export type ReelFramingMode = 'static' | 'rotating' | 'inactive';

/**
 * How one row would be shown on the homepage: a hidden/absent Gallery row
 * is `inactive` (never leads; preview the rotating default and say it is
 * not currently shown). Rotation Off shows only the first eligible frame:
 * that row is the `static` lead and every other eligible row is `inactive`
 * (public but not currently shown, never mislabelled "not public").
 * Rotation On is `rotating` only with two or more eligible frames: with
 * exactly one eligible frame that frame stays on screen, so it uses the
 * static default.
 */
export function reelFramingMode(
  draft: HomeReelDraft,
  photos: readonly Pick<GalleryPhoto, 'id' | 'isActive' | 'categoryId'>[],
  rowId: string
): ReelFramingMode {
  const frame = draft.frames.find((candidate) => homeReelFrameRowId(candidate) === rowId);
  if (!frame) {
    return 'inactive';
  }
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  const eligible = (candidate: HomeReelSaveFrame): boolean => {
    if (candidate.source !== 'gallery') {
      return true;
    }
    const photo = byId.get(candidate.galleryPhotoId);
    return photo ? isGalleryPhotoPublic(photo) : false;
  };
  if (!eligible(frame)) {
    return 'inactive';
  }
  if (!draft.rotationEnabled) {
    // Lead by identity: only the first eligible row is the one on screen.
    return firstEligibleReelPick(draft, photos) === rowId ? 'static' : 'inactive';
  }
  return draft.frames.filter(eligible).length >= 2 ? 'rotating' : 'static';
}

// --- #383 final review: protect an open framing session -------------------

/** The value a dialog opened now must keep for its whole lifetime: its row
 * identity and the framing it opened with (never a later refetch's value). */
export type ReelFramingSession = {
  rowId: string;
  initial: HomeReelFraming | null;
};

export function openReelFramingSession(
  draft: HomeReelDraft,
  rowId: string
): ReelFramingSession | null {
  const frame = draft.frames.find((candidate) => homeReelFrameRowId(candidate) === rowId);
  return frame ? { rowId, initial: frame.framing ?? null } : null;
}

/**
 * A refetch landing while a framing dialog is open is deferred, not reseeded
 * under it: the open session is work in flight and its Apply must be staged
 * against the value it opened with. Closing the dialog releases the reseed on
 * the next render.
 */
export function planHomeReelReseedWithFramingSession(input: {
  saved: HomeReelDraft;
  prevSaved: HomeReelDraft;
  draft: HomeReelDraft;
  pendingCount: number;
  session: ReelFramingSession | null;
}): 'reseed' | 'defer' | 'none' {
  const plan = planHomeReelReseed(input);
  return plan === 'reseed' && input.session ? 'defer' : plan;
}

/** The framing target survives a reorder but is cleared once its row is
 * genuinely gone from the draft (so it can never reopen unexpectedly). */
export function retainFramingRowId(
  framingRowId: string | null,
  draft: HomeReelDraft
): string | null {
  if (!framingRowId) {
    return null;
  }
  return draft.frames.some((frame) => homeReelFrameRowId(frame) === framingRowId)
    ? framingRowId
    : null;
}

// --- #394 Gallery selection: metadata and eligibility by ID -------------
// The picker loads only eligible pages, so a selected Gallery photo's
// fresh DTO is verified independently by Task 1's by-ID read. Absence from
// a loaded page (or a pending/failed read) is never proof of removal; only
// a confirmed non-public photo or a confirmed 404 blocks a NEW pick.

export type ReelGalleryQueryRead =
  | {
      data?: { ok: true; data: GalleryPhoto } | { ok: false; status: number; message: string };
      isError?: boolean;
      /** Client receipt time of this query result. A cached success DTO or
       * 404 observed before the saved baseline is not fresh confirmation. */
      dataUpdatedAt?: number;
    }
  | undefined;

export type ReelGalleryEvidence =
  | { status: 'confirmed'; photo: GalleryPhoto; observedAt?: number }
  | { status: 'missing'; observedAt?: number };

export type ReelGalleryPhotoRead = ReelGalleryEvidence | { status: 'unconfirmed' };

export type ReelGalleryReadFreshness = {
  /** Only a result observed strictly after this saved-baseline timestamp is
   * a fresh confirmation; stale cached public data cannot override saved
   * hidden/missing state. */
  freshAfter?: number;
  /** When supplied with `id`, the cutoff applies only to persisted saved
   * frame IDs; unsaved re-picks retain cached/prior inactive or 404 evidence
   * across unrelated newer baselines. */
  persistedIds?: ReadonlySet<string>;
  id?: string;
};

export function isFreshReelGalleryObservation(
  observedAt: number | undefined,
  freshness: ReelGalleryReadFreshness | undefined
): boolean {
  if (freshness?.freshAfter === undefined) {
    return true;
  }
  if (freshness.persistedIds && !freshness.persistedIds.has(freshness.id ?? '')) {
    return true;
  }
  return observedAt !== undefined && observedAt > freshness.freshAfter;
}

/** Last-known Gallery DTO for display metadata (title, versioned thumbnail,
 * category) from a cached by-ID query or stored confirmed evidence, ignoring
 * eligibility freshness; never use this for publicness or blockers. */
export function reelGalleryDisplayPhoto(
  query: ReelGalleryQueryRead,
  evidence?: ReelGalleryEvidence
): GalleryPhoto | null {
  const result = query?.data;
  if (result?.ok) {
    return result.data;
  }
  return evidence?.status === 'confirmed' ? evidence.photo : null;
}

/**
 * Remember only confirmed evidence (a fresh DTO or a 404) per selected ID.
 * Pending and failed transports are retry/display state, never evidence that
 * replaces a prior confirmation. Returns the previous record unchanged when
 * nothing new confirmed so a render-phase merge cannot loop.
 */
export function mergeReelGalleryEvidence(
  previous: Readonly<Record<string, ReelGalleryEvidence>>,
  reads: ReadonlyMap<string, ReelGalleryPhotoRead>
): Readonly<Record<string, ReelGalleryEvidence>> {
  let next: Record<string, ReelGalleryEvidence> | null = null;
  for (const [id, read] of reads) {
    if (read.status !== 'confirmed' && read.status !== 'missing') {
      continue;
    }
    const prior = previous[id];
    const same =
      read.status === 'missing'
        ? prior?.status === 'missing' && prior.observedAt === read.observedAt
        : prior?.status === 'confirmed' &&
          prior.photo === read.photo &&
          prior.observedAt === read.observedAt;
    if (same) {
      continue;
    }
    next ??= { ...previous };
    next[id] = read;
  }
  return next ?? previous;
}

/** The freshest confirmed evidence wins; an unconfirmed transient read
 * falls back to the latest stored confirmation without erasing it, unless
 * that confirmation predates the saved baseline (stale cached public data
 * after Discard). */
export function effectiveReelGalleryRead(
  read: ReelGalleryPhotoRead,
  confirmed: ReelGalleryEvidence | undefined,
  freshness?: ReelGalleryReadFreshness
): ReelGalleryPhotoRead {
  if (read.status === 'confirmed' || read.status === 'missing') {
    return read;
  }
  if (!confirmed || !isFreshReelGalleryObservation(confirmed.observedAt, freshness)) {
    return { status: 'unconfirmed' };
  }
  return confirmed;
}

/** Every frame counts in the one-based numbering, including hidden saved
 * Gallery slots and reel-only/upload rows (the picker shows positions only
 * for Gallery IDs). */
export function reelGalleryPositions(frames: readonly HomeReelSaveFrame[]): Map<string, number> {
  const positions = new Map<string, number>();
  frames.forEach((frame, index) => {
    if (frame.source === 'gallery') {
      positions.set(frame.galleryPhotoId, index + 1);
    }
  });
  return positions;
}

/** Normalise one by-ID query result: a transport error or a non-404 API
 * failure stays unconfirmed; only an OK DTO or a 404 observed after the
 * saved baseline (when `freshAfter` applies) is evidence. */
export function reelGalleryPhotoRead(
  query: ReelGalleryQueryRead,
  freshness?: ReelGalleryReadFreshness
): ReelGalleryPhotoRead {
  if (!query || query.isError) {
    return { status: 'unconfirmed' };
  }
  const result = query.data;
  if (!result) {
    return { status: 'unconfirmed' };
  }
  const observedAt = query.dataUpdatedAt;
  if (!isFreshReelGalleryObservation(observedAt, freshness)) {
    return { status: 'unconfirmed' };
  }
  if (result.ok) {
    return {
      status: 'confirmed',
      photo: result.data,
      ...(observedAt !== undefined ? { observedAt } : {}),
    };
  }
  if (result.status === 404) {
    return {
      status: 'missing',
      ...(observedAt !== undefined ? { observedAt } : {}),
    };
  }
  return { status: 'unconfirmed' };
}

/** Newly picked Gallery IDs whose independent read confirmed removal
 * (404) or non-publicness. Saved frames never block retaining their slot. */
export function reelGalleryBlockerIds(input: {
  draftGalleryIds: readonly string[];
  savedGalleryIds: readonly string[];
  reads: ReadonlyMap<string, ReelGalleryPhotoRead>;
}): string[] {
  const saved = new Set(input.savedGalleryIds);
  const seen = new Set<string>();
  const blockers: string[] = [];
  for (const id of input.draftGalleryIds) {
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    if (saved.has(id)) {
      continue;
    }
    const read = input.reads.get(id);
    if (!read) {
      continue;
    }
    if (
      read.status === 'missing' ||
      (read.status === 'confirmed' && !isGalleryPhotoPublic(read.photo))
    ) {
      blockers.push(id);
    }
  }
  return blockers;
}

/** Selected IDs whose read failed (transport or non-404 API error) and can
 * be retried; a 404 is confirmed, pending/OK reads need no retry. */
export function reelGalleryRetryableIds(input: {
  selectedIds: readonly string[];
  reads: ReadonlyMap<string, ReelGalleryQueryRead>;
}): string[] {
  const seen = new Set<string>();
  const retryable: string[] = [];
  for (const id of input.selectedIds) {
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    const query = input.reads.get(id);
    if (!query) {
      continue;
    }
    if (query.isError || (query.data && !query.data.ok && query.data.status !== 404)) {
      retryable.push(id);
    }
  }
  return retryable;
}

export type ResolvedReelGallerySelection = {
  /** Fresh confirmed DTO, else the retained picked DTO, else last-known
   * display metadata when its photoUrl matches the saved frame (null when a
   * saved pick only has its saved-frame fallback). Missing picks keep their
   * retained/display DTO so the selected image still renders. */
  photo: GalleryPhoto | null;
  isPublic: boolean;
  /** Confirmed non-public or 404 on a NEW pick. */
  blocked: boolean;
  /** Synthetic photo metadata for firstEligibleReelPick/reelFramingMode;
   * saved frames fall back to their saved isPublic bit. */
  eligibility: Pick<GalleryPhoto, 'id' | 'isActive' | 'categoryId'> | null;
};

export function resolveReelGallerySelection(input: {
  id: string;
  read: ReelGalleryPhotoRead;
  retained?: GalleryPhoto;
  /** Last-known DTO used only for display metadata when the freshness-scoped
   * read/evidence cannot supply one; never alters eligibility or blockers. */
  display?: GalleryPhoto;
  saved?: { isPublic: boolean; photoUrl?: string };
}): ResolvedReelGallerySelection {
  const confirmed = input.read.status === 'confirmed' ? input.read.photo : null;
  const missing = input.read.status === 'missing';
  const isSaved = input.saved !== undefined;
  // Gallery replacement keeps the ID but deletes the prior object key, so a
  // cached/retained DTO is display-safe only when its URL matches the saved
  // frame (or the pick is unsaved). A fresh confirmed DTO always wins.
  const matchesSavedUrl = (candidate: GalleryPhoto): boolean =>
    !isSaved || input.saved?.photoUrl === undefined || candidate.photoUrl === input.saved.photoUrl;
  const acceptedRetained =
    input.retained && matchesSavedUrl(input.retained) ? input.retained : null;
  const acceptedDisplay = input.display && matchesSavedUrl(input.display) ? input.display : null;
  const photo = confirmed ?? acceptedRetained ?? acceptedDisplay ?? null;

  let isPublic: boolean;
  if (confirmed) {
    isPublic = isGalleryPhotoPublic(confirmed);
  } else if (missing) {
    // A confirmed 404 is missing/hidden for display whether the frame is
    // saved or newly picked; only a new pick is blocked.
    isPublic = false;
  } else if (input.saved) {
    // A persisted frame's saved isPublic bit is the fallback for display
    // eligibility; draft-only retained metadata never overrides it.
    isPublic = input.saved.isPublic;
  } else if (input.retained) {
    isPublic = isGalleryPhotoPublic(input.retained);
  } else {
    isPublic = false;
  }

  const blocked = !isSaved && (missing || (confirmed !== null && !isGalleryPhotoPublic(confirmed)));

  let eligibility: Pick<GalleryPhoto, 'id' | 'isActive' | 'categoryId'> | null;
  if (confirmed) {
    eligibility = confirmed;
  } else if (missing) {
    eligibility = { id: input.id, isActive: false, categoryId: null };
  } else if (input.saved) {
    eligibility = {
      id: input.id,
      isActive: input.saved.isPublic,
      categoryId: input.saved.isPublic ? input.id : null,
    };
  } else if (input.retained) {
    eligibility = input.retained;
  } else {
    eligibility = null;
  }

  return { photo, isPublic, blocked, eligibility };
}
