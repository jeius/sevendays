import { auditLog, galleryCategories, galleryPhotos, testimonials } from '@sevendays/db';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index.js';
import { signUpSession } from './helpers/auth.js';
import { createTestDb } from './helpers/db.js';
import { testEnv } from './helpers/env.js';
import type { GalleryFixtureIds } from './helpers/fixtures.js';
import { loadGalleryFixtures } from './helpers/fixtures.js';
import { stubCommitBucket } from './helpers/r2-stub.js';
import { truncateAll } from './helpers/truncate.js';

const url = process.env.TEST_DATABASE_URL as string;
const db = createTestDb(url);
let ids: GalleryFixtureIds;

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

beforeEach(async () => {
  await truncateAll(db);
  ids = await loadGalleryFixtures(db);
});

describe('gallery categories admin CRUD', () => {
  it('GET / lists ALL rows including the deactivated one, position-ordered', async () => {
    const res = await authed(
      'GET',
      '/api/v1/admin/gallery-categories',
      'admin-cats-list@sevendays.test'
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { name: string; position: number; isActive: boolean }[];
    expect(body.map((c) => c.name)).toEqual(['Weddings', 'Graduation', 'Retired Tab']);
    expect(body.find((c) => c.name === 'Retired Tab')?.isActive).toBe(false);
  });

  it('POST → 201 with the server-assigned position (max + 1)', async () => {
    const res = await authed(
      'POST',
      '/api/v1/admin/gallery-categories',
      'admin-cats-post@sevendays.test',
      {
        name: 'Portraits',
      }
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { id: string; position: number; isActive: boolean };
    expect(body.position).toBe(4);
    expect(body.isActive).toBe(true);
  });

  it('POST duplicate name → 400 with the name field detail', async () => {
    const res = await authed(
      'POST',
      '/api/v1/admin/gallery-categories',
      'admin-cats-dup@sevendays.test',
      {
        name: 'Weddings',
      }
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[]; message: string }[] };
    expect(body.details).toEqual([{ path: ['name'], message: 'already in use' }]);
  });

  it('PUT renames and deactivates → 200 (full-object)', async () => {
    const res = await authed(
      'PUT',
      `/api/v1/admin/gallery-categories/${ids.categoryA}`,
      'admin-cats-put@sevendays.test',
      { name: 'Weddings & Events', isActive: false }
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { name: string; isActive: boolean };
    expect(body.name).toBe('Weddings & Events');
    expect(body.isActive).toBe(false);
  });

  it('GET /:id unknown → the per-entity 404', async () => {
    const res = await authed(
      'GET',
      '/api/v1/admin/gallery-categories/00000000-0000-4000-8000-000000000000',
      'admin-cats-404@sevendays.test'
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Gallery category not found.' });
  });

  it('PUT /order full-replace renumbers 1..N in payload order, deactivated rows included', async () => {
    const res = await authed(
      'PUT',
      '/api/v1/admin/gallery-categories/order',
      'admin-cats-order@sevendays.test',
      {
        categoryIds: [ids.categoryB, ids.categoryA, ids.categoryRetired],
      }
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { name: string; position: number }[];
    expect(body.map((c) => c.name)).toEqual(['Graduation', 'Weddings', 'Retired Tab']);
    expect(body.map((c) => c.position)).toEqual([1, 2, 3]);
  });

  it('PUT /order with a missing row → 400 and positions untouched', async () => {
    const res = await authed(
      'PUT',
      '/api/v1/admin/gallery-categories/order',
      'admin-cats-orderbad@sevendays.test',
      {
        categoryIds: [ids.categoryA, ids.categoryB],
      }
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[]; message: string }[] };
    expect(body.details[0]?.path).toEqual(['categoryIds']);
    expect(body.details[0]?.message).toContain(ids.categoryRetired);
    const rows = await db
      .select({ position: galleryCategories.position })
      .from(galleryCategories)
      .where(eq(galleryCategories.id, ids.categoryRetired));
    expect(rows[0]?.position).toBe(3);
  });

  it('anonymous POST with a validation-bait body → the 401 envelope BEFORE validation', async () => {
    const res = await app.request(
      '/api/v1/admin/gallery-categories',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ position: 1 }),
      },
      testEnv(url)
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Authentication required.' });
  });
});

describe('testimonials admin CRUD', () => {
  it('GET / lists ALL rows including the deactivated one, position-ordered', async () => {
    const res = await authed(
      'GET',
      '/api/v1/admin/testimonials',
      'admin-testi-list@sevendays.test'
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { person: string; position: number; isActive: boolean }[];
    expect(body.map((t) => t.position)).toEqual([1, 2, 3]);
    expect(body.find((t) => t.person === 'Former Client')?.isActive).toBe(false);
  });

  it('POST → 201 with the server-assigned position (max + 1)', async () => {
    const res = await authed(
      'POST',
      '/api/v1/admin/testimonials',
      'admin-testi-post@sevendays.test',
      {
        quote: 'Booking was painless and the gallery came fast.',
        person: 'Ana, class 2025',
      }
    );
    expect(res.status).toBe(201);
    expect(((await res.json()) as { position: number }).position).toBe(4);
  });

  it('PUT flips isActive → 200', async () => {
    const res = await authed(
      'PUT',
      `/api/v1/admin/testimonials/${ids.testimonialA}`,
      'admin-testi-put@sevendays.test',
      {
        quote: 'The photos came out better than we hoped.',
        person: 'Maria, batch 2026',
        isActive: false,
      }
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { isActive: boolean }).isActive).toBe(false);
  });

  it('PUT /order full-replace renumbers truthfully', async () => {
    const res = await authed(
      'PUT',
      '/api/v1/admin/testimonials/order',
      'admin-testi-order@sevendays.test',
      {
        testimonialIds: [ids.testimonialB, ids.testimonialRetired, ids.testimonialA],
      }
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { person: string; position: number }[];
    expect(body.map((t) => t.person)).toEqual(['Jon & Riza', 'Former Client', 'Maria, batch 2026']);
    expect(body.map((t) => t.position)).toEqual([1, 2, 3]);
  });

  it('PUT /order with an unknown id → 400 and positions untouched', async () => {
    const res = await authed(
      'PUT',
      '/api/v1/admin/testimonials/order',
      'admin-testi-orderbad@sevendays.test',
      {
        testimonialIds: [
          ids.testimonialA,
          ids.testimonialB,
          '00000000-0000-4000-8000-000000000000',
        ],
      }
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[]; message: string }[] };
    expect(body.details[0]?.path).toEqual(['testimonialIds']);
  });

  it('PUT /order with a DUPLICATE id → 400 naming the duplicate, positions untouched', async () => {
    // #137 T7 minor: the third arm of checkCompleteOrder. A payload listing
    // every row exactly once EXCEPT one row twice answers exactly one
    // duplicate detail, and the write never runs.
    const res = await authed(
      'PUT',
      '/api/v1/admin/testimonials/order',
      'admin-testi-orderdup@sevendays.test',
      {
        testimonialIds: [
          ids.testimonialA,
          ids.testimonialA,
          ids.testimonialB,
          ids.testimonialRetired,
        ],
      }
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: string;
      details: { path: string[]; message: string }[];
    };
    expect(body.error).toBe('The order payload must list every row exactly once.');
    expect(body.details).toEqual([
      { path: ['testimonialIds'], message: `duplicate id ${ids.testimonialA}` },
    ]);
    const rows = await db
      .select({ position: testimonials.position })
      .from(testimonials)
      .where(eq(testimonials.id, ids.testimonialB));
    expect(rows[0]?.position).toBe(2); // the fixture position, untouched
  });

  it('anonymous POST with a validation-bait body → the 401 envelope BEFORE validation', async () => {
    const res = await app.request(
      '/api/v1/admin/testimonials',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ position: 0 }),
      },
      testEnv(url)
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Authentication required.' });
  });
});

