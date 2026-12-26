import type { StoredRendition } from '@sevendays/types';
import type { Env } from '../env.js';
import { IMMUTABLE_CACHE_CONTROL } from './media.js';

// Service Package cover Renditions (#411, ADR-0030): derive a complete,
// verified WebP set from a promoted Original inside the Save, before the
// database transaction. This module owns derivation, verification and
// attempt-scoped cleanup only; publication and Original retirement belong to
// the Save path (#411 Task 3). A failure here never fails the Save: callers
// keep the Original as their fallback.

export const COVER_WIDTH_LADDER = [800, 1600, 2400, 3200] as const;
export const COVER_WEBP_QUALITY = 80;
const COVER_RENDITION_PREFIX = 'renditions/package-cover/';
const WEBP_MEDIA_TYPE = 'image/webp';
const MAX_COVER_WIDTH = 3200;

export type CoverDerivationFailureReason =
  | 'metadata'
  | 'transform'
  | 'format'
  | 'geometry'
  | 'storage';

export type CoverDerivationSuccess = {
  derived: true;
  width: number;
  height: number;
  renditions: StoredRendition[];
};

export type CoverDerivationFailure = {
  derived: false;
  width: number | null;
  height: number | null;
  renditions: [];
  reason: CoverDerivationFailureReason;
  /**
   * Present only when cleanup could not delete an unpublished object from
   * this attempt. Callers can report/reconcile it; it deliberately carries no
   * object key (storage details never reach the wire).
   */
  orphaned?: true;
};

export type CoverDerivation = CoverDerivationSuccess | CoverDerivationFailure;

export type CoverDerivationEnv = Pick<Env, 'MEDIA_BUCKET' | 'IMAGES'>;

type RasterInfo = { format: string; width: number; height: number };
type DisplayGeometry = { width: number; height: number };

type OneWidthResult =
  | { ok: true; rendition: StoredRendition }
  | { ok: false; reason: CoverDerivationFailureReason };

/**
 * The working width ladder capped at the validated source display width and
 * deduplicated in ascending order. The read projection validates stored sets
 * against the same ladder (package-cover.ts).
 */
export function coverWidths(sourceWidth: number): number[] {
  if (!Number.isInteger(sourceWidth) || sourceWidth <= 0) {
    throw new RangeError('sourceWidth must be a positive integer');
  }
  const widths: number[] = [];
  for (const rung of COVER_WIDTH_LADDER) {
    const capped = Math.min(rung, sourceWidth);
    if (!widths.includes(capped)) widths.push(capped);
  }
  return widths;
}

function normalizeMediaType(value: string | null | undefined): string {
  if (!value) return '';
  const [mediaType] = value.split(';');
  return (mediaType ?? '').trim().toLowerCase();
}

function parseRasterInfo(value: unknown): RasterInfo | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as { format?: unknown; width?: unknown; height?: unknown };
  if (
    typeof record.format !== 'string' ||
    !record.format.startsWith('image/') ||
    record.format === 'image/svg+xml'
  ) {
    return null;
  }
  if (
    typeof record.width !== 'number' ||
    !Number.isInteger(record.width) ||
    record.width <= 0 ||
    typeof record.height !== 'number' ||
    !Number.isInteger(record.height) ||
    record.height <= 0
  ) {
    return null;
  }
  return { format: record.format, width: record.width, height: record.height };
}

async function originalStream(
  env: CoverDerivationEnv,
  originalKey: string
): Promise<ReadableStream<Uint8Array> | null> {
  const object = await env.MEDIA_BUCKET.get(originalKey);
  if (!object?.body) return null;
  return object.body;
}

async function readSourceMetadata(
  env: CoverDerivationEnv,
  originalKey: string
): Promise<{ ok: true; info: RasterInfo } | { ok: false; reason: 'metadata' | 'storage' }> {
  let stream: ReadableStream<Uint8Array> | null;
  try {
    stream = await originalStream(env, originalKey);
  } catch {
    return { ok: false, reason: 'storage' };
  }
  if (!stream) return { ok: false, reason: 'storage' };
  let info: unknown;
  try {
    info = await env.IMAGES.info(stream);
  } catch {
    return { ok: false, reason: 'metadata' };
  }
  const parsed = parseRasterInfo(info);
  if (!parsed) return { ok: false, reason: 'metadata' };
  return { ok: true, info: parsed };
}

