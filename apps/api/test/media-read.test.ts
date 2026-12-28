import {
  branches,
  galleryPhotos,
  homeReelFrames,
  images,
  servicePackages,
  siteSettings,
  studioServices,
} from '@sevendays/db';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/index.js';
import { signUpSession } from './helpers/auth.js';
import { createTestDb } from './helpers/db.js';
import { DEV_ADMIN_ORIGIN, DEV_SITE_ORIGIN, mailOffTestEnv } from './helpers/env.js';
import { loadGalleryFixtures } from './helpers/fixtures.js';
import { truncateAll } from './helpers/truncate.js';

const url = process.env.TEST_DATABASE_URL as string;
const db = createTestDb(url);
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

type BucketObject = { bytes: Uint8Array; contentType: string };
function createReadBucket(initial: Record<string, BucketObject>) {
  const objects = new Map(Object.entries(initial));
  const getCalls: string[] = [];
  const bucket = {
    async get(key: string) {
      getCalls.push(key);
      const obj = objects.get(key);
      if (!obj) return null;
      return {
        key,
        size: obj.bytes.byteLength,
        httpMetadata: { contentType: obj.contentType },
        body: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(obj.bytes);
            controller.close();
          },
        }),
      };
    },
  } as unknown as R2Bucket;
  return { bucket, getCalls };
}

const bytesOf = (text: string) => new TextEncoder().encode(text);

const KEYS = {
  logo: 'brand/logo.jpg',
  galleryPublic: 'gallery/public.jpg',
  galleryInactive: 'gallery/inactive.jpg',
  branchPublic: 'covers/branch-public.jpg',
  branchInactive: 'covers/branch-inactive.jpg',
  servicePublic: 'covers/service-public.jpg',
  serviceInactive: 'covers/service-inactive.jpg',
  reelOnly: 'home-reel/reel-only.jpg',
  packageLegacy: 'covers/package-legacy.jpg',
  packageUnderived: 'covers/package-underived.jpg',
  pkg800: 'renditions/package-cover/pkg-800.webp',
  pkg1600: 'renditions/package-cover/pkg-1600.webp',
  pkg2048: 'renditions/package-cover/pkg-2048.webp',
  noOrig800: 'renditions/package-cover/no-orig-800.webp',
  noOrig1600: 'renditions/package-cover/no-orig-1600.webp',
  noOrig2048: 'renditions/package-cover/no-orig-2048.webp',
} as const;

const BUCKET_OBJECTS: Record<string, BucketObject> = {
  [KEYS.logo]: { bytes: bytesOf('LOGO-BYTES'), contentType: 'image/png' },
  [KEYS.galleryPublic]: {
    bytes: bytesOf('GALLERY-PUBLIC-BYTES'),
    contentType: 'image/x-gallery-marker',
  },
  [KEYS.galleryInactive]: { bytes: bytesOf('GALLERY-INACTIVE-BYTES'), contentType: 'image/jpeg' },
  [KEYS.branchPublic]: { bytes: bytesOf('BRANCH-PUBLIC-BYTES'), contentType: 'image/jpeg' },
  [KEYS.branchInactive]: { bytes: bytesOf('BRANCH-INACTIVE-BYTES'), contentType: 'image/jpeg' },
  [KEYS.servicePublic]: { bytes: bytesOf('SERVICE-PUBLIC-BYTES'), contentType: 'image/jpeg' },
  [KEYS.serviceInactive]: { bytes: bytesOf('SERVICE-INACTIVE-BYTES'), contentType: 'image/jpeg' },
  [KEYS.reelOnly]: { bytes: bytesOf('REEL-ONLY-BYTES'), contentType: 'image/jpeg' },
  [KEYS.packageLegacy]: { bytes: bytesOf('PKG-LEGACY-BYTES'), contentType: 'image/jpeg' },
  [KEYS.packageUnderived]: { bytes: bytesOf('PKG-UNDERIVED-BYTES'), contentType: 'image/jpeg' },
  [KEYS.pkg800]: { bytes: bytesOf('PKG-800-BYTES'), contentType: 'image/webp' },
  [KEYS.pkg1600]: { bytes: bytesOf('PKG-1600-BYTES'), contentType: 'image/webp' },
  [KEYS.pkg2048]: { bytes: bytesOf('PKG-2048-BYTES'), contentType: 'image/webp' },
  [KEYS.noOrig800]: { bytes: bytesOf('NO-ORIG-800-BYTES'), contentType: 'image/webp' },
  [KEYS.noOrig1600]: { bytes: bytesOf('NO-ORIG-1600-BYTES'), contentType: 'image/webp' },
  [KEYS.noOrig2048]: { bytes: bytesOf('NO-ORIG-2048-BYTES'), contentType: 'image/webp' },
};

