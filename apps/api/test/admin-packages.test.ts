import {
  auditLog,
  frames,
  images,
  packageInclusionAttires,
  packageInclusions,
  servicePackages,
} from '@sevendays/db';
import type { ServicePackageRead } from '@sevendays/types';
import { eq, inArray } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index.js';
import { signUpSession } from './helpers/auth.js';
import { createTestDb } from './helpers/db.js';
import { testEnv } from './helpers/env.js';
import type { FixtureIds } from './helpers/fixtures.js';
import { loadFixtures } from './helpers/fixtures.js';
import { stubCommitBucket } from './helpers/r2-stub.js';
import { truncateAll } from './helpers/truncate.js';

const url = process.env.TEST_DATABASE_URL as string;
const db = createTestDb(url);
let ids: FixtureIds;

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

const authed = async (method: string, path: string, email: string, body?: unknown) => {
  const { token } = await signUpSession(url, email);
  return app.request(
    path,
    {
      method,
      headers: { 'content-type': 'application/json', ...bearer(token) },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    testEnv(url)
  );
};

const save = (overrides: Record<string, unknown> = {}) => ({
  name: 'Deluxe Package',
  description: 'The full graduation set.',
  priceCents: 150000,
  durationMinutes: null,
  isActive: true,
  isFeatured: false,
  frames: [{ id: 'frame-1' }],
  inclusions: [
    {
      kind: 'framed_picture',
      quantity: 1,
      printSizeId: ids.printSize11x14,
      frameId: 'frame-1',
      attireIds: [ids.attireFilipiniana, ids.attireExecutive],
      description: 'The framed 11x14',
    },
    {
      kind: 'print',
      quantity: 4,
      printSizeId: ids.printSize2R,
      attireIds: [ids.attireToga],
      description: null,
    },
  ],
  ...overrides,
});

// The full-object PUT payload for the fixture package (its current fields).
const put = (overrides: Record<string, unknown> = {}) =>
  save({
    name: 'Combined Package',
    description: 'Framed picture with prints and privileges',
    priceCents: 150000,
    slug: 'combined-package',
    ...overrides,
  });

beforeEach(async () => {
  await truncateAll(db);
  ids = await loadFixtures(db);
});

describe('package admin reads', () => {
  it('GET / lists ALL rows including the deactivated fixture, full composition, resolved null cover', async () => {
    const res = await authed(
      'GET',
      '/api/v1/admin/service-packages',
      'admin-pkg-list@sevendays.test'
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      slug: string;
      isActive: boolean;
      coverImageUrl: string | null;
      coverImageKey?: string;
      inclusions: unknown[];
      frames: unknown[];
    }[];
    expect(body).toHaveLength(3);
    const retired = body.find((p) => p.slug === 'retired-package');
    expect(retired?.isActive).toBe(false);
    expect(retired?.inclusions).toHaveLength(0);
    const combined = body.find((p) => p.slug === 'combined-package');
    expect(combined?.inclusions).toHaveLength(4);
    expect(combined?.frames).toHaveLength(1);
    expect(combined?.coverImageUrl).toBeNull();
    expect('coverImageKey' in (combined ?? {})).toBe(false);
  });

  it('GET /:id returns the assembled read', async () => {
    const res = await authed(
      'GET',
      `/api/v1/admin/service-packages/${ids.packageCombined}`,
      'admin-pkg-get@sevendays.test'
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; slug: string };
    expect(body.id).toBe(ids.packageCombined);
    expect(body.slug).toBe('combined-package');
  });

  it('GET /:id unknown → the per-entity 404', async () => {
    const res = await authed(
      'GET',
      '/api/v1/admin/service-packages/00000000-0000-4000-8000-000000000000',
      'admin-pkg-404@sevendays.test'
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Package not found.' });
  });
});

describe('the atomic package save, create', () => {
  it('POST full save → 201; slug generated, frames renumbered, inclusions in array order, junctions in attire order', async () => {
    const res = await authed(
      'POST',
      '/api/v1/admin/service-packages',
      'admin-pkg-post@sevendays.test',
      save()
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      id: string;
      slug: string;
      coverImageUrl: string | null;
      frames: { id: string; frameNumber: number }[];
      inclusions: { kind: string; attires: { name: string }[] }[];
    };
    expect(body.slug).toBe('deluxe-package');
    expect(body.coverImageUrl).toBeNull();
    expect(body.frames).toHaveLength(1);
    expect(body.frames[0]?.frameNumber).toBe(1);
    expect(body.inclusions[0]?.kind).toBe('framed_picture');
    expect(body.inclusions[1]?.kind).toBe('print');
    expect(body.inclusions[0]?.attires.map((a) => a.name)).toEqual(['Filipiniana', 'Executive']);
  });

  it('POST name collision → 400 with the name field detail', async () => {
    const res = await authed(
      'POST',
      '/api/v1/admin/service-packages',
      'admin-pkg-dup@sevendays.test',
      save({ name: 'Combined Package' })
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[]; message: string }[] };
    expect(body.details).toEqual([{ path: ['name'], message: 'already in use' }]);
  });

  it('POST a different name that slugs identically → 400 with the SLUG field detail (the OR pre-check names the field that clashed)', async () => {
    await authed(
      'POST',
      '/api/v1/admin/service-packages',
      'admin-pkg-slug-a@sevendays.test',
      save()
    );
    // 'deluxe package' is a distinct NAME but slugifies to the SAME
    // 'deluxe-package', the pre-check's OR query finds the row and names
    // the slug (the true 23505 race is the same vocabulary through
    // guardUnique, unit-proven in admin-shared.test.ts).
    const res = await authed(
      'POST',
      '/api/v1/admin/service-packages',
      'admin-pkg-slug-b@sevendays.test',
      save({ name: 'deluxe package' })
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[]; message: string }[] };
    expect(body.details).toEqual([{ path: ['slug'], message: 'already in use' }]);
  });

  it('POST with an unknown printSizeId → 400 AND nothing written (no partial junction writes)', async () => {
    const res = await authed(
      'POST',
      '/api/v1/admin/service-packages',
      'admin-pkg-badref@sevendays.test',
      save({
        inclusions: [
          {
            kind: 'print',
            quantity: 1,
            printSizeId: '00000000-0000-4000-8000-000000000000',
            attireIds: [ids.attireToga],
            description: null,
          },
        ],
      })
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[]; message: string }[] };
    expect(body.details[0]?.path).toEqual(['inclusions']);
    expect(body.details[0]?.message).toContain('00000000-0000-4000-8000-000000000000');
    const [frameRows, inclusionRows] = await Promise.all([
      db.select({ id: frames.id }).from(frames),
      db.select({ id: packageInclusions.id }).from(packageInclusions),
    ]);
    expect(frameRows).toHaveLength(2); // the fixtures' only frames
    expect(inclusionRows).toHaveLength(5); // the fixtures' only inclusions
    const saved = await db
      .select({ id: servicePackages.id })
      .from(servicePackages)
      .where(eq(servicePackages.name, 'Deluxe Package'));
    expect(saved).toHaveLength(0);
  });

  it('anonymous POST with a validation-bait body → the 401 envelope BEFORE validation', async () => {
    const res = await app.request(
      '/api/v1/admin/service-packages',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ priceCents: -1 }),
      },
      testEnv(url)
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Authentication required.' });
  });
});

