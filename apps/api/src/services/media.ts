import type { Database } from '@sevendays/db';
import { galleryPhotos } from '@sevendays/db';
import type { MediaPurpose, MediaRead } from '@sevendays/types';
import { MEDIA_UPLOAD_CAP_BYTES, mediaReadUrl, mediaStagingKeySchema } from '@sevendays/types';
import { AwsClient } from 'aws4fetch';
import { eq } from 'drizzle-orm';
import { type Env, isPrivateTargetEnvironment } from '../env.js';

// The media seam (M5 #136, ADR-0019): presign mints a short-lived, type-
// enforced upload URL; commit is the trust-but-verify gate (binding HEAD →
// caps → promote to an immutable final key → delete staging → hand back the
// final key; miss or violation → delete the object and the typed 400 the
// route maps). Storage vs URLs: only object keys move here, resolving
// MEDIA_PUBLIC_BASE_URL into absolute URLs is the read assembly's job
// (#138), never this service's.

export const MEDIA_BUCKET_NAME = 'sevendays-media';
export const MEDIA_READ_CACHE_CONTROL = 'private, no-store';
export type MediaSurface = 'site' | 'admin';
export const PRESIGN_EXPIRY_SECONDS = 900; // 15 min, one file PUT, minted per file on demand
// #246: the single owner-ruled cap (10 MiB, 2026-11-13, was 50 MiB). The
// constant lives in @sevendays/types so the admin courtesy pre-check reads
// the same number; the commit-time HEAD is still the real gate (presign
// cannot carry a size condition).
export const MAX_UPLOAD_BYTES = MEDIA_UPLOAD_CAP_BYTES;
export const THUMBNAIL_WIDTH_PX = 400; // the research-pinned admin-grid width
export const MAX_THUMBNAIL_INPUT_BYTES = 20 * 1024 * 1024; // the Images binding's documented input limit

const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png' } as const;

const FINAL_PREFIXES: Record<MediaPurpose, string> = {
  'package-cover': 'covers',
  // M7 #214: branch covers share the covers/ prefix, one immutable-cover
  // directory; the purpose still names its owner for the presign contract.
  'branch-cover': 'covers',
  // M7 #215: the brand logo gets its own immutable directory, a logo is
  // not a cover (the purpose names the owner, the prefix names the class).
  'site-logo': 'brand',
  'gallery-photo': 'gallery',
  // M9 #331: studio-service covers share the covers/ prefix, the
  // branch-cover ruling carried to the fifth purpose.
  'service-cover': 'covers',
  // #382: Home Reel photos get their own immutable directory, a reel
  // photo is not a cover (the purpose names the owner, the prefix
  // names the class).
  'home-reel-photo': 'home-reel',
};

export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

/** Deploy-time misconfiguration (the BETTER_AUTH_SECRET posture): the route
 * does not catch this, the root onError logs the loud detail and answers
 * the curated 503 'Media uploads are not configured.' (#155's leak-safe
 * channel: operators distinguish missing tokens from generic infra failure;
 * env names never leave the Worker), so a Worker without the owner-minted
 * token fails presign loudly instead of silently handing out unsigned URLs. */
export class MissingR2CredentialsError extends Error {
  constructor() {
    super(
      'R2_S3_ACCESS_KEY_ID / R2_S3_SECRET_ACCESS_KEY are not set: the API cannot presign uploads. Set the Worker secrets per docs/media-bucket-runbook.md § Owner handoff (scoped R2 S3 token). No fallback by design.'
    );
    this.name = 'MissingR2CredentialsError';
  }
}

export type CommitUploadResult =
  | { ok: true; finalKey: string }
  | {
      ok: false;
      reason: 'foreign_key' | 'not_found' | 'cap_violation';
      message: string;
      details?: { path: string[]; message: string }[];
    };

/**
 * Mint a presigned PUT for one file (POST /api/v1/admin/media/presign,
 * session-gated). The key is server-assigned (`tmp/<uuid>.jpg`, or `.png` for the site-logo purpose, the client
 * never supplies key text); the Content-Type is signed into the URL so a PUT
 * with a different type fails the signature. allHeaders is LOAD-BEARING:
 * aws4fetch's UNSIGNABLE_HEADERS set contains content-type, so signQuery
 * alone would emit `X-Amz-SignedHeaders: host` and type enforcement would
 * silently not exist (spiked 2026-09-26 against aws4fetch 1.0.20).
 */