type Fixtures = {
  site: ReturnType<typeof createReadBucket>;
  branchPublic: string;
  branchInactive: string;
  servicePublic: string;
  serviceInactive: string;
  galleryPublic: string;
  galleryInactive: string;
  galleryUncategorized: string;
  reelGalleryFrame: string;
  reelHiddenFrame: string;
  reelOnlyFrame: string;
  pkgLegacy: string;
  pkgUnderived: string;
  pkgDerived: string;
  pkgNoOriginal: string;
};

async function setupFixtures(): Promise<Fixtures> {
  const site = createReadBucket(BUCKET_OBJECTS);
  await db.insert(siteSettings).values({ logoImageKey: KEYS.logo });
  const gallery = await loadGalleryFixtures(db);
  await db
    .update(galleryPhotos)
    .set({ r2Key: KEYS.galleryPublic })
    .where(eq(galleryPhotos.id, gallery.photoA));

  const [inactivePhoto] = await db
    .insert(galleryPhotos)
    .values({
      r2Key: KEYS.galleryInactive,
      categoryId: gallery.categoryA,
      position: 4,
      isActive: false,
    })
    .returning({ id: galleryPhotos.id });
  const [uncategorizedPhoto] = await db
    .insert(galleryPhotos)
    .values({
      r2Key: 'gallery/uncategorized.jpg',
      categoryId: null,
      position: 5,
      isActive: true,
    })
    .returning({ id: galleryPhotos.id });
  if (!inactivePhoto || !uncategorizedPhoto) throw new Error('gallery fixtures missing');

  const [branchPublic] = await db
    .insert(branches)
    .values({
      name: 'Media Branch Live',
      address: '1 Media St',
      phone: '+63 900 000 1001',
      coverImageKey: KEYS.branchPublic,
    })
    .returning({ id: branches.id });
  const [branchInactive] = await db
    .insert(branches)
    .values({
      name: 'Media Branch Hidden',
      address: '2 Media St',
      phone: '+63 900 000 1002',
      coverImageKey: KEYS.branchInactive,
      isActive: false,
    })
    .returning({ id: branches.id });
  const [servicePublic] = await db
    .insert(studioServices)
    .values({
      name: 'Media Service Live',
      description: 'Live service',
      priceCents: 1000,
      coverImageKey: KEYS.servicePublic,
    })
    .returning({ id: studioServices.id });
  const [serviceInactive] = await db
    .insert(studioServices)
    .values({
      name: 'Media Service Hidden',
      description: 'Hidden service',
      priceCents: 1000,
      coverImageKey: KEYS.serviceInactive,
      isActive: false,
    })
    .returning({ id: studioServices.id });
  if (!branchPublic || !branchInactive || !servicePublic || !serviceInactive) {
    throw new Error('entity fixtures missing');
  }

  const [reelGalleryFrame] = await db
    .insert(homeReelFrames)
    .values({ position: 1, galleryPhotoId: gallery.photoA })
    .returning({ id: homeReelFrames.id });
  const [reelHiddenFrame] = await db
    .insert(homeReelFrames)
    .values({ position: 2, galleryPhotoId: inactivePhoto.id })
    .returning({ id: homeReelFrames.id });
  const [reelOnlyFrame] = await db
    .insert(homeReelFrames)
    .values({ position: 3, reelPhotoKey: KEYS.reelOnly, reelPhotoAlt: 'Reel only' })
    .returning({ id: homeReelFrames.id });
  if (!reelGalleryFrame || !reelHiddenFrame || !reelOnlyFrame) {
    throw new Error('reel fixtures missing');
  }

  const pkg = async (name: string, slug: string, coverImageKey: string, isActive = true) => {
    const [row] = await db
      .insert(servicePackages)
      .values({
        name,
        slug,
        description: name,
        priceCents: 1000,
        coverImageKey,
        isActive,
      })
      .returning({ id: servicePackages.id });
    if (!row) throw new Error('package fixture missing');
    return row.id;
  };
  const pkgLegacy = await pkg('Media Legacy', 'media-legacy', KEYS.packageLegacy);
  const pkgUnderived = await pkg('Media Underived', 'media-underived', KEYS.packageUnderived);
  await db.insert(images).values({
    imageKey: KEYS.packageUnderived,
    purpose: 'package-cover',
    status: 'underived',
    originalKey: KEYS.packageUnderived,
    width: null,
    height: null,
    renditions: [],
  });
  const pkgDerived = await pkg('Media Derived', 'media-derived', 'covers/pkg-derived.jpg');
  await db.insert(images).values({
    imageKey: 'covers/pkg-derived.jpg',
    purpose: 'package-cover',
    status: 'derived',
    originalKey: 'covers/pkg-derived.jpg',
    width: 2048,
    height: 1536,
    renditions: [
      { key: KEYS.pkg800, format: 'webp', width: 800, height: 600 },
      { key: KEYS.pkg1600, format: 'webp', width: 1600, height: 1200 },
      { key: KEYS.pkg2048, format: 'webp', width: 2048, height: 1536 },
    ],
  });
  const pkgNoOriginal = await pkg(
    'Media No Original',
    'media-no-original',
    'covers/pkg-no-orig.jpg'
  );
  await db.insert(images).values({
    imageKey: 'covers/pkg-no-orig.jpg',
    purpose: 'package-cover',
    status: 'derived',
    originalKey: null,
    width: 2048,
    height: 1536,
    renditions: [
      { key: KEYS.noOrig800, format: 'webp', width: 800, height: 600 },
      { key: KEYS.noOrig1600, format: 'webp', width: 1600, height: 1200 },
      { key: KEYS.noOrig2048, format: 'webp', width: 2048, height: 1536 },
    ],
  });

  return {
    site,
    branchPublic: branchPublic.id,
    branchInactive: branchInactive.id,
    servicePublic: servicePublic.id,
    serviceInactive: serviceInactive.id,
    galleryPublic: gallery.photoA,
    galleryInactive: inactivePhoto.id,
    galleryUncategorized: uncategorizedPhoto.id,
    reelGalleryFrame: reelGalleryFrame.id,
    reelHiddenFrame: reelHiddenFrame.id,
    reelOnlyFrame: reelOnlyFrame.id,
    pkgLegacy,
    pkgUnderived,
    pkgDerived,
    pkgNoOriginal,
  };
}

