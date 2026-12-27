import type { Database } from '@sevendays/db';
import { galleryPhotos, homeReelFrames, homeReelSettings } from '@sevendays/db';
import type {
  AdminHomeReel,
  AdminHomeReelSaveResult,
  HomeReel,
  HomeReelFraming,
  HomeReelSaveFrame,
  SaveHomeReelInput,
} from '@sevendays/types';
import { isGalleryPhotoPublic } from '@sevendays/types';
import { asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Env } from '../env.js';
import { logMediaFailure } from '../observability/events.js';
import type { RequestLogger } from '../observability/logger.js';
import { type AdminDetail, AdminSaveError, type AdminWriteFailure } from './admin-shared.js';
import { type AuditActor, type AuditTx, writeAuditRow } from './audit.js';
import { publicGalleryPhotoFilter } from './gallery.js';
import {
  fetchStagingObject,
  type MediaSurface,
  putFinalObject,
  resolveMediaReference,
} from './media.js';

// The homepage reel seam (#380/#381, reel-only uploads #382): its own
// ordered collection mixing Gallery picks and reel-owned uploads, plus
// the reel-owned rotation toggle, read fresh from live Gallery
// eligibility (reel-only frames are always eligible; they publish
// exactly as saved). The save carries the whole ordered list and the
// toggle in one audited transaction; it is the ONLY publication point
// for an upload (staging objects promoted by the Save become the frame's
// immutable home-reel/ object).

type ReelEnv = Pick<
  Env,
  | 'MEDIA_PUBLIC_BASE_URL'
  | 'MEDIA_BUCKET'
  | 'ENVIRONMENT'
  | 'MEDIA_SITE_ORIGIN'
  | 'MEDIA_ADMIN_ORIGIN'
> & {
  // Injectable retirement bound (#382 review): a slow bucket delete must
  // not hold the committed Save's confirmation hostage.
  MEDIA_RETIRE_TIMEOUT_MS?: string | number;
};
type ReelExecutor = Database | AuditTx;

