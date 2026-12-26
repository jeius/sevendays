import {
  attires,
  images,
  packageInclusionAttires,
  packageInclusions,
  printSizes,
  servicePackages,
} from '@sevendays/db';
import type { ServicePackageRead } from '@sevendays/types';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index.js';
import { signUpSession } from './helpers/auth.js';
import { createTestDb } from './helpers/db.js';
import { testEnv } from './helpers/env.js';
import type { FixtureIds } from './helpers/fixtures.js';
import { loadFixtures } from './helpers/fixtures.js';
import { truncateAll } from './helpers/truncate.js';

const url = process.env.TEST_DATABASE_URL as string;
const db = createTestDb(url);
let ids: FixtureIds;

beforeEach(async () => {
  await truncateAll(db);
  ids = await loadFixtures(db);
});

describe('GET /api/v1/service-packages', () => {
  it('returns active packages with resolved inclusions, frames, and catalog-ordered attires', async () => {
    const res = await app.request('/api/v1/service-packages', undefined, testEnv(url));
    expect(res.status).toBe(200);
    const body = (await res.json()) as ServicePackageRead[];

    expect(body).toHaveLength(2);
    const combined = body.find((p) => p.id === ids.packageCombined);
    const simple = body.find((p) => p.id === ids.packageSimple);
    expect(combined).toBeDefined();
    expect(simple).toBeDefined();
    expect(body.some((p) => p.id === ids.packageRetired)).toBe(false);

    // M2 ticket 01: the wire shape carries the new catalog fields (the client
    // unwrap() requires slug, prove the API serves it before types ship).
    expect(simple?.slug).toBe('simple-package');
    expect(simple?.isFeatured).toBe(false);

    const framed = combined?.inclusions.find((i) => i.kind === 'framed_picture');
    expect(framed).toBeDefined();
    expect(framed?.printSize?.code).toBe('11x14');
    expect(framed?.attires.map((a) => a.name)).toEqual(['Filipiniana', 'Executive']);

    const prints = combined?.inclusions.filter((i) => i.kind === 'print');
    expect(prints.length).toBeGreaterThan(0);
    for (const print of prints) {
      expect(print.attires.map((a) => a.name)).toEqual(['Toga']);
    }

    const privilege = combined?.inclusions.find((i) => i.kind === 'privilege');
    expect(privilege).toBeDefined();
    expect(privilege?.attires).toEqual([]);
    expect(privilege?.printSize).toBeNull();

    for (const p of [combined, simple]) {
      expect(p?.frames.map((f) => f.frameNumber)).toEqual([1]);
    }
  });
});

