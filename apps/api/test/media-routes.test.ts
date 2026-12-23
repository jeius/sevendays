import { galleryPhotos, images, servicePackages } from '@sevendays/db';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/index.js';
import { resetErrorCapture, setErrorCapture } from '../src/observability/capture.js';
import { MissingR2CredentialsError } from '../src/services/media.js';
import { signUpSession } from './helpers/auth.js';
import { createTestDb } from './helpers/db.js';
import { testEnv } from './helpers/env.js';
import { truncateAll } from './helpers/truncate.js';

const url = process.env.TEST_DATABASE_URL as string;
const db = createTestDb(url);

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

const MEDIA_VARS = {
  CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
  MEDIA_PUBLIC_BASE_URL: 'https://pub-test.r2.dev',
};

// The full presign-capable env: testEnv + the two plain values + the S3 pair.
// Tests that need the OPPOSITE (missing creds) spread testEnv + MEDIA_VARS only.
const withCreds = (extra: Record<string, unknown> = {}) => ({
  ...testEnv(url),
  ...MEDIA_VARS,
  R2_S3_ACCESS_KEY_ID: 'test-access-key-id',
  R2_S3_SECRET_ACCESS_KEY: 'test-secret-access-key',
  ...extra,
});

// Stub Images binding: records the transform chain in order, answers a
// marker webp. Assertions re-derive the chain from the service call site:
// input(stream) → transform({ width: 400 }) → output({ format: 'image/webp' }).
function stubImages(marker = 'WEBP-MARKER-BYTES') {
  const calls: Record<string, unknown>[] = [];
  const binding = {
    input(stream: ReadableStream<Uint8Array>) {
      calls.push({ input: stream });
      const transformer = {
        transform(t: unknown) {
          calls.push({ transform: t });
          return transformer;
        },
        async output(o: unknown) {
          calls.push({ output: o });
          return {
            response: () => new Response(marker, { headers: { 'content-type': 'image/webp' } }),
          };
        },
      };
      return transformer;
    },
  };
  return { binding: binding as unknown as ImagesBinding, calls };
}

// Stub R2 bucket for the thumb legs: get returns metadata + a one-chunk body
// (the service reads .size and streams .body, exactly what R2ObjectBody gives).
// contentType: undefined keeps the historical 'image/jpeg' default for the
// existing tests; a distinct string proves flow-through; null models an
// object stored with NO contentType (the service's ?? octet-stream branch).
function stubMediaBucket(options: { size: number; body?: string; contentType?: string | null }) {
  const contentType = options.contentType === undefined ? 'image/jpeg' : options.contentType;
  return {
    async get(key: string) {
      return {
        key,
        size: options.size,
        httpMetadata: { contentType: contentType ?? undefined },
        body: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(options.body ?? 'ORIGINAL-JPEG-BYTES'));
            controller.close();
          },
        }),
      };
    },
  } as unknown as R2Bucket;
}

async function insertPhoto(r2Key: string) {
  const [row] = await db.insert(galleryPhotos).values({ r2Key, position: 1 }).returning();
  if (!row) throw new Error('photo insert returned no row');
  return row;
}

beforeEach(async () => {
  await truncateAll(db);
});

afterEach(() => {
  resetErrorCapture();
  vi.restoreAllMocks();
});

