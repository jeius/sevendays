import type { images } from '@sevendays/db';
import type { CoverImageRead, ServicePackageRead, StoredRendition } from '@sevendays/types';
import { coverImageReadSchema, storedRenditionSchema } from '@sevendays/types';
import type { Env } from '../env.js';
import { resolveMediaUrl } from './media.js';

type MediaEnv = Pick<Env, 'MEDIA_PUBLIC_BASE_URL'>;
type ImageRow = typeof images.$inferSelect;
type CoverProjection = Pick<ServicePackageRead, 'coverImageUrl' | 'coverImage'>;
type Candidate = CoverImageRead['srcset'][number];

// The working ladder (#411 plan): each rung capped at the source width,
// deduplicated in ascending order. A derived stored set must match this
// ladder for the row's known geometry.
const COVER_WIDTH_LADDER = [800, 1600, 2400, 3200] as const;

function expectedCoverWidths(sourceWidth: number): number[] {
  const widths: number[] = [];
  for (const rung of COVER_WIDTH_LADDER) {
    const capped = Math.min(rung, sourceWidth);
    if (!widths.includes(capped)) widths.push(capped);
  }
  return widths;
}

function isPositiveInteger(value: number | null): value is number {
  return value !== null && Number.isInteger(value) && value > 0;
}

function toCandidate(env: MediaEnv, rendition: StoredRendition): Candidate | null {
  const src = resolveMediaUrl(env, rendition.key);
  if (!src) return null;
  return { src, width: rendition.width, height: rendition.height };
}

/**
 * The default candidate for coverImageUrl: the widest candidate at or below
 * the 1600 cap (the ladder always has one for a complete set). If a malformed
 * stored set only carries wider candidates, fall back to the smallest one;
 * null when nothing usable exists.
 */
function pickDefaultCandidate(candidates: Candidate[]): Candidate | null {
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
  const expectedWidths = expectedCoverWidths(sourceWidth);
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
function usableCandidatesFromStored(env: MediaEnv, value: unknown): Candidate[] {
  if (!Array.isArray(value)) return [];
  const candidates: Candidate[] = [];
  for (const item of value) {
    const parsed = storedRenditionSchema.safeParse(item);
    if (!parsed.success) continue;
    const candidate = toCandidate(env, parsed.data);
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
  image: ImageRow | null
): CoverProjection {
  if (!image || key === null || image.imageKey !== key || image.purpose !== 'package-cover') {
    return { coverImageUrl: resolveMediaUrl(env, key), coverImage: null };
  }

  if (image.status === 'underived') {
    return {
      coverImageUrl: resolveMediaUrl(env, image.originalKey ?? key),
      coverImage: null,
    };
  }

  const malformedFallback = (): CoverProjection => {
    const candidate = pickDefaultCandidate(usableCandidatesFromStored(env, image.renditions));
    return { coverImageUrl: candidate?.src ?? null, coverImage: null };
  };

  if (!isPositiveInteger(image.width) || !isPositiveInteger(image.height)) {
    return malformedFallback();
  }

  const renditions = validStoredRenditions(image.renditions, image.width);
  if (!renditions) return malformedFallback();

  const candidates: Candidate[] = [];
  for (const rendition of renditions) {
    const candidate = toCandidate(env, rendition);
    if (!candidate) return malformedFallback();
    candidates.push(candidate);
  }
  const defaultCandidate = pickDefaultCandidate(candidates);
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
