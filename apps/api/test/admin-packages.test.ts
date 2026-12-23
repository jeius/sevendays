import {
  auditLog,
  frames,
  images,
  packageInclusionAttires,
  packageInclusions,
  servicePackages,
} from '@sevendays/db';
import { createServicePackageSchema, type ServicePackageRead } from '@sevendays/types';
import { eq, inArray } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/index.js';
import { createRequestLogger } from '../src/observability/logger.js';
import { createAdminPackage } from '../src/services/admin-packages.js';
import { writeAuditRow } from '../src/services/audit.js';
import { IMMUTABLE_CACHE_CONTROL } from '../src/services/media.js';
import { derivePackageCover } from '../src/services/package-cover-renditions.js';
import { signUpSession } from './helpers/auth.js';
import { createTestDb } from './helpers/db.js';
import { testEnv } from './helpers/env.js';
import type { FixtureIds } from './helpers/fixtures.js';
import { loadFixtures } from './helpers/fixtures.js';
import {
  createCoverBucket,
  createImagesStub,
  stubImageBytes,
} from './helpers/package-cover-media.js';
import { stubCommitBucket } from './helpers/r2-stub.js';
import { truncateAll } from './helpers/truncate.js';

vi.mock('../src/services/audit.js', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../src/services/audit.js')>();
  return { ...orig, writeAuditRow: vi.fn(orig.writeAuditRow) };
});
const mockedWriteAuditRow = vi.mocked(writeAuditRow);
vi.mock('../src/services/package-cover-renditions.js', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../src/services/package-cover-renditions.js')>();
  return { ...orig, derivePackageCover: vi.fn(orig.derivePackageCover) };
});
const mockedDerivePackageCover = vi.mocked(derivePackageCover);

const url = process.env.TEST_DATABASE_URL as string;
const db = createTestDb(url);
let ids: FixtureIds;

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