let fx: Fixtures;
const privateEnv = (overrides: Record<string, unknown> = {}) => ({
  ...mailOffTestEnv(url),
  MEDIA_BUCKET: fx.site.bucket,
  ...overrides,
});

beforeEach(async () => {
  await truncateAll(db);
  fx = await setupFixtures();
});

describe('private-environment read serialization (#445 Task 2)', () => {
  it('exposes site-origin media URLs across public reads, including logo, covers, both reel sources and every package width', async () => {
    const env = privateEnv();
    const settings = (await (
      await app.request('/api/v1/site-settings', undefined, env)
    ).json()) as { logoImageUrl: string | null };
    expect(settings.logoImageUrl).toBe(`${DEV_SITE_ORIGIN}/media/site-logo`);

    const branchesBody = (await (await app.request('/api/v1/branches', undefined, env)).json()) as {
      id: string;
      coverImageUrl: string | null;
    }[];
    expect(branchesBody.find((b) => b.id === fx.branchPublic)?.coverImageUrl).toBe(
      `${DEV_SITE_ORIGIN}/media/branch-cover/${fx.branchPublic}`
    );
    expect(branchesBody.some((b) => b.id === fx.branchInactive)).toBe(false);

    const servicesBody = (await (
      await app.request('/api/v1/studio-services', undefined, env)
    ).json()) as { id: string; coverImageUrl: string | null }[];
    expect(servicesBody.find((s) => s.id === fx.servicePublic)?.coverImageUrl).toBe(
      `${DEV_SITE_ORIGIN}/media/service-cover/${fx.servicePublic}`
    );

    const galleryBody = (await (await app.request('/api/v1/gallery', undefined, env)).json()) as {
      photos: { id: string; photoUrl: string }[];
    };
    expect(galleryBody.photos.find((p) => p.id === fx.galleryPublic)?.photoUrl).toBe(
      `${DEV_SITE_ORIGIN}/media/gallery-photo/${fx.galleryPublic}`
    );
    expect(galleryBody.photos.some((p) => p.id === fx.galleryInactive)).toBe(false);

    const reelBody = (await (await app.request('/api/v1/home-reel', undefined, env)).json()) as {
      frames: { id: string; photoUrl: string }[];
    };
    expect(reelBody.frames.find((f) => f.id === fx.reelGalleryFrame)?.photoUrl).toBe(
      `${DEV_SITE_ORIGIN}/media/home-reel-frame/${fx.reelGalleryFrame}`
    );
    expect(reelBody.frames.find((f) => f.id === fx.reelOnlyFrame)?.photoUrl).toBe(
      `${DEV_SITE_ORIGIN}/media/home-reel-frame/${fx.reelOnlyFrame}`
    );
    expect(reelBody.frames.some((f) => f.id === fx.reelHiddenFrame)).toBe(false);
    expect(JSON.stringify(reelBody)).not.toContain(KEYS.galleryPublic);
    expect(JSON.stringify(reelBody)).not.toContain(KEYS.reelOnly);

    const packagesBody = (await (
      await app.request('/api/v1/service-packages', undefined, env)
    ).json()) as {
      id: string;
      coverImageUrl: string | null;
      coverImage: {
        src: string;
        srcset: { src: string; width: number; height: number }[];
      } | null;
    }[];
    const derived = packagesBody.find((p) => p.id === fx.pkgDerived);
    expect(derived?.coverImageUrl).toBe(
      `${DEV_SITE_ORIGIN}/media/package-cover/${fx.pkgDerived}?width=1600`
    );
    expect(derived?.coverImage?.src).toBe(
      `${DEV_SITE_ORIGIN}/media/package-cover/${fx.pkgDerived}?width=1600`
    );
    expect(derived?.coverImage?.srcset.map((c) => c.src)).toEqual(
      [800, 1600, 2048].map(
        (width) => `${DEV_SITE_ORIGIN}/media/package-cover/${fx.pkgDerived}?width=${width}`
      )
    );
    expect(derived?.coverImage?.srcset.map((c) => c.width)).toEqual([800, 1600, 2048]);
    const noOriginal = packagesBody.find((p) => p.id === fx.pkgNoOriginal);
    expect(noOriginal?.coverImage?.srcset.map((c) => c.src)).toEqual(
      [800, 1600, 2048].map(
        (width) => `${DEV_SITE_ORIGIN}/media/package-cover/${fx.pkgNoOriginal}?width=${width}`
      )
    );
    expect(noOriginal?.coverImageUrl).toBe(
      `${DEV_SITE_ORIGIN}/media/package-cover/${fx.pkgNoOriginal}?width=1600`
    );
    const legacy = packagesBody.find((p) => p.id === fx.pkgLegacy);
    expect(legacy?.coverImageUrl).toBe(`${DEV_SITE_ORIGIN}/media/package-cover/${fx.pkgLegacy}`);
    expect(legacy?.coverImage).toBeNull();
    expect(JSON.stringify(packagesBody)).not.toContain(KEYS.pkg800);
    expect(JSON.stringify(packagesBody)).not.toContain(KEYS.pkgLegacy);
  });

  it('serializes by route surface: admin reads use the admin origin and never infer from a forged Host', async () => {
    const { token } = await signUpSession(url, 'media-surface@sevendays.test');
    const env = privateEnv();

    const forgedPublic = await app.request(
      '/api/v1/site-settings',
      { headers: { host: 'evil.example' } },
      env
    );
    expect(forgedPublic.headers.get('location')).toBeNull();
    expect(((await forgedPublic.json()) as { logoImageUrl: string }).logoImageUrl).toBe(
      `${DEV_SITE_ORIGIN}/media/site-logo`
    );

    const adminSettings = await app.request(
      '/api/v1/admin/site-settings',
      { headers: { ...bearer(token), host: 'evil.example' } },
      env
    );
    expect(adminSettings.status).toBe(200);
    expect(((await adminSettings.json()) as { logoImageUrl: string }).logoImageUrl).toBe(
      `${DEV_ADMIN_ORIGIN}/media/site-logo`
    );

    const adminBranches = (await (
      await app.request('/api/v1/admin/branches', { headers: bearer(token) }, env)
    ).json()) as { id: string; coverImageUrl: string | null }[];
    expect(adminBranches.find((b) => b.id === fx.branchPublic)?.coverImageUrl).toBe(
      `${DEV_ADMIN_ORIGIN}/media/branch-cover/${fx.branchPublic}`
    );
    expect(adminBranches.find((b) => b.id === fx.branchInactive)?.coverImageUrl).toBe(
      `${DEV_ADMIN_ORIGIN}/media/branch-cover/${fx.branchInactive}`
    );
    const adminGallery = (await (
      await app.request('/api/v1/admin/gallery-photos', { headers: bearer(token) }, env)
    ).json()) as { id: string; photoUrl: string }[];
    expect(adminGallery.find((p) => p.id === fx.galleryInactive)?.photoUrl).toBe(
      `${DEV_ADMIN_ORIGIN}/media/gallery-photo/${fx.galleryInactive}`
    );
    const adminPackages = (await (
      await app.request('/api/v1/admin/service-packages', { headers: bearer(token) }, env)
    ).json()) as { id: string; coverImageUrl: string | null }[];
    expect(adminPackages.find((p) => p.id === fx.pkgDerived)?.coverImageUrl).toBe(
      `${DEV_ADMIN_ORIGIN}/media/package-cover/${fx.pkgDerived}?width=1600`
    );
  });
});

