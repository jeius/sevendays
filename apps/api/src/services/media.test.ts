import { describe, expect, it } from 'vitest';
import {
  commitUpload,
  fetchStagingObject,
  MAX_UPLOAD_BYTES,
  MEDIA_BUCKET_NAME,
  MissingR2CredentialsError,
  presignUpload,
  putFinalObject,
  resolveMediaReference,
  resolveMediaUrl,
} from './media.js';

const CREDS = {
  R2_S3_ACCESS_KEY_ID: 'test-access-key-id',
  R2_S3_SECRET_ACCESS_KEY: 'test-secret-access-key',
  CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
};

// Binding-shaped stub over a Map, re-derived from the R2Bucket surface the
// service uses (head/get/put/delete only): head returns an R2Object-shaped
// metadata record, get returns it with a body, put records the FINAL key +
// options the service chose, delete records deletions. Assertions run
// against the recorded calls, so promote/delete semantics are pinned
// exactly (toHaveBeenCalledWith-equivalent, without a mock's looseness).
function stubBucket(initial: Record<string, { size: number; contentType?: string }> = {}) {
  const objects = new Map(
    Object.entries(initial).map(([key, meta]) => [key, { ...meta, deleted: false }])
  );
  const putCalls: { key: string; value: unknown; options: unknown }[] = [];
  const deleteCalls: string[] = [];
  const bucket = {
    async head(key: string) {
      const obj = objects.get(key);
      if (!obj || obj.deleted) return null;
      return { key, size: obj.size, httpMetadata: { contentType: obj.contentType } };
    },
    async get(key: string) {
      const obj = objects.get(key);
      if (!obj || obj.deleted) return null;
      return {
        key,
        size: obj.size,
        httpMetadata: { contentType: obj.contentType },
        body: 'staging-bytes',
      };
    },
    async put(key: string, value: unknown, options: unknown) {
      putCalls.push({ key, value, options });
      objects.set(key, { size: 1, contentType: 'image/jpeg', deleted: false });
      return { key };
    },
    async delete(keys: string | string[]) {
      for (const key of [keys].flat()) {
        deleteCalls.push(key);
        const existing = objects.get(key);
        if (existing) objects.set(key, { ...existing, deleted: true });
      }
    },
  };
  return { bucket: bucket as unknown as R2Bucket, putCalls, deleteCalls };
}