export async function presignUpload(
  env: Pick<
    Env,
    | 'R2_S3_ACCESS_KEY_ID'
    | 'R2_S3_SECRET_ACCESS_KEY'
    | 'CLOUDFLARE_ACCOUNT_ID'
    | 'MEDIA_BUCKET_NAME'
  >,
  input: { purpose: MediaPurpose; contentType: 'image/jpeg' | 'image/png' }
): Promise<{ key: string; uploadUrl: string }> {
  const accessKeyId = env.R2_S3_ACCESS_KEY_ID;
  const secretAccessKey = env.R2_S3_SECRET_ACCESS_KEY;
  if (!accessKeyId || !secretAccessKey) {
    throw new MissingR2CredentialsError();
  }
  const key = `tmp/${crypto.randomUUID()}.${EXTENSIONS[input.contentType]}`;
  const client = new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: 's3',
    region: 'auto', // required by the signer, ignored by R2
  });
  const bucketName = env.MEDIA_BUCKET_NAME ?? MEDIA_BUCKET_NAME;
  const url = `https://${env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com/${bucketName}/${key}?X-Amz-Expires=${PRESIGN_EXPIRY_SECONDS}`;
  const signed = await client.sign(
    new Request(url, { method: 'PUT', headers: { 'content-type': input.contentType } }),
    { aws: { signQuery: true, allHeaders: true } }
  );
  return { key, uploadUrl: signed.url };
}

export type VerifyStagingResult =
  | { ok: true; stagingKey: string; contentType: string }
  | {
      ok: false;
      reason: 'foreign_key' | 'not_found' | 'cap_violation';
      details: { path: string[]; message: string }[];
    };

/**
 * The non-destructive staging preflight (#382): the same closed checks
 * commitUpload runs (presign-minted shape → HEAD → caps by purpose) but
 * WITHOUT promoting or deleting anything, so a multi-upload Save can
 * validate every staging key before it touches the first one. A key
 * that was never minted by presign is refused without any bucket write,
 * exactly as on the commit path.
 */
function stagingViolations(
  obj: { size: number; httpMetadata?: { contentType?: string } },
  purpose: MediaPurpose
): { violations: { path: string[]; message: string }[]; contentType: string } {
  const violations: { path: string[]; message: string }[] = [];
  if (obj.size > MAX_UPLOAD_BYTES) {
    violations.push({
      path: ['key'],
      message: `upload exceeds the 10 MiB cap (${obj.size} bytes)`,
    });
  }
  // #246: allowed types are per-purpose, site-logo accepts PNG (owner
  // ruling 2026-11-13); every other purpose stays JPG-only (#170).
  const allowedTypes: readonly string[] =
    purpose === 'site-logo' ? ['image/jpeg', 'image/png'] : ['image/jpeg'];
  const contentType = obj.httpMetadata?.contentType ?? '';
  if (!allowedTypes.includes(contentType)) {
    violations.push({
      path: ['contentType'],
      message: `stored content type ${contentType || '(none)'} is not allowed`,
    });
  }
  return { violations, contentType };
}

function foreignStagingKey(): {
  ok: false;
  reason: 'foreign_key';
  details: { path: string[]; message: string }[];
} {
  return {
    ok: false,
    reason: 'foreign_key',
    details: [
      {
        path: ['key'],
        message: 'must be a tmp/<uuid>.jpg or tmp/<uuid>.png staging key minted by presign',
      },
    ],
  };
}

export async function verifyStagingObject(
  bucket: R2Bucket,
  input: { stagingKey: string; purpose: MediaPurpose }
): Promise<VerifyStagingResult> {
  const stagingKey = mediaStagingKeySchema.safeParse(input.stagingKey);
  if (!stagingKey.success) {
    return foreignStagingKey();
  }
  const obj = await bucket.head(stagingKey.data);
  if (!obj) {
    return {
      ok: false,
      reason: 'not_found',
      details: [{ path: ['key'], message: 'no object at the staging key' }],
    };
  }
  const { violations, contentType } = stagingViolations(obj, input.purpose);
  if (violations.length > 0) {
    return { ok: false, reason: 'cap_violation', details: violations };
  }
  return { ok: true, stagingKey: stagingKey.data, contentType };
}