describe('POST /api/v1/admin/media/presign', () => {
  it('answers the uniform 401 envelope BEFORE validation for an anonymous caller with a VALID body', async () => {
    const res = await app.request(
      '/api/v1/admin/media/presign',
      {
        method: 'POST',
        body: JSON.stringify({ purpose: 'gallery-photo', contentType: 'image/jpeg' }),
        headers: { 'content-type': 'application/json' },
      },
      testEnv(url)
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Authentication required.' });
  });

  it('answers 401, never the validator 400, for an anonymous caller with an INVALID body (the M4 ordering)', async () => {
    const res = await app.request(
      '/api/v1/admin/media/presign',
      {
        method: 'POST',
        body: JSON.stringify({ purpose: 'avatar', contentType: 'image/png' }),
        headers: { 'content-type': 'application/json' },
      },
      testEnv(url)
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Authentication required.' });
  });

  it('answers 400 with field details for an authed caller over an unsupported type', async () => {
    const { token } = await signUpSession(url, 'presign-type@sevendays.test');
    const res = await app.request(
      '/api/v1/admin/media/presign',
      {
        method: 'POST',
        body: JSON.stringify({ purpose: 'gallery-photo', contentType: 'image/png' }),
        headers: { 'content-type': 'application/json', ...bearer(token) },
      },
      withCreds()
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: string;
      details: { path: string[]; message: string }[];
    };
    expect(body.error).toBe('Invalid request payload.');
    const detail = body.details[0];
    if (!detail) throw new Error('expected one validation detail');
    expect(detail.path).toEqual(['contentType']);
  });

  it('mints { key, uploadUrl } for an authed caller, key staging-shaped, URL type-signed on the account S3 host', async () => {
    const { token } = await signUpSession(url, 'presign-happy@sevendays.test');
    const res = await app.request(
      '/api/v1/admin/media/presign',
      {
        method: 'POST',
        body: JSON.stringify({ purpose: 'package-cover', contentType: 'image/jpeg' }),
        headers: { 'content-type': 'application/json', ...bearer(token) },
      },
      withCreds()
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { key: string; uploadUrl: string };
    expect(body.key).toMatch(/^tmp\//);
    const upload = new URL(body.uploadUrl);
    expect(upload.host).toBe(`${MEDIA_VARS.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`);
    expect(upload.searchParams.get('X-Amz-SignedHeaders')).toBe('content-type;host');
  });

  it('#246: mints a PNG presign for the site-logo purpose (200, key ends .png)', async () => {
    const { token } = await signUpSession(url, 'presign-png@sevendays.test');
    const res = await app.request(
      '/api/v1/admin/media/presign',
      {
        method: 'POST',
        body: JSON.stringify({ purpose: 'site-logo', contentType: 'image/png' }),
        headers: { 'content-type': 'application/json', ...bearer(token) },
      },
      withCreds()
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { key: string; uploadUrl: string };
    expect(body.key).toMatch(/^tmp\/[0-9a-f-]+\.png$/);
  });

  it('fails presign with the curated 503 + the presign media_failure and error events when the S3-token pair is absent (leak-safe detail, #155)', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(String(args[0]));
    });
    const { token } = await signUpSession(url, 'presign-nocreds@sevendays.test');
    const res = await app.request(
      '/api/v1/admin/media/presign',
      {
        method: 'POST',
        body: JSON.stringify({ purpose: 'gallery-photo', contentType: 'image/jpeg' }),
        headers: { 'content-type': 'application/json', ...bearer(token) },
      },
      { ...testEnv(url), ...MEDIA_VARS }
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'Media uploads are not configured.' });
    const parsed = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    const media = parsed.filter((line) => line.evt === 'media_failure');
    expect(media).toHaveLength(1);
    expect(media[0]).toMatchObject({ op: 'presign', reason: 'missing_credentials' });
    expect(media[0]?.requestId).toBe(res.headers.get('x-request-id'));
    // The thrown MissingR2CredentialsError rides the error class (one line).
    const errors = parsed.filter((line) => line.evt === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.name).toBe('MissingR2CredentialsError');
  });

  it('the curated 503 is captured at the onError seam (M6 #184), MissingR2CredentialsError reaches Sentry', async () => {
    const captured: unknown[] = [];
    setErrorCapture((error) => captured.push(error));
    const { token } = await signUpSession(url, 'presign-sentry@sevendays.test');
    const res = await app.request(
      '/api/v1/admin/media/presign',
      {
        method: 'POST',
        body: JSON.stringify({ purpose: 'gallery-photo', contentType: 'image/jpeg' }),
        headers: { 'content-type': 'application/json', ...bearer(token) },
      },
      { ...testEnv(url), ...MEDIA_VARS }
    );
    expect(res.status).toBe(503);
    expect(captured).toHaveLength(1);
    expect(captured[0]).toBeInstanceOf(MissingR2CredentialsError);
    // The loud detail rides the capture (Sentry is the loud channel; the
    // 503 line the guest sees stays curated, the leak-safe split).
    expect((captured[0] as Error).message).toContain('R2_S3_ACCESS_KEY_ID');
  });

  it('a successful presign stays QUIET, no media event at all (the highest-frequency admin call)', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(String(args[0]));
    });
    const { token } = await signUpSession(url, 'presign-quiet@sevendays.test');
    const res = await app.request(
      '/api/v1/admin/media/presign',
      {
        method: 'POST',
        body: JSON.stringify({ purpose: 'package-cover', contentType: 'image/jpeg' }),
        headers: { 'content-type': 'application/json', ...bearer(token) },
      },
      withCreds()
    );
    expect(res.status).toBe(200);
    const parsed = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(parsed.filter((line) => line.evt === 'media_failure')).toEqual([]);
    expect(parsed.filter((line) => line.evt === 'access')).toHaveLength(1);
  });

  it('#331: service-cover presigns a JPG (200, staging key minted)', async () => {
    const { token } = await signUpSession(url, 'presign-service-cover@sevendays.test');
    const res = await app.request(
      '/api/v1/admin/media/presign',
      {
        method: 'POST',
        body: JSON.stringify({ purpose: 'service-cover', contentType: 'image/jpeg' }),
        headers: { 'content-type': 'application/json', ...bearer(token) },
      },
      withCreds()
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { key: string; uploadUrl: string };
    expect(body.key).toMatch(/^tmp\/[0-9a-f-]+\.jpg$/);
  });

  it('#331: service-cover with image/png → the pair-check 400 naming the purpose at contentType', async () => {
    const { token } = await signUpSession(url, 'presign-service-cover-png@sevendays.test');
    const res = await app.request(
      '/api/v1/admin/media/presign',
      {
        method: 'POST',
        body: JSON.stringify({ purpose: 'service-cover', contentType: 'image/png' }),
        headers: { 'content-type': 'application/json', ...bearer(token) },
      },
      withCreds()
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: string;
      details: { path: string[]; message: string }[];
    };
    expect(body.error).toBe('Invalid request payload.');
    const detail = body.details[0];
    if (!detail) throw new Error('expected one validation detail');
    expect(detail.path).toEqual(['contentType']);
    expect(detail.message).toBe(
      "contentType 'image/png' is not allowed for purpose 'service-cover' (allowed: image/jpeg)"
    );
  });

  it('accepts only JPEG for the reel purpose', async () => {
    // Unauthenticated: the session gate answers 401 before validation.
    const anon = await app.request(
      '/api/v1/admin/media/presign',
      {
        method: 'POST',
        body: JSON.stringify({ purpose: 'home-reel-photo', contentType: 'image/jpeg' }),
        headers: { 'content-type': 'application/json' },
      },
      testEnv(url)
    );
    expect(anon.status).toBe(401);
    expect(await anon.json()).toEqual({ error: 'Authentication required.' });

    const { token } = await signUpSession(url, 'presign-home-reel-photo@sevendays.test');

    // Staff JPEG: the existing presign shape, a tmp/<uuid>.jpg staging key.
    const jpeg = await app.request(
      '/api/v1/admin/media/presign',
      {
        method: 'POST',
        body: JSON.stringify({ purpose: 'home-reel-photo', contentType: 'image/jpeg' }),
        headers: { 'content-type': 'application/json', ...bearer(token) },
      },
      withCreds()
    );
    expect(jpeg.status).toBe(200);
    const jpegBody = (await jpeg.json()) as { key: string; uploadUrl: string };
    expect(Object.keys(jpegBody).sort()).toEqual(['key', 'uploadUrl']);
    expect(jpegBody.key).toMatch(
      /^tmp\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/
    );

    // Staff PNG: the reel purpose is JPEG-only, so the pair check 400s.
    const png = await app.request(
      '/api/v1/admin/media/presign',
      {
        method: 'POST',
        body: JSON.stringify({ purpose: 'home-reel-photo', contentType: 'image/png' }),
        headers: { 'content-type': 'application/json', ...bearer(token) },
      },
      withCreds()
    );
    expect(png.status).toBe(400);
  });
});

