import { auditLog, galleryPhotos, homeReelFrames } from '@sevendays/db';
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

type Setup = GalleryFixtureIds & { uncategorized: string; inactiveCategorized: string };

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
const save = (token: string, galleryPhotoIds: string[], env: Record<string, unknown> = {}) =>
  app.request(
    '/api/v1/admin/home-reel',
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...bearer(token) },
      body: JSON.stringify({ galleryPhotoIds }),
    },
    { ...testEnv(url), ...env }
  );
const auditRows = () => db.select().from(auditLog).where(eq(auditLog.entity, 'home-reel'));

describe('home reel reads and audited save/clear', () => {
  it('empty public and staff reads are the Off-and-empty wire, no seeding', async () => {
    const { token } = await signUpSession(url, 'reel-empty@sevendays.test');
    const emptyPublic = await (await publicGet()).json();
    expect(emptyPublic).toEqual(EMPTY);
    const emptyAdmin = await (await adminGet(token)).json();
    expect(emptyAdmin).toEqual(emptyPublic);
  });

  it('set publishes one eligible frame publicly (resolved URL, no keys), staff adds source+isPublic, clear restores empty and touches neither Gallery nor bucket; one audit row per save', async () => {
    const email = 'reel-set@sevendays.test';
    const { token } = await signUpSession(url, email);
    const stub = stubCommitBucket();
    const galleryRowBeforeSave = await db
      .select()
      .from(galleryPhotos)
      .where(eq(galleryPhotos.id, fx.photoA));

    const saveRes = await save(token, [fx.photoA], { MEDIA_BUCKET: stub.bucket });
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
    expect(Object.keys(savedPublic.frames[0] ?? {}).sort()).toEqual(['id', 'photoUrl', 'title']);
    expect(stub.deleteCalls).toEqual([]);
    expect(stub.putCalls).toEqual([]);

    const clearedRes = await save(token, [], { MEDIA_BUCKET: stub.bucket });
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
    expect((await save(token, [fx.photoA])).status).toBe(200);
    const first = (await (await publicGet()).json()) as {
      frames: { id: string; photoUrl: string; title: string | null }[];
    };
    const res = await save(token, [fx.photoB]);
    expect(res.status).toBe(200);
    const after = (await (await publicGet()).json()) as {
      frames: { id: string; photoUrl: string; title: string | null }[];
    };
    expect(after.frames).toHaveLength(1);
    // The upsert preserves the opaque frame id; the contract is the new
    // photo's URL/title, and the old photo's URL/title are gone.
    expect(after.frames[0]?.photoUrl).toBe(
      'https://pub-test.r2.dev/gallery/aaaaaaaa-0000-4000-8000-000000000002.jpg'
    );
    expect(after.frames[0]?.title).toBe('Lead candidate B');
    expect(JSON.stringify(after)).not.toContain(first.frames[0]?.photoUrl);
    expect(JSON.stringify(after)).not.toContain('Lead candidate A');
  });

  it('concurrent first Saves with different photos both succeed: exactly one position-1 frame, one audited public lead', async () => {
    const { token: tokenA } = await signUpSession(url, 'reel-race-a@sevendays.test');
    const { token: tokenB } = await signUpSession(url, 'reel-race-b@sevendays.test');
    const auditsBefore = (await auditRows()).length;
    const [resA, resB] = await Promise.all([save(tokenA, [fx.photoA]), save(tokenB, [fx.photoB])]);
    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);

    const rows = await db.select().from(homeReelFrames).where(eq(homeReelFrames.position, 1));
    expect(rows).toHaveLength(1);
    expect([fx.photoA, fx.photoB]).toContain(rows[0]?.galleryPhotoId);

    const pub = (await (await publicGet()).json()) as {
      frames: { photoUrl: string; title: string | null }[];
    };
    expect(pub.frames).toHaveLength(1);
    expect(['Lead candidate A', 'Lead candidate B']).toContain(pub.frames[0]?.title);

    // Both committed requests audited (last-writer-wins, no 500 loser).
    expect((await auditRows()).length).toBe(auditsBefore + 2);
  });

  it('unknown UUID, inactive, and uncategorized picks each 400 at [galleryPhotoIds,0] with the same public payload and no reel audit', async () => {
    const { token } = await signUpSession(url, 'reel-invalid@sevendays.test');
    expect((await save(token, [fx.photoA])).status).toBe(200);
    const before = await (await publicGet()).json();
    const auditsBefore = (await auditRows()).length;
    for (const bad of [UNKNOWN_UUID, fx.inactiveCategorized, fx.uncategorized]) {
      const res = await save(token, [bad]);
      expect(res.status).toBe(400);
      const body = (await res.json()) as { details: { path: string[]; message: string }[] };
      expect(body.details).toEqual([
        { path: ['galleryPhotoIds', '0'], message: 'Choose a public Gallery photo.' },
      ]);
      expect(await (await publicGet()).json()).toEqual(before);
    }
    expect((await auditRows()).length).toBe(auditsBefore);
  });

  it('audit failure on a valid replacement rolls back: 500, old frame still published, no audit delta, no eviction', async () => {
    const store = fakeStore();
    setReadCacheStore(store);
    const { token } = await signUpSession(url, 'reel-rollback@sevendays.test');
    expect((await save(token, [fx.photoA])).status).toBe(200);
    // Populate the public cache with the old pick.
    expect((await publicGet()).status).toBe(200);
    expect(store.keys()).toEqual(['/api/v1/home-reel']);
    const auditsBefore = (await auditRows()).length;

    mockedWriteAuditRow.mockRejectedValueOnce(new Error('forced audit failure'));
    const res = await save(token, [fx.photoB]);
    expect(res.status).toBe(500);
    expect((await auditRows()).length).toBe(auditsBefore);
    // Cache still holds the old pick (no eviction) and a fresh read (still cached) matches.
    expect(store.keys()).toEqual(['/api/v1/home-reel']);
    const cached = (await (await publicGet()).json()) as { frames: { title: string | null }[] };
    expect(cached.frames[0]?.title).toBe('Lead candidate A');
    resetReadCacheStore();
    const fresh = (await (await publicGet()).json()) as { frames: { title: string | null }[] };
    expect(fresh.frames[0]?.title).toBe('Lead candidate A');
  });
});

describe('eligibility is live visibility, never curation loss', () => {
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

  it('deactivate hides publicly but staff keeps the pick (isPublic false); reactivate restores without a reel Save', async () => {
    const { token } = await signUpSession(url, 'reel-visibility@sevendays.test');
    expect((await save(token, [fx.photoA])).status).toBe(200);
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
    expect((await save(token, [fx.photoA])).status).toBe(200);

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
    expect((await save(token, [fx.photoA])).status).toBe(200);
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

    const pub = (await (await publicGet()).json()) as { frames: { title: string | null }[] };
    expect(pub.frames.map((f) => f.title)).toEqual(['Lead candidate A', 'Lead candidate B']);
    const staff = (await (await adminGet(token)).json()) as {
      frames: { galleryPhotoId: string; isPublic: boolean }[];
    };
    expect(staff.frames.map((f) => f.galleryPhotoId)).toEqual([
      fx.photoA,
      fx.inactiveCategorized,
      fx.photoB,
    ]);
    expect(staff.frames[1]?.isPublic).toBe(false);
  });
});