export type FetchStagingResult =
  | { ok: true; stagingKey: string; contentType: string; body: ArrayBuffer }
  | {
      ok: false;
      reason: 'foreign_key' | 'not_found' | 'cap_violation';
      details: { path: string[]; message: string }[];
    };

/**
 * Fetch + validate one staging object in a single read (#382 wave 2): the
 * bytes returned are the exact bytes `putFinalObject` will promote, so a
 * multi-upload Save can validate every object before promoting any of
 * them; an object vanishing between a HEAD preflight and a second read
 * can no longer strand an earlier valid upload. NEVER deletes staging:
 * the caller owns staging lifetime and deletes it only after its own
 * commit succeeds, leaving every not-yet-committed key retryable.
 */
export async function fetchStagingObject(
  bucket: R2Bucket,
  input: { stagingKey: string; purpose: MediaPurpose }
): Promise<FetchStagingResult> {
  const stagingKey = mediaStagingKeySchema.safeParse(input.stagingKey);
  if (!stagingKey.success) {
    return foreignStagingKey();
  }
  const obj = await bucket.get(stagingKey.data);
  if (!obj) {
    return {
      ok: false,
      reason: 'not_found',
      details: [{ path: ['key'], message: 'no object at the staging key' }],
    };
  }
  const { violations, contentType } = stagingViolations(obj, input.purpose);
  if (violations.length > 0) {
    return { ok: false, reason: 'cap_violation', details: violations };
  }
  const body =
    typeof obj.arrayBuffer === 'function'
      ? await obj.arrayBuffer()
      : await new Response(obj.body as BodyInit).arrayBuffer();
  return { ok: true, stagingKey: stagingKey.data, contentType, body };
}

/**
 * Promote already-fetched bytes to their immutable final key (#382 wave
 * 2): a COPY only; staging is left untouched for the caller's post-commit
 * deletion, so any pre-commit rejection keeps the staging key retryable.
 */
export async function putFinalObject(
  bucket: R2Bucket,
  input: { purpose: MediaPurpose; contentType: string; body: ArrayBuffer }
): Promise<string> {
  const finalKey = `${FINAL_PREFIXES[input.purpose]}/${crypto.randomUUID()}.${EXTENSIONS[input.contentType as 'image/jpeg' | 'image/png']}`;
  await bucket.put(finalKey, input.body, {
    httpMetadata: {
      contentType: input.contentType,
      cacheControl: IMMUTABLE_CACHE_CONTROL,
    },
  });
  return finalKey;
}

/**
 * The commit contract (trust-but-verify, closed): HEAD-verify the staging
 * object → enforce the caps (10 MiB, image/jpeg, PNG for the site-logo
 * purpose only, #246, the presigned PUT carried
 * no size condition, so this is the real gate) → promote to the immutable
 * final key via the binding (no S3 credentials involved) → delete the
 * staging key → hand the final key back for the caller to persist (#137).
 * A miss answers the typed 400 shape untouched; a cap violation deletes the
 * staging object (the #382 preflight above never does). A
 * staging key that was never minted by presign (anything not tmp/<uuid>.jpg)
 * is refused WITHOUT deleting, the commit path must never be able to delete
 * an arbitrary (promoted) object.
 */
export async function commitUpload(
  bucket: R2Bucket,
  input: { stagingKey: string; purpose: MediaPurpose }
): Promise<CommitUploadResult> {
  const verified = await verifyStagingObject(bucket, input);
  if (!verified.ok) {
    if (verified.reason === 'foreign_key') {
      return {
        ok: false,
        reason: verified.reason,
        message: 'Invalid staging key.',
        details: verified.details,
      };
    }
    if (verified.reason === 'not_found') {
      return {
        ok: false,
        reason: verified.reason,
        message: 'Upload not found: the PUT may have failed, expired, or been already committed.',
        details: verified.details,
      };
    }
    // Cap violation on the commit path: the object is deleted (the
    // preflight itself never deletes; this is the commit's own cleanup).
    await bucket.delete(input.stagingKey);
    return {
      ok: false,
      reason: verified.reason,
      message: 'Upload failed the media caps and was deleted.',
      details: verified.details,
    };
  }
  const { stagingKey, contentType } = verified;
  const src = await bucket.get(stagingKey);
  if (!src) {
    // Vanished between head and get (strongly consistent binding, this is a
    // concurrent commit winning the race, or a manual delete). Nothing to
    // promote, nothing left to clean.
    return {
      ok: false,
      reason: 'not_found',
      message: 'Upload not found: the PUT may have failed, expired, or been already committed.',
      details: [{ path: ['key'], message: 'no object at the staging key' }],
    };
  }
  const finalKey = `${FINAL_PREFIXES[input.purpose]}/${crypto.randomUUID()}.${EXTENSIONS[contentType as 'image/jpeg' | 'image/png']}`;
  await bucket.put(finalKey, src.body, {
    httpMetadata: { contentType, cacheControl: IMMUTABLE_CACHE_CONTROL },
  });
  await bucket.delete(stagingKey);
  return { ok: true, finalKey };
}