async function readReel(
  exec: ReelExecutor,
  env: ReelEnv,
  publicOnly: boolean,
  surface: MediaSurface
): Promise<AdminHomeReel> {
  // One statement: FULL JOIN the singleton to the frame subquery
  // (eligibility filtered INSIDE the public subquery: reel-only rows
  // always pass, Gallery rows only while currently public). A missing
  // settings row keeps legacy frames at Off; a settings-only row (no
  // eligible frames) supplies the toggle with a null frame. The Gallery
  // side is a LEFT JOIN so reel-only rows (no Gallery FK) read through.
  const frameQuery = exec
    .select({
      id: homeReelFrames.id,
      position: homeReelFrames.position,
      galleryPhotoId: homeReelFrames.galleryPhotoId,
      reelPhotoKey: homeReelFrames.reelPhotoKey,
      reelPhotoAlt: homeReelFrames.reelPhotoAlt,
      focusX: homeReelFrames.focusX,
      focusY: homeReelFrames.focusY,
      zoomTicks: homeReelFrames.zoomTicks,
      r2Key: galleryPhotos.r2Key,
      title: galleryPhotos.title,
      isActive: galleryPhotos.isActive,
      categoryId: galleryPhotos.categoryId,
    })
    .from(homeReelFrames)
    .leftJoin(galleryPhotos, eq(homeReelFrames.galleryPhotoId, galleryPhotos.id));
  const framed = (
    publicOnly
      ? frameQuery.where(or(isNull(homeReelFrames.galleryPhotoId), publicGalleryPhotoFilter()))
      : frameQuery
  ).as('home_reel_frames_joined');

  const rows = await exec
    .select({
      rotationEnabled: homeReelSettings.rotationEnabled,
      id: framed.id,
      galleryPhotoId: framed.galleryPhotoId,
      reelPhotoKey: framed.reelPhotoKey,
      reelPhotoAlt: framed.reelPhotoAlt,
      focusX: framed.focusX,
      focusY: framed.focusY,
      zoomTicks: framed.zoomTicks,
      r2Key: framed.r2Key,
      title: framed.title,
      isActive: framed.isActive,
      categoryId: framed.categoryId,
    })
    .from(homeReelSettings)
    .fullJoin(framed, sql`true`)
    .orderBy(asc(framed.position));

  const frames: AdminHomeReel['frames'] = [];
  for (const row of rows) {
    if (row.id === null) continue;
    // One framing triple per row (#383): absent at the default, never
    // explicit null on a read. The DB stores ticks, the wire the multiplier.
    const framing = framingFromColumns(row);
    if (row.galleryPhotoId !== null) {
      if (row.r2Key === null) {
        // The Gallery invariant: a missing resolved URL is an error, never a
        // raw key or a null image on the wire.
        throw new Error('home reel read: a gallery photo row carried no r2Key');
      }
      const photoUrl = resolveMediaReference(
        env,
        surface,
        { kind: 'home-reel-frame', id: row.id },
        row.r2Key
      );
      if (!photoUrl) {
        throw new Error('home reel read: a gallery photo row carried no r2Key');
      }
      frames.push({
        id: row.id,
        photoUrl,
        title: row.title,
        galleryPhotoId: row.galleryPhotoId,
        isPublic: isGalleryPhotoPublic({
          isActive: row.isActive ?? false,
          categoryId: row.categoryId ?? null,
        }),
        source: 'gallery',
        ...(framing ? { framing } : {}),
      });
      continue;
    }
    // Reel-only frame: the stored key resolves at read time and the saved
    // alt surfaces through `title` (the public projection's one title).
    if (!row.reelPhotoKey || !row.reelPhotoAlt?.trim()) {
      throw new Error('home reel read: a reel-only frame carried no key or alt');
    }
    const photoUrl = resolveMediaReference(
      env,
      surface,
      { kind: 'home-reel-frame', id: row.id },
      row.reelPhotoKey
    );
    if (!photoUrl) {
      throw new Error('home reel read: a reel-only frame carried no key');
    }
    frames.push({
      id: row.id,
      photoUrl,
      title: row.reelPhotoAlt,
      isPublic: true,
      source: 'reel-only',
      ...(framing ? { framing } : {}),
    });
  }
  return { rotationEnabled: rows[0]?.rotationEnabled ?? false, frames };
}

/**
 * The stored triple as the one wire value (#383). All three columns move
 * together (the DB check), so a partial read can only mean corruption:
 * treat any null as "unframed" and let the check own the invariant.
 */
function framingFromColumns(row: {
  focusX: number | null;
  focusY: number | null;
  zoomTicks: number | null;
}): HomeReelFraming | undefined {
  if (row.focusX === null || row.focusY === null || row.zoomTicks === null) return undefined;
  return { x: row.focusX, y: row.focusY, zoom: row.zoomTicks / 20 };
}

/** The public read: only currently-public picks, in position order. */
export async function readHomeReel(db: Database, env: ReelEnv): Promise<HomeReel> {
  const reel = await readReel(db, env, true, 'site');
  return {
    rotationEnabled: reel.rotationEnabled,
    // Framing rides only when set: an unframed body stays byte-compatible.
    frames: reel.frames.map(({ id, photoUrl, title, framing }) =>
      framing ? { id, photoUrl, title, framing } : { id, photoUrl, title }
    ),
  };
}

/** The staff read: every saved pick (public or not), with its source. */
export async function readAdminHomeReel(db: Database, env: ReelEnv): Promise<AdminHomeReel> {
  return readReel(db, env, false, 'admin');
}

const GALLERY_PICK_MESSAGE = 'Choose a public Gallery photo.';
const SAVED_REEL_MESSAGE = 'Choose a saved reel photo.';
const STALE_OMISSION_MESSAGE =
  'A reel-only photo was added in another session. Refresh before saving.';

