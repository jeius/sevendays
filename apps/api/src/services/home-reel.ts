import type { Database } from '@sevendays/db';
import { galleryPhotos, homeReelFrames, homeReelSettings } from '@sevendays/db';
import type { AdminHomeReel, HomeReel, SaveHomeReelInput } from '@sevendays/types';
import { isGalleryPhotoPublic } from '@sevendays/types';
import { asc, eq, sql } from 'drizzle-orm';
import type { Env } from '../env.js';
import { type AdminCreateResult, type AdminDetail, AdminSaveError } from './admin-shared.js';
import { type AuditActor, type AuditTx, writeAuditRow } from './audit.js';
import { publicGalleryPhotoFilter } from './gallery.js';
import { resolveMediaUrl } from './media.js';

// The homepage reel seam (#380/#381): its own ordered collection of Gallery
// picks plus the reel-owned rotation toggle, read fresh from live Gallery
// eligibility. The save carries the whole ordered list and the toggle in
// one audited transaction.

type ReelEnv = Pick<Env, 'MEDIA_PUBLIC_BASE_URL'>;
type ReelExecutor = Database | AuditTx;

async function readReel(
  exec: ReelExecutor,
  env: ReelEnv,
  publicOnly: boolean
): Promise<AdminHomeReel> {
  // One statement: FULL JOIN the singleton to the Gallery-joined frame
  // subquery (eligibility filtered INSIDE the public subquery). A missing
  // settings row keeps legacy frames at Off; a settings-only row (no
  // eligible frames) supplies the toggle with a null frame.
  const frameQuery = exec
    .select({
      id: homeReelFrames.id,
      position: homeReelFrames.position,
      galleryPhotoId: homeReelFrames.galleryPhotoId,
      r2Key: galleryPhotos.r2Key,
      title: galleryPhotos.title,
      isActive: galleryPhotos.isActive,
      categoryId: galleryPhotos.categoryId,
    })
    .from(homeReelFrames)
    .innerJoin(galleryPhotos, eq(homeReelFrames.galleryPhotoId, galleryPhotos.id));
  const framed = (publicOnly ? frameQuery.where(publicGalleryPhotoFilter()) : frameQuery).as(
    'home_reel_frames_joined'
  );

  const rows = await exec
    .select({
      rotationEnabled: homeReelSettings.rotationEnabled,
      id: framed.id,
      galleryPhotoId: framed.galleryPhotoId,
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
    if (row.galleryPhotoId === null || row.r2Key === null) {
      // The Gallery invariant: a missing resolved URL is an error, never a
      // raw key or a null image on the wire.
      throw new Error('home reel read: a gallery photo row carried no r2Key');
    }
    const photoUrl = resolveMediaUrl(env, row.r2Key);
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
    });
  }
  return { rotationEnabled: rows[0]?.rotationEnabled ?? false, frames };
}

/** The public read: only currently-public picks, in position order. */
export async function readHomeReel(db: Database, env: ReelEnv): Promise<HomeReel> {
  const reel = await readReel(db, env, true);
  return {
    rotationEnabled: reel.rotationEnabled,
    frames: reel.frames.map(({ id, photoUrl, title }) => ({ id, photoUrl, title })),
  };
}

/** The staff read: every saved pick (public or not), with its source. */
export async function readAdminHomeReel(db: Database, env: ReelEnv): Promise<AdminHomeReel> {
  return readReel(db, env, false);
}

/**
 * The slice-2 Save, ONE audited transaction: the fixed settings row is
 * upserted first (serializing concurrent Saves as whole payloads), then
 * the requested Gallery photos are locked one row per statement in
 * canonical UUID order (the shared lock-order contract with the Gallery
 * reorder, below) and validated — a pick already in the saved list may
 * be currently hidden
 * (retained), a newly requested pick must exist and be public. An invalid
 * pick throws AdminSaveError so the upserted toggle rolls back with the
 * order. Frames are deleted and reinserted at positions 1..N (no transient
 * unique-position collisions); the staff read is materialized inside the
 * transaction and the audit row lands last, so any failure after the
 * writes rolls everything back. Neither path touches Gallery rows/media.
 */
export async function saveHomeReel(
  db: Database,
  env: ReelEnv,
  audit: AuditActor,
  input: SaveHomeReelInput
): Promise<AdminCreateResult<AdminHomeReel>> {
  try {
    return await db.transaction(async (tx) => {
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
      // UPDATE per requested id in sorted order — each statement locks
      // exactly one row. (A single SELECT … WHERE id IN (…) ORDER BY id
      // FOR UPDATE would NOT guarantee this: Postgres plans
      // LockRows -> Sort -> Seq Scan, locking rows in scan order.)
      const lockOrder = [...input.galleryPhotoIds].sort((a, b) =>
        a.toLowerCase().localeCompare(b.toLowerCase())
      );
      const requested: { id: string; isActive: boolean; categoryId: string | null }[] = [];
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
        if (photo) requested.push(photo);
      }
      const byId = new Map(requested.map((photo) => [photo.id, photo]));

      const currentRows = await tx
        .select({ galleryPhotoId: homeReelFrames.galleryPhotoId })
        .from(homeReelFrames);
      const current = new Set(currentRows.map((row) => row.galleryPhotoId));

      const details: AdminDetail[] = [];
      input.galleryPhotoIds.forEach((id, index) => {
        const photo = byId.get(id);
        if (!photo || (!current.has(id) && !isGalleryPhotoPublic(photo))) {
          details.push({
            path: ['galleryPhotoIds', String(index)],
            message: 'Choose a public Gallery photo.',
          });
        }
      });
      if (details.length > 0) {
        throw new AdminSaveError({
          ok: false,
          reason: 'invalid',
          message: 'Choose a public Gallery photo.',
          details,
        });
      }

      await tx.delete(homeReelFrames);
      if (input.galleryPhotoIds.length > 0) {
        await tx.insert(homeReelFrames).values(
          input.galleryPhotoIds.map((galleryPhotoId, index) => ({
            position: index + 1,
            galleryPhotoId,
          }))
        );
      }

      const row = await readReel(tx, env, false);
      await writeAuditRow(tx, audit, {
        entity: 'home-reel',
        entityId: null,
        action: 'update',
        summary: null,
      });
      return { ok: true as const, row };
    });
  } catch (error) {
    if (error instanceof AdminSaveError) return error.failure;
    throw error;
  }
}