/**
 * Does an output derived at `requestedWidth` match `displayWidth` x
 * `displayHeight`? fit=scale-down never upscales: an output at or below the
 * display width must be exact; a wider request scales down by width and the
 * encoder rounds the height to a whole pixel.
 */
function matchesOutputGeometry(
  requestedWidth: number,
  outputWidth: number,
  outputHeight: number,
  displayWidth: number,
  displayHeight: number
): boolean {
  const expectedWidth = Math.min(requestedWidth, displayWidth);
  if (outputWidth !== expectedWidth) return false;
  if (displayWidth <= requestedWidth) return outputHeight === displayHeight;
  const expectedHeight = (expectedWidth * displayHeight) / displayWidth;
  return Math.abs(outputHeight - expectedHeight) <= 1;
}

/**
 * Establish the Original's display axes from actual transformed output
 * geometry. `.info()` axes may be raw or display-oriented; the only two
 * candidates are the reported pair and its transpose (EXIF orientation only
 * swaps axes). Exactly one candidate must match the verified output, so a
 * rotated Original is resolved without assuming an EXIF convention; if
 * neither or both match, geometry is not established and the set fails
 * safely. A square Original's transposed candidates are identical.
 */
function resolveDisplayGeometry(
  reportedWidth: number,
  reportedHeight: number,
  requestedWidth: number,
  output: { width: number; height: number }
): DisplayGeometry | null {
  const matches: DisplayGeometry[] = [];
  const seen = new Set<string>();
  for (const candidate of [
    { width: reportedWidth, height: reportedHeight },
    { width: reportedHeight, height: reportedWidth },
  ]) {
    const signature = `${candidate.width}x${candidate.height}`;
    if (seen.has(signature)) continue;
    seen.add(signature);
    if (
      matchesOutputGeometry(
        requestedWidth,
        output.width,
        output.height,
        candidate.width,
        candidate.height
      )
    ) {
      matches.push(candidate);
    }
  }
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

async function deriveWidth(
  env: CoverDerivationEnv,
  originalKey: string,
  width: number,
  attemptKeys: string[],
  expectedDisplay: DisplayGeometry | null
): Promise<OneWidthResult> {
  // A fresh readable stream of the Original for this width only: no chained
  // transforms from other outputs and no buffering.
  let stream: ReadableStream<Uint8Array> | null;
  try {
    stream = await originalStream(env, originalKey);
  } catch {
    return { ok: false, reason: 'storage' };
  }
  if (!stream) return { ok: false, reason: 'storage' };

  let output: ImageTransformationResult;
  try {
    output = await env.IMAGES.input(stream)
      .transform({ width, fit: 'scale-down' })
      .output({ format: 'image/webp', quality: COVER_WEBP_QUALITY });
  } catch {
    return { ok: false, reason: 'transform' };
  }

  // Check status, body and actual response media type before accepting it.
  let response: Response;
  let declaredType: string;
  try {
    response = output.response();
    declaredType = normalizeMediaType(output.contentType());
  } catch {
    return { ok: false, reason: 'transform' };
  }
  if (!response.ok) return { ok: false, reason: 'transform' };
  const body = response.body;
  if (!body) return { ok: false, reason: 'transform' };
  const responseType = normalizeMediaType(response.headers.get('content-type'));
  if (declaredType !== WEBP_MEDIA_TYPE || responseType !== WEBP_MEDIA_TYPE) {
    return { ok: false, reason: 'format' };
  }

  // Stream the response directly into a fresh immutable object; never buffer
  // the full output in JS and never write under tmp/.
  const key = `${COVER_RENDITION_PREFIX}${crypto.randomUUID()}.webp`;
  attemptKeys.push(key);
  try {
    await env.MEDIA_BUCKET.put(key, body, {
      httpMetadata: {
        contentType: WEBP_MEDIA_TYPE,
        cacheControl: IMMUTABLE_CACHE_CONTROL,
      },
    });
  } catch {
    return { ok: false, reason: 'storage' };
  }

  // Verify the stored object's own media type, format and dimensions before
  // adding it to the set; filename and requested width prove nothing.
  let stored: R2ObjectBody | null;
  try {
    stored = await env.MEDIA_BUCKET.get(key);
  } catch {
    return { ok: false, reason: 'storage' };
  }
  if (!stored) return { ok: false, reason: 'storage' };
  if (normalizeMediaType(stored.httpMetadata?.contentType) !== WEBP_MEDIA_TYPE) {
    return { ok: false, reason: 'format' };
  }
  if (!stored.body) return { ok: false, reason: 'storage' };

  let storedInfo: unknown;
  try {
    storedInfo = await env.IMAGES.info(stored.body);
  } catch {
    return { ok: false, reason: 'metadata' };
  }
  const parsed = parseRasterInfo(storedInfo);
  if (!parsed) {
    const rawFormat = (storedInfo as { format?: unknown } | null)?.format;
    const reason =
      typeof rawFormat === 'string' && normalizeMediaType(rawFormat) !== WEBP_MEDIA_TYPE
        ? 'format'
        : 'geometry';
    return { ok: false, reason };
  }
  if (normalizeMediaType(parsed.format) !== WEBP_MEDIA_TYPE) {
    return { ok: false, reason: 'format' };
  }
  if (
    expectedDisplay &&
    !matchesOutputGeometry(
      width,
      parsed.width,
      parsed.height,
      expectedDisplay.width,
      expectedDisplay.height
    )
  ) {
    return { ok: false, reason: 'geometry' };
  }

  return {
    ok: true,
    rendition: {
      key,
      format: 'webp',
      width: parsed.width,
      height: parsed.height,
    },
  };
}

async function cleanupAttemptKeys(
  env: CoverDerivationEnv,
  attemptKeys: string[]
): Promise<{ orphaned: boolean }> {
  let orphaned = false;
  for (const key of attemptKeys) {
    try {
      await env.MEDIA_BUCKET.delete(key);
    } catch {
      orphaned = true;
    }
  }
  return { orphaned };
}

function failureResult(
  reason: CoverDerivationFailureReason,
  display: DisplayGeometry | null,
  orphaned: boolean
): CoverDerivationFailure {
  return {
    derived: false,
    width: display?.width ?? null,
    height: display?.height ?? null,
    renditions: [],
    reason,
    ...(orphaned ? { orphaned: true as const } : {}),
  };
}

async function failDerivation(
  env: CoverDerivationEnv,
  attemptKeys: string[],
  reason: CoverDerivationFailureReason,
  display: DisplayGeometry | null
): Promise<CoverDerivationFailure> {
  const cleanup = await cleanupAttemptKeys(env, attemptKeys);
  return failureResult(reason, display, cleanup.orphaned);
}

/**
 * Derive and verify a complete WebP set from the promoted Original object
 * `originalKey`. Never deletes or mutates the Original; leaves publication
 * and Original retirement to the caller. On any failure, removes only the
 * unpublished rendition objects minted by this attempt and returns a typed
 * failure result instead of throwing.
 */
export async function derivePackageCover(
  env: CoverDerivationEnv,
  originalKey: string
): Promise<CoverDerivation> {
  const attemptKeys: string[] = [];
  const metadata = await readSourceMetadata(env, originalKey);
  if (!metadata.ok) return failureResult(metadata.reason, null, false);

  // Derive the widest possible rung first: with fit=scale-down its verified
  // stored dimensions reveal the Original's display axes (orientation)
  // without trusting .info() or an assumed EXIF convention. The requested
  // probe width can exceed the display width on an uncapped axis; scale-down
  // never upscales and the stored dimensions reveal the actual cap, which is
  // always the widest ladder rung, so the probe is part of the set.
  const probeWidth = Math.min(MAX_COVER_WIDTH, Math.max(metadata.info.width, metadata.info.height));
  const probe = await deriveWidth(env, originalKey, probeWidth, attemptKeys, null);
  if (!probe.ok) return failDerivation(env, attemptKeys, probe.reason, null);

  const geometry = resolveDisplayGeometry(
    metadata.info.width,
    metadata.info.height,
    probeWidth,
    probe.rendition
  );
  if (!geometry) return failDerivation(env, attemptKeys, 'geometry', null);

  const widths = coverWidths(geometry.width);
  if (widths[widths.length - 1] !== probe.rendition.width) {
    return failDerivation(env, attemptKeys, 'geometry', geometry);
  }

  const renditions: StoredRendition[] = [probe.rendition];
  for (const width of widths.slice(0, -1)) {
    const derived = await deriveWidth(env, originalKey, width, attemptKeys, geometry);
    if (!derived.ok) return failDerivation(env, attemptKeys, derived.reason, geometry);
    renditions.push(derived.rendition);
  }
  renditions.sort((a, b) => a.width - b.width);
  return {
    derived: true,
    width: geometry.width,
    height: geometry.height,
    renditions,
  };
}