/**
 * The known-reference gate, run BEFORE any bucket I/O (a rejected Save
 * never promotes): a Gallery frame must resolve to a photo that is either
 * already in the saved list (retained while hidden) or currently public;
 * a reel-only frame must name a currently bound reel-only frame (never a
 * Gallery frame id). Upload staging objects are verified by the commit
 * gate instead. `current` is supplied by the caller so the same law
 * re-runs against locked state inside the transaction.
 */
function referenceDetails(
  input: SaveHomeReelInput,
  photosById: Map<string, { isActive: boolean; categoryId: string | null }>,
  currentGalleryIds: ReadonlySet<string>,
  currentReelOnlyIds: ReadonlySet<string>
): AdminDetail[] {
  const details: AdminDetail[] = [];
  input.frames.forEach((frame: HomeReelSaveFrame, index: number) => {
    if (frame.source === 'gallery') {
      const photo = photosById.get(frame.galleryPhotoId);
      if (
        !photo ||
        (!currentGalleryIds.has(frame.galleryPhotoId) && !isGalleryPhotoPublic(photo))
      ) {
        details.push({
          path: ['frames', String(index), 'galleryPhotoId'],
          message: GALLERY_PICK_MESSAGE,
        });
      }
    } else if (frame.source === 'reel-only') {
      if (!currentReelOnlyIds.has(frame.frameId)) {
        details.push({
          path: ['frames', String(index), 'frameId'],
          message: SAVED_REEL_MESSAGE,
        });
      }
    }
  });
  // Explicit removal acknowledgement (#382 review Critical): a currently
  // saved reel-only frame the payload neither retains nor acknowledges as
  // removed is a stale omission; some other session published it after
  // this editor loaded. Rejecting here (both checks) means no promotion,
  // no retirement, no audit: the frame-owned file can never be deleted by
  // a Save that never saw it. Ids already gone are simply not in the
  // current set and are ignored.
  const retainedIds = new Set(
    input.frames.flatMap((f) => (f.source === 'reel-only' ? [f.frameId] : []))
  );
  const acknowledged = new Set(input.removedReelOnlyFrameIds);
  for (const id of currentReelOnlyIds) {
    if (!retainedIds.has(id) && !acknowledged.has(id)) {
      details.push({ path: ['removedReelOnlyFrameIds'], message: STALE_OMISSION_MESSAGE });
    }
  }
  return details;
}

async function currentFrameState(exec: ReelExecutor) {
  const rows = await exec
    .select({
      id: homeReelFrames.id,
      galleryPhotoId: homeReelFrames.galleryPhotoId,
      reelPhotoKey: homeReelFrames.reelPhotoKey,
      focusX: homeReelFrames.focusX,
      focusY: homeReelFrames.focusY,
      zoomTicks: homeReelFrames.zoomTicks,
    })
    .from(homeReelFrames);
  const galleryIds = new Set<string>();
  const reelOnly = new Map<string, string>();
  // Framing is retained by IDENTITY, not row id: a Gallery frame's row id
  // is regenerated every Save, so it keys on the photo; a reel-only frame
  // keeps its id and keys on it.
  const galleryFraming = new Map<string, HomeReelFraming>();
  const reelFraming = new Map<string, HomeReelFraming>();
  for (const row of rows) {
    const framing = framingFromColumns(row);
    if (row.galleryPhotoId !== null) {
      galleryIds.add(row.galleryPhotoId);
      if (framing) galleryFraming.set(row.galleryPhotoId, framing);
    } else if (row.reelPhotoKey !== null) {
      reelOnly.set(row.id, row.reelPhotoKey);
      if (framing) reelFraming.set(row.id, framing);
    }
  }
  return { galleryIds, reelOnly, galleryFraming, reelFraming };
}

/**
 * The three write cases (#383) shared by every source: omitted keeps a
 * retained frame's latest locked value (or defaults a new row), an object
 * sets, null resets. Returns the columns, all null for the default.
 */
function resolveFramingColumns(
  requested: HomeReelFraming | null | undefined,
  retained: HomeReelFraming | undefined
): { focusX: number | null; focusY: number | null; zoomTicks: number | null } {
  const framing = requested === undefined ? retained : requested === null ? undefined : requested;
  return framing
    ? { focusX: framing.x, focusY: framing.y, zoomTicks: Math.round(framing.zoom * 20) }
    : { focusX: null, focusY: null, zoomTicks: null };
}