describe('gallery photos admin CRUD', () => {
  const STAGING = 'tmp/00000000-0000-4000-8000-000000000000.jpg';
  const PHOTO_A_KEY = 'gallery/aaaaaaaa-0000-4000-8000-000000000001.jpg';

  it('GET / lists ALL rows including the deactivated one, photoUrl resolved, NO raw key anywhere', async () => {
    const res = await authed(
      'GET',
      '/api/v1/admin/gallery-photos',
      'admin-photos-list@sevendays.test'
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; photoUrl: string; isActive: boolean }[];
    expect(body).toHaveLength(3);
    const retired = body.find((p) => p.id === ids.photoRetired);
    expect(retired?.isActive).toBe(false);
    for (const photo of body) {
      expect(photo.photoUrl.startsWith('https://pub-test.r2.dev/gallery/')).toBe(true);
    }
    expect(JSON.stringify(body).includes('r2Key')).toBe(false);
  });

  it('POST with a staging key → 201; the key is commit-verified, promoted, and the row carries the final key', async () => {
    const stub = stubCommitBucket({ [STAGING]: { size: 1024, contentType: 'image/jpeg' } });
    const res = await app.request(
      '/api/v1/admin/gallery-photos',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${(await signUpSession(url, 'admin-photos-post@sevendays.test')).token}`,
        },
        body: JSON.stringify({
          r2Key: STAGING,
          title: 'Toga portrait',
          caption: null,
          categoryId: ids.categoryA,
        }),
      },
      { ...testEnv(url), MEDIA_BUCKET: stub.bucket }
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { id: string; photoUrl: string; position: number };
    expect(body.photoUrl).toMatch(/^https:\/\/pub-test\.r2\.dev\/gallery\/[0-9a-f-]{36}\.jpg$/);
    expect(body.position).toBe(4);
    expect(stub.deleteCalls).toEqual([STAGING]);
  });

  it('POST with a foreign key → 400 with the r2Key detail and NO row created', async () => {
    const res = await authed(
      'POST',
      '/api/v1/admin/gallery-photos',
      'admin-photos-foreign@sevendays.test',
      {
        r2Key: 'gallery/00000000-0000-4000-8000-000000000000.jpg',
      }
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[]; message: string }[] };
    expect(body.details[0]?.path).toEqual(['r2Key']);
    const rows = await db.select({ id: galleryPhotos.id }).from(galleryPhotos);
    expect(rows).toHaveLength(3);
  });

  it('POST with an unknown categoryId → 400 BEFORE any bucket call (no orphan promote)', async () => {
    const stub = stubCommitBucket({ [STAGING]: { size: 1024, contentType: 'image/jpeg' } });
    const res = await app.request(
      '/api/v1/admin/gallery-photos',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${(await signUpSession(url, 'admin-photos-badcat@sevendays.test')).token}`,
        },
        body: JSON.stringify({
          r2Key: STAGING,
          categoryId: '00000000-0000-4000-8000-000000000000',
        }),
      },
      { ...testEnv(url), MEDIA_BUCKET: stub.bucket }
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[]; message: string }[] };
    expect(body.details[0]?.path).toEqual(['categoryId']);
    expect(stub.putCalls).toEqual([]);
  });

  it('PUT metadata is full-object, null clears title/categoryId and isActive flips', async () => {
    const res = await authed(
      'PUT',
      `/api/v1/admin/gallery-photos/${ids.photoA}`,
      'admin-photos-put@sevendays.test',
      { title: null, caption: null, categoryId: null, isActive: false }
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      title: string | null;
      categoryId: string | null;
      isActive: boolean;
    };
    expect(body.title).toBeNull();
    expect(body.categoryId).toBeNull();
    expect(body.isActive).toBe(false);
  });

  it('PUT with a new r2Key replaces the photo, new final key in the row, the OLD object deleted after', async () => {
    const stub = stubCommitBucket({ [STAGING]: { size: 1024, contentType: 'image/jpeg' } });
    const res = await app.request(
      `/api/v1/admin/gallery-photos/${ids.photoA}`,
      {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${(await signUpSession(url, 'admin-photos-replace@sevendays.test')).token}`,
        },
        body: JSON.stringify({
          title: null,
          caption: null,
          categoryId: ids.categoryB,
          isActive: true,
          r2Key: STAGING,
        }),
      },
      { ...testEnv(url), MEDIA_BUCKET: stub.bucket }
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { photoUrl: string };
    expect(body.photoUrl).toMatch(/^https:\/\/pub-test\.r2\.dev\/gallery\//);
    expect(stub.deleteCalls).toEqual([STAGING, PHOTO_A_KEY]);
  });

  it('PUT /order full-replace renumbers, the deactivated photo is renumbered too', async () => {
    const res = await authed(
      'PUT',
      '/api/v1/admin/gallery-photos/order',
      'admin-photos-order@sevendays.test',
      {
        photoIds: [ids.photoRetired, ids.photoB, ids.photoA],
      }
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; position: number }[];
    expect(body.map((p) => p.id)).toEqual([ids.photoRetired, ids.photoB, ids.photoA]);
    expect(body.map((p) => p.position)).toEqual([1, 2, 3]);
  });

  it('PUT /order incomplete → 400 and positions untouched', async () => {
    const res = await authed(
      'PUT',
      '/api/v1/admin/gallery-photos/order',
      'admin-photos-orderbad@sevendays.test',
      {
        photoIds: [ids.photoA],
      }
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: { path: string[]; message: string }[] };
    expect(body.details[0]?.path).toEqual(['photoIds']);
    const rows = await db
      .select({ position: galleryPhotos.position })
      .from(galleryPhotos)
      .where(eq(galleryPhotos.id, ids.photoRetired));
    expect(rows[0]?.position).toBe(3);
  });

  it('GET /:id unknown → the per-entity 404', async () => {
    const res = await authed(
      'GET',
      '/api/v1/admin/gallery-photos/00000000-0000-4000-8000-000000000000',
      'admin-photos-404@sevendays.test'
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Photo not found.' });
  });

  it('anonymous POST with a validation-bait body → the 401 envelope BEFORE validation', async () => {
    const res = await app.request(
      '/api/v1/admin/gallery-photos',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ r2Key: 42 }),
      },
      testEnv(url)
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Authentication required.' });
  });
});

describe('eligible gallery photo pages (#394)', () => {
  const uuid = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

  it('eligible pages filter before counting and slicing', async () => {
    await db.delete(galleryPhotos);
    const { categoryA, categoryB } = ids;
    const eligible = Array.from({ length: 25 }, (_, index) => {
      const id = uuid(index + 1);
      const position = index < 11 ? index + 1 : index < 13 ? 12 : index;
      return {
        id,
        r2Key: `gallery/${id}.jpg`,
        title: `Eligible ${index + 1}`,
        caption: null,
        categoryId: categoryA,
        position,
        isActive: true,
      };
    });
    const inactive = {
      id: 'b0000000-0000-4000-8000-000000000001',
      r2Key: 'gallery/bbbbbbbb-0000-4000-8000-000000000001.jpg',
      title: 'Inactive photo',
      caption: null,
      categoryId: categoryB,
      position: 2,
      isActive: false,
    };
    const uncategorized = {
      id: 'b0000000-0000-4000-8000-000000000002',
      r2Key: 'gallery/bbbbbbbb-0000-4000-8000-000000000002.jpg',
      title: 'Uncategorized photo',
      caption: null,
      categoryId: null,
      position: 3,
      isActive: true,
    };
    await db.insert(galleryPhotos).values([...eligible, inactive, uncategorized].reverse());
    const expectedIds = [...eligible]
      .sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((row) => row.id);

    const { token } = await signUpSession(url, 'admin-photos-eligible@sevendays.test');
    const pages: {
      items: { id: string; updatedAt: string; photoUrl: string }[];
      page: number;
      pageSize: number;
      total: number;
    }[] = [];
    for (const pageNumber of [1, 2, 3, 4]) {
      const res = await app.request(
        `/api/v1/admin/gallery-photos/eligible?page=${pageNumber}`,
        { headers: bearer(token) },
        testEnv(url)
      );
      expect(res.status).toBe(200);
      pages.push(
        (await res.json()) as {
          items: { id: string; updatedAt: string; photoUrl: string }[];
          page: number;
          pageSize: number;
          total: number;
        }
      );
    }

    expect(pages.map((page) => page.page)).toEqual([1, 2, 3, 4]);
    expect(pages.map((page) => page.pageSize)).toEqual([12, 12, 12, 12]);
    expect(pages.map((page) => page.items.length)).toEqual([12, 12, 1, 0]);
    expect(pages.map((page) => page.total)).toEqual([25, 25, 25, 25]);
    const eligibleIds = pages.flatMap((page) => page.items.map((item) => item.id));
    expect(eligibleIds).toEqual(expectedIds);
    expect(eligibleIds).not.toContain(inactive.id);
    expect(eligibleIds).not.toContain(uncategorized.id);
    for (const item of pages.flatMap((page) => page.items)) {
      expect(item.photoUrl.startsWith('https://pub-test.r2.dev/gallery/')).toBe(true);
      expect(typeof item.updatedAt).toBe('string');
      expect('r2Key' in item).toBe(false);
    }

    const all = await app.request(
      '/api/v1/admin/gallery-photos',
      { headers: bearer(token) },
      testEnv(url)
    );
    expect(all.status).toBe(200);
    expect((await all.json()) as unknown[]).toHaveLength(27);
  });

  it('empty data returns the empty first page', async () => {
    await db.delete(galleryPhotos);
    const res = await authed(
      'GET',
      '/api/v1/admin/gallery-photos/eligible',
      'admin-photos-eligible-empty@sevendays.test'
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [], page: 1, pageSize: 12, total: 0 });
  });

  it('staff gate precedes query parsing', async () => {
    const anonymous = await app.request(
      '/api/v1/admin/gallery-photos/eligible?page=0',
      undefined,
      testEnv(url)
    );
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toEqual({ error: 'Authentication required.' });

    const { token } = await signUpSession(url, 'admin-photos-eligible-page@sevendays.test');
    for (const bad of ['0', '-1', '1.5', 'abc']) {
      const res = await app.request(
        `/api/v1/admin/gallery-photos/eligible?page=${bad}`,
        { headers: bearer(token) },
        testEnv(url)
      );
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe('Invalid request payload.');
    }

    const omitted = await app.request(
      '/api/v1/admin/gallery-photos/eligible',
      { headers: bearer(token) },
      testEnv(url)
    );
    expect(omitted.status).toBe(200);
    expect(((await omitted.json()) as { page: number }).page).toBe(1);
  });
});

describe('audit rows (M6 #185, one per committed mutation, tx-gated)', () => {
  const rows = async () => db.select().from(auditLog);

  it('category POST → one create row with the name; a duplicate-name 400 records nothing', async () => {
    const res = await authed(
      'POST',
      '/api/v1/admin/gallery-categories',
      'audit-cat-a@sevendays.test',
      {
        name: 'Audit Tab',
      }
    );
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const dup = await authed(
      'POST',
      '/api/v1/admin/gallery-categories',
      'audit-cat-b@sevendays.test',
      {
        name: 'Weddings', // fixture name, the uniqueness collision
      }
    );
    expect(dup.status).toBe(400);
    const all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      entity: 'gallery-category',
      entityId: id,
      action: 'create',
      summary: 'Audit Tab',
      actorEmail: 'audit-cat-a@sevendays.test',
    });
  });

  it('the three order PUTs → one reorder row each (entityId null, summary null, the family, not a row); an incomplete payload records nothing', async () => {
    const cats = await authed(
      'PUT',
      '/api/v1/admin/gallery-categories/order',
      'audit-order-c@sevendays.test',
      { categoryIds: [ids.categoryB, ids.categoryRetired, ids.categoryA] }
    );
    const tes = await authed(
      'PUT',
      '/api/v1/admin/testimonials/order',
      'audit-order-t@sevendays.test',
      { testimonialIds: [ids.testimonialB, ids.testimonialRetired, ids.testimonialA] }
    );
    const pho = await authed(
      'PUT',
      '/api/v1/admin/gallery-photos/order',
      'audit-order-p@sevendays.test',
      { photoIds: [ids.photoB, ids.photoRetired, ids.photoA] }
    );
    expect([cats.status, tes.status, pho.status]).toEqual([200, 200, 200]);
    const bad = await authed(
      'PUT',
      '/api/v1/admin/gallery-categories/order',
      'audit-order-bad@sevendays.test',
      { categoryIds: [ids.categoryA] } // missing rows → 400 before any write
    );
    expect(bad.status).toBe(400);
    const all = await rows();
    expect(all.filter((row) => row.action === 'reorder')).toHaveLength(3);
    expect(all.every((row) => row.entityId === null && row.summary === null)).toBe(true);
    expect(new Set(all.map((row) => row.entity))).toEqual(
      new Set(['gallery-category', 'testimonial', 'gallery-photo'])
    );
  });

  it('testimonial PUT flipping isActive → deactivate with summary = person', async () => {
    const res = await authed(
      'PUT',
      `/api/v1/admin/testimonials/${ids.testimonialA}`,
      'audit-te@sevendays.test',
      {
        quote: 'The photos came out better than we hoped.',
        person: 'Maria, batch 2026',
        isActive: false,
      }
    );
    expect(res.status).toBe(200);
    const all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      entity: 'testimonial',
      entityId: ids.testimonialA,
      action: 'deactivate',
      summary: 'Maria, batch 2026',
    });
  });

  it('photo POST with a staged object (the media commit) → one create row; summary = title, or the final key when untitled', async () => {
    const STAGING_TITLED = 'tmp/00000000-0000-4000-8000-0000000000b1.jpg';
    const STAGING_UNTITLED = 'tmp/00000000-0000-4000-8000-0000000000b2.jpg';
    const stub = stubCommitBucket({
      [STAGING_TITLED]: { size: 1024, contentType: 'image/jpeg' },
      [STAGING_UNTITLED]: { size: 1024, contentType: 'image/jpeg' },
    });
    const { token } = await signUpSession(url, 'audit-photo@sevendays.test');
    const post = (body: unknown) =>
      app.request(
        '/api/v1/admin/gallery-photos',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...bearer(token) },
          body: JSON.stringify(body),
        },
        { ...testEnv(url), MEDIA_BUCKET: stub.bucket }
      );
    const titled = await post({ r2Key: STAGING_TITLED, title: 'Titled portrait', caption: null });
    const untitled = await post({ r2Key: STAGING_UNTITLED });
    expect(titled.status).toBe(201);
    expect(untitled.status).toBe(201);
    const untitledId = ((await untitled.json()) as { id: string }).id;
    const [untitledRow] = await db
      .select()
      .from(galleryPhotos)
      .where(eq(galleryPhotos.id, untitledId));
    const all = await rows();
    expect(all).toHaveLength(2);
    expect(all.find((row) => row.summary === 'Titled portrait')).toMatchObject({
      entity: 'gallery-photo',
      action: 'create',
    });
    const untitledAudit = all.find((row) => row.entityId === untitledId);
    expect(untitledAudit?.summary).toBe(untitledRow?.r2Key);
  });

  it('photo PUT with a fresh staging key (replace) → one update row, summary = the new final key (title null)', async () => {
    const STAGING_REPLACE = 'tmp/00000000-0000-4000-8000-0000000000b3.jpg';
    const stub = stubCommitBucket({ [STAGING_REPLACE]: { size: 2048, contentType: 'image/jpeg' } });
    const { token } = await signUpSession(url, 'audit-photo-put@sevendays.test');
    const res = await app.request(
      `/api/v1/admin/gallery-photos/${ids.photoA}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json', ...bearer(token) },
        body: JSON.stringify({
          r2Key: STAGING_REPLACE,
          title: null,
          caption: null,
          categoryId: null,
          isActive: true,
        }),
      },
      { ...testEnv(url), MEDIA_BUCKET: stub.bucket }
    );
    expect(res.status).toBe(200);
    const [photoRow] = await db
      .select()
      .from(galleryPhotos)
      .where(eq(galleryPhotos.id, ids.photoA));
    const all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      entity: 'gallery-photo',
      entityId: ids.photoA,
      action: 'update',
    });
    expect(all[0]?.summary).toBe(photoRow?.r2Key);
  });
});
