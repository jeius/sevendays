import { auditLog, galleryPhotos, homeReelFrames, homeReelSettings } from '@sevendays/db';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/index.js';
import { writeAuditRow } from '../src/services/audit.js';
import {
  type PublicReadStore,
  resetReadCacheStore,
  setReadCacheStore,
} from '../src/services/read-cache.js';
import { signUpSession } from './helpers/auth.js';
import { createTestDb } from './helpers/db.js';
import { testEnv } from './helpers/env.js';
import { type GalleryFixtureIds, loadGalleryFixtures } from './helpers/fixtures.js';
import { stubCommitBucket } from './helpers/r2-stub.js';
import { truncateAll } from './helpers/truncate.js';

vi.mock('../src/services/audit.js', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../src/services/audit.js')>();
  return { ...orig, writeAuditRow: vi.fn(orig.writeAuditRow) };
});
const mockedWriteAuditRow = vi.mocked(writeAuditRow);

const url = process.env.TEST_DATABASE_URL as string;
const db = createTestDb(url);
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const UNKNOWN_UUID = '99999999-9999-4999-8999-999999999999';
const EMPTY = { rotationEnabled: false, frames: [] };

type Setup = GalleryFixtureIds & {
  uncategorized: string;
  inactiveCategorized: string;
  photoC: string;
  photoD: string;
  photoE: string;
};

async function setupFixtures(): Promise<Setup> {
  const gallery = await loadGalleryFixtures(db);
  await db
    .update(galleryPhotos)
    .set({ title: 'Lead candidate A' })
    .where(eq(galleryPhotos.id, gallery.photoA));
  await db
    .update(galleryPhotos)
    .set({ title: 'Lead candidate B' })
    .where(eq(galleryPhotos.id, gallery.photoB));
  const extra = async (n: number, title: string, categoryId: string, position: number) => {
    const [row] = await db
      .insert(galleryPhotos)
      .values({
        r2Key: `gallery/aaaaaaaa-0000-4000-8000-00000000000${n}.jpg`,
        title,
        categoryId,
        position,
        isActive: true,
      })
      .returning({ id: galleryPhotos.id });
    if (!row) throw new Error('home-reel extra fixture missing');
    return row.id;
  };
  const [uncategorized] = await db
    .insert(galleryPhotos)
    .values({
      r2Key: 'gallery/aaaaaaaa-0000-4000-8000-000000000004.jpg',
      title: 'Uncategorized candidate',
      categoryId: null,
      position: 4,
      isActive: true,
    })
    .returning({ id: galleryPhotos.id });
  const [inactiveCategorized] = await db
    .insert(galleryPhotos)
    .values({
      r2Key: 'gallery/aaaaaaaa-0000-4000-8000-000000000005.jpg',
      title: 'Inactive candidate',
      categoryId: gallery.categoryA,
      position: 5,
      isActive: false,
    })
    .returning({ id: galleryPhotos.id });
  if (!uncategorized || !inactiveCategorized) throw new Error('home-reel fixtures missing');
  return {
    ...gallery,
    uncategorized: uncategorized.id,
    inactiveCategorized: inactiveCategorized.id,
    photoC: await extra(6, 'Lead candidate C', gallery.categoryA, 6),
    photoD: await extra(7, 'Lead candidate D', gallery.categoryB, 7),
    photoE: await extra(8, 'Lead candidate E', gallery.categoryA, 8),
  };
}

function fakeStore() {
  const entries = new Map<string, { status: number; headers: string[][]; body: string }>();
  const store: PublicReadStore & { keys: () => string[] } = {
    async match(path) {
      const e = entries.get(path);
      return e ? new Response(e.body, { status: e.status, headers: e.headers }) : undefined;
    },
    async put(path, response) {
      entries.set(path, {
        status: response.status,
        headers: [...response.headers],
        body: await response.clone().text(),
      });
    },
    async evict(...paths) {
      for (const p of paths) entries.delete(p);
    },
    keys: () => [...entries.keys()],
  };
  return store;
}

