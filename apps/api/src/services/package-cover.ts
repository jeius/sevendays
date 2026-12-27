import { type Database, images, servicePackages } from '@sevendays/db';
import type { CoverImageRead, ServicePackageRead, StoredRendition } from '@sevendays/types';
import { coverImageReadSchema, storedRenditionSchema } from '@sevendays/types';
import { and, eq, getTableColumns } from 'drizzle-orm';
import type { Env } from '../env.js';
import { logMediaFailure } from '../observability/events.js';
import type { RequestLogger } from '../observability/logger.js';
import { type MediaSurface, resolveMediaReference, THUMBNAIL_WIDTH_PX } from './media.js';
import { coverWidths } from './package-cover-renditions.js';

type MediaEnv = Pick<
  Env,
  'MEDIA_PUBLIC_BASE_URL' | 'ENVIRONMENT' | 'MEDIA_SITE_ORIGIN' | 'MEDIA_ADMIN_ORIGIN'
>;
type CoverMediaEnv = Pick<Env, 'MEDIA_BUCKET'>;
type ThumbMediaEnv = Pick<Env, 'MEDIA_BUCKET' | 'IMAGES'>;
type ImageRow = typeof images.$inferSelect;
type CoverProjection = Pick<ServicePackageRead, 'coverImageUrl' | 'coverImage'>;
type Candidate = CoverImageRead['srcset'][number];

function isPositiveInteger(value: number | null): value is number {
  return value !== null && Number.isInteger(value) && value > 0;
}

type CoverTarget = { id: string; surface: MediaSurface };

function toCandidate(
  env: MediaEnv,
  rendition: StoredRendition,
  target: CoverTarget
): Candidate | null {
  const src = resolveMediaReference(
    env,
    target.surface,
    { kind: 'package-cover', id: target.id, width: rendition.width },
    rendition.key
  );
  if (!src) return null;
  return { src, width: rendition.width, height: rendition.height };
}

/**
 * The default candidate for coverImageUrl: the widest candidate at or below
 * the 1600 cap (the ladder always has one for a complete set). If a malformed
 * stored set only carries wider candidates, fall back to the smallest one;
 * null when nothing usable exists.
 */
function pickDefaultByWidth<T extends { width: number }>(candidates: T[]): T | null {
  const capped = candidates.filter((candidate) => candidate.width <= 1600);
  const [firstCapped, ...restCapped] = capped;
  if (firstCapped) {
    let best = firstCapped;
    for (const candidate of restCapped) {
      if (candidate.width > best.width) best = candidate;
    }
    return best;
  }
  const [first, ...rest] = candidates;
  if (!first) return null;
  let smallest = first;
  for (const candidate of rest) {
    if (candidate.width < smallest.width) smallest = candidate;
  }
  return smallest;
}

/**
 * The strict stored-set validation for a derived row: 1-4 valid renditions
 * whose widths are strictly increasing and match the complete ladder for the
 * row's source geometry. Returns null when malformed.
 */
function validStoredRenditions(value: unknown, sourceWidth: number): StoredRendition[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 4) return null;
  const expectedWidths = coverWidths(sourceWidth);
  if (value.length !== expectedWidths.length) return null;
  const renditions: StoredRendition[] = [];
  let previousWidth = 0;
  for (const [index, item] of value.entries()) {
    const parsed = storedRenditionSchema.safeParse(item);
    if (!parsed.success) return null;
    if (parsed.data.width <= previousWidth) return null;
    if (parsed.data.width !== expectedWidths[index]) return null;
    previousWidth = parsed.data.width;
    renditions.push(parsed.data);
  }
  return renditions;
}

/** Individually validated candidates from a malformed stored set. */
function usableRenditionsFromStored(value: unknown): StoredRendition[] {
  if (!Array.isArray(value)) return [];
  const renditions: StoredRendition[] = [];
  for (const item of value) {
    const parsed = storedRenditionSchema.safeParse(item);
    if (parsed.success) renditions.push(parsed.data);
  }
  return renditions;
}

function usableCandidatesFromStored(
  env: MediaEnv,
  value: unknown,
  target: CoverTarget
): Candidate[] {
  const candidates: Candidate[] = [];
  for (const rendition of usableRenditionsFromStored(value)) {
    const candidate = toCandidate(env, rendition, target);
    if (candidate) candidates.push(candidate);
  }
  return candidates;
}