describe('presignUpload', () => {
  it('mints a tmp/<uuid>.jpg key that passes the shared staging-key schema', async () => {
    const result = await presignUpload(CREDS, {
      purpose: 'gallery-photo',
      contentType: 'image/jpeg',
    });
    expect(result.key).toMatch(
      /^tmp\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/
    );
  });

  it('signs the Content-Type into the URL, allHeaders is load-bearing (X-Amz-SignedHeaders: content-type;host)', async () => {
    // Spike-pinned (2026-09-26, aws4fetch 1.0.20): `content-type` sits in the
    // lib's UNSIGNABLE_HEADERS set, so signQuery alone emits SignedHeaders:
    // host and a swapped Content-Type PUT would SUCCEED. The service must
    // pass allHeaders: true, this assertion is the regression lock on it.
    const { uploadUrl } = await presignUpload(CREDS, {
      purpose: 'package-cover',
      contentType: 'image/jpeg',
    });
    const url = new URL(uploadUrl);
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('content-type;host');
  });

  it('targets the account S3 host, the sevendays-media bucket, and expires in 900s', async () => {
    const { uploadUrl } = await presignUpload(CREDS, {
      purpose: 'gallery-photo',
      contentType: 'image/jpeg',
    });
    const url = new URL(uploadUrl);
    expect(url.protocol).toBe('https:');
    expect(url.host).toBe(`${CREDS.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`);
    expect(url.pathname.startsWith(`/${MEDIA_BUCKET_NAME}/tmp/`)).toBe(true);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900');
  });

  it('presigns only the env-assigned bucket when MEDIA_BUCKET_NAME is provided', async () => {
    const { uploadUrl } = await presignUpload(
      { ...CREDS, MEDIA_BUCKET_NAME: 'sevendays-dev-media' },
      { purpose: 'gallery-photo', contentType: 'image/jpeg' }
    );
    const url = new URL(uploadUrl);
    expect(url.pathname.startsWith('/sevendays-dev-media/tmp/')).toBe(true);
    expect(url.pathname.startsWith(`/${MEDIA_BUCKET_NAME}/`)).toBe(false);
  });

  it('mints a fresh key per call (never hoard, never collide)', async () => {
    const first = await presignUpload(CREDS, {
      purpose: 'gallery-photo',
      contentType: 'image/jpeg',
    });
    const second = await presignUpload(CREDS, {
      purpose: 'gallery-photo',
      contentType: 'image/jpeg',
    });
    expect(first.key).not.toBe(second.key);
  });

  it('throws MissingR2CredentialsError when both S3 keys are missing (loud, typed, never a silent fallback)', async () => {
    const env = { CLOUDFLARE_ACCOUNT_ID: CREDS.CLOUDFLARE_ACCOUNT_ID };
    await expect(
      presignUpload(env, { purpose: 'gallery-photo', contentType: 'image/jpeg' })
    ).rejects.toBeInstanceOf(MissingR2CredentialsError);
  });

  it('throws when only one of the two S3 keys is present', async () => {
    const env = {
      CLOUDFLARE_ACCOUNT_ID: CREDS.CLOUDFLARE_ACCOUNT_ID,
      R2_S3_ACCESS_KEY_ID: CREDS.R2_S3_ACCESS_KEY_ID,
    };
    await expect(
      presignUpload(env, { purpose: 'gallery-photo', contentType: 'image/jpeg' })
    ).rejects.toBeInstanceOf(MissingR2CredentialsError);
  });

  it('#246: presigns a PNG for the site-logo purpose (key ends .png)', async () => {
    const result = await presignUpload(CREDS, { purpose: 'site-logo', contentType: 'image/png' });
    expect(result.key).toMatch(/^tmp\/[0-9a-f-]+\.png$/);
  });
});

