import type { Database } from '@sevendays/db';
import { galleryPhotos, homeReelFrames } from '@sevendays/db';
import type { AdminHomeReel, HomeReel, SaveHomeReelInput } from '@sevendays/types';
import { isGalleryPhotoPublic } from '@sevendays/types';
import { asc, eq } from 'drizzle-orm';
import type { Env } from '../env.js';
import type { AdminCreateResult } from './admin-shared.js';
import { type AuditActor, type AuditTx, writeAuditRow } from './audit.js';
import { publicGalleryPhotoFilter } from './gallery.js';
import { resolveMediaUrl } from './media.js';

// The homepage reel seam (#380): its own ordered collection of Gallery
// picks, read fresh from live Gallery eligibility. Slice 1 is set-or-clear
// of the single lead slot (position 1); the table already bounds 1..5 for
// #381. Rotation is off on every read in this slice.

type ReelEnv = Pick<Env, 'MEDIA_PUBLIC_BASE_URL'>;
type ReelExecutor = Database | AuditTx;

async function readReel(
  exec: ReelExecutor,
  env: ReelEnv,
  publicOnly: boolean
): Promise<AdminHomeReel> {
  const base = exec
    .select({
      id: homeReelFrames.id,
      galleryPhotoId: homeReelFrames.galleryPhotoId,
      r2Key: galleryPhotos.r2Key,
      title: galleryPhotos.title,
      isActive: galleryPhotos.isActive,
      categoryId: galleryPhotos.categoryId,
    })
    .from(homeReelFrames)
    .innerJoin(galleryPhotos, eq(homeReelFrames.galleryPhotoId, galleryPhotos.id));
  const rows = publicOnly
    ? await base.where(publicGalleryPhotoFilter()).orderBy(asc(homeReelFrames.position))
    : await base.orderBy(asc(homeReelFrames.position));

  const frames: AdminHomeReel['frames'] = [];
  for (const row of rows) {
    const photoUrl = resolveMediaUrl(env, row.r2Key);
    if (!photoUrl) {
      // The Gallery invariant: a missing resolved URL is an error, never a
      // raw key or a null image on the wire.
      throw new Error('home reel read: a gallery photo row carried no r2Key');
    }
    frames.push({
      id: row.id,
      photoUrl,
      title: row.title,
      galleryPhotoId: row.galleryPhotoId,
      isPublic: isGalleryPhotoPublic(row),
    });
  }
  return { rotationEnabled: false, frames };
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
 * The slice-1 Save, ONE audited transaction: a nonempty input locks the
 * referenced photo and rejects missing/ineligible picks before any slot
 * or audit write; then position 1 is replaced (set) or deleted (clear),
 * the staff read is materialized inside the transaction, and the audit
 * row lands last so any failure after the writes rolls everything back.
 * Neither path touches Gallery rows or media.
 */
export async function saveHomeReel(
  db: Database,
  env: ReelEnv,
  audit: AuditActor,
  input: SaveHomeReelInput
): Promise<AdminCreateResult<AdminHomeReel>> {
  const galleryPhotoId = input.galleryPhotoIds[0];
  return db.transaction(async (tx) => {
    if (galleryPhotoId !== undefined) {
      const [photo] = await tx
        .select({
          id: galleryPhotos.id,
          isActive: galleryPhotos.isActive,
          categoryId: galleryPhotos.categoryId,
        })
        .from(galleryPhotos)
        .where(eq(galleryPhotos.id, galleryPhotoId))
        .for('update')
        .limit(1);
      if (!photo || !isGalleryPhotoPublic(photo)) {
        return {
          ok: false,
          reason: 'invalid',
          message: 'Choose a public Gallery photo.',
          details: [{ path: ['galleryPhotoIds', '0'], message: 'Choose a public Gallery photo.' }],
        } as const;
      }
      // Position-targeted upsert (#380 final fix): concurrent first Saves
      // can no longer race delete+insert into the position unique
      // constraint — the second waits on the speculative insert and then
      // updates in place (last-writer-wins, never a spurious 500). The
      // row's opaque id is preserved on replacement; the published
      // contract is the new photo's photoUrl/title/galleryPhotoId.
      await tx.insert(homeReelFrames).values({ position: 1, galleryPhotoId }).onConflictDoUpdate({
        target: homeReelFrames.position,
        set: { galleryPhotoId },
      });
    } else {
      await tx.delete(homeReelFrames).where(eq(homeReelFrames.position, 1));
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
}