function invalidFailure(details: AdminDetail[]): AdminWriteFailure {
  return {
    ok: false,
    reason: 'invalid',
    message: details[0]?.message ?? 'Invalid reel save.',
    details,
  };
}

function retireTimeoutMs(env: ReelEnv): number {
  const parsed = Number(env.MEDIA_RETIRE_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1000;
}

/**
 * Post-commit retirement, bounded (#382 review Important 4): every
 * departed key is attempted exactly once, concurrently; each attempt is
 * capped at the injectable timeout. A rejection or timeout flips the
 * verdict to `unconfirmed` with one sanitized warning per failed key,
 * never a rollback of the committed Save, never a retry, never a bucket
 * recheck. The returned promise is what the route awaits AFTER logging
 * the mutation and requesting eviction, so a slow bucket cannot delay
 * either.
 */
async function retireDepartedKeys(
  env: ReelEnv,
  keys: readonly string[],
  log?: RequestLogger
): Promise<AdminHomeReelSaveResult['photoCleanup']> {
  if (keys.length === 0) {
    return 'complete';
  }
  const timeoutMs = retireTimeoutMs(env);
  const attempts = keys.map(async (key) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        env.MEDIA_BUCKET.delete(key),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('retire timeout')), timeoutMs);
        }),
      ]);
      return true;
    } catch {
      if (log) {
        logMediaFailure(log, { op: 'retire', reason: 'delete_failed' });
      }
      return false;
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  });
  const settled = await Promise.allSettled(attempts);
  const anyFailed = settled.some((r) => r.status === 'rejected' || r.value === false);
  return anyFailed ? 'unconfirmed' : 'complete';
}

/**
 * The #382 Save, ONE audited transaction preceded by bucket promotion:
 * known-invalid references reject before any promotion; new staging
 * uploads are fetched+validated (the exact bytes promoted) and copied
 * to final keys outside the transaction (bucket I/O never holds a tx
 * open; staging survives until post-commit deletion, so any pre-commit
 * rejection (stale omission, audit rollback) leaves every staged
 * upload retryable; a promoted-but-unbound copy after a later rollback
 * is outside the DB rollback's scope). Inside the
 * transaction the settings upsert serializes concurrent Saves as whole
 * payloads, the requested Gallery photos lock one row per statement in
 * canonical UUID order (the shared lock-order contract with the Gallery
 * reorder), references revalidate against locked/current state, departed
 * reel-owned keys are captured, and frames persist at positions 1..N,
 * retained reel-only frames keeping their id and key. The staff read is
 * materialized inside the transaction and the audit row lands last.
 * AFTER commit, departed reel-owned keys are deleted (Gallery originals
 * are never touched); a rejected delete flips the outcome to
 * `unconfirmed` (still HTTP 200, still evicted + mutation-logged) with
 * one sanitized retirement warning per failed attempt, never a rollback,
 * never a retry. Neither path touches Gallery rows/media.
 */
export async function saveHomeReel(
  db: Database,
  env: ReelEnv,
  audit: AuditActor,
  input: SaveHomeReelInput,
  log?: RequestLogger
): Promise<
  | AdminWriteFailure
  | {
      ok: true;
      row: AdminHomeReel;
      cleanup: Promise<AdminHomeReelSaveResult['photoCleanup']>;
    }