describe('public and staff media routes (#445 Task 2)', () => {
  const media = (path: string, env = privateEnv(), headers?: Record<string, string>) =>
    app.request(path, headers ? { headers } : undefined, env);

  it('serves the singleton logo, both reel sources, every cover width and missing-original renditions with unchanged bytes/content type and no public caching', async () => {
    const cases: [string, string, string][] = [
      ['/api/v1/media/site-logo', 'LOGO-BYTES', 'image/png'],
      [
        `/api/v1/media/gallery-photo/${fx.galleryPublic}`,
        'GALLERY-PUBLIC-BYTES',
        'image/x-gallery-marker',
      ],
      [`/api/v1/media/branch-cover/${fx.branchPublic}`, 'BRANCH-PUBLIC-BYTES', 'image/jpeg'],
      [`/api/v1/media/service-cover/${fx.servicePublic}`, 'SERVICE-PUBLIC-BYTES', 'image/jpeg'],
      [
        `/api/v1/media/home-reel-frame/${fx.reelGalleryFrame}`,
        'GALLERY-PUBLIC-BYTES',
        'image/x-gallery-marker',
      ],
      [`/api/v1/media/home-reel-frame/${fx.reelOnlyFrame}`, 'REEL-ONLY-BYTES', 'image/jpeg'],
      [`/api/v1/media/package-cover/${fx.pkgLegacy}`, 'PKG-LEGACY-BYTES', 'image/jpeg'],
      [`/api/v1/media/package-cover/${fx.pkgUnderived}`, 'PKG-UNDERIVED-BYTES', 'image/jpeg'],
      [`/api/v1/media/package-cover/${fx.pkgDerived}`, 'PKG-1600-BYTES', 'image/webp'],
      [`/api/v1/media/package-cover/${fx.pkgDerived}?width=800`, 'PKG-800-BYTES', 'image/webp'],
      [`/api/v1/media/package-cover/${fx.pkgDerived}?width=1600`, 'PKG-1600-BYTES', 'image/webp'],
      [`/api/v1/media/package-cover/${fx.pkgDerived}?width=2048`, 'PKG-2048-BYTES', 'image/webp'],
      [
        `/api/v1/media/package-cover/${fx.pkgNoOriginal}?width=800`,
        'NO-ORIG-800-BYTES',
        'image/webp',
      ],
      [
        `/api/v1/media/package-cover/${fx.pkgNoOriginal}?width=1600`,
        'NO-ORIG-1600-BYTES',
        'image/webp',
      ],
      [
        `/api/v1/media/package-cover/${fx.pkgNoOriginal}?width=2048`,
        'NO-ORIG-2048-BYTES',
        'image/webp',
      ],
    ];
    for (const [path, body, contentType] of cases) {
      const res = await media(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get('content-type'), path).toBe(contentType);
      expect(res.headers.get('cache-control'), path).toContain('private');
      expect(res.headers.get('cache-control'), path).toContain('no-store');
      expect(res.headers.get('location'), path).toBeNull();
      expect(await res.text(), path).toBe(body);
    }
  });

  it('rejects malformed selectors and width misuse with 400 and no-store', async () => {
    const before = fx.site.getCalls.length;
    for (const path of [
      '/api/v1/media/unknown-kind/00000000-0000-4000-8000-000000000000',
      '/api/v1/media/gallery-photo/not-a-uuid',
      '/api/v1/media/gallery-photo/..%2F..%2Fbrand%2Flogo.jpg',
      '/api/v1/media/gallery-photo/https%3A%2F%2Fr2.example%2Fobject%3FX-Amz-Signature%3Dabc',
      `/api/v1/media/branch-cover/${fx.branchPublic}?width=800`,
      `/api/v1/media/package-cover/${fx.pkgDerived}?width=abc`,
      `/api/v1/media/package-cover/${fx.pkgDerived}?width=0`,
      `/api/v1/media/package-cover/${fx.pkgDerived}?width=-1`,
      `/api/v1/media/package-cover/${fx.pkgDerived}?width=1.5`,
      '/api/v1/media/site-logo?width=800',
      '/api/v1/media/site-logo?key=brand/logo.jpg',
      `/api/v1/media/package-cover/${fx.pkgDerived}?key=covers/secret.jpg`,
    ]) {
      const res = await media(path);
      expect(res.status, path).toBe(400);
      expect(res.headers.get('cache-control'), path).toContain('private, no-store');
    }
    expect(fx.site.getCalls.length).toBe(before);
  });

  it('answers 404 for missing/ineligible public objects and unlisted widths, without public caching', async () => {
    for (const path of [
      '/api/v1/media/gallery-photo/ffffffff-ffff-4fff-8fff-ffffffffffff',
      `/api/v1/media/gallery-photo/${fx.galleryInactive}`,
      `/api/v1/media/gallery-photo/${fx.galleryUncategorized}`,
      `/api/v1/media/branch-cover/${fx.branchInactive}`,
      `/api/v1/media/service-cover/${fx.serviceInactive}`,
      `/api/v1/media/home-reel-frame/${fx.reelHiddenFrame}`,
      `/api/v1/media/package-cover/${fx.pkgDerived}?width=999`,
      `/api/v1/media/package-cover/${fx.pkgUnderived}?width=800`,
    ]) {
      const res = await media(path);
      expect(res.status, path).toBe(404);
      expect(res.headers.get('cache-control'), path).toContain('private, no-store');
    }
  });

  it('requires a staff session on admin media (an Access OTP header is not a session)', async () => {
    const { token } = await signUpSession(url, 'media-staff@sevendays.test');
    for (const path of [
      '/api/v1/admin/media/site-logo',
      `/api/v1/admin/media/gallery-photo/${fx.galleryInactive}`,
    ]) {
      const anon = await media(path);
      expect(anon.status, path).toBe(401);
      const otp = await media(path, privateEnv(), {
        'cf-access-authenticated-user-email': 'reviewer@example.com',
        'cf-access-jwt-assertion': 'header.payload.signature',
      });
      expect(otp.status, path).toBe(401);
    }
    const staff = await media(
      `/api/v1/admin/media/gallery-photo/${fx.galleryInactive}`,
      privateEnv(),
      {
        ...bearer(token),
      }
    );
    expect(staff.status).toBe(200);
    expect(await staff.text()).toBe('GALLERY-INACTIVE-BYTES');
    const inactiveBranch = await media(
      `/api/v1/admin/media/branch-cover/${fx.branchInactive}`,
      privateEnv(),
      {
        ...bearer(token),
      }
    );
    expect(inactiveBranch.status).toBe(200);
    expect(await inactiveBranch.text()).toBe('BRANCH-INACTIVE-BYTES');
  });

  it('a forged Host cannot alter media output or introduce a redirect', async () => {
    const res = await media(`/api/v1/media/gallery-photo/${fx.galleryPublic}`, privateEnv(), {
      host: 'attacker.example',
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
    expect(await res.text()).toBe('GALLERY-PUBLIC-BYTES');
  });
});