/**
 * Shared cover projection for public and admin package reads (#411): both
 * generations of cover are understood.
 * - No Image row (legacy or no cover): resolve coverImageKey as before.
 * - Underived: the retained Original JPEG via originalKey (never invent
 *   renditions from it).
 * - Derived: only the verified WebP renditions, even while the Original is
 *   still pending pruning. A malformed stored set omits the responsive
 *   payload and uses an independently validated default candidate, or null
 *   when none is usable; the derived row's handle is never read as an Object.
 */
export function packageCoverRead(
  env: MediaEnv,
  key: string | null,
  image: ImageRow | null,
  target: CoverTarget
): CoverProjection {
  const baseSelector = { kind: 'package-cover' as const, id: target.id };
  if (!image || key === null || image.imageKey !== key || image.purpose !== 'package-cover') {
    return {
      coverImageUrl: resolveMediaReference(env, target.surface, baseSelector, key),
      coverImage: null,
    };
  }

  if (image.status === 'underived') {
    const objectKey = image.originalKey ?? key;
    return {
      coverImageUrl: resolveMediaReference(env, target.surface, baseSelector, objectKey),
      coverImage: null,
    };
  }

  const malformedFallback = (): CoverProjection => {
    const candidate = pickDefaultByWidth(usableCandidatesFromStored(env, image.renditions, target));
    return { coverImageUrl: candidate?.src ?? null, coverImage: null };
  };

  if (!isPositiveInteger(image.width) || !isPositiveInteger(image.height)) {
    return malformedFallback();
  }

  const renditions = validStoredRenditions(image.renditions, image.width);
  if (!renditions) return malformedFallback();

  const candidates: Candidate[] = [];
  for (const rendition of renditions) {
    const candidate = toCandidate(env, rendition, target);
    if (!candidate) return malformedFallback();
    candidates.push(candidate);
  }
  const defaultCandidate = pickDefaultByWidth(candidates);
  if (!defaultCandidate) return malformedFallback();

  const cover = coverImageReadSchema.safeParse({
    src: defaultCandidate.src,
    width: defaultCandidate.width,
    height: defaultCandidate.height,
    srcset: candidates,
  });
  if (!cover.success) return malformedFallback();

  return { coverImageUrl: cover.data.src, coverImage: cover.data };
}

/**
 * Resolve the current eligible package cover to a stored object key for the
 * media-read route (#445): legacy/underived covers serve their retained
 * object only without a width; derived covers serve the selected width from
 * their verified candidates (default candidate when width is omitted), even
 * after the Original was pruned. Unknown widths and malformed sets answer null.
 */
export function resolvePackageCoverObjectKey(
  key: string | null,
  image: ImageRow | null,
  width: number | undefined
): string | null {
  if (key === null) return null;
  if (!image || image.imageKey !== key || image.purpose !== 'package-cover') {
    return width === undefined ? key : null;
  }
  if (image.status === 'underived') {
    return width === undefined ? (image.originalKey ?? key) : null;
  }
  const strict =
    isPositiveInteger(image.width) && isPositiveInteger(image.height)
      ? validStoredRenditions(image.renditions, image.width)
      : null;
  const renditions = strict ?? usableRenditionsFromStored(image.renditions);
  if (renditions.length === 0) return null;
  if (width !== undefined) {
    return renditions.find((rendition) => rendition.width === width)?.key ?? null;
  }
  return pickDefaultByWidth(renditions)?.key ?? null;
}

/**
 * The committed smallest Rendition for the private table Thumbnail (#411):
 * only a complete, verified derived set yields one. Legacy rows, underived
 * rows and malformed stored sets answer null; the row handle and retained
 * Original are never read as an object address.
 */
function packageCoverSmallestRendition(
  key: string | null,
  image: ImageRow | null
): StoredRendition | null {
  if (!image || key === null || image.imageKey !== key || image.purpose !== 'package-cover') {
    return null;
  }
  if (image.status !== 'derived') return null;
  if (!isPositiveInteger(image.width) || !isPositiveInteger(image.height)) return null;
  const renditions = validStoredRenditions(image.renditions, image.width);
  return renditions?.[0] ?? null;
}