> {
  // (1) Known-invalid references reject before promotion (zero puts).
  const galleryIds = input.frames.flatMap((f) =>
    f.source === 'gallery' ? [f.galleryPhotoId] : []
  );
  const photoRows =
    galleryIds.length > 0
      ? await db
          .select({
            id: galleryPhotos.id,
            isActive: galleryPhotos.isActive,
            categoryId: galleryPhotos.categoryId,
          })
          .from(galleryPhotos)
          .where(inArray(galleryPhotos.id, galleryIds))
      : [];
  const photosById = new Map(photoRows.map((photo) => [photo.id, photo]));
  const current = await currentFrameState(db);
  const knownDetails = referenceDetails(
    input,
    photosById,
    current.galleryIds,
    new Set(current.reelOnly.keys())
  );
  if (knownDetails.length > 0) {
    return invalidFailure(knownDetails);
  }

  // (2) Fetch + validate EVERY new upload in one read each (#382 wave 2):
  // the fetched bytes are the exact bytes promoted below, and nothing is
  // put or deleted until every upload has validated, a later row that
  // vanished or fails caps can never consume an earlier valid staging
  // key, and every staging key stays retryable after any rejection.
  const fetchedUploads: { stagingKey: string; contentType: string; body: ArrayBuffer }[] = [];
  const preflightDetails: AdminDetail[] = [];
  for (const [index, frame] of input.frames.entries()) {
    if (frame.source !== 'reel-upload') continue;
    const fetched = await fetchStagingObject(env.MEDIA_BUCKET, {
      stagingKey: frame.stagingKey,
      purpose: 'home-reel-photo',
    });
    if (!fetched.ok) {
      if (log) {
        logMediaFailure(log, { op: 'commit', reason: fetched.reason });
      }
      for (const detail of fetched.details) {
        preflightDetails.push({
          path: ['frames', String(index), 'stagingKey'],
          message: detail.message,
        });
      }
      continue;
    }
    fetchedUploads.push(fetched);
  }
  if (preflightDetails.length > 0) {
    return invalidFailure(preflightDetails);
  }

  // (2b) Promote (copy) each validated upload to its final key. Staging
  // objects are PRESERVED here, deleted only after the transaction
  // commits (step 4), so a rejected stale Save or a rolled-back audit
  // leaves the editor's own staged upload intact and retryable.
  const promoted = new Map<string, string>();
  for (const fetched of fetchedUploads) {
    const finalKey = await putFinalObject(env.MEDIA_BUCKET, {
      purpose: 'home-reel-photo',
      contentType: fetched.contentType,
      body: fetched.body,
    });
    promoted.set(fetched.stagingKey, finalKey);
  }

  // (3) The audited transaction.
  let committed: { row: AdminHomeReel; departedKeys: string[] };
  try {
    committed = await db.transaction(async (tx) => {
      await tx
        .insert(homeReelSettings)
        .values({ id: 1, rotationEnabled: input.rotationEnabled })
        .onConflictDoUpdate({
          target: homeReelSettings.id,
          set: { rotationEnabled: input.rotationEnabled },
        });

      // Shared lock-order contract with the Gallery reorder
      // (setGalleryPhotoOrder, admin-gallery.ts): both writers acquire
      // gallery_photos row locks in canonical (lowercase) UUID order, so
      // concurrent reel Save + Gallery reorder cannot deadlock. Lock
      // order is guaranteed by issuing ONE single-row SELECT … FOR
      // UPDATE per requested id in sorted order: each statement locks
      // exactly one row. (A single SELECT … WHERE id IN (…) ORDER BY id
      // FOR UPDATE would NOT guarantee this: Postgres plans
      // LockRows -> Sort -> Seq Scan, locking rows in scan order.)
      const lockOrder = [...galleryIds].sort((a, b) =>
        a.toLowerCase().localeCompare(b.toLowerCase())
      );
      const locked: { id: string; isActive: boolean; categoryId: string | null }[] = [];
      for (const id of lockOrder) {
        const [photo] = await tx
          .select({
            id: galleryPhotos.id,
            isActive: galleryPhotos.isActive,
            categoryId: galleryPhotos.categoryId,
          })
          .from(galleryPhotos)
          .where(eq(galleryPhotos.id, id))
          .for('update');
        if (photo) locked.push(photo);
      }
      const lockedById = new Map(locked.map((photo) => [photo.id, photo]));

      const txCurrent = await currentFrameState(tx);
      const details = referenceDetails(
        input,
        lockedById,
        txCurrent.galleryIds,
        new Set(txCurrent.reelOnly.keys())
      );
      if (details.length > 0) {
        throw new AdminSaveError(invalidFailure(details));
      }

      // Departed reel-owned keys retire AFTER commit (never a Gallery key).
      const retainedIds = new Set(
        input.frames.flatMap((f) => (f.source === 'reel-only' ? [f.frameId] : []))
      );
      const departedKeys = [...txCurrent.reelOnly.entries()]
        .filter(([id]) => !retainedIds.has(id))
        .map(([, key]) => key);

      await tx.delete(homeReelFrames);
      if (input.frames.length > 0) {
        await tx.insert(homeReelFrames).values(
          input.frames.map((frame, index) => {
            const position = index + 1;
            if (frame.source === 'gallery') {
              return {
                position,
                galleryPhotoId: frame.galleryPhotoId,
                reelPhotoKey: null,
                reelPhotoAlt: null,
                // Match the locked Gallery photo, never the regenerated id.
                ...resolveFramingColumns(
                  frame.framing,
                  txCurrent.galleryFraming.get(frame.galleryPhotoId)
                ),
              };
            }
            if (frame.source === 'reel-upload') {
              const reelPhotoKey = promoted.get(frame.stagingKey);
              if (!reelPhotoKey) {
                throw new Error('home reel save: a promoted upload vanished');
              }
              return {
                position,
                galleryPhotoId: null,
                reelPhotoKey,
                reelPhotoAlt: frame.alt,
                // A new staged upload has no prior identity: only its own.
                ...resolveFramingColumns(frame.framing, undefined),
              };
            }
            const reelPhotoKey = txCurrent.reelOnly.get(frame.frameId);
            if (!reelPhotoKey) {
              throw new Error('home reel save: a retained reel frame vanished');
            }
            // The retained frame keeps its id and key; only its position,
            // alt and framing move with this Save.
            return {
              id: frame.frameId,
              position,
              galleryPhotoId: null,
              reelPhotoKey,
              reelPhotoAlt: frame.alt,
              ...resolveFramingColumns(frame.framing, txCurrent.reelFraming.get(frame.frameId)),
            };
          })
        );
      }

      const row = await readReel(tx, env, false, 'admin');
      await writeAuditRow(tx, audit, {
        entity: 'home-reel',
        entityId: null,
        action: 'update',
        summary: null,
      });
      return { row, departedKeys };
    });
  } catch (error) {
    if (error instanceof AdminSaveError) return error.failure;
    throw error;
  }

  // (4) Post-commit retirement starts at the commit boundary; the caller
  // (route) logs + evicts first, then awaits this bounded promise for the
  // verdict it stamps onto the response. Staging keys are deleted only
  // now that the Save has committed, each bounded by the same retire
  // timeout (fixer blocker: the cleanup promise must never hang the
  // 200); a staging-delete failure is logged but does not flip the
  // verdict (leftover tmp/ objects expire under the bucket lifecycle;
  // the approved unconfirmed semantics cover the departed reel-owned
  // keys).
  const stagingKeys = fetchedUploads.map((fetched) => fetched.stagingKey);
  const cleanup = (async (): Promise<AdminHomeReelSaveResult['photoCleanup']> => {
    const verdictPromise = retireDepartedKeys(env, committed.departedKeys, log);
    const stagingTimeoutMs = retireTimeoutMs(env);
    const stagingPromise = Promise.allSettled(
      stagingKeys.map(async (key) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            env.MEDIA_BUCKET.delete(key),
            new Promise<never>((_resolve, reject) => {
              timer = setTimeout(
                () => reject(new Error('staging delete timeout')),
                stagingTimeoutMs
              );
            }),
          ]);
        } catch {
          if (log) {
            logMediaFailure(log, { op: 'retire', reason: 'delete_failed' });
          }
        } finally {
          if (timer !== undefined) {
            clearTimeout(timer);
          }
        }
      })
    );
    const verdict = await verdictPromise;
    await stagingPromise;
    return verdict;
  })();
  return { ok: true, row: committed.row, cleanup };
}
