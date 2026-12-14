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

function fakeStore(onEvict?: (paths: string[]) => void) {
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
      onEvict?.(paths);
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
type FrameInput =
  | { source: 'gallery'; galleryPhotoId: string; framing?: Framing | null }
  | { source: 'reel-upload'; stagingKey: string; alt: string; framing?: Framing | null }
  | { source: 'reel-only'; frameId: string; alt: string; framing?: Framing | null };
// One normalized source focus (#383): the wire value is the displayed
// multiplier, the DB stores ticks (zoom × 20).
type Framing = { x: number; y: number; zoom: number };
const framingA: Framing = { x: 0.9, y: 0.2, zoom: 1.25 };
const framingB: Framing = { x: 0, y: 1, zoom: 3 };
const gal = (galleryPhotoId: string): FrameInput => ({ source: 'gallery', galleryPhotoId });
const uploadFrame = (stagingKey: string, alt: string): FrameInput => ({
  source: 'reel-upload',
  stagingKey,
  alt,
});
const reelOnlyFrame = (frameId: string, alt: string): FrameInput => ({
  source: 'reel-only',
  frameId,
  alt,
});
const save = (
  token: string,
  input: {
    rotationEnabled: boolean;
    frames: FrameInput[];
    removedReelOnlyFrameIds?: string[];
  },
  env: Record<string, unknown> = {}
) =>
  app.request(
    '/api/v1/admin/home-reel',
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...bearer(token) },
      body: JSON.stringify({ removedReelOnlyFrameIds: [], ...input }),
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
  frames: (
    | {
        id: string;
        photoUrl: string;
        title: string | null;
        galleryPhotoId: string;
        isPublic: boolean;
        source: 'gallery';
        framing?: Framing;
      }
    | {
        id: string;
        photoUrl: string;
        title: string;
        isPublic: true;
        source: 'reel-only';
        framing?: Framing;
      }
  )[];
};
const galleryIds = (frames: AdminReelBody['frames']): string[] =>
  frames.flatMap((f) => (f.source === 'gallery' ? [f.galleryPhotoId] : []));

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
    expect(galleryIds(staff.frames)).toEqual([fx.photoA]);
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
      { rotationEnabled: false, frames: [gal(fx.photoA)] },
      { MEDIA_BUCKET: stub.bucket }
    );
    expect(saveRes.status).toBe(200);
    const requestId = saveRes.headers.get('x-request-id');
    const savedAdmin = (await saveRes.json()) as { frames: Record<string, unknown>[] };
    const savedFrameId = savedAdmin.frames[0]?.id as string;
    expect(savedAdmin.frames[0]).toMatchObject({
      source: 'gallery',
      galleryPhotoId: fx.photoA,
      isPublic: true,
    });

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
      { rotationEnabled: false, frames: [] },
      { MEDIA_BUCKET: stub.bucket }
    );
    expect(clearedRes.status).toBe(200);
    expect(await clearedRes.json()).toEqual({ ...EMPTY, photoCleanup: 'complete' });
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
    expect((await save(token, { rotationEnabled: false, frames: [gal(fx.photoA)] })).status).toBe(
      200
    );
    const first = (await (await publicGet()).json()) as {
      frames: { id: string; photoUrl: string; title: string | null }[];
    };
    const res = await save(token, { rotationEnabled: false, frames: [gal(fx.photoB)] });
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

    expect(
      (await save(token, { rotationEnabled: true, frames: reversed.map((id) => gal(id)) })).status
    ).toBe(200);
    expect((await auditRows()).length).toBe(auditsBefore + 1);
    let staff = (await (await adminGet(token)).json()) as AdminReelBody;
    expect(staff.rotationEnabled).toBe(true);
    expect(galleryIds(staff.frames)).toEqual(reversed);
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
    expect(
      (await save(token, { rotationEnabled: false, frames: reordered.map((id) => gal(id)) })).status
    ).toBe(200);
    expect((await auditRows()).length).toBe(auditsBefore + 2);
    staff = (await (await adminGet(token)).json()) as AdminReelBody;
    expect(staff.rotationEnabled).toBe(false);
    expect(galleryIds(staff.frames)).toEqual(reordered);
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
    expect((await save(token, { rotationEnabled: true, frames: [] })).status).toBe(200);
    expect((await auditRows()).length).toBe(auditsBefore + 3);
    expect(await (await publicGet()).json()).toEqual({ rotationEnabled: true, frames: [] });
    expect(await (await adminGet(token)).json()).toEqual({ rotationEnabled: true, frames: [] });
  });

  it('retains hidden picks but rejects a newly ineligible or missing photo', async () => {
    const { token } = await signUpSession(url, 'reel-retained@sevendays.test');
    expect(
      (await save(token, { rotationEnabled: false, frames: [gal(fx.photoA), gal(fx.photoB)] }))
        .status
    ).toBe(200);

    // Deactivate a saved pick, then Save the same membership with a flipped
    // flag: the retained pick is allowed even though it is now hidden.
    expect((await putPhoto(token, fx.photoA, { isActive: false })).status).toBe(200);
    expect(
      (await save(token, { rotationEnabled: true, frames: [gal(fx.photoA), gal(fx.photoB)] }))
        .status
    ).toBe(200);
    const staff = (await (await adminGet(token)).json()) as AdminReelBody;
    expect(staff.rotationEnabled).toBe(true);
    expect(
      staff.frames.map((f) => (f.source === 'gallery' ? [f.galleryPhotoId, f.isPublic] : []))
    ).toEqual([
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
      (await save(token, { rotationEnabled: false, frames: [gal(fx.photoA), gal(fx.photoB)] }))
        .status
    ).toBe(200);
    pub = (await (await publicGet()).json()) as typeof pub;
    expect(pub.rotationEnabled).toBe(false);
    expect(pub.frames.map((f) => f.title)).toEqual(['Lead candidate B']);

    // Saving a NEW inactive, uncategorized or deleted/missing pick 400s at
    // its input index; public order/flag and audit count are unchanged.
    const beforePub = await (await publicGet()).json();
    const auditsBefore = (await auditRows()).length;
    const badAttempts: { rotationEnabled: boolean; frames: FrameInput[] }[] = [
      { rotationEnabled: true, frames: [gal(fx.inactiveCategorized), gal(fx.photoB)] },
      { rotationEnabled: true, frames: [gal(fx.uncategorized), gal(fx.photoB)] },
      { rotationEnabled: true, frames: [gal(fx.photoB), gal(UNKNOWN_UUID)] },
    ];
    const expectedPaths = [
      ['frames', '0', 'galleryPhotoId'],
      ['frames', '0', 'galleryPhotoId'],
      ['frames', '1', 'galleryPhotoId'],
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
      (await save(token, { rotationEnabled: true, frames: [gal(fx.photoA), gal(fx.photoB)] }))
        .status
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
          frames: [gal(fx.photoA), gal(fx.photoB), gal(fx.photoC)],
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
    expect(galleryIds(staff.frames)).toEqual([fx.photoA, fx.photoC]);

    // Removing a pick via a reel Save leaves the Gallery original alone.
    const galleryCBefore = await db
      .select()
      .from(galleryPhotos)
      .where(eq(galleryPhotos.id, fx.photoC));
    expect((await save(token, { rotationEnabled: true, frames: [gal(fx.photoA)] })).status).toBe(
      200
    );
    expect(await db.select().from(galleryPhotos).where(eq(galleryPhotos.id, fx.photoC))).toEqual(
      galleryCBefore
    );
    expect(stub.deleteCalls).toEqual(['gallery/aaaaaaaa-0000-4000-8000-000000000002.jpg']);

    // Delete the last remaining pick: On with no frames.
    expect((await save(token, { rotationEnabled: true, frames: [gal(fx.photoC)] })).status).toBe(
      200
    );
    expect((await deletePhoto(token, fx.photoC, stub)).status).toBe(204);
    expect(await (await publicGet()).json()).toEqual({ rotationEnabled: true, frames: [] });
    expect(await (await adminGet(token)).json()).toEqual({ rotationEnabled: true, frames: [] });
  });

  it('rolls back both toggle and order if audit fails', async () => {
    const store = fakeStore();
    setReadCacheStore(store);
    const { token } = await signUpSession(url, 'reel-rollback@sevendays.test');
    expect(
      (await save(token, { rotationEnabled: false, frames: [gal(fx.photoA), gal(fx.photoB)] }))
        .status
    ).toBe(200);
    const publicBefore = await (await publicGet()).json();
    const adminBefore = await (await adminGet(token)).json();
    expect(store.keys()).toEqual(['/api/v1/home-reel']);
    const auditsBefore = (await auditRows()).length;

    mockedWriteAuditRow.mockRejectedValueOnce(new Error('forced audit failure'));
    const res = await save(token, {
      rotationEnabled: true,
      frames: [gal(fx.photoB), gal(fx.photoA)],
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
    const payloadA = { rotationEnabled: true, frames: [gal(fx.photoA), gal(fx.photoB)] };
    const payloadB = { rotationEnabled: false, frames: [gal(fx.photoB), gal(fx.photoA)] };
    const [resA, resB] = await Promise.all([save(tokenA, payloadA), save(tokenB, payloadB)]);
    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);

    const settings = await db.select().from(homeReelSettings);
    expect(settings).toHaveLength(1);
    expect((await auditRows()).length).toBe(2);

    const staff = (await (await adminGet(tokenA)).json()) as AdminReelBody;
    const finalPayload = {
      rotationEnabled: staff.rotationEnabled,
      frames: staff.frames.map(
        (f): FrameInput =>
          f.source === 'gallery'
            ? { source: 'gallery', galleryPhotoId: f.galleryPhotoId }
            : { source: 'reel-only', frameId: f.id, alt: f.title }
      ),
    };
    expect([payloadA, payloadB]).toContainEqual(finalPayload);

    const pub = (await (await publicGet()).json()) as {
      rotationEnabled: boolean;
      frames: { title: string | null }[];
    };
    expect(pub.rotationEnabled).toBe(finalPayload.rotationEnabled);
    expect(pub.frames.map((f) => f.title)).toEqual(
      galleryIds(staff.frames).map((id) =>
        id === fx.photoA ? 'Lead candidate A' : 'Lead candidate B'
      )
    );
  });
});

describe('eligibility is live visibility, never curation loss', () => {
  it('deactivate hides publicly but staff keeps the pick (isPublic false); reactivate restores without a reel Save', async () => {
    const { token } = await signUpSession(url, 'reel-visibility@sevendays.test');
    expect((await save(token, { rotationEnabled: false, frames: [gal(fx.photoA)] })).status).toBe(
      200
    );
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
    expect((await save(token, { rotationEnabled: false, frames: [gal(fx.photoA)] })).status).toBe(
      200
    );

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
    expect((await save(token, { rotationEnabled: false, frames: [gal(fx.photoA)] })).status).toBe(
      200
    );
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
    expect(galleryIds(staff.frames)).toEqual([fx.photoA, fx.inactiveCategorized, fx.photoB]);
    expect(staff.frames[1]?.isPublic).toBe(false);
  });
});

describe('mixed Gallery + reel-only uploads (#382)', () => {
  const STAGING_A = 'tmp/00000000-0000-4000-8000-000000000101.jpg';
  const STAGING_B = 'tmp/00000000-0000-4000-8000-000000000102.jpg';
  const STAGING_MISSING = 'tmp/00000000-0000-4000-8000-000000000199.jpg';
  const STAGING_OVERCAP = 'tmp/00000000-0000-4000-8000-000000000103.jpg';
  const STAGING_PNG = 'tmp/00000000-0000-4000-8000-000000000104.jpg';
  const STAGING_C = 'tmp/00000000-0000-4000-8000-000000000105.jpg';
  const FINAL_U = 'home-reel/00000000-0000-4000-8000-000000000199.jpg';
  const jpeg = (size = 10) => ({ size, contentType: 'image/jpeg' });

  const galleryRowsSorted = async () =>
    (await db.select().from(galleryPhotos)).sort((a, b) => a.id.localeCompare(b.id));

  it('publishes and retains reel uploads without Gallery ownership', async () => {
    const { token } = await signUpSession(url, 'reel-upload-publish@sevendays.test');
    // Two byte-identical staging fixtures (the stub serves the same bytes).
    const stub = stubCommitBucket({ [STAGING_A]: jpeg(1024), [STAGING_B]: jpeg(1024) });
    const env = { MEDIA_BUCKET: stub.bucket };
    const galleryBefore = await galleryRowsSorted();

    const first = await save(
      token,
      {
        rotationEnabled: false,
        frames: [uploadFrame(STAGING_A, '  Studio portrait  ')],
      },
      env
    );
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as AdminReelBody & { photoCleanup: string };
    expect(firstBody.photoCleanup).toBe('complete');
    const frameA = firstBody.frames[0];
    if (frameA?.source !== 'reel-only') throw new Error('expected a reel-only frame');
    expect(frameA).toMatchObject({ title: 'Studio portrait', isPublic: true });
    expect(frameA.photoUrl).toMatch(/^https:\/\/pub-test\.r2\.dev\/home-reel\//);
    expect(Object.keys(frameA).sort()).toEqual(['id', 'isPublic', 'photoUrl', 'source', 'title']);
    const finalA = stub.putCalls[0]?.key ?? '';
    expect(finalA).toMatch(/^home-reel\//);

    const publicAfterFirst = (await (await publicGet()).json()) as {
      frames: Record<string, unknown>[];
    };
    expect(publicAfterFirst.frames).toEqual([
      { id: frameA.id, photoUrl: frameA.photoUrl, title: 'Studio portrait' },
    ]);

    const second = await save(
      token,
      {
        rotationEnabled: true,
        frames: [
          gal(fx.photoA),
          reelOnlyFrame(frameA.id, 'Studio portrait, updated'),
          uploadFrame(STAGING_B, 'Second upload'),
        ],
      },
      env
    );
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as AdminReelBody & { photoCleanup: string };
    expect(secondBody.photoCleanup).toBe('complete');
    expect(secondBody.frames.map((f) => f.source)).toEqual(['gallery', 'reel-only', 'reel-only']);
    const retainedA = secondBody.frames[1];
    const frameB = secondBody.frames[2];
    if (retainedA?.source !== 'reel-only' || frameB?.source !== 'reel-only') {
      throw new Error('expected retained + new reel-only frames');
    }
    // A's ID/URL stay stable across the retain; B is a distinct object.
    expect(retainedA.id).toBe(frameA.id);
    expect(retainedA.photoUrl).toBe(frameA.photoUrl);
    expect(retainedA.title).toBe('Studio portrait, updated');
    expect(frameB.photoUrl).not.toBe(frameA.photoUrl);
    expect(frameB.title).toBe('Second upload');
    expect(stub.putCalls).toHaveLength(2);

    const adminGetBody = (await (await adminGet(token)).json()) as AdminReelBody;
    expect(adminGetBody).toEqual({
      rotationEnabled: secondBody.rotationEnabled,
      frames: secondBody.frames,
    });
    const publicBody = await (await publicGet()).json();
    expect(publicBody).toEqual({
      rotationEnabled: true,
      frames: [
        {
          id: secondBody.frames[0]?.id,
          photoUrl: 'https://pub-test.r2.dev/gallery/aaaaaaaa-0000-4000-8000-000000000001.jpg',
          title: 'Lead candidate A',
        },
        { id: frameA.id, photoUrl: frameA.photoUrl, title: 'Studio portrait, updated' },
        { id: frameB.id, photoUrl: frameB.photoUrl, title: 'Second upload' },
      ],
    });
    // No raw keys, no temporary-key values, and zero Gallery writes/deletes.
    for (const body of [adminGetBody, publicBody]) {
      const text = JSON.stringify(body);
      expect(text).not.toContain('tmp/');
      expect(text).not.toContain(STAGING_A);
      expect(text).not.toContain(STAGING_B);
      expect(text).not.toContain('reelPhotoKey');
      expect(text).not.toContain('r2Key');
    }
    expect(await galleryRowsSorted()).toEqual(galleryBefore);
    expect(stub.deleteCalls.filter((k) => k.startsWith('gallery/'))).toEqual([]);
    expect((await auditRows()).length).toBe(2);
  });

  it('rejects bad references and verification before publication', async () => {
    const { token } = await signUpSession(url, 'reel-upload-reject@sevendays.test');
    const stub = stubCommitBucket({
      [STAGING_A]: jpeg(1024),
      [STAGING_B]: jpeg(1024),
      [STAGING_OVERCAP]: jpeg(10485761),
      [STAGING_PNG]: { size: 10, contentType: 'image/png' },
    });
    const env = { MEDIA_BUCKET: stub.bucket };
    const seedRes = await save(
      token,
      { rotationEnabled: false, frames: [gal(fx.photoA), uploadFrame(STAGING_A, 'Kept')] },
      env
    );
    expect(seedRes.status).toBe(200);
    const seedBody = (await seedRes.json()) as AdminReelBody;
    const keptFrame = seedBody.frames[1];
    if (keptFrame?.source !== 'reel-only') throw new Error('expected the kept reel-only frame');
    const kept = reelOnlyFrame(keptFrame.id, 'Kept');
    const finalKept = stub.putCalls[0]?.key ?? '';
    const beforePublic = await (await publicGet()).json();
    const beforeAdmin = await (await adminGet(token)).json();
    const auditsBefore = (await auditRows()).length;
    const putsBefore = stub.putCalls.length;

    const attempts: {
      input: { rotationEnabled: boolean; frames: FrameInput[] };
      path: string[];
    }[] = [
      // Known invalid Gallery reference AFTER a valid upload: no promotion.
      {
        input: {
          rotationEnabled: true,
          frames: [uploadFrame(STAGING_B, 'Second'), gal(UNKNOWN_UUID), kept],
        },
        path: ['frames', '1', 'galleryPhotoId'],
      },
      // Missing staging object.
      {
        input: { rotationEnabled: true, frames: [uploadFrame(STAGING_MISSING, 'Ghost'), kept] },
        path: ['frames', '0', 'stagingKey'],
      },
      // Over-cap staging object.
      {
        input: { rotationEnabled: true, frames: [uploadFrame(STAGING_OVERCAP, 'Big'), kept] },
        path: ['frames', '0', 'stagingKey'],
      },
      // Wrong stored type (PNG under the JPEG-only reel purpose).
      {
        input: { rotationEnabled: true, frames: [uploadFrame(STAGING_PNG, 'Png'), kept] },
        path: ['frames', '0', 'stagingKey'],
      },
      // Stale saved reel-only ID.
      {
        input: { rotationEnabled: true, frames: [reelOnlyFrame(UNKNOWN_UUID, 'Stale'), kept] },
        path: ['frames', '0', 'frameId'],
      },
      // Newly ineligible Gallery ID.
      {
        input: { rotationEnabled: true, frames: [gal(fx.inactiveCategorized), kept] },
        path: ['frames', '0', 'galleryPhotoId'],
      },
    ];
    for (const attempt of attempts) {
      const res = await save(token, attempt.input, env);
      expect(res.status).toBe(400);
      const body = (await res.json()) as { details: { path: string[] }[] };
      expect(body.details[0]?.path).toEqual(attempt.path);
      // Nothing promoted by any rejected Save.
      expect(stub.putCalls).toHaveLength(putsBefore);
    }
    expect(await (await publicGet()).json()).toEqual(beforePublic);
    expect(await (await adminGet(token)).json()).toEqual(beforeAdmin);
    expect((await auditRows()).length).toBe(auditsBefore);
    // Old bucket objects untouched: the kept final and the un-promoted staging B.
    expect(await stub.bucket.head(finalKept)).not.toBeNull();
    expect(await stub.bucket.head(STAGING_B)).not.toBeNull();

    // Unauthenticated GET/PUT remain 401.
    expect((await app.request('/api/v1/admin/home-reel', undefined, testEnv(url))).status).toBe(
      401
    );
    const anonPut = await app.request(
      '/api/v1/admin/home-reel',
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ rotationEnabled: false, frames: [], removedReelOnlyFrameIds: [] }),
      },
      testEnv(url)
    );
    expect(anonPut.status).toBe(401);
  });

  it('retires only departed reel-owned keys after commit', async () => {
    const { token } = await signUpSession(url, 'reel-upload-retire@sevendays.test');
    const observations: { key: string; reelKeys: string[]; audits: number }[] = [];
    const galleryKey = 'gallery/aaaaaaaa-0000-4000-8000-000000000001.jpg';
    const stub = stubCommitBucket(
      { [STAGING_A]: jpeg(1024), [STAGING_B]: jpeg(1024), [galleryKey]: jpeg(10) },
      {
        onDelete: async (key) => {
          const rows = await db
            .select({ reelPhotoKey: homeReelFrames.reelPhotoKey })
            .from(homeReelFrames);
          const audits = await db.select().from(auditLog).where(eq(auditLog.entity, 'home-reel'));
          observations.push({
            key,
            reelKeys: rows.flatMap((r) => (r.reelPhotoKey ? [r.reelPhotoKey] : [])),
            audits: audits.length,
          });
        },
      }
    );
    const env = { MEDIA_BUCKET: stub.bucket };
    const first = await save(
      token,
      {
        rotationEnabled: false,
        frames: [gal(fx.photoA), uploadFrame(STAGING_A, 'First'), uploadFrame(STAGING_B, 'Second')],
      },
      env
    );
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as AdminReelBody;
    const frameA = firstBody.frames[1];
    const frameB = firstBody.frames[2];
    if (frameA?.source !== 'reel-only' || frameB?.source !== 'reel-only') {
      throw new Error('expected two reel-only frames');
    }
    const finalA = stub.putCalls[0]?.key ?? '';
    const finalB = stub.putCalls[1]?.key ?? '';
    const deletesBefore = stub.deleteCalls.length;

    // One Save removes an uploaded frame and a Gallery pick, retains B.
    const second = await save(
      token,
      {
        rotationEnabled: false,
        frames: [reelOnlyFrame(frameB.id, 'Second')],
        removedReelOnlyFrameIds: [frameA.id],
      },
      env
    );
    expect(second.status).toBe(200);
    const finalDeletes = stub.deleteCalls
      .slice(deletesBefore)
      .filter((k) => k.startsWith('home-reel/'));
    expect(finalDeletes).toEqual([finalA]);

    // At delete time the committed reel already omitted A and both audits existed.
    const atDelete = observations.find((o) => o.key === finalA);
    expect(atDelete?.reelKeys).not.toContain(finalA);
    expect(atDelete?.reelKeys).toContain(finalB);
    expect(atDelete?.audits).toBeGreaterThanOrEqual(2);

    expect(await stub.bucket.head(finalB)).not.toBeNull();
    expect(await stub.bucket.head(galleryKey)).not.toBeNull();

    // A later Save referencing the retired frame ID is rejected.
    const resurrect = await save(
      token,
      { rotationEnabled: false, frames: [reelOnlyFrame(frameA.id, 'Back')] },
      env
    );
    expect(resurrect.status).toBe(400);
  });

  it('rolls back an audited mixed Save without retiring live files', async () => {
    const store = fakeStore();
    setReadCacheStore(store);
    const { token } = await signUpSession(url, 'reel-upload-rollback@sevendays.test');
    const stub = stubCommitBucket({ [STAGING_A]: jpeg(1024), [STAGING_B]: jpeg(1024) });
    const env = { MEDIA_BUCKET: stub.bucket };
    const seedRes = await save(
      token,
      {
        rotationEnabled: false,
        frames: [gal(fx.photoA), uploadFrame(STAGING_A, 'Kept')],
      },
      env
    );
    expect(seedRes.status).toBe(200);
    const seedBody = (await seedRes.json()) as AdminReelBody;
    const keptFrame = seedBody.frames[1];
    if (keptFrame?.source !== 'reel-only') throw new Error('expected the kept reel-only frame');
    const finalKept = stub.putCalls[0]?.key ?? '';
    expect((await publicGet()).status).toBe(200);
    expect(store.keys()).toEqual(['/api/v1/home-reel']);
    const publicBefore = await (await publicGet()).json();
    const adminBefore = await (await adminGet(token)).json();
    const auditsBefore = (await auditRows()).length;

    mockedWriteAuditRow.mockRejectedValueOnce(new Error('forced audit failure'));
    const res = await save(
      token,
      {
        rotationEnabled: true,
        frames: [uploadFrame(STAGING_B, 'New upload'), gal(fx.photoB)],
        removedReelOnlyFrameIds: [keptFrame.id],
      },
      env
    );
    expect(res.status).toBe(500);
    expect((await auditRows()).length).toBe(auditsBefore);
    expect(stub.deleteCalls.filter((k) => k.startsWith('home-reel/'))).toEqual([]);
    expect(await stub.bucket.head(finalKept)).not.toBeNull();
    // No reel eviction on the rolled-back Save.
    expect(store.keys()).toEqual(['/api/v1/home-reel']);
    resetReadCacheStore();
    expect(await (await publicGet()).json()).toEqual(publicBefore);
    expect(await (await adminGet(token)).json()).toEqual(adminBefore);
  });

  it('reports unconfirmed cleanup after publication', async () => {
    const store = fakeStore();
    setReadCacheStore(store);
    const { token } = await signUpSession(url, 'reel-upload-unconfirmed@sevendays.test');
    const failedKeys: string[] = [];
    const stub = stubCommitBucket(
      { [STAGING_A]: jpeg(1024), [STAGING_B]: jpeg(1024) },
      {
        failDelete: (key) => {
          if (!key.startsWith('home-reel/') || failedKeys.length > 0) return false;
          failedKeys.push(key);
          return true;
        },
      }
    );
    const env = { MEDIA_BUCKET: stub.bucket };
    const seedRes = await save(
      token,
      {
        rotationEnabled: false,
        frames: [uploadFrame(STAGING_A, 'First'), uploadFrame(STAGING_B, 'Second')],
      },
      env
    );
    expect(seedRes.status).toBe(200);
    const seedBody = (await seedRes.json()) as AdminReelBody;
    const seedA = seedBody.frames[0];
    const seedB = seedBody.frames[1];
    if (seedA?.source !== 'reel-only' || seedB?.source !== 'reel-only') {
      throw new Error('expected two seeded reel-only frames');
    }
    const finalA = stub.putCalls[0]?.key ?? '';
    const finalB = stub.putCalls[1]?.key ?? '';
    expect((await publicGet()).status).toBe(200);
    expect(store.keys()).toEqual(['/api/v1/home-reel']);
    const auditsBefore = (await auditRows()).length;

    const lines: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(String(args[0]));
    });
    try {
      const res = await save(
        token,
        {
          rotationEnabled: true,
          frames: [],
          removedReelOnlyFrameIds: [seedA.id, seedB.id],
        },
        env
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as { photoCleanup: string };
      expect(body.photoCleanup).toBe('unconfirmed');
    } finally {
      spy.mockRestore();
    }
    // Eviction was requested for the committed outcome (before the reads
    // below re-prime the cache); both reads show the committed scene.
    expect(store.keys()).toEqual([]);
    expect(await (await publicGet()).json()).toEqual({ rotationEnabled: true, frames: [] });
    expect(await (await adminGet(token)).json()).toEqual({ rotationEnabled: true, frames: [] });
    expect((await auditRows()).length).toBe(auditsBefore + 1);
    // Deterministic partial cleanup (#382 review Important 6): the failed
    // key is the one recorded by the stub predicate; every departed key
    // was attempted exactly once and the other was deleted, no DB
    // row-order assumption.
    expect(failedKeys).toHaveLength(1);
    const failedKey = failedKeys[0] ?? '';
    const survivingKey = failedKey === finalA ? finalB : finalA;
    expect([finalA, finalB]).toContain(failedKey);
    const retirementCalls = stub.deleteCalls.filter((k) => k.startsWith('home-reel/'));
    expect([...retirementCalls].sort()).toEqual([finalA, finalB].sort());
    expect(await stub.bucket.head(survivingKey)).toBeNull();
    expect(await stub.bucket.head(failedKey)).not.toBeNull();

    const parsed = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
    const mutations = parsed.filter((l) => l.evt === 'admin_mutation' && l.entity === 'home-reel');
    expect(mutations).toHaveLength(1);
    const retire = parsed.filter((l) => l.evt === 'media_failure' && l.op === 'retire');
    expect(retire).toHaveLength(1);
    expect(retire[0]?.reason).toBe('delete_failed');
    // Sanitized: no key, no underlying error text in any captured line.
    const joined = lines.join('\n');
    expect(joined).not.toContain(finalA);
    expect(joined).not.toContain(finalB);
    expect(joined).not.toContain('forced delete failure');
  });
  it('rejects a stale Save that omits a reel-only photo it never acknowledged', async () => {
    const { token } = await signUpSession(url, 'reel-upload-stale@sevendays.test');
    const stub = stubCommitBucket({ [STAGING_A]: jpeg(1024), [STAGING_B]: jpeg(1024) });
    const env = { MEDIA_BUCKET: stub.bucket };
    const asReelOnly = (body: AdminReelBody, index: number) => {
      const f = body.frames[index];
      if (f?.source !== 'reel-only') throw new Error('expected a reel-only frame');
      return f;
    };

    // Tab B (via this client) publishes [A], then [A, U].
    const firstRes = await save(
      token,
      { rotationEnabled: false, frames: [uploadFrame(STAGING_A, 'First')] },
      env
    );
    expect(firstRes.status).toBe(200);
    const frameA = asReelOnly((await firstRes.json()) as AdminReelBody, 0);
    const secondRes = await save(
      token,
      {
        rotationEnabled: false,
        frames: [reelOnlyFrame(frameA.id, 'First'), uploadFrame(STAGING_B, 'Second tab photo')],
      },
      env
    );
    expect(secondRes.status).toBe(200);
    const frameU = asReelOnly((await secondRes.json()) as AdminReelBody, 1);
    const finalU = stub.putCalls[1]?.key ?? '';
    const auditsBefore = (await auditRows()).length;
    const putsBefore = stub.putCalls.length;
    const deletesBefore = stub.deleteCalls.length;

    // Tab A (stale list [A], toggle flipped, no acknowledgement) saves.
    const stale = await save(
      token,
      { rotationEnabled: true, frames: [reelOnlyFrame(frameA.id, 'First')] },
      env
    );
    expect(stale.status).toBe(400);
    const staleBody = (await stale.json()) as {
      details: { path: string[]; message: string }[];
    };
    expect(staleBody.details).toEqual([
      {
        path: ['removedReelOnlyFrameIds'],
        message: 'A reel-only photo was added in another session. Refresh before saving.',
      },
    ]);
    // Nothing changed anywhere: public still [A, U], U's file intact, no
    // promotion, no retirement attempt, no audit row.
    const pub = (await (await publicGet()).json()) as { frames: { id: string }[] };
    expect(pub.frames.map((f) => f.id)).toEqual([frameA.id, frameU.id]);
    expect(await stub.bucket.head(finalU)).not.toBeNull();
    expect(stub.putCalls).toHaveLength(putsBefore);
    expect(stub.deleteCalls.slice(deletesBefore)).toEqual([]);
    expect((await auditRows()).length).toBe(auditsBefore);

    // The same Save WITH the acknowledgement publishes and retires U once.
    const acked = await save(
      token,
      {
        rotationEnabled: true,
        frames: [reelOnlyFrame(frameA.id, 'First')],
        removedReelOnlyFrameIds: [frameU.id],
      },
      env
    );
    expect(acked.status).toBe(200);
    const ackedBody = (await acked.json()) as { photoCleanup: string };
    expect(ackedBody.photoCleanup).toBe('complete');
    expect(stub.deleteCalls.filter((k) => k === finalU)).toHaveLength(1);
    expect(await stub.bucket.head(finalU)).toBeNull();
    const pubAfter = (await (await publicGet()).json()) as { frames: { id: string }[] };
    expect(pubAfter.frames.map((f) => f.id)).toEqual([frameA.id]);
  });

  it('pins removal acknowledgement edges: contradictory lists reject and unknown ids are ignored', async () => {
    const { token } = await signUpSession(url, 'reel-upload-ack-edges@sevendays.test');
    const stub = stubCommitBucket({ [STAGING_A]: jpeg(1024) });
    const env = { MEDIA_BUCKET: stub.bucket };
    const firstRes = await save(
      token,
      { rotationEnabled: false, frames: [uploadFrame(STAGING_A, 'Kept')] },
      env
    );
    expect(firstRes.status).toBe(200);
    const frameA = ((await firstRes.json()) as AdminReelBody).frames[0];
    if (frameA?.source !== 'reel-only') throw new Error('expected a reel-only frame');
    const beforePublic = await (await publicGet()).json();
    const auditsBefore = (await auditRows()).length;

    // Retained AND removed in one payload: schema rejects at the removed entry.
    const contradictory = await save(
      token,
      {
        rotationEnabled: true,
        frames: [reelOnlyFrame(frameA.id, 'Kept')],
        removedReelOnlyFrameIds: [frameA.id],
      },
      env
    );
    expect(contradictory.status).toBe(400);
    const contraBody = (await contradictory.json()) as {
      details: { path: string[] }[];
    };
    expect(contraBody.details.map((d) => d.path)).toContainEqual(['removedReelOnlyFrameIds', '0']);
    expect(await (await publicGet()).json()).toEqual(beforePublic);
    expect((await auditRows()).length).toBe(auditsBefore);

    // An already-removed (unknown) id in the acknowledgement is ignored.
    const unknownAck = await save(
      token,
      {
        rotationEnabled: true,
        frames: [reelOnlyFrame(frameA.id, 'Kept')],
        removedReelOnlyFrameIds: [UNKNOWN_UUID],
      },
      env
    );
    expect(unknownAck.status).toBe(200);
    expect(await (await publicGet()).json()).toEqual({
      rotationEnabled: true,
      frames: (beforePublic as { frames: unknown[] }).frames,
    });
  });

  it('preflights every upload before promoting any of them', async () => {
    const { token } = await signUpSession(url, 'reel-upload-preflight@sevendays.test');
    const stub = stubCommitBucket({ [STAGING_A]: jpeg(1024) });
    const env = { MEDIA_BUCKET: stub.bucket };

    // Valid A first, expired B second: zero puts, zero staging deletes.
    const res = await save(
      token,
      {
        rotationEnabled: false,
        frames: [uploadFrame(STAGING_A, 'First'), uploadFrame(STAGING_MISSING, 'Expired')],
      },
      env
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[] }[] };
    expect(body.details[0]?.path).toEqual(['frames', '1', 'stagingKey']);
    expect(stub.putCalls).toHaveLength(0);
    expect(stub.deleteCalls).toEqual([]);
    expect(await stub.bucket.head(STAGING_A)).not.toBeNull();
    expect((await auditRows()).length).toBe(0);

    // Removing the bad row lets the same valid staging key save.
    const retry = await save(
      token,
      { rotationEnabled: false, frames: [uploadFrame(STAGING_A, 'First')] },
      env
    );
    expect(retry.status).toBe(200);
    expect(stub.putCalls).toHaveLength(1);
    expect(stub.deleteCalls).toEqual([STAGING_A]);
  });

  it('bounds a held staging delete without delaying the committed response (wave 2 fixer)', async () => {
    const { token } = await signUpSession(url, 'reel-upload-held-staging@sevendays.test');
    let heldResolved = false;
    let markStagingHeld: (() => void) | null = null;
    let stagingHeldAt = 0;
    const stagingHeld = new Promise<void>((r) => {
      markStagingHeld = r;
    });
    let resolveGate: (() => void) | null = null;
    const gate = new Promise<void>((r) => {
      resolveGate = r;
    });
    const releaseHeld = () => {
      if (heldResolved) return;
      heldResolved = true;
      resolveGate?.();
    };
    // Auto-release (armed only once the staging delete is actually held,
    // not before DB setup) so a regression to an unbounded await fails by
    // assertion instead of hanging.
    let autoRelease: ReturnType<typeof setTimeout> | undefined;
    const stub = stubCommitBucket(
      { [STAGING_A]: jpeg(1024), [STAGING_B]: jpeg(1024) },
      {
        holdDelete: async (key) => {
          if (key !== STAGING_B || stagingHeldAt !== 0) return;
          stagingHeldAt = Date.now();
          autoRelease = setTimeout(releaseHeld, 800);
          markStagingHeld?.();
          await gate;
        },
      }
    );
    const env = { MEDIA_BUCKET: stub.bucket, MEDIA_RETIRE_TIMEOUT_MS: 50 };
    try {
      const seedRes = await save(
        token,
        { rotationEnabled: false, frames: [uploadFrame(STAGING_A, 'First')] },
        env
      );
      expect(seedRes.status).toBe(200);
      const seedBody = (await seedRes.json()) as AdminReelBody;
      const frameA = seedBody.frames[0];
      if (frameA?.source !== 'reel-only') throw new Error('expected the seeded reel-only frame');
      const finalA = stub.putCalls[0]?.key ?? '';

      const pending = save(
        token,
        {
          rotationEnabled: true,
          frames: [uploadFrame(STAGING_B, 'Second')],
          removedReelOnlyFrameIds: [frameA.id],
        },
        env
      );
      await Promise.race([
        stagingHeld,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('staging delete never started')), 5000)
        ),
      ]);
      const res = await pending;
      const heldResolvedAtResponse = heldResolved;
      expect(res.status).toBe(200);
      const body = (await res.json()) as { photoCleanup: string };
      // Departed-key retirement completed; staging cleanup is verdict-exempt.
      expect(body.photoCleanup).toBe('complete');
      // The response returned on the injected 50ms bound, while the
      // staging delete was still held (not on the 800ms auto-release,
      // and not on any unbounded wait).
      expect(heldResolvedAtResponse).toBe(false);
      expect(Date.now() - stagingHeldAt).toBeLessThan(500);
      expect(await stub.bucket.head(finalA)).toBeNull();
    } finally {
      if (autoRelease !== undefined) clearTimeout(autoRelease);
      releaseHeld();
    }
    await new Promise((r) => setTimeout(r, 25));
    expect(stub.deleteCalls.filter((k) => k === STAGING_B)).toHaveLength(1);
  });

  it('preserves a stale Save upload staged when a concurrent publish lands mid-Save (wave 2 Critical)', async () => {
    const store = fakeStore();
    setReadCacheStore(store);
    const { token } = await signUpSession(url, 'reel-upload-stale-race@sevendays.test');
    let raceArmed = false;
    let raced = false;
    const stub = stubCommitBucket(
      { [STAGING_A]: jpeg(1024), [STAGING_C]: jpeg(1024), [FINAL_U]: jpeg(1024) },
      {
        onPut: async (key) => {
          if (!raceArmed || raced || !key.startsWith('home-reel/')) return;
          raced = true;
          // Tab B publishes U between Tab A's precheck and its transaction.
          await db.insert(homeReelFrames).values({
            position: 2,
            reelPhotoKey: FINAL_U,
            reelPhotoAlt: 'Second tab photo',
          });
        },
      }
    );
    const env = { MEDIA_BUCKET: stub.bucket };
    const seedRes = await save(
      token,
      { rotationEnabled: false, frames: [uploadFrame(STAGING_A, 'First')] },
      env
    );
    expect(seedRes.status).toBe(200);
    const frameA = ((await seedRes.json()) as AdminReelBody).frames[0];
    if (frameA?.source !== 'reel-only') throw new Error('expected the seeded reel-only frame');
    expect((await publicGet()).status).toBe(200);
    expect(store.keys()).toEqual(['/api/v1/home-reel']);
    const auditsBefore = (await auditRows()).length;
    const deletesBefore = stub.deleteCalls.length;

    raceArmed = true;
    const stale = await save(
      token,
      {
        rotationEnabled: true,
        frames: [reelOnlyFrame(frameA.id, 'First'), uploadFrame(STAGING_C, 'Tab A upload')],
      },
      env
    );
    expect(raced).toBe(true);
    expect(stale.status).toBe(400);
    const staleBody = (await stale.json()) as { details: { path: string[] }[] };
    expect(staleBody.details[0]?.path).toEqual(['removedReelOnlyFrameIds']);
    // The stale Save consumed nothing: Tab A's staging is retryable, the
    // unseen photo's file was neither promoted over nor deleted.
    expect(await stub.bucket.head(STAGING_C)).not.toBeNull();
    expect(await stub.bucket.head(FINAL_U)).not.toBeNull();
    const staleDeletes = stub.deleteCalls.slice(deletesBefore);
    expect(staleDeletes).not.toContain(STAGING_C);
    expect(staleDeletes).not.toContain(FINAL_U);
    expect((await auditRows()).length).toBe(auditsBefore);
    // Cache untouched by the rejected stale Save: no eviction requested.
    expect(store.keys()).toEqual(['/api/v1/home-reel']);
    resetReadCacheStore();
    const pub = (await (await publicGet()).json()) as { frames: { title: string | null }[] };
    expect(pub.frames.map((f) => f.title)).toEqual(['First', 'Second tab photo']);

    // After refresh the same staging key saves, retaining U; its staging
    // is deleted only now (post-commit), exactly once.
    const staff = (await (await adminGet(token)).json()) as AdminReelBody;
    const frameU = staff.frames[1];
    if (frameU?.source !== 'reel-only') throw new Error('expected the concurrent reel-only frame');
    const refreshed = await save(
      token,
      {
        rotationEnabled: true,
        frames: [
          reelOnlyFrame(frameA.id, 'First'),
          reelOnlyFrame(frameU.id, 'Second tab photo'),
          uploadFrame(STAGING_C, 'Tab A upload'),
        ],
      },
      env
    );
    expect(refreshed.status).toBe(200);
    expect(await stub.bucket.head(STAGING_C)).toBeNull();
    expect(stub.deleteCalls.filter((k) => k === STAGING_C)).toHaveLength(1);
    expect(await stub.bucket.head(FINAL_U)).not.toBeNull();
    expect((await auditRows()).length).toBe(auditsBefore + 1);
    const refreshedBody = (await refreshed.json()) as AdminReelBody;
    const frameC = refreshedBody.frames[2];
    if (frameC?.source !== 'reel-only') throw new Error('expected the refreshed upload frame');

    // Acknowledged retirement of the unseen photo, in this same test: the
    // refreshed editor (now seeing U) removes it explicitly and exactly
    // its file is retired, once.
    const acked = await save(
      token,
      {
        rotationEnabled: true,
        frames: [reelOnlyFrame(frameA.id, 'First'), reelOnlyFrame(frameC.id, 'Tab A upload')],
        removedReelOnlyFrameIds: [frameU.id],
      },
      env
    );
    expect(acked.status).toBe(200);
    expect(await stub.bucket.head(FINAL_U)).toBeNull();
    expect(stub.deleteCalls.filter((k) => k === FINAL_U)).toHaveLength(1);
    const pubAfterAck = (await (await publicGet()).json()) as { frames: { id: string }[] };
    expect(pubAfterAck.frames.map((f) => f.id)).toEqual([frameA.id, frameC.id]);
  });

  it('leaves every staging key retryable when a later upload vanishes before promotion (wave 2 Important 3)', async () => {
    const { token } = await signUpSession(url, 'reel-upload-vanish@sevendays.test');
    const stub = stubCommitBucket(
      { [STAGING_A]: jpeg(1024), [STAGING_B]: jpeg(1024) },
      { vanishOnGet: (key) => key === STAGING_B }
    );
    const env = { MEDIA_BUCKET: stub.bucket };
    const res = await save(
      token,
      {
        rotationEnabled: false,
        frames: [uploadFrame(STAGING_A, 'First'), uploadFrame(STAGING_B, 'Vanishing')],
      },
      env
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[] }[] };
    expect(body.details[0]?.path).toEqual(['frames', '1', 'stagingKey']);
    // Zero staging deletions and zero promotions: A is still retryable.
    expect(stub.putCalls).toHaveLength(0);
    expect(stub.deleteCalls).toEqual([]);
    expect(await stub.bucket.head(STAGING_A)).not.toBeNull();
    expect((await auditRows()).length).toBe(0);

    const retry = await save(
      token,
      { rotationEnabled: false, frames: [uploadFrame(STAGING_A, 'First')] },
      env
    );
    expect(retry.status).toBe(200);
    expect(await stub.bucket.head(STAGING_A)).toBeNull();
    expect(stub.deleteCalls).toEqual([STAGING_A]);
  });

  it('orders eviction and mutation before the retirement timeout failure, not just before delete release', async () => {
    const events: string[] = [];
    // Counted and captured only for the MEASURED Save (reset after setup):
    // the seed Save evicts twice (route + middleware), which must never
    // satisfy the measured ordering.
    let evictionsMeasured = 0;
    let evictionsAtFailure = -1;
    let keysAtFailure: string[] | null = null;
    const store = fakeStore(() => {
      evictionsMeasured += 1;
      events.push('evict');
    });
    setReadCacheStore(store);
    const { token } = await signUpSession(url, 'reel-upload-slow-retire@sevendays.test');
    let releaseHeld: (() => void) | null = null;
    let markHeldStarted: (() => void) | null = null;
    let heldKey = '';
    let heldResolved = false;
    let heldAt = 0;
    const heldStarted = new Promise<void>((r) => {
      markHeldStarted = r;
    });
    const heldGate = new Promise<void>((r) => {
      releaseHeld = () => {
        heldResolved = true;
        r();
      };
    });
    const stub = stubCommitBucket(
      { [STAGING_A]: jpeg(1024), [STAGING_B]: jpeg(1024) },
      {
        holdDelete: async (key) => {
          if (!key.startsWith('home-reel/') || heldKey) return;
          heldKey = key;
          heldAt = Date.now();
          markHeldStarted?.();
          await heldGate;
        },
      }
    );
    const env = { MEDIA_BUCKET: stub.bucket, MEDIA_RETIRE_TIMEOUT_MS: 50 };
    const seedRes = await save(
      token,
      {
        rotationEnabled: false,
        frames: [uploadFrame(STAGING_A, 'First'), uploadFrame(STAGING_B, 'Second')],
      },
      env
    );
    expect(seedRes.status).toBe(200);
    const seedBody = (await seedRes.json()) as AdminReelBody;
    const seedA = seedBody.frames[0];
    const seedB = seedBody.frames[1];
    if (seedA?.source !== 'reel-only' || seedB?.source !== 'reel-only') {
      throw new Error('expected two seeded reel-only frames');
    }
    const finalA = stub.putCalls[0]?.key ?? '';
    const finalB = stub.putCalls[1]?.key ?? '';
    expect((await publicGet()).status).toBe(200);
    expect(store.keys()).toEqual(['/api/v1/home-reel']);
    // Clear the seed Save's route + middleware evictions and any setup
    // lines: only the measured Save's ordering may satisfy the proof.
    events.length = 0;
    evictionsMeasured = 0;
    const auditsBefore = (await auditRows()).length;
    const deletesBefore = stub.deleteCalls.length;
    const readsBefore = stub.headCalls.length + stub.getCalls.length;

    const lines: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      const line = String(args[0]);
      lines.push(line);
      if (line.includes('"admin_mutation"') && !events.includes('mutation')) {
        events.push('mutation');
      }
      if (
        line.includes('"media_failure"') &&
        line.includes('"retire"') &&
        line.includes('"delete_failed"') &&
        !events.includes('retire-failure')
      ) {
        // Capture SYNCHRONOUSLY at the timeout failure: in-process
        // requests drain the route continuation and the middleware in the
        // same microtask turn, so any later tick cannot distinguish a
        // correct order from eviction-after-timeout.
        evictionsAtFailure = evictionsMeasured;
        keysAtFailure = store.keys();
        events.push('retire-failure');
      }
    });
    let status = 0;
    let cleanup: string | undefined;
    let heldResolvedAtResponse = true;
    try {
      const pending = save(
        token,
        {
          rotationEnabled: true,
          frames: [],
          removedReelOnlyFrameIds: [seedA.id, seedB.id],
        },
        env
      );
      await Promise.race([
        heldStarted,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('held delete never started')), 5000)
        ),
      ]);
      // Wait for the injected 50ms TIMEOUT FAILURE itself (the retire
      // media_failure line), not merely an eviction poll: eviction and the
      // mutation line must already be recorded when the timeout fires. A
      // cleanup awaited before them cannot satisfy this ordering even
      // though the route's middleware evicts again after the response.
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline && !events.includes('retire-failure')) {
        await new Promise((r) => setTimeout(r, 5));
      }
      expect(events).toContain('retire-failure');
      expect(heldResolved).toBe(false);
      const evictAt = events.indexOf('evict');
      const mutationAt = events.indexOf('mutation');
      const failureAt = events.indexOf('retire-failure');
      expect(evictAt).toBeGreaterThanOrEqual(0);
      expect(mutationAt).toBeGreaterThanOrEqual(0);
      expect(evictAt).toBeLessThan(failureAt);
      expect(mutationAt).toBeLessThan(failureAt);
      // The measured Save's public eviction had ALREADY applied when the
      // injected 50ms timeout failure fired (captured synchronously above);
      // eviction-after-timeout fails here even though the middleware would
      // empty the store by the time the response resolves.
      expect(keysAtFailure).not.toBeNull();
      expect(keysAtFailure).toEqual([]);
      expect(evictionsAtFailure).toBeGreaterThan(0);
      expect((await auditRows()).length).toBe(auditsBefore + 1);
      const res = await pending;
      heldResolvedAtResponse = heldResolved;
      status = res.status;
      cleanup = ((await res.json()) as { photoCleanup?: string }).photoCleanup;
    } finally {
      spy.mockRestore();
      releaseHeld?.();
    }
    expect(status).toBe(200);
    expect(cleanup).toBe('unconfirmed');
    // The 50ms injectable bound fired while the delete was still held.
    expect(heldResolvedAtResponse).toBe(false);
    expect(Date.now() - heldAt).toBeLessThan(500);
    expect([finalA, finalB]).toContain(heldKey);
    const otherKey = heldKey === finalA ? finalB : finalA;
    // No service recheck/retry through release: no HEAD/GET or extra
    // delete arrives after the timeout failure was observed.
    const readsAtFailure = stub.headCalls.length + stub.getCalls.length;
    expect(readsAtFailure).toBe(readsBefore);
    await new Promise((r) => setTimeout(r, 25));
    expect(stub.headCalls.length + stub.getCalls.length).toBe(readsBefore);
    const retirementCalls = stub.deleteCalls
      .slice(deletesBefore)
      .filter((k) => k.startsWith('home-reel/'));
    expect([...retirementCalls].sort()).toEqual([finalA, finalB].sort());
    expect(stub.deleteCalls.filter((k) => k === heldKey)).toHaveLength(1);
    // Actual deletion (not call-list membership) for the other key; this
    // inspection read happens after the no-recheck count above.
    expect(await stub.bucket.head(otherKey)).toBeNull();
    expect(await (await publicGet()).json()).toEqual({ rotationEnabled: true, frames: [] });
    const parsed = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
    const retire = parsed.filter((l) => l.evt === 'media_failure' && l.op === 'retire');
    expect(retire).toHaveLength(1);
    const mutations = parsed.filter((l) => l.evt === 'admin_mutation' && l.entity === 'home-reel');
    expect(mutations).toHaveLength(1);
  });
});