describe('the atomic package save, update', () => {
  it('PUT reorders frames and inclusions, array order becomes frameNumber/position, children rewritten', async () => {
    const res = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageCombined}`,
      'admin-pkg-put@sevendays.test',
      put({
        frames: [{ id: 'fr-new-a' }, { id: 'fr-new-b' }],
        inclusions: [
          {
            kind: 'framed_picture',
            quantity: 1,
            printSizeId: ids.printSize11x14,
            frameId: 'fr-new-b',
            attireIds: [ids.attireExecutive, ids.attireFilipiniana],
            description: 'Moved frame',
          },
          {
            kind: 'framed_picture',
            quantity: 1,
            printSizeId: ids.printSize11x14,
            frameId: 'fr-new-a',
            attireIds: [ids.attireToga],
            description: null,
          },
          {
            kind: 'privilege',
            quantity: null,
            printSizeId: null,
            attireIds: [],
            description: 'High Resolution soft copies',
          },
        ],
      })
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      frames: { frameNumber: number }[];
      inclusions: { kind: string; frameId: string | null; attires: { name: string }[] }[];
    };
    expect(body.frames.map((f) => f.frameNumber)).toEqual([1, 2]);
    expect(body.inclusions.map((i) => i.kind)).toEqual([
      'framed_picture',
      'framed_picture',
      'privilege',
    ]);
    expect(body.inclusions[0]?.attires.map((a) => a.name)).toEqual(['Executive', 'Filipiniana']);
    expect(body.inclusions[2]?.attires).toEqual([]);
    // children were REWRITTEN, the two framed inclusions ride fresh frame ids
    expect(body.inclusions[0]?.frameId).not.toBeNull();
    expect(body.inclusions[1]?.frameId).not.toBeNull();
    expect(body.inclusions[0]?.frameId).not.toBe(body.inclusions[1]?.frameId);
  });

  it('PUT slug taken by another row → 400 with the slug field detail', async () => {
    const res = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'admin-pkg-slugtaken@sevendays.test',
      // The name is pinned back to the target's own: put()'s defaults are the
      // COMBINED fixture's fields, so the builder default would make this a
      // BOTH-clash PUT and the name pre-check would win. The case under test
      // is the pure slug clash.
      put({ name: 'Simple Package', slug: 'combined-package' })
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[]; message: string }[] };
    expect(body.details).toEqual([{ path: ['slug'], message: 'already in use' }]);
  });

  it('PUT slug failing the format → 400 with the slug field detail', async () => {
    const res = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'admin-pkg-slugfmt@sevendays.test',
      put({ slug: 'Simple Package!' })
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[]; message: string }[] };
    expect(body.details[0]?.path).toEqual(['slug']);
  });

  it('the old slug 404s publicly after a PUT rename, through the EXISTING public route', async () => {
    const created = await authed(
      'POST',
      '/api/v1/admin/service-packages',
      'admin-pkg-slugmove@sevendays.test',
      save({ name: 'Fresh Package' })
    );
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { id: string };
    const publicBefore = await app.request(
      '/api/v1/service-packages/fresh-package',
      undefined,
      testEnv(url)
    );
    expect(publicBefore.status).toBe(200);
    const renamed = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${createdBody.id}`,
      'admin-pkg-slugmove2@sevendays.test',
      save({ name: 'Fresh Package', slug: 'renamed-package' })
    );
    expect(renamed.status).toBe(200);
    const publicOld = await app.request(
      '/api/v1/service-packages/fresh-package',
      undefined,
      testEnv(url)
    );
    expect(publicOld.status).toBe(404);
    expect(await publicOld.json()).toEqual({ error: 'Package not found.' });
    const publicNew = await app.request(
      '/api/v1/service-packages/renamed-package',
      undefined,
      testEnv(url)
    );
    expect(publicNew.status).toBe(200);
  });

  it('PUT with an unknown reference → 400 AND the whole save rolled back (entity fields included)', async () => {
    const res = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'admin-pkg-rollback@sevendays.test',
      put({
        name: 'Simple Package Renamed',
        slug: 'simple-package',
        inclusions: [
          {
            kind: 'print',
            quantity: 2,
            printSizeId: '00000000-0000-4000-8000-000000000000',
            attireIds: [ids.attireToga],
            description: null,
          },
        ],
      })
    );
    expect(res.status).toBe(400);
    const rows = await db
      .select({ name: servicePackages.name })
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageSimple));
    expect(rows[0]?.name).toBe('Simple Package'); // the rename rolled back too
    const inclusions = await db
      .select({ id: packageInclusions.id })
      .from(packageInclusions)
      .where(eq(packageInclusions.servicePackageId, ids.packageSimple));
    expect(inclusions).toHaveLength(1); // the original inclusion survives
  });

  it('the old junction rows are gone after a rewrite (junction pairs match the payload)', async () => {
    await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageCombined}`,
      'admin-pkg-junctions@sevendays.test',
      put({
        inclusions: [
          {
            kind: 'privilege',
            quantity: null,
            printSizeId: null,
            attireIds: [],
            description: 'High Resolution soft copies',
          },
        ],
        frames: [],
      })
    );
    const inclusionRows = await db
      .select({ id: packageInclusions.id })
      .from(packageInclusions)
      .where(eq(packageInclusions.servicePackageId, ids.packageCombined));
    expect(inclusionRows).toHaveLength(1);
    const junctions = await db
      .select({ id: packageInclusionAttires.id })
      .from(packageInclusionAttires)
      .where(
        inArray(
          packageInclusionAttires.inclusionId,
          inclusionRows.map((r) => r.id)
        )
      );
    // The cascaded rewrite left zero junction rows for the one remaining
    // (privilege) inclusion, the fixture's framed/print pairs are gone.
    expect(junctions).toHaveLength(0);
  });
});

describe('the package cover lifecycle (commit-verified through ticket 02)', () => {
  const STAGING = 'tmp/00000000-0000-4000-8000-000000000000.jpg';
  const BASE = 'https://pub-test.r2.dev';

  const withBucket = () => {
    const stub = stubCommitBucket({ [STAGING]: { size: 1024, contentType: 'image/jpeg' } });
    return { stub, env: { ...testEnv(url), MEDIA_BUCKET: stub.bucket } };
  };

  const putCover = async (email: string, cover: unknown, env: Record<string, unknown>) =>
    app.request(
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${(await signUpSession(url, email)).token}`,
        },
        body: JSON.stringify(
          cover === 'ABSENT'
            ? {
                name: 'Simple Package',
                description: 'Prints only',
                priceCents: 90000,
                slug: 'simple-package',
                isActive: true,
                isFeatured: false,
                durationMinutes: null,
                frames: [],
                inclusions: [],
              }
            : {
                name: 'Simple Package',
                description: 'Prints only',
                priceCents: 90000,
                slug: 'simple-package',
                isActive: true,
                isFeatured: false,
                durationMinutes: null,
                frames: [],
                inclusions: [],
                coverImageKey: cover,
              }
        ),
      },
      env
    );

  it('PUT with a staging key binds it, HEAD-verified, promoted to covers/, staging deleted, URL resolved', async () => {
    const { stub, env } = withBucket();
    const res = await putCover('admin-cover-bind@sevendays.test', STAGING, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { coverImageUrl: string | null };
    expect(body.coverImageUrl).toMatch(/^https:\/\/pub-test\.r2\.dev\/covers\/[0-9a-f-]{36}\.jpg$/);
    expect(stub.putCalls).toHaveLength(1);
    expect(stub.putCalls[0]?.key).toBe((body.coverImageUrl ?? '').replace(`${BASE}/`, ''));
    expect(stub.deleteCalls).toEqual([STAGING]);
  });

  it('PUT null clears the cover, and the replaced object is deleted only after the save', async () => {
    const { stub, env } = withBucket();
    const bound = await putCover('admin-cover-clear-a@sevendays.test', STAGING, env);
    expect(bound.status).toBe(200);
    const finalKey = (
      ((await bound.json()) as { coverImageUrl: string }).coverImageUrl ?? ''
    ).replace(`${BASE}/`, '');
    const cleared = await putCover('admin-cover-clear-b@sevendays.test', null, env);
    expect(cleared.status).toBe(200);
    expect(((await cleared.json()) as { coverImageUrl: string | null }).coverImageUrl).toBeNull();
    expect(stub.deleteCalls).toEqual([STAGING, finalKey]);
  });

  it('PUT without the field leaves the cover unchanged (absent = unchanged)', async () => {
    const { stub, env } = withBucket();
    const res = await putCover('admin-cover-absent@sevendays.test', 'ABSENT', env);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { coverImageUrl: string | null }).coverImageUrl).toBeNull();
    expect(stub.putCalls).toEqual([]);
  });

  it('PUT without the field leaves a BOUND cover unchanged (absent = unchanged at a non-null pre-state)', async () => {
    // #137 T6 minor: absent-unchanged was pinned only at the null pre-state.
    // Bind a real cover first, then PUT the package with the field absent:
    // the stored final key survives, no re-promote, no delete of the bound
    // object (presence-encoding makes "changed" structural).
    const { stub, env } = withBucket();
    const bound = await putCover('admin-cover-absent2-a@sevendays.test', STAGING, env);
    expect(bound.status).toBe(200);
    const boundUrl = ((await bound.json()) as { coverImageUrl: string }).coverImageUrl;
    expect(boundUrl).toMatch(/^https:\/\/pub-test\.r2\.dev\/covers\//);
    const res = await putCover('admin-cover-absent2-b@sevendays.test', 'ABSENT', env);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { coverImageUrl: string | null }).coverImageUrl).toBe(boundUrl);
    expect(stub.putCalls).toHaveLength(1); // only the initial bind, no second promote
    expect(stub.deleteCalls).toEqual([STAGING]); // staging cleanup only, the bound object survives
  });

  it('PUT with a foreign key → the commit 400 with the coverImageKey detail, and NO delete call', async () => {
    const { stub, env } = withBucket();
    const res = await putCover(
      'admin-cover-foreign@sevendays.test',
      'covers/00000000-0000-4000-8000-000000000000.jpg',
      env
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[]; message: string }[] };
    expect(body.details[0]?.path).toEqual(['coverImageKey']);
    expect(stub.deleteCalls).toEqual([]);
  });

  it('PUT with a staging key that has no object → the 400 not-found shape (typed conflict, nothing deleted)', async () => {
    // #137 T6 minor: the old test asserted only status===400, the typed
    // not_found vocabulary (commitUpload's message, the coverImageKey
    // re-path) and the no-delete proof were unpinned. This is the ACTUAL
    // documented status: not_found maps through the conflict arm → 400,
    // never a 404.
    const empty = stubCommitBucket();
    const res = await putCover(
      'admin-cover-missing@sevendays.test',
      'tmp/11111111-0000-4000-8000-000000000001.jpg',
      { ...testEnv(url), MEDIA_BUCKET: empty.bucket }
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: string;
      details: { path: string[]; message: string }[];
    };
    expect(body.error).toBe(
      'Upload not found: the PUT may have failed, expired, or been already committed.'
    );
    expect(body.details).toEqual([
      { path: ['coverImageKey'], message: 'no object at the staging key' },
    ]);
    expect(empty.deleteCalls).toEqual([]);
  });

  it('POST create with a coverImageKey → 201 with the resolved absolute URL', async () => {
    const { stub, env } = withBucket();
    const { token } = await signUpSession(url, 'admin-cover-create@sevendays.test');
    const res = await app.request(
      '/api/v1/admin/service-packages',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(save({ coverImageKey: STAGING })),
      },
      env
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { coverImageUrl: string | null };
    expect(body.coverImageUrl).toMatch(/^https:\/\/pub-test\.r2\.dev\/covers\//);
    expect(stub.deleteCalls).toEqual([STAGING]);
  });
});