describe('GET /api/v1/service-packages/:slug', () => {
  it('returns one active package with resolved inclusions and frames (200)', async () => {
    const res = await app.request(
      '/api/v1/service-packages/simple-package',
      undefined,
      testEnv(url)
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as ServicePackageRead;

    expect(body.slug).toBe('simple-package');
    expect(body.id).toBe(ids.packageSimple);
    expect(body.isFeatured).toBe(false);
    expect(body.inclusions).toHaveLength(1);
    expect(body.inclusions[0]?.kind).toBe('print');
    expect(body.inclusions[0]?.printSize?.code).toBe('2R');
    expect(body.inclusions[0]?.attires.map((a) => a.name)).toEqual(['Toga']);
    expect(body.frames.map((f) => f.frameNumber)).toEqual([1]);
  });

  it('returns the uniform 404 envelope for an unknown slug', async () => {
    const res = await app.request(
      '/api/v1/service-packages/no-such-package',
      undefined,
      testEnv(url)
    );
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Package not found.');
  });

  it('returns 404 for an inactive package slug', async () => {
    const res = await app.request(
      '/api/v1/service-packages/retired-package',
      undefined,
      testEnv(url)
    );
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Package not found.');
  });
});

describe('public trim rules, position ordering, and resolved URLs (#138)', () => {
  it('a deactivated print size hides its referencing inclusion entirely', async () => {
    await db.update(printSizes).set({ isActive: false }).where(eq(printSizes.id, ids.printSize2x2));
    const res = await app.request('/api/v1/service-packages', undefined, testEnv(url));
    expect(res.status).toBe(200);
    const body = (await res.json()) as ServicePackageRead[];
    const combined = body.find((p) => p.id === ids.packageCombined);
    expect(combined?.inclusions.map((i) => [i.kind, i.printSize?.code ?? null])).toEqual([
      ['framed_picture', '11x14'],
      ['print', '2R'],
      ['privilege', null],
    ]);
  });

  it('a deactivated attire trims from the list; the inclusion still renders', async () => {
    await db.update(attires).set({ isActive: false }).where(eq(attires.id, ids.attireToga));
    const res = await app.request('/api/v1/service-packages', undefined, testEnv(url));
    expect(res.status).toBe(200);
    const body = (await res.json()) as ServicePackageRead[];
    const combined = body.find((p) => p.id === ids.packageCombined);
    const framed = combined?.inclusions.find((i) => i.kind === 'framed_picture');
    expect(framed?.attires.map((a) => a.name)).toEqual(['Filipiniana', 'Executive']);
    for (const print of combined?.inclusions.filter((i) => i.kind === 'print') ?? []) {
      expect(print.attires).toEqual([]);
    }
    // The privilege has no attires and no size, untouched by either rule.
    const privilege = combined?.inclusions.find((i) => i.kind === 'privilege');
    expect(privilege).toBeDefined();
    expect(privilege?.attires).toEqual([]);
  });

  it('a package whose inclusions all trim away still lists with inclusions: []', async () => {
    await db.update(printSizes).set({ isActive: false }).where(eq(printSizes.id, ids.printSize2R));
    await db.update(printSizes).set({ isActive: false }).where(eq(printSizes.id, ids.printSize2x2));
    const res = await app.request('/api/v1/service-packages', undefined, testEnv(url));
    expect(res.status).toBe(200);
    const body = (await res.json()) as ServicePackageRead[];
    const simple = body.find((p) => p.id === ids.packageSimple);
    expect(simple).toBeDefined();
    expect(simple?.name).toBe('Simple Package');
    expect(simple?.priceCents).toBe(90000);
    expect(simple?.inclusions).toEqual([]);
    // Frames are not inclusions, the trim never touches them.
    expect(simple?.frames.map((f) => f.frameNumber)).toEqual([1]);
    // The combined package keeps its framed picture and its privilege.
    const combined = body.find((p) => p.id === ids.packageCombined);
    expect(combined?.inclusions.map((i) => i.kind)).toEqual(['framed_picture', 'privilege']);
  });

  it('inclusions order by (position, id), not by id', async () => {
    await db
      .update(packageInclusions)
      .set({ position: 1 })
      .where(eq(packageInclusions.id, ids.inclusionPrint2R));
    await db
      .update(packageInclusions)
      .set({ position: 2 })
      .where(eq(packageInclusions.id, ids.inclusionPrint2x2));
    await db
      .update(packageInclusions)
      .set({ position: 3 })
      .where(eq(packageInclusions.id, ids.inclusionFramed11x14));
    const res = await app.request('/api/v1/service-packages', undefined, testEnv(url));
    expect(res.status).toBe(200);
    const body = (await res.json()) as ServicePackageRead[];
    const combined = body.find((p) => p.id === ids.packageCombined);
    // Insert-time positions read framed → 2R → 2x2 (positions are distinct,
    // so the id tiebreak never runs, minted uuids carry no order); the
    // swapped positions must win.
    expect(combined?.inclusions.map((i) => i.printSize?.code ?? i.kind)).toEqual([
      '2R',
      '2x2',
      '11x14',
      'privilege',
    ]);
  });

  it('junction attires order by (position, id), not by created_at', async () => {
    // Fixtures insert Filipiniana first (strictly earlier created_at) at
    // position 1; swapping the POSITIONS must flip the read order, the
    // dead (created_at, id) key would keep Filipiniana first.
    await db
      .update(packageInclusionAttires)
      .set({ position: 2 })
      .where(eq(packageInclusionAttires.id, ids.junctionFramedFilipiniana));
    await db
      .update(packageInclusionAttires)
      .set({ position: 1 })
      .where(eq(packageInclusionAttires.id, ids.junctionFramedExecutive));
    const res = await app.request('/api/v1/service-packages', undefined, testEnv(url));
    expect(res.status).toBe(200);
    const body = (await res.json()) as ServicePackageRead[];
    const framed = body
      .find((p) => p.id === ids.packageCombined)
      ?.inclusions.find((i) => i.kind === 'framed_picture');
    expect(framed?.attires.map((a) => a.name)).toEqual(['Executive', 'Filipiniana']);
  });

  it('coverImageUrl resolves against MEDIA_PUBLIC_BASE_URL and the raw key never appears', async () => {
    await db
      .update(servicePackages)
      .set({ coverImageKey: 'covers/01234567-0000-4000-8000-000000000001.jpg' })
      .where(eq(servicePackages.id, ids.packageCombined));
    const res = await app.request('/api/v1/service-packages', undefined, testEnv(url));
    expect(res.status).toBe(200);
    const body = (await res.json()) as ServicePackageRead[];
    const combined = body.find((p) => p.id === ids.packageCombined);
    expect(combined).toBeDefined();
    expect(combined?.coverImageUrl).toBe(
      'https://pub-test.r2.dev/covers/01234567-0000-4000-8000-000000000001.jpg'
    );
    expect(body.find((p) => p.id === ids.packageSimple)?.coverImageUrl).toBeNull();
    expect(combined).not.toHaveProperty('coverImageKey');
  });

  it('the by-slug read applies the same trim and URL resolution', async () => {
    await db.update(printSizes).set({ isActive: false }).where(eq(printSizes.id, ids.printSize2R));
    await db
      .update(servicePackages)
      .set({ coverImageKey: 'covers/01234567-0000-4000-8000-000000000002.jpg' })
      .where(eq(servicePackages.id, ids.packageSimple));
    const res = await app.request(
      '/api/v1/service-packages/simple-package',
      undefined,
      testEnv(url)
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as ServicePackageRead;
    // Simple's only inclusion referenced the deactivated 2R, the by-slug
    // read trims it away too (the all-trimmed package still renders).
    expect(body.inclusions).toEqual([]);
    expect(body.coverImageUrl).toBe(
      'https://pub-test.r2.dev/covers/01234567-0000-4000-8000-000000000002.jpg'
    );
  });

  it('a package deactivated through the admin PUT serves the uniform 404 by slug and vanishes from the list', async () => {
    const { token } = await signUpSession(url, 'slug-404@sevendays.test');
    const bearerHeader = { authorization: `Bearer ${token}` };
    const created = await app.request(
      '/api/v1/admin/service-packages',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...bearerHeader },
        body: JSON.stringify({
          name: 'Slug 404 Probe',
          description: 'Created to be deactivated.',
          priceCents: 120000,
          durationMinutes: null,
          isActive: true,
          isFeatured: false,
          frames: [],
          inclusions: [],
        }),
      },
      testEnv(url)
    );
    expect(created.status).toBe(201);
    const pkg = (await created.json()) as { id: string; slug: string };
    expect(pkg.slug).toBe('slug-404-probe');

    // Live by slug before the flip…
    const before = await app.request(
      `/api/v1/service-packages/${pkg.slug}`,
      undefined,
      testEnv(url)
    );
    expect(before.status).toBe(200);

    // …deactivated through the CMS path…
    const deactivated = await app.request(
      `/api/v1/admin/service-packages/${pkg.id}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json', ...bearerHeader },
        body: JSON.stringify({
          name: 'Slug 404 Probe',
          description: 'Created to be deactivated.',
          priceCents: 120000,
          durationMinutes: null,
          isActive: false,
          isFeatured: false,
          frames: [],
          inclusions: [],
          slug: pkg.slug,
        }),
      },
      testEnv(url)
    );
    expect(deactivated.status).toBe(200);

    // …serves the EXISTING uniform not-found by slug, byte-identical wording.
    const after = await app.request(
      `/api/v1/service-packages/${pkg.slug}`,
      undefined,
      testEnv(url)
    );
    expect(after.status).toBe(404);
    expect(((await after.json()) as { error: string }).error).toBe('Package not found.');

    const list = await app.request('/api/v1/service-packages', undefined, testEnv(url));
    const body = (await list.json()) as { slug: string }[];
    expect(body.some((p) => p.slug === pkg.slug)).toBe(false);
  });
});

describe('cover projections across both generations (#411)', () => {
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
    const completeHandle = 'covers/aaaaaaaa-0000-4000-8000-000000000001.jpg';
    const k800 = 'renditions/package-cover/aaaaaaaa-0000-4000-8000-000000000101.webp';
    const k1600 = 'renditions/package-cover/aaaaaaaa-0000-4000-8000-000000000102.webp';
    const k2048 = 'renditions/package-cover/aaaaaaaa-0000-4000-8000-000000000103.webp';
    const u599 = `${BASE}/renditions/package-cover/alpha-599.webp`;
    const u800 = `${BASE}/${k800}`;
    const u1600 = `${BASE}/${k1600}`;
    const u2048 = `${BASE}/${k2048}`;

    // Complete derived set on the combined fixture (Original still pending
    // pruning: the read must expose only the verified WebP set).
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

    // Inactive package carries a cover too; eligibility must keep it hidden.
    await attachImage(ids.packageRetired, {
      imageKey: 'covers/retired-handle.jpg',
      status: 'derived',
      originalKey: 'covers/retired-handle.jpg',
      width: 599,
      height: 450,
      renditions: [
        {
          key: 'renditions/package-cover/retired-599.webp',
          format: 'webp',
          width: 599,
          height: 450,
        },
      ],
    });

    const alphaId = await insertPackage('Alpha 599 Package', 'alpha-599-package');
    const alphaHandle = 'covers/alpha-599.jpg';
    await attachImage(alphaId, {
      imageKey: alphaHandle,
      status: 'derived',
      originalKey: alphaHandle,
      width: 599,
      height: 450,
      renditions: [
        { key: 'renditions/package-cover/alpha-599.webp', format: 'webp', width: 599, height: 450 },
      ],
    });

    const bravoId = await insertPackage('Bravo Legacy Package', 'bravo-legacy-package');
    const legacyKey = 'covers/bravo-legacy.jpg';
    await db
      .update(servicePackages)
      .set({ coverImageKey: legacyKey })
      .where(eq(servicePackages.id, bravoId));

    const charlieId = await insertPackage('Charlie Underived Package', 'charlie-underived-package');
    const charlieHandle = 'covers/charlie-underived.jpg';
    await attachImage(charlieId, {
      imageKey: charlieHandle,
      status: 'underived',
      originalKey: charlieHandle,
      width: null,
      height: null,
      renditions: [],
    });

    const deltaId = await insertPackage('Delta Malformed Package', 'delta-malformed-package');
    const deltaHandle = 'covers/delta-malformed.jpg';
    const deltaCandidateA = 'renditions/package-cover/delta-duplicate-a.webp';
    await attachImage(deltaId, {
      imageKey: deltaHandle,
      status: 'derived',
      originalKey: deltaHandle,
      width: 2048,
      height: 1536,
      renditions: [
        { key: deltaCandidateA, format: 'webp', width: 800, height: 600 },
        {
          key: 'renditions/package-cover/delta-duplicate-b.webp',
          format: 'webp',
          width: 800,
          height: 600,
        },
      ],
    });

    const echoId = await insertPackage(
      'Echo Malformed Empty Package',
      'echo-malformed-empty-package'
    );
    const echoHandle = 'covers/echo-malformed.jpg';
    await attachImage(echoId, {
      imageKey: echoHandle,
      status: 'derived',
      originalKey: echoHandle,
      width: null,
      height: null,
      renditions: [
        { key: 'renditions/package-cover/echo-bad.webp', format: 'jpeg', width: 800, height: 600 },
      ],
    });

    const res = await app.request('/api/v1/service-packages', undefined, testEnv(url));
    expect(res.status).toBe(200);
    const body = (await res.json()) as RawRow[];

    expect(body.map((p) => p.name)).toEqual([
      'Alpha 599 Package',
      'Bravo Legacy Package',
      'Charlie Underived Package',
      'Combined Package',
      'Delta Malformed Package',
      'Echo Malformed Empty Package',
      'Simple Package',
    ]);
    expect(body.some((p) => p.slug === 'retired-package')).toBe(false);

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

    const combined = mustFind(body, 'combined-package');
    assertCompleteCover(combined);

    const alpha = mustFind(body, 'alpha-599-package');
    expect(alpha.coverImageUrl).toBe(u599);
    expect(alpha.coverImage).toEqual({
      src: u599,
      width: 599,
      height: 450,
      srcset: [{ src: u599, width: 599, height: 450 }],
    });
    assertNoLeakedFields(alpha);

    const bravo = mustFind(body, 'bravo-legacy-package');
    expect(bravo.coverImageUrl).toBe(`${BASE}/${legacyKey}`);
    expect(bravo.coverImage).toBeNull();
    assertNoLeakedFields(bravo);

    const charlie = mustFind(body, 'charlie-underived-package');
    expect(charlie.coverImageUrl).toBe(`${BASE}/${charlieHandle}`);
    expect(charlie.coverImage).toBeNull();
    assertNoLeakedFields(charlie);

    const delta = mustFind(body, 'delta-malformed-package');
    expect(delta.coverImage).toBeNull();
    expect(delta.coverImageUrl).toBe(`${BASE}/${deltaCandidateA}`);
    assertNoLeakedFields(delta);
    expect(JSON.stringify(delta)).not.toContain(deltaHandle);

    const echo = mustFind(body, 'echo-malformed-empty-package');
    expect(echo.coverImage).toBeNull();
    expect(echo.coverImageUrl).toBeNull();
    assertNoLeakedFields(echo);
    expect(JSON.stringify(echo)).not.toContain(echoHandle);

    const simple = mustFind(body, 'simple-package');
    expect(simple.coverImageUrl).toBeNull();
    expect(simple.coverImage).toBeNull();
    assertNoLeakedFields(simple);

    // The by-slug read shares the exact projection.
    const singleRes = await app.request(
      '/api/v1/service-packages/combined-package',
      undefined,
      testEnv(url)
    );
    expect(singleRes.status).toBe(200);
    assertCompleteCover((await singleRes.json()) as RawRow);

    // Eligibility is unchanged: the inactive package still 404s by slug.
    const retiredRes = await app.request(
      '/api/v1/service-packages/retired-package',
      undefined,
      testEnv(url)
    );
    expect(retiredRes.status).toBe(404);

    // Inclusion trimming and ordering stay intact while covers project.
    await db.update(printSizes).set({ isActive: false }).where(eq(printSizes.id, ids.printSize2R));
    const trimmedRes = await app.request('/api/v1/service-packages', undefined, testEnv(url));
    expect(trimmedRes.status).toBe(200);
    const trimmed = (await trimmedRes.json()) as RawRow[];
    expect(trimmed.map((p) => p.name)).toEqual(body.map((p) => p.name));
    expect(mustFind(trimmed, 'combined-package').inclusions.map((i) => i.kind)).toEqual([
      'framed_picture',
      'print',
      'privilege',
    ]);
    expect(mustFind(trimmed, 'combined-package').coverImageUrl).toBe(u1600);
    expect(mustFind(trimmed, 'simple-package').inclusions).toEqual([]);
  });
});