const authed = async (
  method: string,
  path: string,
  email: string,
  body?: unknown,
  env: Record<string, unknown> = {}
) => {
  const { token } = await signUpSession(url, email);
  return app.request(
    path,
    {
      method,
      headers: { 'content-type': 'application/json', ...bearer(token) },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    { ...testEnv(url), ...env }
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

afterEach(async () => {
  vi.restoreAllMocks();
  const orig = await vi.importActual<typeof import('../src/services/audit.js')>(
    '../src/services/audit.js'
  );
  mockedWriteAuditRow.mockReset();
  mockedWriteAuditRow.mockImplementation(orig.writeAuditRow);
  const origRenditions = await vi.importActual<
    typeof import('../src/services/package-cover-renditions.js')
  >('../src/services/package-cover-renditions.js');
  mockedDerivePackageCover.mockReset();
  mockedDerivePackageCover.mockImplementation(origRenditions.derivePackageCover);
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

describe('package cover publication and ownership transitions (#411)', () => {
  const BASE = 'https://pub-test.r2.dev';
  const STAGING_A = 'tmp/00000000-0000-4000-8000-000000000101.jpg';
  const STAGING_B = 'tmp/00000000-0000-4000-8000-000000000102.jpg';
  const STAGING_C = 'tmp/00000000-0000-4000-8000-000000000103.jpg';
  const OLD_HANDLE = 'covers/11111111-0000-4000-8000-000000000001.jpg';
  const OLD800 = 'renditions/package-cover/11111111-0000-4000-8000-000000000101.webp';
  const OLD1600 = 'renditions/package-cover/11111111-0000-4000-8000-000000000102.webp';
  const OLD2048 = 'renditions/package-cover/11111111-0000-4000-8000-000000000103.webp';
  const oldRenditionValues = [
    { key: OLD800, format: 'webp' as const, width: 800, height: 600 },
    { key: OLD1600, format: 'webp' as const, width: 1600, height: 1200 },
    { key: OLD2048, format: 'webp' as const, width: 2048, height: 1536 },
  ];
  const OLD_OWNED = [OLD_HANDLE, OLD800, OLD1600, OLD2048];

  type CoverView = {
    src: string;
    width: number;
    height: number;
    srcset: { src: string; width: number; height: number }[];
  };
  type SaveBody = {
    id: string;
    slug: string;
    coverImageUrl: string | null;
    coverImage?: CoverView | null;
    [key: string]: unknown;
  };

  const jpegSeed = (width = 2048, height = 1536, size?: number) => ({
    contentType: 'image/jpeg',
    bytes: stubImageBytes({ format: 'image/jpeg', width, height }),
    ...(size !== undefined ? { size } : {}),
  });
  const webpSeed = (width: number, height: number) => ({
    contentType: 'image/webp',
    bytes: stubImageBytes({ format: 'image/webp', width, height }),
  });
  const oldBucketSeeds = (options: { originalKey?: string | null } = {}) => {
    const seeds: Record<string, { contentType: string; bytes?: Uint8Array; size?: number }> = {
      [OLD800]: webpSeed(800, 600),
      [OLD1600]: webpSeed(1600, 1200),
      [OLD2048]: webpSeed(2048, 1536),
    };
    if (options.originalKey !== null) seeds[OLD_HANDLE] = jpegSeed();
    return seeds;
  };
  const simplePayload = (overrides: Record<string, unknown> = {}) => ({
    name: 'Simple Package',
    description: 'Prints only',
    priceCents: 90000,
    durationMinutes: null,
    isActive: true,
    isFeatured: false,
    slug: 'simple-package',
    frames: [],
    inclusions: [],
    ...overrides,
  });
  const attachOutgoing = async (options: {
    packageId: string;
    imageKey?: string;
    status: 'derived' | 'underived';
    originalKey: string | null;
    renditions: typeof oldRenditionValues | [];
    width?: number | null;
    height?: number | null;
  }) => {
    const handle = options.imageKey ?? OLD_HANDLE;
    await db
      .update(servicePackages)
      .set({ coverImageKey: handle })
      .where(eq(servicePackages.id, options.packageId));
    await db.insert(images).values({
      imageKey: handle,
      purpose: 'package-cover',
      status: options.status,
      originalKey: options.originalKey,
      width: options.width === undefined ? 2048 : options.width,
      height: options.height === undefined ? 1536 : options.height,
      renditions: options.renditions,
    });
  };
  const envFor = (
    bucket: ReturnType<typeof createCoverBucket>,
    imagesStub: ReturnType<typeof createImagesStub>,
    extra: Record<string, unknown> = {}
  ) => ({
    ...testEnv(url),
    MEDIA_BUCKET: bucket.bucket,
    IMAGES: imagesStub.binding,
    ...extra,
  });
  const captureLines = () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      lines.push(String(args[0]));
    });
    return lines;
  };
  const parseLines = (lines: string[]) =>
    lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  const sorted = (values: readonly string[]) => [...values].sort();

  it('default off preserves promotion for missing/empty/off/true and never calls the Images binding', async () => {
    const values: (string | undefined)[] = [undefined, '', 'off', 'true', 'ON', 'on '];
    for (const [index, value] of values.entries()) {
      const staging = `tmp/${crypto.randomUUID()}.jpg`;
      const bucket = createCoverBucket({ [staging]: jpegSeed() });
      const imagesStub = createImagesStub();
      const env = envFor(bucket, imagesStub, {
        ...(value === undefined ? {} : { COVER_RENDITIONS_ENABLED: value }),
      });
      const email = `cover-off-${index}@sevendays.test`;
      const res = await authed(
        'POST',
        '/api/v1/admin/service-packages',
        email,
        save({
          name: `Off ${index} Package`,
          coverImageKey: staging,
          frames: [],
          inclusions: [],
        }),
        env
      );
      expect(res.status).toBe(201);
      const body = (await res.json()) as SaveBody;
      const [row] = await db.select().from(servicePackages).where(eq(servicePackages.id, body.id));
      const finalKey = row?.coverImageKey ?? '';
      expect(finalKey).toMatch(/^covers\/[0-9a-f-]{36}\.jpg$/);
      expect(body.coverImage).toBeNull();
      expect(body.coverImageUrl).toBe(`${BASE}/${finalKey}`);
      expect(imagesStub.inputSpy).not.toHaveBeenCalled();
      expect(imagesStub.infoSpy).not.toHaveBeenCalled();
      expect(bucket.putCalls.map((call) => call.key)).toEqual([finalKey]);
      expect(bucket.deleteCalls).toEqual([staging]);
      expect(bucket.liveKeys()).toEqual([finalKey]);
    }
    expect(await db.select().from(images)).toHaveLength(0);
  });

  it('form fields, request headers and query parameters cannot enable conversion', async () => {
    const staging = `tmp/${crypto.randomUUID()}.jpg`;
    const bucket = createCoverBucket({ [staging]: jpegSeed() });
    const imagesStub = createImagesStub();
    const { token } = await signUpSession(url, 'cover-toggle-off@sevendays.test');
    const res = await app.request(
      '/api/v1/admin/service-packages?coverRenditionsEnabled=on&renditions=on',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
          'x-cover-renditions-enabled': 'on',
          'x-renditions-enabled': 'on',
        },
        body: JSON.stringify({
          ...save({
            name: 'Toggle Off Package',
            coverImageKey: staging,
            frames: [],
            inclusions: [],
          }),
          coverRenditionsEnabled: 'on',
          renditionsEnabled: true,
          filename: 'enabled.webp',
        }),
      },
      envFor(bucket, imagesStub)
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as SaveBody;
    expect(body.coverImage).toBeNull();
    expect(body.coverImageUrl).toMatch(new RegExp(`^${BASE}/covers/[0-9a-f-]{36}\\.jpg$`));
    expect(imagesStub.inputSpy).not.toHaveBeenCalled();
    expect(imagesStub.infoSpy).not.toHaveBeenCalled();
    expect(await db.select().from(images)).toHaveLength(0);
  });

  it('enabled create publishes the complete set before pruning the new JPEG', async () => {
    let bucket!: ReturnType<typeof createCoverBucket>;
    const pruneObservations: {
      key: string;
      packageCommitted: boolean;
      coverImageKey: string | null;
      imageStatus: string | null;
      auditCount: number;
      jpegPresent: boolean;
    }[] = [];
    bucket = createCoverBucket(
      { [STAGING_A]: jpegSeed() },
      {
        onDelete: async (key) => {
          if (!key.startsWith('covers/')) return;
          const [pkg] = await db
            .select()
            .from(servicePackages)
            .where(eq(servicePackages.name, 'Enabled Created Package'))
            .limit(1);
          const imageRows = pkg
            ? await db
                .select()
                .from(images)
                .where(eq(images.imageKey, pkg.coverImageKey ?? ''))
            : [];
          const audits = pkg
            ? await db.select().from(auditLog).where(eq(auditLog.entityId, pkg.id))
            : [];
          pruneObservations.push({
            key,
            packageCommitted: Boolean(pkg),
            coverImageKey: pkg?.coverImageKey ?? null,
            imageStatus: imageRows[0]?.status ?? null,
            auditCount: audits.length,
            jpegPresent: Boolean(bucket.object(key) && !bucket.object(key)?.deleted),
          });
        },
      }
    );
    const imagesStub = createImagesStub();
    const res = await authed(
      'POST',
      '/api/v1/admin/service-packages',
      'cover-enabled-create@sevendays.test',
      save({
        name: 'Enabled Created Package',
        coverImageKey: STAGING_A,
        frames: [],
        inclusions: [],
      }),
      envFor(bucket, imagesStub, { COVER_RENDITIONS_ENABLED: 'on' })
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as SaveBody;
    expect(body.coverImage).not.toBeNull();
    const cover = body.coverImage as CoverView;
    expect(body.coverImageUrl).toBe(cover.src);
    expect(cover.width).toBe(1600);
    expect(cover.height).toBe(1200);
    expect(cover.srcset.map((candidate) => candidate.width)).toEqual([800, 1600, 2048]);

    const [row] = await db.select().from(servicePackages).where(eq(servicePackages.id, body.id));
    const finalKey = row?.coverImageKey ?? '';
    expect(finalKey).toMatch(/^covers\/[0-9a-f-]{36}\.jpg$/);
    const imageRows = await db.select().from(images);
    expect(imageRows).toHaveLength(1);
    const imageRow = imageRows[0];
    if (!imageRow) throw new Error('expected the published derived Image row');
    expect(imageRow).toMatchObject({
      imageKey: finalKey,
      purpose: 'package-cover',
      status: 'derived',
      originalKey: null,
      width: 2048,
      height: 1536,
    });
    expect(imageRow.renditions.map((rendition) => rendition.width)).toEqual([800, 1600, 2048]);
    const renditionUrls = imageRow.renditions.map((rendition) => `${BASE}/${rendition.key}`);
    expect(cover.srcset.map((candidate) => candidate.src)).toEqual(renditionUrls);
    expect(cover.src).toBe(renditionUrls[1]);
    expect(cover.srcset.map((candidate) => candidate.height)).toEqual([600, 1200, 1536]);
    expect(body).not.toHaveProperty('coverImageKey');
    expect(body).not.toHaveProperty('imageKey');
    expect(body).not.toHaveProperty('originalKey');
    expect(body).not.toHaveProperty('renditions');
    expect(JSON.stringify(body)).not.toContain(finalKey);

    const audits = await db.select().from(auditLog);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      entity: 'service-package',
      entityId: body.id,
      action: 'create',
      summary: 'Enabled Created Package',
    });

    expect(pruneObservations).toHaveLength(1);
    expect(pruneObservations[0]).toMatchObject({
      key: finalKey,
      packageCommitted: true,
      coverImageKey: finalKey,
      imageStatus: 'derived',
      auditCount: 1,
      jpegPresent: true,
    });
    expect(bucket.object(finalKey)?.deleted).toBe(true);
    expect(sorted(bucket.deleteCalls)).toEqual(sorted([STAGING_A, finalKey]));
    expect(new Set(bucket.deleteCalls).size).toBe(bucket.deleteCalls.length);
    expect(bucket.liveKeys()).toEqual(imageRow.renditions.map((r) => r.key).sort());
    for (const rendition of imageRow.renditions) {
      const stored = bucket.object(rendition.key);
      expect(stored?.contentType).toBe('image/webp');
      expect(stored?.cacheControl).toBe(IMMUTABLE_CACHE_CONTROL);
    }
    expect(imagesStub.inputSpy).toHaveBeenCalledTimes(3);
  });

  it('enabled replacement publishes the new complete set and retires the outgoing owned keys', async () => {
    const observations: { key: string; committedNewCover: boolean; auditCount: number }[] = [];
    const bucket = createCoverBucket(
      { ...oldBucketSeeds(), [STAGING_B]: jpegSeed() },
      {
        onDelete: async (key) => {
          if (key !== OLD_HANDLE) return;
          const [pkg] = await db
            .select()
            .from(servicePackages)
            .where(eq(servicePackages.id, ids.packageSimple));
          const audits = await db
            .select()
            .from(auditLog)
            .where(eq(auditLog.entityId, ids.packageSimple));
          observations.push({
            key,
            committedNewCover: Boolean(pkg?.coverImageKey && pkg.coverImageKey !== OLD_HANDLE),
            auditCount: audits.length,
          });
        },
      }
    );
    const imagesStub = createImagesStub();
    await attachOutgoing({
      packageId: ids.packageSimple,
      status: 'derived',
      originalKey: OLD_HANDLE,
      renditions: oldRenditionValues,
    });
    const res = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'cover-enabled-replace@sevendays.test',
      simplePayload({ coverImageKey: STAGING_B }),
      envFor(bucket, imagesStub, { COVER_RENDITIONS_ENABLED: 'on' })
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as SaveBody;
    const cover = body.coverImage as CoverView | null;
    expect(cover).not.toBeNull();
    expect(body.coverImageUrl).toBe(cover?.src);
    expect(cover?.srcset.map((candidate) => candidate.width)).toEqual([800, 1600, 2048]);
    expect(cover?.width).toBe(1600);

    const [row] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageSimple));
    const finalKey = row?.coverImageKey ?? '';
    expect(finalKey).toMatch(/^covers\/[0-9a-f-]{36}\.jpg$/);
    expect(finalKey).not.toBe(OLD_HANDLE);
    const imageRows = await db.select().from(images);
    expect(imageRows).toHaveLength(1);
    const imageRow = imageRows[0];
    if (!imageRow) throw new Error('expected the new derived Image row');
    expect(imageRow).toMatchObject({
      imageKey: finalKey,
      status: 'derived',
      originalKey: null,
      width: 2048,
      height: 1536,
    });
    expect(cover?.srcset.map((candidate) => candidate.src)).toEqual(
      imageRow.renditions.map((rendition) => `${BASE}/${rendition.key}`)
    );
    expect(await db.select().from(images).where(eq(images.imageKey, OLD_HANDLE))).toHaveLength(0);
    const audits = await db.select().from(auditLog);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ entityId: ids.packageSimple, action: 'update' });
    expect(observations).toHaveLength(1);
    expect(observations[0]).toMatchObject({
      key: OLD_HANDLE,
      committedNewCover: true,
      auditCount: 1,
    });
    const expectedDelete = sorted([STAGING_B, ...OLD_OWNED, finalKey]);
    expect(sorted(bucket.deleteCalls)).toEqual(expectedDelete);
    expect(new Set(bucket.deleteCalls).size).toBe(bucket.deleteCalls.length);
    for (const newRendition of imageRow.renditions) {
      expect(bucket.deleteCalls).not.toContain(newRendition.key);
    }
    expect(bucket.liveKeys()).toEqual(imageRow.renditions.map((r) => r.key).sort());
    for (const oldKey of OLD_OWNED) {
      expect(bucket.object(oldKey)?.deleted).toBe(true);
    }
    expect(bucket.object(finalKey)?.deleted).toBe(true);
  });

  it('late derivation failure still saves the JPEG on create', async () => {
    const bucket = createCoverBucket({ [STAGING_A]: jpegSeed() });
    const imagesStub = createImagesStub({ wrongMimeByWidth: { 1600: 'image/jpeg' } });
    const res = await authed(
      'POST',
      '/api/v1/admin/service-packages',
      'cover-late-fail-create@sevendays.test',
      save({
        name: 'Late Fail Package',
        coverImageKey: STAGING_A,
        frames: [],
        inclusions: [],
      }),
      envFor(bucket, imagesStub, { COVER_RENDITIONS_ENABLED: 'on' })
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as SaveBody;
    expect(body.coverImage).toBeNull();
    const [row] = await db.select().from(servicePackages).where(eq(servicePackages.id, body.id));
    const finalKey = row?.coverImageKey ?? '';
    expect(finalKey).toMatch(/^covers\/[0-9a-f-]{36}\.jpg$/);
    expect(body.coverImageUrl).toBe(`${BASE}/${finalKey}`);
    expect(JSON.stringify(body)).not.toContain('renditions/');
    expect(body).not.toHaveProperty('coverImageKey');

    const imageRows = await db.select().from(images);
    expect(imageRows).toHaveLength(1);
    expect(imageRows[0]).toMatchObject({
      imageKey: finalKey,
      purpose: 'package-cover',
      status: 'underived',
      originalKey: finalKey,
      width: 2048,
      height: 1536,
      renditions: [],
    });
    const audits = await db.select().from(auditLog);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ entityId: body.id, action: 'create' });
    expect(bucket.liveKeys()).toEqual([finalKey]);
    expect(bucket.liveRenditionKeys()).toEqual([]);
    expect(bucket.deleteCalls).not.toContain(finalKey);
    expect(bucket.object(finalKey)?.deleted).toBe(false);
    expect(imagesStub.inputSpy).toHaveBeenCalledTimes(3);
  });

  it('unexpected derivation throw logs a sanitized publish failure and still saves the underived JPEG', async () => {
    const bucket = createCoverBucket({ [STAGING_A]: jpegSeed() });
    const imagesStub = createImagesStub();
    const lines = captureLines();
    mockedDerivePackageCover.mockRejectedValueOnce(
      new Error('forced derivation fault at covers/secret-key.jpg')
    );
    const res = await authed(
      'POST',
      '/api/v1/admin/service-packages',
      'cover-derive-throw@sevendays.test',
      save({
        name: 'Derive Throw Package',
        coverImageKey: STAGING_A,
        frames: [],
        inclusions: [],
      }),
      envFor(bucket, imagesStub, { COVER_RENDITIONS_ENABLED: 'on' })
    );
    expect(res.status).toBe(201);
    const requestId = res.headers.get('x-request-id');
    const body = (await res.json()) as SaveBody;
    expect(body.coverImage).toBeNull();
    const [row] = await db.select().from(servicePackages).where(eq(servicePackages.id, body.id));
    const finalKey = row?.coverImageKey ?? '';
    expect(finalKey).toMatch(/^covers\/[0-9a-f-]{36}\.jpg$/);
    expect(body.coverImageUrl).toBe(`${BASE}/${finalKey}`);

    const imageRows = await db.select().from(images);
    expect(imageRows).toHaveLength(1);
    expect(imageRows[0]).toMatchObject({
      imageKey: finalKey,
      purpose: 'package-cover',
      status: 'underived',
      originalKey: finalKey,
      width: null,
      height: null,
      renditions: [],
    });
    const audits = await db.select().from(auditLog);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ entityId: body.id, action: 'create' });
    expect(bucket.liveKeys()).toEqual([finalKey]);
    expect(bucket.deleteCalls).toEqual([STAGING_A]);

    const media = parseLines(lines).filter((line) => line.evt === 'media_failure');
    expect(media).toHaveLength(1);
    expect(media[0]).toMatchObject({
      op: 'publish',
      reason: 'derive_threw',
      requestId,
    });
    expect(String(media[0]?.correlationId)).toMatch(/^[0-9a-f-]{36}$/);
    const joined = lines.join('\n');
    expect(joined).not.toContain(finalKey);
    expect(joined).not.toContain(STAGING_A);
    expect(joined).not.toContain('covers/');
    expect(joined).not.toContain('renditions/');
    expect(joined).not.toContain('forced derivation fault');
  });

  it('late derivation failure still saves the JPEG on replacement and retires the old cover', async () => {
    const bucket = createCoverBucket({
      ...oldBucketSeeds(),
      [STAGING_B]: jpegSeed(),
    });
    const imagesStub = createImagesStub({ wrongMimeByWidth: { 1600: 'image/jpeg' } });
    await attachOutgoing({
      packageId: ids.packageSimple,
      status: 'derived',
      originalKey: OLD_HANDLE,
      renditions: oldRenditionValues,
    });
    const res = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'cover-late-fail-replace@sevendays.test',
      simplePayload({ coverImageKey: STAGING_B }),
      envFor(bucket, imagesStub, { COVER_RENDITIONS_ENABLED: 'on' })
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as SaveBody;
    expect(body.coverImage).toBeNull();
    const [row] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageSimple));
    const finalKey = row?.coverImageKey ?? '';
    expect(finalKey).toMatch(/^covers\/[0-9a-f-]{36}\.jpg$/);
    expect(finalKey).not.toBe(OLD_HANDLE);
    expect(body.coverImageUrl).toBe(`${BASE}/${finalKey}`);
    const imageRows = await db.select().from(images);
    expect(imageRows).toHaveLength(1);
    expect(imageRows[0]).toMatchObject({
      imageKey: finalKey,
      status: 'underived',
      originalKey: finalKey,
      width: 2048,
      height: 1536,
      renditions: [],
    });
    expect(bucket.liveKeys()).toEqual([finalKey]);
    expect(bucket.liveRenditionKeys()).toEqual([]);
    expect(bucket.deleteCalls).not.toContain(finalKey);
    for (const oldKey of OLD_OWNED) {
      expect(bucket.object(oldKey)?.deleted).toBe(true);
    }
    expect(new Set(bucket.deleteCalls).size).toBe(bucket.deleteCalls.length);
    expect(imagesStub.inputSpy).toHaveBeenCalledTimes(3);
  });

  it('preserves null geometry on an early metadata failure', async () => {
    const bucket = createCoverBucket({ [STAGING_A]: jpegSeed() });
    const imagesStub = createImagesStub({
      infoFault: (callIndex) => (callIndex === 1 ? 'reject' : undefined),
    });
    const res = await authed(
      'POST',
      '/api/v1/admin/service-packages',
      'cover-meta-fail@sevendays.test',
      save({
        name: 'Metadata Fail Package',
        coverImageKey: STAGING_A,
        frames: [],
        inclusions: [],
      }),
      envFor(bucket, imagesStub, { COVER_RENDITIONS_ENABLED: 'on' })
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as SaveBody;
    expect(body.coverImage).toBeNull();
    expect(body.coverImageUrl).toMatch(new RegExp(`^${BASE}/covers/[0-9a-f-]{36}\\.jpg$`));
    const imageRows = await db.select().from(images);
    expect(imageRows).toHaveLength(1);
    expect(imageRows[0]).toMatchObject({
      status: 'underived',
      width: null,
      height: null,
      renditions: [],
    });
    expect(imageRows[0]?.originalKey).toBe(imageRows[0]?.imageKey);
    expect(imagesStub.inputSpy).not.toHaveBeenCalled();
    expect(bucket.liveRenditionKeys()).toEqual([]);
  });

  it('invalid staging never starts conversion and preserves the old cover', async () => {
    const bucket = createCoverBucket({
      ...oldBucketSeeds(),
      [STAGING_C]: jpegSeed(2048, 1536, 10 * 1024 * 1024 + 1),
    });
    const imagesStub = createImagesStub();
    await attachOutgoing({
      packageId: ids.packageSimple,
      status: 'derived',
      originalKey: OLD_HANDLE,
      renditions: oldRenditionValues,
    });
    const env = envFor(bucket, imagesStub, { COVER_RENDITIONS_ENABLED: 'on' });

    const foreign = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'cover-invalid-foreign@sevendays.test',
      simplePayload({ coverImageKey: 'gallery/00000000-0000-4000-8000-000000000000.jpg' }),
      env
    );
    expect(foreign.status).toBe(400);
    expect(imagesStub.inputSpy).not.toHaveBeenCalled();
    expect(bucket.deleteCalls).toEqual([]);

    const missing = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'cover-invalid-missing@sevendays.test',
      simplePayload({ coverImageKey: 'tmp/99999999-9999-4999-8999-999999999999.jpg' }),
      env
    );
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { error: string }).error).toBe(
      'Upload not found: the PUT may have failed, expired, or been already committed.'
    );
    expect(imagesStub.inputSpy).not.toHaveBeenCalled();
    expect(bucket.deleteCalls).toEqual([]);

    const capped = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'cover-invalid-cap@sevendays.test',
      simplePayload({ coverImageKey: STAGING_C }),
      env
    );
    expect(capped.status).toBe(400);
    const capBody = (await capped.json()) as {
      error: string;
      details: { path: string[]; message: string }[];
    };
    expect(capBody.error).toBe('Upload failed the media caps and was deleted.');
    expect(capBody.details[0]?.path).toEqual(['coverImageKey']);
    expect(imagesStub.inputSpy).not.toHaveBeenCalled();
    expect(bucket.deleteCalls).toEqual([STAGING_C]);

    const [row] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageSimple));
    expect(row?.coverImageKey).toBe(OLD_HANDLE);
    const imageRows = await db.select().from(images);
    expect(imageRows).toHaveLength(1);
    expect(imageRows[0]).toMatchObject({
      imageKey: OLD_HANDLE,
      status: 'derived',
      originalKey: OLD_HANDLE,
    });
    expect(bucket.liveKeys()).toEqual(OLD_OWNED.slice().sort());
    expect(await db.select().from(auditLog)).toEqual([]);
  });

  it('conflict rollback discards fresh promoted and derived objects', async () => {
    const bucket = createCoverBucket({ [STAGING_A]: jpegSeed() });
    const imagesStub = createImagesStub();
    const [existingBefore] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageCombined));
    const res = await authed(
      'POST',
      '/api/v1/admin/service-packages',
      'cover-conflict-create@sevendays.test',
      save({
        name: 'Combined Package',
        coverImageKey: STAGING_A,
        frames: [],
        inclusions: [],
      }),
      envFor(bucket, imagesStub, { COVER_RENDITIONS_ENABLED: 'on' })
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[]; message: string }[] };
    expect(body.details).toEqual([{ path: ['name'], message: 'already in use' }]);
    expect(imagesStub.inputSpy).toHaveBeenCalledTimes(3);
    const [existingAfter] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageCombined));
    expect(existingAfter).toEqual(existingBefore);
    expect(await db.select().from(images)).toHaveLength(0);
    expect(await db.select().from(auditLog)).toEqual([]);
    expect(bucket.liveKeys()).toEqual([]);
    const freshKeys = bucket.putCalls.map((call) => call.key);
    expect(freshKeys).toHaveLength(4);
    expect(sorted(bucket.deleteCalls)).toEqual(sorted([STAGING_A, ...freshKeys]));
    expect(new Set(bucket.deleteCalls).size).toBe(bucket.deleteCalls.length);
  });

  it('AdminSaveError conflict on replacement leaves old rows/files and removes only fresh objects', async () => {
    const bucket = createCoverBucket({
      ...oldBucketSeeds(),
      [STAGING_B]: jpegSeed(),
    });
    const imagesStub = createImagesStub();
    await attachOutgoing({
      packageId: ids.packageSimple,
      status: 'derived',
      originalKey: OLD_HANDLE,
      renditions: oldRenditionValues,
    });
    const [pkgBefore] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageSimple));
    const [imageBefore] = await db.select().from(images);
    const res = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'cover-conflict-update@sevendays.test',
      simplePayload({ coverImageKey: STAGING_B, slug: 'combined-package' }),
      envFor(bucket, imagesStub, { COVER_RENDITIONS_ENABLED: 'on' })
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[]; message: string }[] };
    expect(body.details).toEqual([{ path: ['slug'], message: 'already in use' }]);
    const [pkgAfter] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageSimple));
    const [imageAfter] = await db.select().from(images);
    expect(pkgAfter).toEqual(pkgBefore);
    expect(imageAfter).toEqual(imageBefore);
    expect(await db.select().from(auditLog)).toEqual([]);
    expect(bucket.liveKeys()).toEqual(OLD_OWNED.slice().sort());
    const freshKeys = bucket.putCalls.map((call) => call.key);
    expect(freshKeys).toHaveLength(4);
    expect(sorted(bucket.deleteCalls)).toEqual(sorted([STAGING_B, ...freshKeys]));
    for (const oldKey of OLD_OWNED) {
      expect(bucket.deleteCalls).not.toContain(oldKey);
    }
    expect(imagesStub.inputSpy).toHaveBeenCalledTimes(3);
  });

  it('rollback forced at audit leaves old rows/files intact and subtracts only fresh objects', async () => {
    const bucket = createCoverBucket({
      ...oldBucketSeeds(),
      [STAGING_A]: jpegSeed(),
    });
    const imagesStub = createImagesStub();
    await attachOutgoing({
      packageId: ids.packageSimple,
      status: 'derived',
      originalKey: OLD_HANDLE,
      renditions: oldRenditionValues,
    });
    const [pkgBefore] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageSimple));
    const [imageBefore] = await db.select().from(images);
    mockedWriteAuditRow.mockRejectedValueOnce(new Error('forced audit failure'));
    const res = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'cover-audit-rollback@sevendays.test',
      simplePayload({ coverImageKey: STAGING_A }),
      envFor(bucket, imagesStub, { COVER_RENDITIONS_ENABLED: 'on' })
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal server error.' });
    const [pkgAfter] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageSimple));
    const [imageAfter] = await db.select().from(images);
    expect(pkgAfter).toEqual(pkgBefore);
    expect(imageAfter).toEqual(imageBefore);
    expect(await db.select().from(auditLog)).toEqual([]);
    expect(bucket.liveKeys()).toEqual(OLD_OWNED.slice().sort());
    const freshKeys = bucket.putCalls.map((call) => call.key);
    expect(freshKeys).toHaveLength(4);
    expect(sorted(bucket.deleteCalls)).toEqual(sorted([STAGING_A, ...freshKeys]));
    expect(new Set(bucket.deleteCalls).size).toBe(bucket.deleteCalls.length);
    for (const oldKey of OLD_OWNED) {
      expect(bucket.deleteCalls).not.toContain(oldKey);
    }
  });

  it('omitted-key edit and active toggle write no objects and do not touch the Image row', async () => {
    await attachOutgoing({
      packageId: ids.packageSimple,
      status: 'derived',
      originalKey: OLD_HANDLE,
      renditions: oldRenditionValues,
    });
    const bucket = createCoverBucket({ ...oldBucketSeeds() });
    const imagesStub = createImagesStub();
    const [imageBefore] = await db.select().from(images);
    const env = envFor(bucket, imagesStub, { COVER_RENDITIONS_ENABLED: 'on' });

    const edited = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'cover-omitted-edit@sevendays.test',
      simplePayload({ description: 'Edited without the cover field' }),
      env
    );
    expect(edited.status).toBe(200);
    const editedBody = (await edited.json()) as SaveBody;
    expect(editedBody.coverImage).not.toBeNull();
    expect(editedBody.coverImageUrl).toBe(editedBody.coverImage?.src);
    expect(editedBody.coverImageUrl).toMatch(/^https:\/\/pub-test\.r2\.dev\/renditions\/.*\.webp$/);

    const toggled = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'cover-omitted-toggle@sevendays.test',
      simplePayload({ isActive: false }),
      env
    );
    expect(toggled.status).toBe(200);
    const toggledBody = (await toggled.json()) as SaveBody & { isActive: boolean };
    expect(toggledBody.isActive).toBe(false);
    expect(toggledBody.coverImageUrl).toMatch(
      /^https:\/\/pub-test\.r2\.dev\/renditions\/.*\.webp$/
    );

    expect(bucket.putCalls).toEqual([]);
    expect(bucket.deleteCalls).toEqual([]);
    expect(bucket.getCalls).toEqual([]);
    expect(bucket.headCalls).toEqual([]);
    expect(imagesStub.inputSpy).not.toHaveBeenCalled();
    const imageRows = await db.select().from(images);
    expect(imageRows).toEqual([imageBefore]);
    const audits = await db.select().from(auditLog);
    expect(audits.map((row) => row.action).sort()).toEqual(['deactivate', 'update']);
  });

  it('explicit clear with conversion off removes the derived row and retires only its renditions', async () => {
    await attachOutgoing({
      packageId: ids.packageSimple,
      status: 'derived',
      originalKey: null,
      renditions: oldRenditionValues,
    });
    const bucket = createCoverBucket(oldBucketSeeds({ originalKey: null }));
    const imagesStub = createImagesStub();
    const res = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'cover-clear-off@sevendays.test',
      simplePayload({ coverImageKey: null }),
      envFor(bucket, imagesStub)
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as SaveBody;
    expect(body.coverImageUrl).toBeNull();
    expect(body.coverImage).toBeNull();
    const [row] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageSimple));
    expect(row?.coverImageKey).toBeNull();
    expect(await db.select().from(images)).toEqual([]);
    expect(sorted(bucket.deleteCalls)).toEqual(sorted([OLD800, OLD1600, OLD2048]));
    expect(new Set(bucket.deleteCalls).size).toBe(bucket.deleteCalls.length);
    expect(bucket.deleteCalls).not.toContain(OLD_HANDLE);
    expect(bucket.liveKeys()).toEqual([]);
    expect(imagesStub.inputSpy).not.toHaveBeenCalled();
    const audits = await db.select().from(auditLog);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ entityId: ids.packageSimple, action: 'update' });
  });

  it('replacement with conversion off retires the old derived set and adds no Image row', async () => {
    await attachOutgoing({
      packageId: ids.packageSimple,
      status: 'derived',
      originalKey: OLD_HANDLE,
      renditions: oldRenditionValues,
    });
    const bucket = createCoverBucket({
      ...oldBucketSeeds(),
      [STAGING_A]: jpegSeed(),
    });
    const imagesStub = createImagesStub();
    const res = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'cover-replace-off@sevendays.test',
      simplePayload({ coverImageKey: STAGING_A }),
      envFor(bucket, imagesStub)
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as SaveBody;
    expect(body.coverImage).toBeNull();
    const [row] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageSimple));
    const finalKey = row?.coverImageKey ?? '';
    expect(finalKey).toMatch(/^covers\/[0-9a-f-]{36}\.jpg$/);
    expect(finalKey).not.toBe(OLD_HANDLE);
    expect(body.coverImageUrl).toBe(`${BASE}/${finalKey}`);
    expect(await db.select().from(images)).toEqual([]);
    expect(sorted(bucket.deleteCalls)).toEqual(sorted([STAGING_A, ...OLD_OWNED]));
    expect(new Set(bucket.deleteCalls).size).toBe(bucket.deleteCalls.length);
    expect(bucket.liveKeys()).toEqual([finalKey]);
    expect(imagesStub.inputSpy).not.toHaveBeenCalled();
  });

  it('a failed outgoing retirement delete logs a recoverable fault and still succeeds', async () => {
    await attachOutgoing({
      packageId: ids.packageSimple,
      status: 'derived',
      originalKey: OLD_HANDLE,
      renditions: oldRenditionValues,
    });
    const bucket = createCoverBucket(
      { ...oldBucketSeeds(), [STAGING_A]: jpegSeed() },
      { failDelete: (key) => key === OLD1600 }
    );
    const imagesStub = createImagesStub();
    const lines = captureLines();
    const res = await authed(
      'PUT',
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      'cover-retire-delete-fail@sevendays.test',
      simplePayload({ coverImageKey: STAGING_A }),
      envFor(bucket, imagesStub)
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as SaveBody;
    const [row] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageSimple));
    const finalKey = row?.coverImageKey ?? '';
    expect(body.coverImageUrl).toBe(`${BASE}/${finalKey}`);
    expect(await db.select().from(images)).toEqual([]);
    const expectedDelete = sorted([STAGING_A, ...OLD_OWNED]);
    expect(sorted(bucket.deleteCalls)).toEqual(expectedDelete);
    expect(bucket.deleteCalls.filter((key) => key === OLD1600)).toHaveLength(1);
    expect(bucket.liveKeys()).toEqual(sorted([OLD1600, finalKey]));
    const media = parseLines(lines).filter((line) => line.evt === 'media_failure');
    expect(media).toHaveLength(1);
    expect(media[0]).toMatchObject({ op: 'retire', reason: 'delete_failed' });
    expect(media[0]?.requestId).toBe(res.headers.get('x-request-id'));
    const joined = lines.join('\n');
    for (const key of [...OLD_OWNED, STAGING_A, finalKey]) {
      expect(joined).not.toContain(key);
    }
    expect(joined).not.toContain('forced delete failure');
  });

  it('a failed new-JPEG prune keeps the pointer and never exposes or reads the JPEG', async () => {
    const bucket = createCoverBucket(
      { [STAGING_A]: jpegSeed() },
      { failDelete: (key) => key.startsWith('covers/') }
    );
    const imagesStub = createImagesStub();
    const lines = captureLines();
    const res = await authed(
      'POST',
      '/api/v1/admin/service-packages',
      'cover-prune-delete-fail@sevendays.test',
      save({
        name: 'Prune Fail Package',
        coverImageKey: STAGING_A,
        frames: [],
        inclusions: [],
      }),
      envFor(bucket, imagesStub, { COVER_RENDITIONS_ENABLED: 'on' })
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as SaveBody;
    const [row] = await db.select().from(servicePackages).where(eq(servicePackages.id, body.id));
    const finalKey = row?.coverImageKey ?? '';
    const [imageRow] = await db.select().from(images);
    expect(imageRow).toMatchObject({ status: 'derived', originalKey: finalKey });
    expect(bucket.object(finalKey)?.deleted).toBe(false);
    expect(body.coverImage).not.toBeNull();
    expect(body.coverImageUrl).toBe(
      `${BASE}/${imageRow?.renditions.find((r) => r.width === 1600)?.key ?? ''}`
    );
    const media = parseLines(lines).filter((line) => line.evt === 'media_failure');
    expect(media).toHaveLength(1);
    expect(media[0]).toMatchObject({ op: 'retire', reason: 'delete_failed' });
    expect(media[0]?.requestId).toBe(res.headers.get('x-request-id'));
    const joined = lines.join('\n');
    expect(joined).not.toContain(finalKey);
    for (const rendition of imageRow?.renditions ?? []) {
      expect(joined).not.toContain(rendition.key);
    }

    const getsBefore = bucket.getCalls.length;
    const publicRes = await app.request(
      `/api/v1/service-packages/${body.slug}`,
      undefined,
      testEnv(url)
    );
    expect(publicRes.status).toBe(200);
    const publicBody = (await publicRes.json()) as SaveBody;
    expect(publicBody.coverImageUrl).toBe(body.coverImageUrl);
    expect(publicBody.coverImage).toEqual(body.coverImage);
    expect(JSON.stringify(publicBody)).not.toContain(finalKey);
    expect(JSON.stringify(publicBody)).not.toContain('covers/');
    expect(JSON.stringify(publicBody)).not.toContain('.jpg');
    expect(bucket.getCalls.length).toBe(getsBefore);
  });

  it('a failed originalKey clear keeps the committed pointer and never exposes or reads the JPEG', async () => {
    const bucket = createCoverBucket({ [STAGING_A]: jpegSeed() });
    const imagesStub = createImagesStub();
    const failingPointerDb = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === 'update') {
          return () => {
            throw new Error('forced pointer clear failure');
          };
        }
        const value = Reflect.get(target, prop, receiver);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const lines = captureLines();
    const logger = createRequestLogger('pointer-clear-request');
    const input = createServicePackageSchema.parse(
      save({
        name: 'Pointer Clear Package',
        coverImageKey: STAGING_A,
        frames: [],
        inclusions: [],
      })
    );
    const result = await createAdminPackage(
      failingPointerDb,
      envFor(bucket, imagesStub, { COVER_RENDITIONS_ENABLED: 'on' }),
      {
        actorId: 'actor-pointer-clear',
        actorEmail: 'pointer-clear@sevendays.test',
        requestId: 'pointer-clear-request',
      },
      input,
      logger
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected the enabled Save to succeed');
    const body = result.row as SaveBody;
    const [row] = await db.select().from(servicePackages).where(eq(servicePackages.id, body.id));
    const finalKey = row?.coverImageKey ?? '';
    const [imageRow] = await db.select().from(images);
    expect(imageRow).toMatchObject({ status: 'derived', originalKey: finalKey });
    expect(bucket.object(finalKey)?.deleted).toBe(true);
    expect(body.coverImage).not.toBeNull();
    expect(body.coverImageUrl).toMatch(/^https:\/\/pub-test\.r2\.dev\/renditions\/.*\.webp$/);
    const media = parseLines(lines).filter((line) => line.evt === 'media_failure');
    expect(media).toHaveLength(1);
    expect(media[0]).toMatchObject({ op: 'retire', reason: 'clear_failed' });
    expect(media[0]?.requestId).toBe('pointer-clear-request');
    const joined = lines.join('\n');
    expect(joined).not.toContain(finalKey);
    expect(joined).not.toContain('forced pointer clear failure');

    const getsBefore = bucket.getCalls.length;
    const publicRes = await app.request(
      `/api/v1/service-packages/${body.slug}`,
      undefined,
      testEnv(url)
    );
    expect(publicRes.status).toBe(200);
    const publicBody = (await publicRes.json()) as SaveBody;
    expect(publicBody.coverImageUrl).toBe(body.coverImageUrl);
    expect(JSON.stringify(publicBody)).not.toContain(finalKey);
    expect(JSON.stringify(publicBody)).not.toContain('covers/');
    expect(JSON.stringify(publicBody)).not.toContain('.jpg');
    expect(bucket.getCalls.length).toBe(getsBefore);
  });

  it('interleaves two replacements: the last committed cover stays readable and only retired files delete', async () => {
    await attachOutgoing({
      packageId: ids.packageSimple,
      status: 'derived',
      originalKey: OLD_HANDLE,
      renditions: oldRenditionValues,
    });
    let releaseFirstPut!: () => void;
    const firstPutGate = new Promise<void>((resolve) => {
      releaseFirstPut = resolve;
    });
    let firstPutReached!: () => void;
    const firstPutSignal = new Promise<void>((resolve) => {
      firstPutReached = resolve;
    });
    const bucket = createCoverBucket(
      {
        ...oldBucketSeeds(),
        [STAGING_A]: jpegSeed(),
        [STAGING_B]: jpegSeed(),
      },
      {
        onPut: async (callIndex) => {
          if (callIndex === 1) {
            firstPutReached();
            await firstPutGate;
          }
        },
      }
    );
    const env = { ...testEnv(url), MEDIA_BUCKET: bucket.bucket };
    const tokenA = (await signUpSession(url, 'cover-interleave-a@sevendays.test')).token;
    const tokenB = (await signUpSession(url, 'cover-interleave-b@sevendays.test')).token;
    const requestA = app.request(
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json', ...bearer(tokenA) },
        body: JSON.stringify(simplePayload({ coverImageKey: STAGING_A })),
      },
      env
    );
    await firstPutSignal;
    const requestB = app.request(
      `/api/v1/admin/service-packages/${ids.packageSimple}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json', ...bearer(tokenB) },
        body: JSON.stringify(simplePayload({ coverImageKey: STAGING_B })),
      },
      env
    );
    const resB = await requestB;
    expect(resB.status).toBe(200);
    const bodyB = (await resB.json()) as SaveBody;
    const [rowAfterB] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageSimple));
    const keyB = rowAfterB?.coverImageKey ?? '';
    expect(bodyB.coverImageUrl).toBe(`${BASE}/${keyB}`);
    expect(keyB).not.toBe(OLD_HANDLE);
    for (const oldKey of OLD_OWNED) {
      expect(bucket.object(oldKey)?.deleted).toBe(true);
    }

    releaseFirstPut();
    const resA = await requestA;
    expect(resA.status).toBe(200);
    const bodyA = (await resA.json()) as SaveBody;
    const [rowAfterA] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.id, ids.packageSimple));
    const keyA = rowAfterA?.coverImageKey ?? '';
    expect(keyA).toMatch(/^covers\/[0-9a-f-]{36}\.jpg$/);
    expect(keyA).not.toBe(keyB);
    expect(keyA).not.toBe(OLD_HANDLE);
    expect(bodyA.coverImageUrl).toBe(`${BASE}/${keyA}`);
    expect(await db.select().from(images)).toEqual([]);

    const publicRes = await app.request(
      '/api/v1/service-packages/simple-package',
      undefined,
      testEnv(url)
    );
    expect(publicRes.status).toBe(200);
    const publicBody = (await publicRes.json()) as SaveBody;
    expect(publicBody.coverImageUrl).toBe(`${BASE}/${keyA}`);
    expect(bucket.object(keyA)?.deleted).toBe(false);
    expect(bucket.liveKeys()).toEqual([keyA]);
    const expectedDelete = sorted([STAGING_A, STAGING_B, ...OLD_OWNED, keyB]);
    expect(sorted(bucket.deleteCalls)).toEqual(expectedDelete);
    expect(new Set(bucket.deleteCalls).size).toBe(bucket.deleteCalls.length);
    expect(bucket.deleteCalls).not.toContain(keyA);
  });

  it('unknown commit outcome never guesses cleanup and logs an operation correlation id', async () => {
    const bucket = createCoverBucket({ [STAGING_A]: jpegSeed() });
    const imagesStub = createImagesStub();
    const committedThenLostDb = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === 'transaction') {
          return async (
            callback: Parameters<typeof db.transaction>[0],
            config?: Parameters<typeof db.transaction>[1]
          ) => {
            await target.transaction(callback, config);
            throw new Error('connection lost after commit');
          };
        }
        const value = Reflect.get(target, prop, receiver);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const lines = captureLines();
    const logger = createRequestLogger('unknown-outcome-request');
    const input = createServicePackageSchema.parse(
      save({
        name: 'Unknown Outcome Package',
        coverImageKey: STAGING_A,
        frames: [],
        inclusions: [],
      })
    );
    await expect(
      createAdminPackage(
        committedThenLostDb,
        envFor(bucket, imagesStub, { COVER_RENDITIONS_ENABLED: 'on' }),
        {
          actorId: 'actor-unknown',
          actorEmail: 'unknown-outcome@sevendays.test',
          requestId: 'unknown-outcome-request',
        },
        input,
        logger
      )
    ).rejects.toThrow('connection lost after commit');

    const [row] = await db
      .select()
      .from(servicePackages)
      .where(eq(servicePackages.name, 'Unknown Outcome Package'));
    expect(row).toBeDefined();
    const finalKey = row?.coverImageKey ?? '';
    const imageRows = await db.select().from(images);
    expect(imageRows).toHaveLength(1);
    expect(imageRows[0]).toMatchObject({
      imageKey: finalKey,
      status: 'derived',
      originalKey: finalKey,
    });
    const audits = await db.select().from(auditLog);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ entityId: row?.id, action: 'create' });

    expect(bucket.deleteCalls).toEqual([STAGING_A]);
    expect(bucket.liveKeys()).toEqual(
      sorted([finalKey, ...(imageRows[0]?.renditions.map((rendition) => rendition.key) ?? [])])
    );
    const media = parseLines(lines).filter((line) => line.evt === 'media_failure');
    expect(media).toHaveLength(1);
    expect(media[0]).toMatchObject({
      op: 'publish',
      reason: 'outcome_unknown',
      requestId: 'unknown-outcome-request',
    });
    expect(String(media[0]?.correlationId)).toMatch(/^[0-9a-f-]{36}$/);
    const joined = lines.join('\n');
    expect(joined).not.toContain(finalKey);
    expect(joined).not.toContain(STAGING_A);
    expect(joined).not.toContain('covers/');
    for (const rendition of imageRows[0]?.renditions ?? []) {
      expect(joined).not.toContain(rendition.key);
    }
  });
});