describe('audit rows (M6 #185, one per committed mutation, tx-gated)', () => {
  const rows = async () => db.select().from(auditLog);

  it('the atomic save POST → exactly ONE row (request-grain, frames, inclusions, junctions are one committed request); requestId = the served X-Request-Id', async () => {
    const { token } = await signUpSession(url, 'audit-pkg@sevendays.test');
    const res = await app.request(
      '/api/v1/admin/service-packages',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...bearer(token) },
        body: JSON.stringify(save()),
      },
      testEnv(url)
    );
    expect(res.status).toBe(201);
    const created = (await res.json()) as { id: string };
    const all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      entity: 'service-package',
      entityId: created.id,
      action: 'create',
      summary: 'Deluxe Package',
      actorEmail: 'audit-pkg@sevendays.test',
    });
    expect(all[0]?.requestId).toBe(res.headers.get('x-request-id'));
  });

  it('PUT → one update row; a PUT flipping isActive → one deactivate row', async () => {
    const edited = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'audit-pkg-put-a@sevendays.test',
      put({ name: 'Simple Package Renamed', slug: 'simple-package' })
    );
    expect(edited.status).toBe(200);
    const off = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'audit-pkg-put-b@sevendays.test',
      put({ name: 'Simple Package Off', slug: 'simple-package', isActive: false })
    );
    expect(off.status).toBe(200);
    const forPkg = (await rows()).filter((row) => row.entityId === ids.packageSimple);
    expect(forPkg.filter((row) => row.action === 'update')).toHaveLength(1);
    expect(forPkg.filter((row) => row.action === 'deactivate')).toHaveLength(1);
    expect(forPkg.every((row) => row.entity === 'service-package')).toBe(true);
  });

  it('a mid-transaction failure (unknown printSizeId) → NO audit row and the whole save rolled back', async () => {
    const res = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageCombined}`,
      'audit-pkg-rollback@sevendays.test',
      put({
        name: 'Combined Package Renamed',
        slug: 'combined-package',
        inclusions: [
          {
            kind: 'print',
            quantity: 1,
            printSizeId: '00000000-0000-4000-8000-000000000000',
            attireIds: [ids.attireToga],
            description: null,
          },
        ],
      })
    );
    expect(res.status).toBe(400);
    expect(await rows()).toEqual([]);
    const name = await db
      .select({ name: servicePackages.name })
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageCombined));
    expect(name[0]?.name).toBe('Combined Package'); // the rename rolled back, and nothing recorded it
  });
});

describe('unpriced saves (ADR-0020)', () => {
  it('POST with priceCents null creates an unpriced package, 201, wire echoes null', async () => {
    const res = await authed(
      'POST',
      '/api/v1/admin/service-packages',
      'admin-pkg-unpriced@sevendays.test',
      save({ name: 'Inquiry Only Package', priceCents: null })
    );
    expect(res.status).toBe(201);
    expect(((await res.json()) as { priceCents: number | null }).priceCents).toBeNull();
  });

  it('PUT with priceCents null flips the priced fixture unpriced, 200, wire echoes null', async () => {
    const res = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageCombined}`,
      'admin-pkg-unpriced2@sevendays.test',
      put({ priceCents: null })
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { priceCents: number | null }).priceCents).toBeNull();
  });
});