describe('per-photo framing through the audited Save (#383)', () => {
  const STAGING = 'tmp/00000000-0000-4000-8000-000000000201.jpg';
  const jpeg = (size = 10) => ({ size, contentType: 'image/jpeg' });
  const framingOf = (body: { frames: { framing?: Framing }[] }) =>
    body.frames.map((f) => f.framing);

  it('preserves old rows and rejects partial storage', async () => {
    const { token } = await signUpSession(url, 'reel-framing-legacy@sevendays.test');
    // Pre-framing rows: a Gallery pick and a reel-only upload inserted
    // directly, exactly as #382 left them.
    await db.insert(homeReelFrames).values({ position: 1, galleryPhotoId: fx.photoA });
    await db.insert(homeReelFrames).values({
      position: 2,
      reelPhotoKey: 'home-reel/legacy-frame.jpg',
      reelPhotoAlt: 'Legacy upload',
    });

    const pub = (await (await publicGet()).json()) as { frames: Record<string, unknown>[] };
    expect(pub.frames).toHaveLength(2);
    for (const frame of pub.frames) expect(frame).not.toHaveProperty('framing');
    const staff = (await (await adminGet(token)).json()) as { frames: Record<string, unknown>[] };
    expect(staff.frames).toHaveLength(2);
    for (const frame of staff.frames) expect(frame).not.toHaveProperty('framing');

    // Through Drizzle: all three null OR all three present and in range.
    await db.delete(homeReelFrames);
    const insert = (values: Record<string, unknown>) =>
      db
        .insert(homeReelFrames)
        .values(values as never)
        .returning();
    const invalid: Record<string, unknown>[] = [
      { focusX: 0.5 },
      { focusX: 0.5, focusY: 0.5 },
      { focusX: 0.5, focusY: 0.5, zoomTicks: 19 },
      { focusX: 0.5, focusY: 0.5, zoomTicks: 61 },
      { focusX: -0.01, focusY: 0.5, zoomTicks: 20 },
      { focusX: 1.01, focusY: 0.5, zoomTicks: 20 },
      { focusX: 0.5, focusY: 1.01, zoomTicks: 20 },
    ];
    for (const values of invalid) {
      await expect(insert({ position: 1, galleryPhotoId: fx.photoA, ...values })).rejects.toThrow();
    }
    const [unframed] = await insert({ position: 1, galleryPhotoId: fx.photoA });
    expect(unframed).toMatchObject({ focusX: null, focusY: null, zoomTicks: null });
    const [framed] = await insert({
      position: 2,
      galleryPhotoId: fx.photoB,
      focusX: 0,
      focusY: 1,
      zoomTicks: 60,
    });
    expect(framed).toMatchObject({ focusX: 0, focusY: 1, zoomTicks: 60 });
  });

  it('binds by photo across promotion and reorder', async () => {
    const evictions: string[][] = [];
    const store = fakeStore((paths) => evictions.push(paths));
    setReadCacheStore(store);
    const { token } = await signUpSession(url, 'reel-framing-bind@sevendays.test');
    const stub = stubCommitBucket({ [STAGING]: jpeg(1024) });
    const env = { MEDIA_BUCKET: stub.bucket };
    const auditsBefore = (await auditRows()).length;

    const first = await save(
      token,
      {
        rotationEnabled: false,
        frames: [
          { ...gal(fx.photoA), framing: framingA },
          { ...uploadFrame(STAGING, 'Staged'), framing: framingB },
        ],
      },
      env
    );
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as AdminReelBody & { photoCleanup: string };
    expect(framingOf(firstBody)).toEqual([framingA, framingB]);
    const uploadId = firstBody.frames[1]?.id ?? '';
    const uploadUrl = firstBody.frames[1]?.photoUrl ?? '';
    const uploadKey = stub.putCalls[0]?.key ?? '';
    expect((await auditRows()).length).toBe(auditsBefore + 1);
    expect(evictions.flat()).toContain('/api/v1/home-reel');

    // Reverse the order through the saved reel-only ID and flip rotation.
    // The staged upload is now retained by id, the Gallery pick by photo.
    const second = await save(
      token,
      {
        rotationEnabled: true,
        frames: [
          { ...reelOnlyFrame(uploadId, 'Staged'), framing: framingB },
          { ...gal(fx.photoA), framing: framingA },
        ],
      },
      env
    );
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as AdminReelBody;
    expect(framingOf(secondBody)).toEqual([framingB, framingA]);
    expect(secondBody.frames[0]?.id).toBe(uploadId);
    expect(secondBody.frames[0]?.photoUrl).toBe(uploadUrl);
    expect(stub.putCalls).toHaveLength(1);
    // Only the consumed staging object is deleted; the retained frame's
    // final object is never touched.
    expect(stub.deleteCalls).toEqual([STAGING]);
    expect((await auditRows()).length).toBe(auditsBefore + 2);
    for (const body of [firstBody, secondBody]) {
      const text = JSON.stringify(body);
      expect(text).not.toContain('reelPhotoKey');
      expect(text).not.toContain('r2Key');
      expect(text).not.toContain('tmp/');
    }
    expect(await stub.bucket.head(uploadKey)).not.toBeNull();

    // Both GETs round-trip the stored triples in position order.
    const staffGet = (await (await adminGet(token)).json()) as AdminReelBody;
    expect(framingOf(staffGet)).toEqual([framingB, framingA]);
    const publicGetBody = (await (await publicGet()).json()) as {
      frames: { framing?: Framing }[];
    };
    expect(framingOf(publicGetBody)).toEqual([framingB, framingA]);

    // Hide the Gallery photo: staff keeps its framing, public omits the row.
    expect((await putPhoto(token, fx.photoA, { isActive: false })).status).toBe(200);
    const staffHidden = (await (await adminGet(token)).json()) as AdminReelBody;
    expect(framingOf(staffHidden)).toEqual([framingB, framingA]);
    const publicHidden = (await (await publicGet()).json()) as {
      frames: { framing?: Framing }[];
    };
    expect(framingOf(publicHidden)).toEqual([framingB]);
    expect((await putPhoto(token, fx.photoA, { isActive: true })).status).toBe(200);
    const publicRestored = (await (await publicGet()).json()) as {
      frames: { framing?: Framing }[];
    };
    expect(framingOf(publicRestored)).toEqual([framingB, framingA]);
  });

  it('distinguishes omission from reset', async () => {
    const { token } = await signUpSession(url, 'reel-framing-omit@sevendays.test');
    const stub = stubCommitBucket({ [STAGING]: jpeg(1024) });
    const env = { MEDIA_BUCKET: stub.bucket };
    expect(
      (
        await save(
          token,
          { rotationEnabled: false, frames: [{ ...gal(fx.photoA), framing: framingA }] },
          env
        )
      ).status
    ).toBe(200);

    // An older #382-shaped tab loaded when A carried `a`; a newer framing
    // Save lands between its preflight snapshot and its transaction.
    // Omitted framing must retain the LOCKED value, not the stale snapshot.
    let raced = false;
    const racedStub = stubCommitBucket(
      { [STAGING]: jpeg(1024) },
      {
        onPut: async () => {
          if (raced || !('focusX' in homeReelFrames)) return;
          raced = true;
          await db
            .update(homeReelFrames)
            .set({ focusX: framingB.x, focusY: framingB.y, zoomTicks: 60 })
            .where(eq(homeReelFrames.galleryPhotoId, fx.photoA));
        },
      }
    );
    const reorder = await save(
      token,
      { rotationEnabled: false, frames: [uploadFrame(STAGING, 'New'), gal(fx.photoA)] },
      { MEDIA_BUCKET: racedStub.bucket }
    );
    expect(reorder.status).toBe(200);
    const reorderBody = (await reorder.json()) as AdminReelBody;
    expect(raced).toBe(true);
    expect(reorderBody.frames[1]?.framing).toEqual(framingB);
    const uploadId = reorderBody.frames[0]?.id ?? '';

    // null resets only that frame; the neighbor keeps its framed value.
    const reset = await save(
      token,
      {
        rotationEnabled: false,
        frames: [
          { ...gal(fx.photoA), framing: null },
          { ...gal(fx.photoB), framing: framingA },
        ],
        removedReelOnlyFrameIds: [uploadId],
      },
      env
    );
    expect(reset.status).toBe(200);
    const resetBody = (await reset.json()) as AdminReelBody;
    expect(resetBody.frames[0]).not.toHaveProperty('framing');
    expect(resetBody.frames[1]?.framing).toEqual(framingA);

    // Remove A, then re-add the same Gallery id in a later Save: no framing.
    expect(
      (await save(token, { rotationEnabled: false, frames: [gal(fx.photoB)] }, env)).status
    ).toBe(200);
    const readd = await save(token, { rotationEnabled: false, frames: [gal(fx.photoA)] }, env);
    expect(readd.status).toBe(200);
    const readdBody = (await readd.json()) as AdminReelBody;
    expect(readdBody.frames[0]).not.toHaveProperty('framing');
  });

  it('omitted framing on a retained upload keeps the newer locked value', async () => {
    const { token } = await signUpSession(url, 'reel-framing-omit-upload@sevendays.test');
    const stub = stubCommitBucket({ [STAGING]: jpeg(1024) });
    const env = { MEDIA_BUCKET: stub.bucket };
    const first = await save(
      token,
      {
        rotationEnabled: false,
        frames: [{ ...uploadFrame(STAGING, 'Retained'), framing: framingA }],
      },
      env
    );
    expect(first.status).toBe(200);
    const uploadId = ((await first.json()) as AdminReelBody).frames[0]?.id ?? '';
    expect(uploadId).not.toBe('');
    // A newer tab changes the retained upload's crop to B.
    const newer = await save(
      token,
      {
        rotationEnabled: false,
        frames: [{ ...reelOnlyFrame(uploadId, 'Retained'), framing: framingB }],
      },
      env
    );
    expect(newer.status).toBe(200);
    // An older tab (seeded when the upload carried A) reorders and omits the
    // framing key: the server must retain the NEWER locked value, never
    // reset to the stale seed or to the default.
    const older = await save(
      token,
      {
        rotationEnabled: false,
        frames: [gal(fx.photoA), reelOnlyFrame(uploadId, 'Retained')],
      },
      env
    );
    expect(older.status).toBe(200);
    const olderBody = (await older.json()) as AdminReelBody;
    const retained = olderBody.frames.find((frame) => frame.id === uploadId);
    expect(retained?.framing).toEqual(framingB);
  });

  it('does not publish a failed crop', async () => {
    const { token } = await signUpSession(url, 'reel-framing-failed@sevendays.test');
    const stub = stubCommitBucket({ [STAGING]: jpeg(1024) });
    const env = { MEDIA_BUCKET: stub.bucket };

    // Invalid zoom rejects at the offending frame before any promotion.
    const invalid = await save(
      token,
      {
        rotationEnabled: false,
        frames: [
          uploadFrame(STAGING, 'Unused'),
          { ...gal(fx.photoA), framing: { ...framingA, zoom: 1.01 } },
        ],
      },
      env
    );
    expect(invalid.status).toBe(400);
    const invalidBody = (await invalid.json()) as { details: { path: string[] }[] };
    expect(invalidBody.details[0]?.path).toEqual(['frames', 1, 'framing', 'zoom']);
    expect(stub.putCalls).toEqual([]);

    // A forced audit failure on a crop + reorder + toggle rolls everything
    // back: same public/staff reads, audit count, files, and no eviction.
    const store = fakeStore();
    setReadCacheStore(store);
    expect(
      (
        await save(
          token,
          {
            rotationEnabled: false,
            frames: [{ ...gal(fx.photoA), framing: framingA }, gal(fx.photoB)],
          },
          env
        )
      ).status
    ).toBe(200);
    expect((await publicGet()).status).toBe(200);
    const beforePublic = await (await publicGet()).json();
    const beforeStaff = await (await adminGet(token)).json();
    const auditsBefore = (await auditRows()).length;
    mockedWriteAuditRow.mockRejectedValueOnce(new Error('forced audit failure'));
    const failed = await save(
      token,
      {
        rotationEnabled: true,
        frames: [
          { ...gal(fx.photoB), framing: framingB },
          { ...gal(fx.photoA), framing: { ...framingA, zoom: 2 } },
        ],
      },
      env
    );
    expect(failed.status).toBe(500);
    expect((await auditRows()).length).toBe(auditsBefore);
    expect(store.keys()).toEqual(['/api/v1/home-reel']);
    resetReadCacheStore();
    expect(await (await publicGet()).json()).toEqual(beforePublic);
    expect(await (await adminGet(token)).json()).toEqual(beforeStaff);
    expect(stub.putCalls).toEqual([]);
    expect(stub.deleteCalls).toEqual([]);

    // A committed `unconfirmed` cleanup still returns the new framing and
    // evicts the public read.
    const store2 = fakeStore();
    setReadCacheStore(store2);
    const failedKeys: string[] = [];
    const stub2 = stubCommitBucket(
      { [STAGING]: jpeg(1024) },
      {
        failDelete: (key) => {
          if (!key.startsWith('home-reel/') || failedKeys.length > 0) return false;
          failedKeys.push(key);
          return true;
        },
      }
    );
    const env2 = { MEDIA_BUCKET: stub2.bucket };
    const seeded = await save(
      token,
      {
        rotationEnabled: false,
        frames: [{ ...uploadFrame(STAGING, 'Retiring'), framing: framingB }],
      },
      env2
    );
    expect(seeded.status).toBe(200);
    const seededId = ((await seeded.json()) as AdminReelBody).frames[0]?.id ?? '';
    expect((await publicGet()).status).toBe(200);
    const res = await save(
      token,
      {
        rotationEnabled: true,
        frames: [{ ...gal(fx.photoA), framing: framingA }],
        removedReelOnlyFrameIds: [seededId],
      },
      env2
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as AdminReelBody & { photoCleanup: string };
    expect(body.photoCleanup).toBe('unconfirmed');
    expect(body.frames[0]?.framing).toEqual(framingA);
    expect(store2.keys()).toEqual([]);
  });

  it('does not touch media when reframing', async () => {
    const { token } = await signUpSession(url, 'reel-framing-media@sevendays.test');
    const galleryKey = 'gallery/aaaaaaaa-0000-4000-8000-000000000001.jpg';
    const stub = stubCommitBucket({ [galleryKey]: jpeg(10) });
    const env = { MEDIA_BUCKET: stub.bucket };
    const seeded = await save(token, { rotationEnabled: false, frames: [gal(fx.photoA)] }, env);
    expect(seeded.status).toBe(200);
    const beforeUrl = ((await seeded.json()) as AdminReelBody).frames[0]?.photoUrl;
    const galleryBefore = (await db.select().from(galleryPhotos)).sort((a, b) =>
      a.id.localeCompare(b.id)
    );

    const reframed = await save(
      token,
      { rotationEnabled: false, frames: [{ ...gal(fx.photoA), framing: framingA }] },
      env
    );
    expect(reframed.status).toBe(200);
    const reframedBody = (await reframed.json()) as AdminReelBody;
    expect(reframedBody.frames[0]?.framing).toEqual(framingA);
    expect(reframedBody.frames[0]?.photoUrl).toBe(beforeUrl);
    // No media PUT/delete, and the Gallery rows (r2Key included) are untouched.
    expect(stub.putCalls).toEqual([]);
    expect(stub.deleteCalls).toEqual([]);
    const galleryAfter = (await db.select().from(galleryPhotos)).sort((a, b) =>
      a.id.localeCompare(b.id)
    );
    expect(galleryAfter).toEqual(galleryBefore);
    expect(galleryAfter.map((row) => row.r2Key)).toEqual(galleryBefore.map((row) => row.r2Key));
    expect(await stub.bucket.head(galleryKey)).not.toBeNull();
  });
});