/**
 * The gated table Thumbnail (GET /api/v1/admin/service-packages/:id/thumb):
 * resolve the package's committed smallest WebP by ID (never a client key),
 * stream that object and transform on demand at up to 400 px without
 * enlarging. Returns null for a missing package, committed set or object, so
 * the route answers the per-entity 404. There is no stored Thumbnail and no
 * retry against a deleted Original.
 */
export async function servePackageThumbnail(
  db: Database,
  env: ThumbMediaEnv,
  packageId: string
): Promise<Response | null> {
  const [row] = await db
    .select({ package: getTableColumns(servicePackages), image: getTableColumns(images) })
    .from(servicePackages)
    .leftJoin(images, eq(images.imageKey, servicePackages.coverImageKey))
    .where(eq(servicePackages.id, packageId))
    .limit(1);
  if (!row) return null;
  const image = row.image?.imageKey ? row.image : null;
  const smallest = packageCoverSmallestRendition(row.package.coverImageKey, image);
  if (!smallest) return null;
  const object = await env.MEDIA_BUCKET.get(smallest.key);
  if (!object) return null;
  const width = Math.min(THUMBNAIL_WIDTH_PX, smallest.width);
  const result = await env.IMAGES.input(object.body)
    .transform({ width })
    .output({ format: 'image/webp' });
  return result.response();
}

function recordedRenditionKey(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return null;
  const key = (value as { key?: unknown }).key;
  return typeof key === 'string' && key.length > 0 ? key : null;
}

/**
 * The distinct object keys owned by an outgoing cover (#411):
 * - With an Image row: its retained JPEG (`originalKey`, if not pruned) plus
 *   every recorded Rendition key. The Image handle (`imageKey`) is never
 *   treated as a readable address; it is deleted only when it is also the
 *   retained JPEG (`originalKey`), and deduplication prevents double deletes.
 * - Legacy cover (no Image row): its one existing `coverImageKey`.
 * - Null cover: nothing.
 */
export function packageCoverOwnedKeys(coverKey: string | null, image: ImageRow | null): string[] {
  if (image && image.purpose === 'package-cover') {
    const keys = new Set<string>();
    if (image.originalKey) keys.add(image.originalKey);
    if (Array.isArray(image.renditions)) {
      for (const item of image.renditions) {
        const key = recordedRenditionKey(item);
        if (key) keys.add(key);
      }
    }
    return [...keys];
  }
  return coverKey ? [coverKey] : [];
}

/**
 * Post-commit (or confirmed-rollback) retirement: delete each distinct key
 * once. Failures are caught per key so a committed Save is never reported as
 * failed and one bad delete does not stop the rest; the recoverable fault is
 * logged without keys or error text. Already-absent R2 deletes are safe.
 */
export async function deleteCoverOwnedObjects(
  env: CoverMediaEnv,
  keys: readonly string[],
  log?: RequestLogger,
  correlationId?: string
): Promise<void> {
  for (const key of new Set(keys)) {
    try {
      await env.MEDIA_BUCKET.delete(key);
    } catch {
      if (log) {
        logMediaFailure(log, {
          op: 'retire',
          reason: 'delete_failed',
          ...(correlationId !== undefined ? { correlationId } : {}),
        });
      }
    }
  }
}

/**
 * Prune a newly derived cover's Original JPEG after its Save committed. The
 * pointer clear runs only when the delete succeeded and only against that
 * same derived Image row, so a failed delete never clears the pointer and a
 * raced replacement cannot have its row mutated. Faults are logged
 * recoverably and never fail the committed Save.
 */
export async function pruneDerivedCoverOriginal(
  db: Database,
  env: CoverMediaEnv,
  handle: string,
  originalKey: string,
  log?: RequestLogger,
  correlationId?: string
): Promise<void> {
  try {
    await env.MEDIA_BUCKET.delete(originalKey);
  } catch {
    if (log) {
      logMediaFailure(log, {
        op: 'retire',
        reason: 'delete_failed',
        ...(correlationId !== undefined ? { correlationId } : {}),
      });
    }
    return;
  }
  try {
    await db
      .update(images)
      .set({ originalKey: null })
      .where(
        and(
          eq(images.imageKey, handle),
          eq(images.purpose, 'package-cover'),
          eq(images.status, 'derived'),
          eq(images.originalKey, originalKey)
        )
      );
  } catch {
    if (log) {
      logMediaFailure(log, {
        op: 'retire',
        reason: 'clear_failed',
        ...(correlationId !== undefined ? { correlationId } : {}),
      });
    }
  }
}