describe('commitUpload', () => {
  const STAGING_KEY = 'tmp/00000000-0000-4000-8000-000000000000.jpg';
  const STAGING_KEY_PNG = 'tmp/00000000-0000-4000-8000-000000000000.png';

  it('promotes: get → put at the immutable final key (covers/) → delete staging → hands back the final key', async () => {
    const stub = stubBucket({ [STAGING_KEY]: { size: 1024, contentType: 'image/jpeg' } });
    const result = await commitUpload(stub.bucket, {
      stagingKey: STAGING_KEY,
      purpose: 'package-cover',
    });
    if (!result.ok) throw new Error(`expected ok, got ${result.reason}`);
    expect(result.finalKey).toMatch(
      /^covers\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/
    );
    expect(stub.putCalls).toHaveLength(1);
    const putCall = stub.putCalls[0];
    if (!putCall) throw new Error('expected exactly one put call');
    expect(putCall.key).toBe(result.finalKey);
    expect(putCall.value).toBe('staging-bytes');
    expect(putCall.options).toEqual({
      httpMetadata: {
        contentType: 'image/jpeg',
        cacheControl: 'public, max-age=31536000, immutable',
      },
    });
    expect(stub.deleteCalls).toEqual([STAGING_KEY]);
  });

  it('gallery purpose promotes to gallery/ (purpose decides the final prefix)', async () => {
    const stub = stubBucket({ [STAGING_KEY]: { size: 1024, contentType: 'image/jpeg' } });
    const result = await commitUpload(stub.bucket, {
      stagingKey: STAGING_KEY,
      purpose: 'gallery-photo',
    });
    if (!result.ok) throw new Error(`expected ok, got ${result.reason}`);
    expect(result.finalKey).toMatch(/^gallery\//);
  });

  it('branch-cover purpose promotes to covers/ (M7 #214: branch covers share the covers prefix)', async () => {
    const stub = stubBucket({ [STAGING_KEY]: { size: 1024, contentType: 'image/jpeg' } });
    const result = await commitUpload(stub.bucket, {
      stagingKey: STAGING_KEY,
      purpose: 'branch-cover',
    });
    if (!result.ok) throw new Error(`expected ok, got ${result.reason}`);
    expect(result.finalKey).toMatch(/^covers\//);
  });

  it('service-cover purpose promotes to covers/ (M9 #331: the branch-cover ruling carried to the fifth purpose)', async () => {
    const stub = stubBucket({ [STAGING_KEY]: { size: 1024, contentType: 'image/jpeg' } });
    const result = await commitUpload(stub.bucket, {
      stagingKey: STAGING_KEY,
      purpose: 'service-cover',
    });
    if (!result.ok) throw new Error(`expected ok, got ${result.reason}`);
    expect(result.finalKey).toMatch(/^covers\//);
  });

  it('promotes two identical reel JPEGs to distinct keys at the cap', async () => {
    const STAGING_A = 'tmp/00000000-0000-4000-8000-000000000001.jpg';
    const STAGING_B = 'tmp/00000000-0000-4000-8000-000000000002.jpg';
    const stub = stubBucket({
      [STAGING_A]: { size: 10485760, contentType: 'image/jpeg' },
      [STAGING_B]: { size: 10485760, contentType: 'image/jpeg' },
    });
    const a = await commitUpload(stub.bucket, {
      stagingKey: STAGING_A,
      purpose: 'home-reel-photo',
    });
    const b = await commitUpload(stub.bucket, {
      stagingKey: STAGING_B,
      purpose: 'home-reel-photo',
    });
    if (!a.ok) throw new Error(`expected ok, got ${a.reason}`);
    if (!b.ok) throw new Error(`expected ok, got ${b.reason}`);
    expect(a.finalKey).toMatch(/^home-reel\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$/);
    expect(b.finalKey).toMatch(/^home-reel\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$/);
    expect(a.finalKey).not.toBe(b.finalKey);
    expect(stub.putCalls).toHaveLength(2);
    expect(stub.putCalls[0]?.key).toBe(a.finalKey);
    expect(stub.putCalls[1]?.key).toBe(b.finalKey);
    for (const putCall of stub.putCalls) {
      expect(putCall.value).toBe('staging-bytes');
      expect(putCall.options).toEqual({
        httpMetadata: {
          contentType: 'image/jpeg',
          cacheControl: 'public, max-age=31536000, immutable',
        },
      });
    }
    expect(stub.deleteCalls).toEqual([STAGING_A, STAGING_B]);
  });

  it('rejects invalid staging metadata without promoting', async () => {
    // Over the 10 MiB cap (10485761 bytes).
    const overCap = stubBucket({
      [STAGING_KEY]: { size: 10485761, contentType: 'image/jpeg' },
    });
    const overCapResult = await commitUpload(overCap.bucket, {
      stagingKey: STAGING_KEY,
      purpose: 'home-reel-photo',
    });
    expect(overCapResult).toMatchObject({ ok: false, reason: 'cap_violation' });
    expect(overCap.putCalls).toHaveLength(0);
    expect(overCap.deleteCalls).toEqual([STAGING_KEY]);

    // Stored as image/png: the reel purpose is JPEG-only.
    const wrongType = stubBucket({
      [STAGING_KEY]: { size: 1024, contentType: 'image/png' },
    });
    const wrongTypeResult = await commitUpload(wrongType.bucket, {
      stagingKey: STAGING_KEY,
      purpose: 'home-reel-photo',
    });
    expect(wrongTypeResult).toMatchObject({ ok: false, reason: 'cap_violation' });
    expect(wrongType.putCalls).toHaveLength(0);
    expect(wrongType.deleteCalls).toEqual([STAGING_KEY]);

    // Missing staging object.
    const missing = stubBucket();
    const missingResult = await commitUpload(missing.bucket, {
      stagingKey: STAGING_KEY,
      purpose: 'home-reel-photo',
    });
    expect(missingResult).toMatchObject({ ok: false, reason: 'not_found' });
    expect(missing.putCalls).toHaveLength(0);
    expect(missing.deleteCalls).toEqual([]);

    // A final key is foreign and must never be deleted.
    const FOREIGN = 'home-reel/00000000-0000-4000-8000-000000000000.jpg';
    const foreign = stubBucket({ [FOREIGN]: { size: 1024, contentType: 'image/jpeg' } });
    const foreignResult = await commitUpload(foreign.bucket, {
      stagingKey: FOREIGN,
      purpose: 'home-reel-photo',
    });
    expect(foreignResult).toMatchObject({ ok: false, reason: 'foreign_key' });
    expect(foreign.putCalls).toHaveLength(0);
    expect(foreign.deleteCalls).toEqual([]);
  });

  it('site-logo purpose promotes to brand/ (M7 #215: the logo gets its own immutable directory)', async () => {
    const stub = stubBucket({ [STAGING_KEY]: { size: 1024, contentType: 'image/jpeg' } });
    const result = await commitUpload(stub.bucket, {
      stagingKey: STAGING_KEY,
      purpose: 'site-logo',
    });
    if (!result.ok) throw new Error(`expected ok, got ${result.reason}`);
    expect(result.finalKey).toMatch(/^brand\//);
  });

  it('answers the typed 400 WITHOUT deleting on a foreign key (a client-supplied covers/… key must never delete a promoted object)', async () => {
    const FOREIGN = 'covers/00000000-0000-4000-8000-000000000000.jpg';
    const stub = stubBucket({ [FOREIGN]: { size: 1024, contentType: 'image/jpeg' } });
    const result = await commitUpload(stub.bucket, {
      stagingKey: FOREIGN,
      purpose: 'gallery-photo',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('foreign_key');
    expect(result.message).toBe('Invalid staging key.');
    expect(result.details).toEqual([
      {
        path: ['key'],
        message: 'must be a tmp/<uuid>.jpg or tmp/<uuid>.png staging key minted by presign',
      },
    ]);
    expect(stub.deleteCalls).toEqual([]);
  });

  it('answers not_found (no delete, nothing to clean) when the staging key is missing', async () => {
    const stub = stubBucket();
    const result = await commitUpload(stub.bucket, {
      stagingKey: STAGING_KEY,
      purpose: 'gallery-photo',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('not_found');
    expect(stub.deleteCalls).toEqual([]);
  });

  it('deletes an over-cap object and answers cap_violation with the key field detail (the 10 MiB cap, #246)', async () => {
    const stub = stubBucket({
      [STAGING_KEY]: { size: MAX_UPLOAD_BYTES + 1, contentType: 'image/jpeg' },
    });
    const result = await commitUpload(stub.bucket, {
      stagingKey: STAGING_KEY,
      purpose: 'gallery-photo',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('cap_violation');
    expect(result.details).toEqual([{ path: ['key'], message: expect.stringContaining('10 MiB') }]);
    expect(stub.deleteCalls).toEqual([STAGING_KEY]);
    expect(stub.putCalls).toEqual([]);
  });

  it('deletes a wrong-content-type object and answers cap_violation with the contentType field detail (a JPG-only purpose, #246)', async () => {
    const stub = stubBucket({ [STAGING_KEY]: { size: 1024, contentType: 'image/png' } });
    const result = await commitUpload(stub.bucket, {
      stagingKey: STAGING_KEY,
      purpose: 'gallery-photo',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('cap_violation');
    expect(result.details).toEqual([
      { path: ['contentType'], message: expect.stringContaining('image/png') },
    ]);
    expect(stub.deleteCalls).toEqual([STAGING_KEY]);
    expect(stub.putCalls).toEqual([]);
  });

  it('#246: a PNG commits under the site-logo purpose and lands a .png final key', async () => {
    const stub = stubBucket({ [STAGING_KEY_PNG]: { size: 1024, contentType: 'image/png' } });
    const result = await commitUpload(stub.bucket, {
      stagingKey: STAGING_KEY_PNG,
      purpose: 'site-logo',
    });
    if (!result.ok) throw new Error(`expected ok, got ${result.reason}`);
    expect(result.finalKey).toMatch(
      /^brand\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/
    );
    expect(stub.putCalls).toHaveLength(1);
    const putCall = stub.putCalls[0];
    if (!putCall) throw new Error('expected exactly one put call');
    expect(putCall.options).toEqual({
      httpMetadata: {
        contentType: 'image/png',
        cacheControl: 'public, max-age=31536000, immutable',
      },
    });
    expect(stub.deleteCalls).toEqual([STAGING_KEY_PNG]);
  });

  it('#246: a JPEG still commits under the site-logo purpose (jpg final key)', async () => {
    const stub = stubBucket({ [STAGING_KEY]: { size: 1024, contentType: 'image/jpeg' } });
    const result = await commitUpload(stub.bucket, {
      stagingKey: STAGING_KEY,
      purpose: 'site-logo',
    });
    if (!result.ok) throw new Error(`expected ok, got ${result.reason}`);
    expect(result.finalKey).toMatch(/^brand\/.*\.jpg$/);
  });

  it('#246: a PNG under a JPG-only purpose is a cap_violation and is deleted (gallery stays #170)', async () => {
    const stub = stubBucket({ [STAGING_KEY_PNG]: { size: 1024, contentType: 'image/png' } });
    const result = await commitUpload(stub.bucket, {
      stagingKey: STAGING_KEY_PNG,
      purpose: 'gallery-photo',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('cap_violation');
    expect(result.details).toEqual([
      { path: ['contentType'], message: 'stored content type image/png is not allowed' },
    ]);
    expect(stub.deleteCalls).toEqual([STAGING_KEY_PNG]);
    expect(stub.putCalls).toEqual([]);
  });

  it('#246: a tmp/<uuid>.png staging key passes the schema (not_found, not foreign_key)', async () => {
    // An absent object under a VALID png staging key answers not_found,
    // proving the key passed mediaStagingKeySchema, not the foreign-key gate.
    const stub = stubBucket({});
    const result = await commitUpload(stub.bucket, {
      stagingKey: STAGING_KEY_PNG,
      purpose: 'site-logo',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('not_found');
    expect(stub.deleteCalls).toEqual([]);
  });

  it('an object stored with NO contentType fails the caps check as (none) and is deleted', async () => {
    // The ?? "" fallback branch (#136 T4 minor): R2 hands head() an
    // httpMetadata object whose contentType is undefined when the PUT
    // carried none, the violation message must name (none), not crash.
    const stub = stubBucket({ [STAGING_KEY]: { size: 1024 } });
    const result = await commitUpload(stub.bucket, {
      stagingKey: STAGING_KEY,
      purpose: 'gallery-photo',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('cap_violation');
    expect(result.details).toEqual([
      { path: ['contentType'], message: 'stored content type (none) is not allowed' },
    ]);
    expect(stub.deleteCalls).toEqual([STAGING_KEY]);
    expect(stub.putCalls).toEqual([]);
  });

  it('answers not_found when the object vanishes between head and get (no put, no delete)', async () => {
    // Pins the head→get race: head passes, get returns null (a concurrent
    // commit won, or a manual delete). A plain object keeps the ordering
    // honest without a mock's call-count contract.
    const flaky = {
      async head(key: string) {
        return { key, size: 1024, httpMetadata: { contentType: 'image/jpeg' } };
      },
      async get() {
        return null;
      },
      async put(): Promise<{ key: string }> {
        throw new Error('put must not run');
      },
      async delete(): Promise<void> {},
    };
    const result = await commitUpload(flaky as unknown as R2Bucket, {
      stagingKey: STAGING_KEY,
      purpose: 'gallery-photo',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('not_found');
  });
});

describe('fetchStagingObject / putFinalObject (#382 wave 2)', () => {
  const KEY = 'tmp/00000000-0000-4000-8000-000000000000.jpg';

  it('fetches and validates the exact bytes to promote without deleting staging', async () => {
    const stub = stubBucket({ [KEY]: { size: 1024, contentType: 'image/jpeg' } });
    const fetched = await fetchStagingObject(stub.bucket, {
      stagingKey: KEY,
      purpose: 'home-reel-photo',
    });
    if (!fetched.ok) throw new Error(`expected ok, got ${fetched.reason}`);
    expect(fetched.contentType).toBe('image/jpeg');
    expect(new TextDecoder().decode(fetched.body)).toBe('staging-bytes');
    expect(stub.deleteCalls).toEqual([]);
    expect(stub.putCalls).toEqual([]);
  });

  it('refuses missing and over-cap objects without deleting them', async () => {
    const missing = stubBucket();
    expect(
      await fetchStagingObject(missing.bucket, { stagingKey: KEY, purpose: 'home-reel-photo' })
    ).toMatchObject({ ok: false, reason: 'not_found' });
    expect(missing.deleteCalls).toEqual([]);

    const over = stubBucket({ [KEY]: { size: 10485761, contentType: 'image/jpeg' } });
    expect(
      await fetchStagingObject(over.bucket, { stagingKey: KEY, purpose: 'home-reel-photo' })
    ).toMatchObject({ ok: false, reason: 'cap_violation' });
    expect(over.deleteCalls).toEqual([]);
    expect(over.putCalls).toEqual([]);
  });

  it('puts fetched bytes at an immutable final key and leaves staging untouched', async () => {
    const stub = stubBucket({ [KEY]: { size: 1024, contentType: 'image/jpeg' } });
    const fetched = await fetchStagingObject(stub.bucket, {
      stagingKey: KEY,
      purpose: 'home-reel-photo',
    });
    if (!fetched.ok) throw new Error(`expected ok, got ${fetched.reason}`);
    const finalKey = await putFinalObject(stub.bucket, {
      purpose: 'home-reel-photo',
      contentType: fetched.contentType,
      body: fetched.body,
    });
    expect(finalKey).toMatch(/^home-reel\/[0-9a-f-]+\.jpg$/);
    expect(stub.putCalls).toHaveLength(1);
    expect(stub.putCalls[0]?.key).toBe(finalKey);
    expect(stub.deleteCalls).toEqual([]);
    expect(await stub.bucket.head(KEY)).not.toBeNull();
  });
});

describe('resolveMediaUrl', () => {
  const env = { MEDIA_PUBLIC_BASE_URL: 'https://pub-test.r2.dev' };

  it('resolves a key to the absolute public URL', () => {
    expect(resolveMediaUrl(env, 'covers/00000000-0000-4000-8000-000000000000.jpg')).toBe(
      'https://pub-test.r2.dev/covers/00000000-0000-4000-8000-000000000000.jpg'
    );
  });

  it('passes a null key through as null (no cover is a null URL, never a string)', () => {
    expect(resolveMediaUrl(env, null)).toBeNull();
  });

  it('is a plain join, no trailing-slash normalization beyond what the var carries', () => {
    expect(
      resolveMediaUrl({ MEDIA_PUBLIC_BASE_URL: 'https://pub-test.r2.dev/' }, 'gallery/a.jpg')
    ).toBe('https://pub-test.r2.dev//gallery/a.jpg');
  });
});

describe('resolveMediaReference private selectors (#445 Task 2)', () => {
  const SITE = 'https://sevendays-dev-landing.sevendays-nonprod.workers.dev';
  const ADMIN = 'https://sevendays-dev-admin.sevendays-nonprod.workers.dev';
  const privateEnv = {
    ENVIRONMENT: 'development',
    MEDIA_SITE_ORIGIN: SITE,
    MEDIA_ADMIN_ORIGIN: ADMIN,
  };
  const ID = '00000000-0000-4000-8000-000000000000';

  it('serializes absolute URLs at the route surface origin, never the object key', () => {
    expect(
      resolveMediaReference(
        privateEnv,
        'site',
        { kind: 'site-logo' },
        'brand/00000000-0000-4000-8000-000000000001.jpg'
      )
    ).toBe(`${SITE}/media/site-logo`);
    expect(
      resolveMediaReference(
        privateEnv,
        'admin',
        { kind: 'site-logo' },
        'brand/00000000-0000-4000-8000-000000000001.jpg'
      )
    ).toBe(`${ADMIN}/media/site-logo`);
    expect(
      resolveMediaReference(
        privateEnv,
        'site',
        { kind: 'package-cover', id: ID, width: 1600 },
        'renditions/package-cover/abc.webp'
      )
    ).toBe(`${SITE}/media/package-cover/${ID}?width=1600`);
    expect(
      resolveMediaReference(privateEnv, 'site', { kind: 'gallery-photo', id: ID }, null)
    ).toBeNull();
  });

  it('keeps the legacy public base URL outside the private targets', () => {
    expect(
      resolveMediaReference(
        { MEDIA_PUBLIC_BASE_URL: 'https://pub-test.r2.dev' },
        'site',
        { kind: 'gallery-photo', id: ID },
        'gallery/a.jpg'
      )
    ).toBe('https://pub-test.r2.dev/gallery/a.jpg');
  });
});