let fx: Setup;
beforeEach(async () => {
  await truncateAll(db);
  fx = await setupFixtures();
});
afterEach(async () => {
  resetReadCacheStore();
  const orig = await vi.importActual<typeof import('../src/services/audit.js')>(
    '../src/services/audit.js'
  );
  mockedWriteAuditRow.mockReset();
  mockedWriteAuditRow.mockImplementation(orig.writeAuditRow);
});

const publicGet = () => app.request('/api/v1/home-reel', undefined, testEnv(url));
const adminGet = (token: string) =>
  app.request('/api/v1/admin/home-reel', { headers: bearer(token) }, testEnv(url));
const save = (
  token: string,
  input: { rotationEnabled: boolean; galleryPhotoIds: string[] },
  env: Record<string, unknown> = {}
) =>
  app.request(
    '/api/v1/admin/home-reel',
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...bearer(token) },
      body: JSON.stringify(input),
    },
    { ...testEnv(url), ...env }
  );
const auditRows = () => db.select().from(auditLog).where(eq(auditLog.entity, 'home-reel'));

const putPhoto = async (token: string, id: string, patch: Record<string, unknown>) => {
  const [row] = await db.select().from(galleryPhotos).where(eq(galleryPhotos.id, id));
  if (!row) throw new Error('photo missing');
  return app.request(
    `/api/v1/admin/gallery-photos/${id}`,
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...bearer(token) },
      body: JSON.stringify({
        title: row.title,
        caption: row.caption,
        categoryId: row.categoryId,
        isActive: row.isActive,
        ...patch,
      }),
    },
    testEnv(url)
  );
};

const deletePhoto = (token: string, id: string, bucket: ReturnType<typeof stubCommitBucket>) =>
  app.request(
    `/api/v1/admin/gallery-photos/${id}`,
    { method: 'DELETE', headers: bearer(token) },
    { ...testEnv(url), MEDIA_BUCKET: bucket.bucket }
  );
const bucketFor = (...keys: string[]) =>
  stubCommitBucket(
    Object.fromEntries(keys.map((k) => [k, { size: 10, contentType: 'image/jpeg' }]))
  );

type AdminReelBody = {
  rotationEnabled: boolean;
  frames: {
    id: string;
    photoUrl: string;
    title: string | null;
    galleryPhotoId: string;
    isPublic: boolean;
  }[];
};