describe('GET /api/v1/admin/gallery-photos/:id/thumb', () => {
  it('answers the uniform 401 envelope for an anonymous caller', async () => {
    const res = await app.request(
      '/api/v1/admin/gallery-photos/00000000-0000-4000-8000-000000000000/thumb',
      undefined,
      testEnv(url)
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Authentication required.' });
  });

  it('answers the per-entity 404 for an unknown photo id (authed)', async () => {
    const { token } = await signUpSession(url, 'thumb-404@sevendays.test');
    const res = await app.request(
      '/api/v1/admin/gallery-photos/00000000-0000-4000-8000-000000000000/thumb',
      { headers: bearer(token) },
      withCreds()
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Photo not found.' });
  });

  it('answers the per-entity 404 when the row exists but the object is gone', async () => {
    const { token } = await signUpSession(url, 'thumb-gone@sevendays.test');
    const row = await insertPhoto('tmp/vanished.jpg');
    const emptyBucket = {
      async get() {
        return null;
      },
    } as unknown as R2Bucket;
    const res = await app.request(
      `/api/v1/admin/gallery-photos/${row.id}/thumb`,
      { headers: bearer(token) },
      withCreds({ MEDIA_BUCKET: emptyBucket, IMAGES: stubImages().binding })
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Photo not found.' });
  });

  it('serves the transformed variant, width-capped webp from the Images binding (≤20 MB input)', async () => {
    const { token } = await signUpSession(url, 'thumb-webp@sevendays.test');
    const row = await insertPhoto('gallery/00000000-0000-4000-8000-000000000000.jpg');
    const bucket = stubMediaBucket({ size: 5 * 1024 * 1024 });
    const images = stubImages();
    const res = await app.request(
      `/api/v1/admin/gallery-photos/${row.id}/thumb`,
      { headers: bearer(token) },
      withCreds({ MEDIA_BUCKET: bucket, IMAGES: images.binding })
    );
    expect(res.status).toBe(200);
    // The raw-Response path (no c.json prepared-header merge) still gets the
    // echoed requestId from the middleware's post-next() header set.
    expect(res.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(await res.text()).toBe('WEBP-MARKER-BYTES');
    // The stub must have seen the exact chain the service builds.
    expect(images.calls.map((call) => Object.keys(call)[0])).toEqual([
      'input',
      'transform',
      'output',
    ]);
    const transformCall = images.calls[1];
    const outputCall = images.calls[2];
    if (!transformCall || !outputCall) throw new Error('expected the transform + output calls');
    expect(transformCall.transform).toEqual({ width: 400 });
    expect(outputCall.output).toEqual({ format: 'image/webp' });
  });

  it('falls back to the original bytes over 20 MB, the Images binding is never invoked', async () => {
    const { token } = await signUpSession(url, 'thumb-fallback@sevendays.test');
    const row = await insertPhoto('covers/00000000-0000-4000-8000-000000000000.jpg');
    const bucket = stubMediaBucket({ size: 20 * 1024 * 1024 + 1, body: 'HUGE-ORIGINAL' });
    const images = stubImages();
    const res = await app.request(
      `/api/v1/admin/gallery-photos/${row.id}/thumb`,
      { headers: bearer(token) },
      withCreds({ MEDIA_BUCKET: bucket, IMAGES: images.binding })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(await res.text()).toBe('HUGE-ORIGINAL');
    expect(images.calls).toEqual([]);
  });

  it('the over-20 MB fallback serves the STORED content type, a marker value proves flow-through, not a constant', async () => {
    // #136 T5 minor: the stub's hardcoded image/jpeg made the existing
    // fallback assert indistinguishable from a hardcoded constant; a stored
    // marker type must arrive in the response headers verbatim.
    const { token } = await signUpSession(url, 'thumb-stored-type@sevendays.test');
    const row = await insertPhoto('gallery/00000000-0000-4000-8000-000000000001.jpg');
    const bucket = stubMediaBucket({
      size: 20 * 1024 * 1024 + 1,
      body: 'MARKER-ORIGINAL',
      contentType: 'image/x-stored-marker',
    });
    const images = stubImages();
    const res = await app.request(
      `/api/v1/admin/gallery-photos/${row.id}/thumb`,
      { headers: bearer(token) },
      withCreds({ MEDIA_BUCKET: bucket, IMAGES: images.binding })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/x-stored-marker');
    expect(await res.text()).toBe('MARKER-ORIGINAL');
    expect(images.calls).toEqual([]);
  });

  it('the over-20 MB fallback answers application/octet-stream when the object carries NO content type', async () => {
    const { token } = await signUpSession(url, 'thumb-octet@sevendays.test');
    const row = await insertPhoto('gallery/00000000-0000-4000-8000-000000000002.jpg');
    const bucket = stubMediaBucket({
      size: 20 * 1024 * 1024 + 1,
      body: 'NO-TYPE-ORIGINAL',
      contentType: null,
    });
    const images = stubImages();
    const res = await app.request(
      `/api/v1/admin/gallery-photos/${row.id}/thumb`,
      { headers: bearer(token) },
      withCreds({ MEDIA_BUCKET: bucket, IMAGES: images.binding })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/octet-stream');
    expect(await res.text()).toBe('NO-TYPE-ORIGINAL');
    expect(images.calls).toEqual([]);
  });

  it('answers 401, never the param 400, for an anonymous caller with a NON-UUID id (gate-before-param proof)', async () => {
    // #136 T5 minor: the existing anonymous-401 test sends a valid uuid, so
    // the param validator's position was proven only structurally. A
    // non-uuid id would fail validatedParam IF it ran, a 401 here proves
    // the session gate short-circuits first (the presign mirror's ordering).
    const res = await app.request(
      '/api/v1/admin/gallery-photos/not-a-uuid/thumb',
      undefined,
      testEnv(url)
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Authentication required.' });
  });

  it('an unknown photo id → the 404 PLUS the thumbnail media_failure line', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(String(args[0]));
    });
    const { token } = await signUpSession(url, 'thumb-evt@sevendays.test');
    const res = await app.request(
      '/api/v1/admin/gallery-photos/00000000-0000-4000-8000-000000000000/thumb',
      { headers: bearer(token) },
      withCreds()
    );
    expect(res.status).toBe(404);
    const media = lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line.evt === 'media_failure');
    expect(media).toHaveLength(1);
    expect(media[0]).toMatchObject({ op: 'thumbnail', reason: 'not_found' });
    expect(media[0]?.requestId).toBe(res.headers.get('x-request-id'));
  });
});

describe('GET /api/v1/admin/service-packages/:id/thumb (#411)', () => {
  function spyImages(marker = 'PACKAGE-THUMB-WEBP') {
    const output = vi.fn(async (_options: unknown) => ({
      response: () =>
        new Response(marker, {
          status: 200,
          headers: { 'content-type': 'image/webp' },
        }),
    }));
    const transform = vi.fn((_options: unknown) => ({ output }));
    const input = vi.fn((_stream: unknown) => ({ transform }));
    return {
      binding: { input } as unknown as ImagesBinding,
      input,
      transform,
      output,
    };
  }

  function trackingBucket() {
    const get = vi.fn(async (key: string) => ({
      key,
      size: 128,
      httpMetadata: { contentType: 'image/webp' },
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3]));
          controller.close();
        },
      }),
    }));
    return { bucket: { get } as unknown as R2Bucket, get };
  }

  function derivedImage(
    handle: string,
    renditions: {
      key: string;
      format: 'webp';
      width: number;
      height: number;
    }[],
    width: number,
    height: number
  ): typeof images.$inferInsert {
    return {
      imageKey: handle,
      purpose: 'package-cover',
      status: 'derived',
      originalKey: handle,
      width,
      height,
      renditions,
    };
  }

  async function insertCoverPackage(input: {
    name: string;
    slug: string;
    handle: string | null;
    image?: typeof images.$inferInsert;
  }) {
    const [row] = await db
      .insert(servicePackages)
      .values({
        name: input.name,
        description: `${input.name} fixture.`,
        priceCents: 1000,
        slug: input.slug,
        coverImageKey: input.handle,
      })
      .returning({ id: servicePackages.id });
    if (!row) throw new Error('package insert returned no row');
    if (input.image) {
      await db.insert(images).values({ purpose: 'package-cover', ...input.image });
    }
    return row;
  }

  it('table thumb reads smallest WebP, not default or Original', async () => {
    const { token } = await signUpSession(url, 'pkg-thumb-smallest@sevendays.test');

    const handle2048 = 'covers/11111111-1111-4111-8111-111111111101.jpg';
    const k800 = 'renditions/package-cover/11111111-1111-4111-8111-111111111102.webp';
    const k1600 = 'renditions/package-cover/11111111-1111-4111-8111-111111111103.webp';
    const k2048 = 'renditions/package-cover/11111111-1111-4111-8111-111111111104.webp';
    const pkg2048 = await insertCoverPackage({
      name: 'Thumb 2048 Package',
      slug: 'thumb-2048-package',
      handle: handle2048,
      image: derivedImage(
        handle2048,
        [
          { key: k800, format: 'webp', width: 800, height: 600 },
          { key: k1600, format: 'webp', width: 1600, height: 1200 },
          { key: k2048, format: 'webp', width: 2048, height: 1536 },
        ],
        2048,
        1536
      ),
    });
    const bucket2048 = trackingBucket();
    const images2048 = spyImages('FIRST-WEBP');
    const res2048 = await app.request(
      `/api/v1/admin/service-packages/${pkg2048.id}/thumb`,
      { headers: bearer(token) },
      withCreds({ MEDIA_BUCKET: bucket2048.bucket, IMAGES: images2048.binding })
    );
    expect(res2048.status).toBe(200);
    expect(res2048.headers.get('content-type')).toBe('image/webp');
    expect(await res2048.text()).toBe('FIRST-WEBP');
    expect(bucket2048.get.mock.calls.map(([key]) => key)).toEqual([k800]);
    expect(images2048.transform).toHaveBeenCalledTimes(1);
    expect(images2048.transform).toHaveBeenCalledWith({ width: 400 });
    expect(images2048.output).toHaveBeenCalledTimes(1);
    expect(images2048.output).toHaveBeenCalledWith({ format: 'image/webp' });

    const handle300 = 'covers/11111111-1111-4111-8111-111111111111.jpg';
    const k300 = 'renditions/package-cover/11111111-1111-4111-8111-111111111112.webp';
    const pkg300 = await insertCoverPackage({
      name: 'Thumb 300 Package',
      slug: 'thumb-300-package',
      handle: handle300,
      image: derivedImage(
        handle300,
        [{ key: k300, format: 'webp', width: 300, height: 200 }],
        300,
        200
      ),
    });
    const bucket300 = trackingBucket();
    const images300 = spyImages('SECOND-WEBP');
    const res300 = await app.request(
      `/api/v1/admin/service-packages/${pkg300.id}/thumb`,
      { headers: bearer(token) },
      withCreds({ MEDIA_BUCKET: bucket300.bucket, IMAGES: images300.binding })
    );
    expect(res300.status).toBe(200);
    expect(await res300.text()).toBe('SECOND-WEBP');
    expect(bucket300.get.mock.calls.map(([key]) => key)).toEqual([k300]);
    expect(images300.transform).toHaveBeenCalledWith({ width: 300 });
    expect(images300.output).toHaveBeenCalledWith({ format: 'image/webp' });
  });

  it('gates anonymous malformed IDs at 401 before validation and answers 400 for signed-in malformed IDs', async () => {
    const anonymous = await app.request(
      '/api/v1/admin/service-packages/not-a-uuid/thumb',
      undefined,
      testEnv(url)
    );
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toEqual({ error: 'Authentication required.' });

    const { token } = await signUpSession(url, 'pkg-thumb-param@sevendays.test');
    const malformed = await app.request(
      '/api/v1/admin/service-packages/not-a-uuid/thumb',
      { headers: bearer(token) },
      withCreds()
    );
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({
      error: 'Invalid request payload.',
      details: [{ path: ['id'] }],
    });
  });

  it('answers 404 for a missing package, a missing committed set and a missing object', async () => {
    const { token } = await signUpSession(url, 'pkg-thumb-missing@sevendays.test');

    const missingPackage = await app.request(
      '/api/v1/admin/service-packages/ffffffff-ffff-4fff-8fff-ffffffffffff/thumb',
      { headers: bearer(token) },
      withCreds({
        MEDIA_BUCKET: trackingBucket().bucket,
        IMAGES: spyImages().binding,
      })
    );
    expect(missingPackage.status).toBe(404);
    expect(await missingPackage.json()).toEqual({ error: 'Package not found.' });

    const legacy = await insertCoverPackage({
      name: 'Thumb Legacy Package',
      slug: 'thumb-legacy-package',
      handle: 'covers/legacy-thumb.jpg',
    });
    const legacyBucket = trackingBucket();
    const legacyImages = spyImages();
    const missingSet = await app.request(
      `/api/v1/admin/service-packages/${legacy.id}/thumb`,
      { headers: bearer(token) },
      withCreds({ MEDIA_BUCKET: legacyBucket.bucket, IMAGES: legacyImages.binding })
    );
    expect(missingSet.status).toBe(404);
    expect(legacyBucket.get).not.toHaveBeenCalled();
    expect(legacyImages.input).not.toHaveBeenCalled();

    const handle = 'covers/thumb-vanished.jpg';
    const key = 'renditions/package-cover/thumb-vanished.webp';
    const vanishedPkg = await insertCoverPackage({
      name: 'Thumb Vanished Package',
      slug: 'thumb-vanished-package',
      handle,
      image: derivedImage(handle, [{ key, format: 'webp', width: 300, height: 200 }], 300, 200),
    });
    const missingObjectGet = vi.fn(async () => null);
    const vanishedImages = spyImages();
    const missingObject = await app.request(
      `/api/v1/admin/service-packages/${vanishedPkg.id}/thumb`,
      { headers: bearer(token) },
      withCreds({
        MEDIA_BUCKET: { get: missingObjectGet } as unknown as R2Bucket,
        IMAGES: vanishedImages.binding,
      })
    );
    expect(missingObject.status).toBe(404);
    expect(missingObjectGet).toHaveBeenCalledTimes(1);
    expect(missingObjectGet).toHaveBeenCalledWith(key);
    expect(vanishedImages.input).not.toHaveBeenCalled();
  });
});