/**
 * The gated by-id thumbnail (GET /api/v1/admin/gallery-photos/:id/thumb):
 * resolve the row → stream the object → transform via the Images binding
 * (no public read path involved). Over the binding's documented 20 MB input
 * limit, fall back to the ORIGINAL bytes with the stored content type (the
 * ADR-0019 cap trade, made explicit, full-size display in the admin grid).
 * Returns null for a missing row OR a missing object, the route answers
 * the per-entity 404 either way.
 */
export async function servePhotoThumbnail(
  db: Database,
  env: Pick<Env, 'MEDIA_BUCKET' | 'IMAGES'>,
  id: string
): Promise<Response | null> {
  const [row] = await db
    .select({ r2Key: galleryPhotos.r2Key })
    .from(galleryPhotos)
    .where(eq(galleryPhotos.id, id))
    .limit(1);
  if (!row) return null;
  const obj = await env.MEDIA_BUCKET.get(row.r2Key);
  if (!obj) return null;
  if (obj.size > MAX_THUMBNAIL_INPUT_BYTES) {
    return new Response(obj.body, {
      headers: { 'content-type': obj.httpMetadata?.contentType ?? 'application/octet-stream' },
    });
  }
  const result = await env.IMAGES.input(obj.body)
    .transform({ width: THUMBNAIL_WIDTH_PX })
    .output({ format: 'image/webp' });
  return result.response();
}

/**
 * Read-time URL resolution (ADR-0019): the absolute public URL for an object
 * key, null passthrough for a null key. The ONLY place a key becomes a URL:
 * admin reads resolve here (#137); #138 reuses it for the public reads. Raw
 * keys never leave the API at any layer. (Added by #137 as the one fenced
 * extension to this seam; presign/commit/thumb are untouched.)
 */
export function resolveMediaUrl(
  env: Pick<Env, 'MEDIA_PUBLIC_BASE_URL'>,
  key: string | null
): string | null {
  return key ? `${env.MEDIA_PUBLIC_BASE_URL}/${key}` : null;
}

export interface MediaUrlEnv {
  ENVIRONMENT?: string;
  MEDIA_SITE_ORIGIN?: string;
  MEDIA_ADMIN_ORIGIN?: string;
  MEDIA_PUBLIC_BASE_URL?: string;
}

/**
 * #445: serialize a media URL for the consuming route surface. Private
 * targets emit an absolute same-origin /media selector at the configured
 * frontend origin (site vs admin, never inferred from request headers);
 * legacy/local keeps the existing public base URL join. Null keys stay null.
 */
export function resolveMediaReference(
  env: MediaUrlEnv,
  surface: MediaSurface,
  selector: MediaRead,
  legacyKey: string | null
): string | null {
  if (legacyKey === null) return null;
  if (isPrivateTargetEnvironment(env.ENVIRONMENT)) {
    const origin = surface === 'site' ? env.MEDIA_SITE_ORIGIN : env.MEDIA_ADMIN_ORIGIN;
    if (!origin) {
      throw new Error(`media ${surface} origin is not configured for ${env.ENVIRONMENT}`);
    }
    return mediaReadUrl(origin, selector);
  }
  if (!env.MEDIA_PUBLIC_BASE_URL) {
    throw new Error('MEDIA_PUBLIC_BASE_URL is not configured for legacy media reads');
  }
  return `${env.MEDIA_PUBLIC_BASE_URL}/${legacyKey}`;
}