describe('home reel reads and audited save/clear', () => {
  it('empty public and staff reads are the Off-and-empty wire, no seeding', async () => {
    const { token } = await signUpSession(url, 'reel-empty@sevendays.test');
    const emptyPublic = await (await publicGet()).json();
    expect(emptyPublic).toEqual(EMPTY);
    const emptyAdmin = await (await adminGet(token)).json();
    expect(emptyAdmin).toEqual(emptyPublic);
  });

  it('reads legacy picks with rotation Off until the first toggle Save', async () => {
    const { token } = await signUpSession(url, 'reel-legacy@sevendays.test');
    await db.insert(homeReelFrames).values({ position: 1, galleryPhotoId: fx.photoA });
    const settingsBefore = await db.select().from(homeReelSettings);
    expect(settingsBefore).toHaveLength(0);

    const pub = (await (await publicGet()).json()) as {
      rotationEnabled: boolean;
      frames: { title: string | null }[];
    };
    expect(pub.rotationEnabled).toBe(false);
    expect(pub.frames.map((f) => f.title)).toEqual(['Lead candidate A']);
    const staff = (await (await adminGet(token)).json()) as AdminReelBody;
    expect(staff.rotationEnabled).toBe(false);
    expect(staff.frames.map((f) => f.galleryPhotoId)).toEqual([fx.photoA]);
  });

  it('set publishes one eligible frame publicly (resolved URL, no keys), staff adds source+isPublic, clear restores empty and touches neither Gallery nor bucket; one audit row per save', async () => {
    const email = 'reel-set@sevendays.test';
    const { token } = await signUpSession(url, email);
    const stub = stubCommitBucket();
    const galleryRowBeforeSave = await db
      .select()
      .from(galleryPhotos)
      .where(eq(galleryPhotos.id, fx.photoA));

    const saveRes = await save(
      token,
      { rotationEnabled: false, galleryPhotoIds: [fx.photoA] },
      { MEDIA_BUCKET: stub.bucket }
    );
    expect(saveRes.status).toBe(200);
    const requestId = saveRes.headers.get('x-request-id');
    const savedAdmin = (await saveRes.json()) as { frames: Record<string, unknown>[] };
    const savedFrameId = savedAdmin.frames[0]?.id as string;
    expect(savedAdmin.frames[0]).toMatchObject({ galleryPhotoId: fx.photoA, isPublic: true });

    const savedPublicRes = await publicGet();
    const savedPublic = (await savedPublicRes.json()) as { frames: Record<string, unknown>[] };
    expect(savedPublic.frames).toEqual([
      {
        id: savedFrameId,
        photoUrl: 'https://pub-test.r2.dev/gallery/aaaaaaaa-0000-4000-8000-000000000001.jpg',
        title: 'Lead candidate A',
      },
    ]);
    expect(JSON.stringify(savedPublic)).not.toContain('r2Key');
    expect(JSON.stringify(savedPublic)).not.toContain('galleryPhotoId');
    expect(Object.keys(savedPublic.frames[0] ?? {}).sort()).toEqual(['id', 'photoUrl', 'title']);
    expect(stub.deleteCalls).toEqual([]);
    expect(stub.putCalls).toEqual([]);

    const clearedRes = await save(
      token,
      { rotationEnabled: false, galleryPhotoIds: [] },
      { MEDIA_BUCKET: stub.bucket }
    );
    expect(clearedRes.status).toBe(200);
    expect(await clearedRes.json()).toEqual(EMPTY);
    const clearedPublic = await (await publicGet()).json();
    expect(clearedPublic).toEqual(EMPTY);
    const galleryRowAfterClear = await db
      .select()
      .from(galleryPhotos)
      .where(eq(galleryPhotos.id, fx.photoA));
    expect(galleryRowAfterClear).toEqual(galleryRowBeforeSave);
    expect(stub.deleteCalls).toEqual([]);

    const rows = await auditRows();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      entity: 'home-reel',
      entityId: null,
      action: 'update',
      actorEmail: email,
      requestId,
      summary: null,
    });
    expect(rows[1]).toMatchObject({
      entity: 'home-reel',
      entityId: null,
      action: 'update',
      summary: null,
    });
  });

  it('replacing the pick publishes the new photo and leaves no old photo in the public reply', async () => {
    const { token } = await signUpSession(url, 'reel-replace@sevendays.test');
    expect(
      (await save(token, { rotationEnabled: false, galleryPhotoIds: [fx.photoA] })).status
    ).toBe(200);
    const first = (await (await publicGet()).json()) as {
      frames: { id: string; photoUrl: string; title: string | null }[];
    };
    const res = await save(token, { rotationEnabled: false, galleryPhotoIds: [fx.photoB] });
    expect(res.status).toBe(200);
    const after = (await (await publicGet()).json()) as {
      frames: { id: string; photoUrl: string; title: string | null }[];
    };
    expect(after.frames).toHaveLength(1);
    expect(after.frames[0]?.photoUrl).toBe(
      'https://pub-test.r2.dev/gallery/aaaaaaaa-0000-4000-8000-000000000002.jpg'
    );
    expect(after.frames[0]?.title).toBe('Lead candidate B');
    expect(JSON.stringify(after)).not.toContain(first.frames[0]?.photoUrl);
    expect(JSON.stringify(after)).not.toContain('Lead candidate A');
  });

  it('saves the ordered list and toggle together, including On with no picks', async () => {
    const { token } = await signUpSession(url, 'reel-ordered@sevendays.test');
    const five = [fx.photoA, fx.photoB, fx.photoC, fx.photoD, fx.photoE];
    const reversed = [...five].reverse();
    const auditsBefore = (await auditRows()).length;

    expect((await save(token, { rotationEnabled: true, galleryPhotoIds: reversed })).status).toBe(
      200
    );
    expect((await auditRows()).length).toBe(auditsBefore + 1);
    let staff = (await (await adminGet(token)).json()) as AdminReelBody;
    expect(staff.rotationEnabled).toBe(true);
    expect(staff.frames.map((f) => f.galleryPhotoId)).toEqual(reversed);
    let pub = (await (await publicGet()).json()) as {
      rotationEnabled: boolean;
      frames: { title: string | null }[];
    };
    expect(pub.rotationEnabled).toBe(true);
    expect(pub.frames.map((f) => f.title)).toEqual([
      'Lead candidate E',
      'Lead candidate D',
      'Lead candidate C',
      'Lead candidate B',
      'Lead candidate A',
    ]);

    // Reorder two adjacent rows with rotation Off; all five picks survive.
    const reordered = [reversed[1], reversed[0], ...reversed.slice(2)] as string[];
    expect((await save(token, { rotationEnabled: false, galleryPhotoIds: reordered })).status).toBe(
      200
    );
    expect((await auditRows()).length).toBe(auditsBefore + 2);
    staff = (await (await adminGet(token)).json()) as AdminReelBody;
    expect(staff.rotationEnabled).toBe(false);
    expect(staff.frames.map((f) => f.galleryPhotoId)).toEqual(reordered);
    pub = (await (await publicGet()).json()) as {
      rotationEnabled: boolean;
      frames: { title: string | null }[];
    };
    expect(pub.rotationEnabled).toBe(false);
    expect(pub.frames.map((f) => f.title)).toEqual([
      'Lead candidate D',
      'Lead candidate E',
      'Lead candidate C',
      'Lead candidate B',
      'Lead candidate A',
    ]);

    // On with no picks.
    expect((await save(token, { rotationEnabled: true, galleryPhotoIds: [] })).status).toBe(200);
    expect((await auditRows()).length).toBe(auditsBefore + 3);
    expect(await (await publicGet()).json()).toEqual({ rotationEnabled: true, frames: [] });
    expect(await (await adminGet(token)).json()).toEqual({ rotationEnabled: true, frames: [] });
  });

  it('retains hidden picks but rejects a newly ineligible or missing photo', async () => {
    const { token } = await signUpSession(url, 'reel-retained@sevendays.test');
    expect(
      (await save(token, { rotationEnabled: false, galleryPhotoIds: [fx.photoA, fx.photoB] }))
        .status
    ).toBe(200);

    // Deactivate a saved pick, then Save the same membership with a flipped
    // flag: the retained pick is allowed even though it is now hidden.
    expect((await putPhoto(token, fx.photoA, { isActive: false })).status).toBe(200);
    expect(
      (await save(token, { rotationEnabled: true, galleryPhotoIds: [fx.photoA, fx.photoB] })).status
    ).toBe(200);
    const staff = (await (await adminGet(token)).json()) as AdminReelBody;
    expect(staff.rotationEnabled).toBe(true);
    expect(staff.frames.map((f) => [f.galleryPhotoId, f.isPublic])).toEqual([
      [fx.photoA, false],
      [fx.photoB, true],
    ]);
    let pub = (await (await publicGet()).json()) as {
      rotationEnabled: boolean;
      frames: { title: string | null }[];
    };
    expect(pub.rotationEnabled).toBe(true);
    expect(pub.frames.map((f) => f.title)).toEqual(['Lead candidate B']);

    // Uncategorize it too; still retained on the same-membership Save, and
    // the public read advertises the saved flag even with the pick hidden.
    expect((await putPhoto(token, fx.photoA, { categoryId: null })).status).toBe(200);
    expect(
      (await save(token, { rotationEnabled: false, galleryPhotoIds: [fx.photoA, fx.photoB] }))
        .status
    ).toBe(200);
    pub = (await (await publicGet()).json()) as typeof pub;
    expect(pub.rotationEnabled).toBe(false);
    expect(pub.frames.map((f) => f.title)).toEqual(['Lead candidate B']);

    // Saving a NEW inactive, uncategorized or deleted/missing pick 400s at
    // its input index; public order/flag and audit count are unchanged.
    const beforePub = await (await publicGet()).json();
    const auditsBefore = (await auditRows()).length;
    const badAttempts: { rotationEnabled: boolean; galleryPhotoIds: string[] }[] = [
      { rotationEnabled: true, galleryPhotoIds: [fx.inactiveCategorized, fx.photoB] },
      { rotationEnabled: true, galleryPhotoIds: [fx.uncategorized, fx.photoB] },
      { rotationEnabled: true, galleryPhotoIds: [fx.photoB, UNKNOWN_UUID] },
    ];
    const expectedPaths = [
      ['galleryPhotoIds', '0'],
      ['galleryPhotoIds', '0'],
      ['galleryPhotoIds', '1'],
    ];
    for (const [i, attempt] of badAttempts.entries()) {
      const res = await save(token, attempt);
      expect(res.status).toBe(400);
      const body = (await res.json()) as { details: { path: string[]; message: string }[] };
      expect(body.details).toEqual([
        { path: expectedPaths[i], message: 'Choose a public Gallery photo.' },
      ]);
    }
    expect(await (await publicGet()).json()).toEqual(beforePub);
    expect((await auditRows()).length).toBe(auditsBefore);

    // Hide BOTH picks and Save On: no eligible frames, but the saved
    // rotation flag still rides the public read.
    expect((await putPhoto(token, fx.photoB, { isActive: false })).status).toBe(200);
    expect(
      (await save(token, { rotationEnabled: true, galleryPhotoIds: [fx.photoA, fx.photoB] })).status
    ).toBe(200);
    expect(await (await publicGet()).json()).toEqual({ rotationEnabled: true, frames: [] });

    // Reactivate (and recategorize) both saved photos through Gallery:
    // they return at the same relative order with no reel Save.
    expect(
      (await putPhoto(token, fx.photoA, { isActive: true, categoryId: fx.categoryA })).status
    ).toBe(200);
    expect((await putPhoto(token, fx.photoB, { isActive: true })).status).toBe(200);
    pub = (await (await publicGet()).json()) as typeof pub;
    expect(pub.frames.map((f) => f.title)).toEqual(['Lead candidate A', 'Lead candidate B']);
  });

  it('deletes a Gallery pick without changing the toggle or survivor order', async () => {
    const store = fakeStore();
    setReadCacheStore(store);
    const { token } = await signUpSession(url, 'reel-delete-order@sevendays.test');
    expect(
      (
        await save(token, {
          rotationEnabled: true,
          galleryPhotoIds: [fx.photoA, fx.photoB, fx.photoC],
        })
      ).status
    ).toBe(200);
    expect((await publicGet()).status).toBe(200);
    expect(store.keys()).toEqual(['/api/v1/home-reel']);

    const stub = bucketFor(
      'gallery/aaaaaaaa-0000-4000-8000-000000000001.jpg',
      'gallery/aaaaaaaa-0000-4000-8000-000000000002.jpg',
      'gallery/aaaaaaaa-0000-4000-8000-000000000006.jpg'
    );
    expect((await deletePhoto(token, fx.photoB, stub)).status).toBe(204);
    // Gallery deletion requests the reel eviction (read-cache pin mirrors).
    expect(store.keys()).toEqual([]);
    const pub = (await (await publicGet()).json()) as {
      rotationEnabled: boolean;
      frames: { title: string | null }[];
    };
    expect(pub.rotationEnabled).toBe(true);
    expect(pub.frames.map((f) => f.title)).toEqual(['Lead candidate A', 'Lead candidate C']);
    const staff = (await (await adminGet(token)).json()) as AdminReelBody;
    expect(staff.frames.map((f) => f.galleryPhotoId)).toEqual([fx.photoA, fx.photoC]);

    // Removing a pick via a reel Save leaves the Gallery original alone.
    const galleryCBefore = await db
      .select()
      .from(galleryPhotos)
      .where(eq(galleryPhotos.id, fx.photoC));
    expect(
      (await save(token, { rotationEnabled: true, galleryPhotoIds: [fx.photoA] })).status
    ).toBe(200);
    expect(await db.select().from(galleryPhotos).where(eq(galleryPhotos.id, fx.photoC))).toEqual(
      galleryCBefore
    );
    expect(stub.deleteCalls).toEqual(['gallery/aaaaaaaa-0000-4000-8000-000000000002.jpg']);

    // Delete the last remaining pick: On with no frames.
    expect(
      (await save(token, { rotationEnabled: true, galleryPhotoIds: [fx.photoC] })).status
    ).toBe(200);
    expect((await deletePhoto(token, fx.photoC, stub)).status).toBe(204);
    expect(await (await publicGet()).json()).toEqual({ rotationEnabled: true, frames: [] });
    expect(await (await adminGet(token)).json()).toEqual({ rotationEnabled: true, frames: [] });
  });

  it('rolls back both toggle and order if audit fails', async () => {
    const store = fakeStore();
    setReadCacheStore(store);
    const { token } = await signUpSession(url, 'reel-rollback@sevendays.test');
    expect(
      (await save(token, { rotationEnabled: false, galleryPhotoIds: [fx.photoA, fx.photoB] }))
        .status
    ).toBe(200);
    const publicBefore = await (await publicGet()).json();
    const adminBefore = await (await adminGet(token)).json();
    expect(store.keys()).toEqual(['/api/v1/home-reel']);
    const auditsBefore = (await auditRows()).length;

    mockedWriteAuditRow.mockRejectedValueOnce(new Error('forced audit failure'));
    const res = await save(token, {
      rotationEnabled: true,
      galleryPhotoIds: [fx.photoB, fx.photoA],
    });
    expect(res.status).toBe(500);
    expect((await auditRows()).length).toBe(auditsBefore);
    // No requested reel eviction: the cache still holds the prior snapshot.
    expect(store.keys()).toEqual(['/api/v1/home-reel']);
    resetReadCacheStore();
    expect(await (await publicGet()).json()).toEqual(publicBefore);
    expect(await (await adminGet(token)).json()).toEqual(adminBefore);
  });

  it('serializes concurrent first Saves as whole payloads', async () => {
    const { token: tokenA } = await signUpSession(url, 'reel-race-a@sevendays.test');
    const { token: tokenB } = await signUpSession(url, 'reel-race-b@sevendays.test');
    const payloadA = { rotationEnabled: true, galleryPhotoIds: [fx.photoA, fx.photoB] };
    const payloadB = { rotationEnabled: false, galleryPhotoIds: [fx.photoB, fx.photoA] };
    const [resA, resB] = await Promise.all([save(tokenA, payloadA), save(tokenB, payloadB)]);
    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);

    const settings = await db.select().from(homeReelSettings);
    expect(settings).toHaveLength(1);
    expect((await auditRows()).length).toBe(2);

    const staff = (await (await adminGet(tokenA)).json()) as AdminReelBody;
    const finalPayload = {
      rotationEnabled: staff.rotationEnabled,
      galleryPhotoIds: staff.frames.map((f) => f.galleryPhotoId),
    };
    expect([payloadA, payloadB]).toContainEqual(finalPayload);

    const pub = (await (await publicGet()).json()) as {
      rotationEnabled: boolean;
      frames: { title: string | null }[];
    };
    expect(pub.rotationEnabled).toBe(finalPayload.rotationEnabled);
    expect(pub.frames.map((f) => f.title)).toEqual(
      finalPayload.galleryPhotoIds.map((id) =>
        id === fx.photoA ? 'Lead candidate A' : 'Lead candidate B'
      )
    );
  });
});