describe('admin cover projections across both generations (#411)', () => {
  const BASE = 'https://pub-test.r2.dev';
  type RawCandidate = { src: string; width: number; height: number };
  type RawCover = RawCandidate & { srcset: RawCandidate[] };
  type RawRow = ServicePackageRead & {
    coverImage?: RawCover | null;
    [key: string]: unknown;
  };

  async function attachImage(
    packageId: string,
    values: Omit<typeof images.$inferInsert, 'imageKey' | 'purpose'> & {
      imageKey: string;
      purpose?: 'package-cover';
    }
  ) {
    await db.insert(images).values({ purpose: 'package-cover', ...values });
    await db
      .update(servicePackages)
      .set({ coverImageKey: values.imageKey })
      .where(eq(servicePackages.id, packageId));
  }

  async function insertPackage(name: string, slug: string): Promise<string> {
    const [row] = await db
      .insert(servicePackages)
      .values({
        name,
        description: `${name} fixture.`,
        priceCents: 1000,
        slug,
        isActive: true,
      })
      .returning({ id: servicePackages.id });
    if (!row) throw new Error('insert package returned no row');
    return row.id;
  }

  function mustFind(rows: RawRow[], slug: string): RawRow {
    const row = rows.find((p) => p.slug === slug);
    if (!row) throw new Error(`missing package ${slug}`);
    return row;
  }

  function assertNoLeakedFields(row: RawRow) {
    for (const field of [
      'coverImageKey',
      'imageKey',
      'originalKey',
      'purpose',
      'status',
      'renditions',
    ]) {
      expect(row).not.toHaveProperty(field);
    }
    if (row.coverImage) {
      expect(Object.keys(row.coverImage).sort()).toEqual(['height', 'src', 'srcset', 'width']);
      for (const candidate of row.coverImage.srcset) {
        expect(Object.keys(candidate).sort()).toEqual(['height', 'src', 'width']);
      }
    }
  }

  it('projects a complete cover without leaking storage state', async () => {
    const completeHandle = 'covers/bbbbbbbb-0000-4000-8000-000000000001.jpg';
    const k800 = 'renditions/package-cover/bbbbbbbb-0000-4000-8000-000000000101.webp';
    const k1600 = 'renditions/package-cover/bbbbbbbb-0000-4000-8000-000000000102.webp';
    const k2048 = 'renditions/package-cover/bbbbbbbb-0000-4000-8000-000000000103.webp';
    const u599 = `${BASE}/renditions/package-cover/admin-599.webp`;
    const u800 = `${BASE}/${k800}`;
    const u1600 = `${BASE}/${k1600}`;
    const u2048 = `${BASE}/${k2048}`;

    await attachImage(ids.packageCombined, {
      imageKey: completeHandle,
      status: 'derived',
      originalKey: completeHandle,
      width: 2048,
      height: 1536,
      renditions: [
        { key: k800, format: 'webp', width: 800, height: 600 },
        { key: k1600, format: 'webp', width: 1600, height: 1200 },
        { key: k2048, format: 'webp', width: 2048, height: 1536 },
      ],
    });

    // Inactive package carries a legacy JPEG key (no Image row).
    const legacyKey = 'covers/retired-legacy.jpg';
    await db
      .update(servicePackages)
      .set({ coverImageKey: legacyKey })
      .where(eq(servicePackages.id, ids.packageRetired));

    const admin599Id = await insertPackage('Admin 599 Package', 'admin-599-package');
    const admin599Handle = 'covers/admin-599.jpg';
    await attachImage(admin599Id, {
      imageKey: admin599Handle,
      status: 'derived',
      originalKey: admin599Handle,
      width: 599,
      height: 450,
      renditions: [
        { key: 'renditions/package-cover/admin-599.webp', format: 'webp', width: 599, height: 450 },
      ],
    });

    const adminUnderivedId = await insertPackage(
      'Admin Underived Package',
      'admin-underived-package'
    );
    const adminUnderivedHandle = 'covers/admin-underived.jpg';
    await attachImage(adminUnderivedId, {
      imageKey: adminUnderivedHandle,
      status: 'underived',
      originalKey: adminUnderivedHandle,
      width: 2048,
      height: 1536,
      renditions: [],
    });

    const adminMalformedId = await insertPackage(
      'Admin Malformed Package',
      'admin-malformed-package'
    );
    const adminMalformedHandle = 'covers/admin-malformed.jpg';
    const adminMalformedCandidate = 'renditions/package-cover/admin-malformed-a.webp';
    await attachImage(adminMalformedId, {
      imageKey: adminMalformedHandle,
      status: 'derived',
      originalKey: adminMalformedHandle,
      width: 2048,
      height: 1536,
      renditions: [
        { key: adminMalformedCandidate, format: 'webp', width: 800, height: 600 },
        {
          key: 'renditions/package-cover/admin-malformed-b.webp',
          format: 'webp',
          width: 800,
          height: 600,
        },
      ],
    });

    const assertCompleteCover = (row: RawRow) => {
      expect(row.coverImageUrl).toBe(u1600);
      expect(row.coverImage).toMatchObject({ src: u1600, width: 1600, height: 1200 });
      expect(row.coverImage?.srcset.map((c) => c.width)).toEqual([800, 1600, 2048]);
      expect(row.coverImage).toEqual({
        src: u1600,
        width: 1600,
        height: 1200,
        srcset: [
          { src: u800, width: 800, height: 600 },
          { src: u1600, width: 1600, height: 1200 },
          { src: u2048, width: 2048, height: 1536 },
        ],
      });
      assertNoLeakedFields(row);
      expect(JSON.stringify(row)).not.toContain(completeHandle);
    };

    const listRes = await authed(
      'GET',
      '/api/v1/admin/service-packages',
      'admin-cover-project-list@sevendays.test'
    );
    expect(listRes.status).toBe(200);
    const body = (await listRes.json()) as RawRow[];
    expect(body.map((p) => p.name)).toEqual([
      'Admin 599 Package',
      'Admin Malformed Package',
      'Admin Underived Package',
      'Combined Package',
      'Retired Package',
      'Simple Package',
    ]);

    assertCompleteCover(mustFind(body, 'combined-package'));

    const admin599 = mustFind(body, 'admin-599-package');
    expect(admin599.coverImageUrl).toBe(u599);
    expect(admin599.coverImage).toEqual({
      src: u599,
      width: 599,
      height: 450,
      srcset: [{ src: u599, width: 599, height: 450 }],
    });
    assertNoLeakedFields(admin599);

    const adminUnderived = mustFind(body, 'admin-underived-package');
    expect(adminUnderived.coverImageUrl).toBe(`${BASE}/${adminUnderivedHandle}`);
    expect(adminUnderived.coverImage).toBeNull();
    assertNoLeakedFields(adminUnderived);

    const adminMalformed = mustFind(body, 'admin-malformed-package');
    expect(adminMalformed.coverImage).toBeNull();
    expect(adminMalformed.coverImageUrl).toBe(`${BASE}/${adminMalformedCandidate}`);
    assertNoLeakedFields(adminMalformed);
    expect(JSON.stringify(adminMalformed)).not.toContain(adminMalformedHandle);

    const retired = mustFind(body, 'retired-package');
    expect(retired.isActive).toBe(false);
    expect(retired.coverImageUrl).toBe(`${BASE}/${legacyKey}`);
    expect(retired.coverImage).toBeNull();
    assertNoLeakedFields(retired);

    const simple = mustFind(body, 'simple-package');
    expect(simple.coverImageUrl).toBeNull();
    expect(simple.coverImage).toBeNull();
    assertNoLeakedFields(simple);

    // Admin detail shares the projection.
    const detailRes = await authed(
      'GET',
      `/api/v1/admin/service-packages/${ids.packageCombined}`,
      'admin-cover-project-detail@sevendays.test'
    );
    expect(detailRes.status).toBe(200);
    assertCompleteCover((await detailRes.json()) as RawRow);

    // Save response (PUT with the cover field absent = unchanged) projects too.
    const saveRes = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageCombined}`,
      'admin-cover-project-save@sevendays.test',
      put()
    );
    expect(saveRes.status).toBe(200);
    assertCompleteCover((await saveRes.json()) as RawRow);
  });
});