describe('eligibility is live visibility, never curation loss', () => {
  it('deactivate hides publicly but staff keeps the pick (isPublic false); reactivate restores without a reel Save', async () => {
    const { token } = await signUpSession(url, 'reel-visibility@sevendays.test');
    expect(
      (await save(token, { rotationEnabled: false, galleryPhotoIds: [fx.photoA] })).status
    ).toBe(200);
    const savedId = ((await (await adminGet(token)).json()) as { frames: { id: string }[] })
      .frames[0]?.id;

    expect((await putPhoto(token, fx.photoA, { isActive: false })).status).toBe(200);
    expect(await (await publicGet()).json()).toEqual(EMPTY);
    const staffHidden = (await (await adminGet(token)).json()) as {
      frames: { id: string; galleryPhotoId: string; isPublic: boolean }[];
    };
    expect(staffHidden.frames).toHaveLength(1);
    expect(staffHidden.frames[0]).toMatchObject({
      id: savedId,
      galleryPhotoId: fx.photoA,
      isPublic: false,
    });

    expect((await putPhoto(token, fx.photoA, { isActive: true })).status).toBe(200);
    const restored = (await (await publicGet()).json()) as { frames: unknown[] };
    expect(restored.frames).toHaveLength(1);
  });

  it('unsetting categoryId hides publicly; deactivating only its category leaves it public (AR3)', async () => {
    const { token } = await signUpSession(url, 'reel-category@sevendays.test');
    expect(
      (await save(token, { rotationEnabled: false, galleryPhotoIds: [fx.photoA] })).status
    ).toBe(200);

    const catPut = await app.request(
      `/api/v1/admin/gallery-categories/${fx.categoryA}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json', ...bearer(token) },
        body: JSON.stringify({ name: 'Weddings', isActive: false }),
      },
      testEnv(url)
    );
    expect(catPut.status).toBe(200);
    expect(((await (await publicGet()).json()) as { frames: unknown[] }).frames).toHaveLength(1);

    expect((await putPhoto(token, fx.photoA, { categoryId: null })).status).toBe(200);
    expect(await (await publicGet()).json()).toEqual(EMPTY);
    const staff = (await (await adminGet(token)).json()) as { frames: { isPublic: boolean }[] };
    expect(staff.frames[0]?.isPublic).toBe(false);
  });

  it('Gallery DELETE 204 removes the reference from both reads and calls only the Gallery-owned bucket cleanup', async () => {
    const { token } = await signUpSession(url, 'reel-delete@sevendays.test');
    expect(
      (await save(token, { rotationEnabled: false, galleryPhotoIds: [fx.photoA] })).status
    ).toBe(200);
    const stub = stubCommitBucket({
      'gallery/aaaaaaaa-0000-4000-8000-000000000001.jpg': { size: 10, contentType: 'image/jpeg' },
    });
    const res = await app.request(
      `/api/v1/admin/gallery-photos/${fx.photoA}`,
      { method: 'DELETE', headers: bearer(token) },
      { ...testEnv(url), MEDIA_BUCKET: stub.bucket }
    );
    expect(res.status).toBe(204);
    expect(stub.deleteCalls).toEqual(['gallery/aaaaaaaa-0000-4000-8000-000000000001.jpg']);
    expect(await (await publicGet()).json()).toEqual(EMPTY);
    expect(await (await adminGet(token)).json()).toEqual(EMPTY);
  });

  it('seeded out-of-insertion-order slots arrive in position order with ineligible gaps omitted publicly', async () => {
    const { token } = await signUpSession(url, 'reel-order@sevendays.test');
    await db.insert(homeReelFrames).values({ position: 3, galleryPhotoId: fx.photoB });
    await db.insert(homeReelFrames).values({ position: 1, galleryPhotoId: fx.photoA });
    await db.insert(homeReelFrames).values({ position: 2, galleryPhotoId: fx.inactiveCategorized });

    const pub = (await (await publicGet()).json()) as {
      rotationEnabled: boolean;
      frames: { title: string | null }[];
    };
    expect(pub.rotationEnabled).toBe(false);
    expect(pub.frames.map((f) => f.title)).toEqual(['Lead candidate A', 'Lead candidate B']);
    const staff = (await (await adminGet(token)).json()) as {
      rotationEnabled: boolean;
      frames: { galleryPhotoId: string; isPublic: boolean }[];
    };
    expect(staff.rotationEnabled).toBe(false);
    expect(staff.frames.map((f) => f.galleryPhotoId)).toEqual([
      fx.photoA,
      fx.inactiveCategorized,
      fx.photoB,
    ]);
    expect(staff.frames[1]?.isPublic).toBe(false);
  });
});
