import type { SaveHomeReelInput } from '@sevendays/types';
import { branchSchema, galleryPhotoPageSchema } from '@sevendays/types';
import { expect, it } from 'vitest';
import { ZodError } from 'zod';
import { ApiClientError } from '../src/error.js';
import {
  createApiClient,
  mediaProxyClientErrorResponse,
  mediaProxyErrorResponse,
  mediaProxyStreamResponse,
} from '../src/index.js';
import { toLoopbackFetch } from '../src/loopback.js';
import { unwrap } from '../src/unwrap.js';
import type { MockApi } from './mock-api.js';
import {
  mockApi,
  mockApiBrokenBranches,
  mockApiBrokenGallery,
  mockApiBrokenGalleryPageBadSize,
  mockApiBrokenGalleryPageMalformed,
  mockApiBrokenGalleryPageTooMany,
  mockApiBrokenHomeReelBadCleanup,
  mockApiBrokenHomeReelBadFraming,
  mockApiBrokenHomeReelInvalidIsPublic,
  mockApiBrokenHomeReelInvalidUrl,
  mockApiBrokenHomeReelR2Key,
  mockApiBrokenHomeReelUnconfirmedCleanup,
  mockApiBrokenHomeReelUnexpectedFraming,
  mockApiBrokenTestimonials,
  mockGalleryPageCapture,
  mockHomeReelCapture,
  mockMediaCapture,
  mockMediaPublicBytes,
  mockPackageThumbBytes,
  mockPackageThumbCapture,
} from './mock-api.js';

const BASE = 'http://localhost:4949/';

function clientFor(app: MockApi) {
  return createApiClient({ baseUrl: BASE, fetch: toLoopbackFetch(app) });
}

it('branches.list parses the payload into typed data', async () => {
  const client = clientFor(mockApi);
  const rows = await client.branches.list();
  expect(rows).toHaveLength(2);
  expect(rows[0]?.name).toBe('Main Studio');
  expect(rows[0]?.acceptsWalkIns).toBe(true);
  expect(rows[0]?.createdAt).toBeInstanceOf(Date);
  expect(rows[0]?.coverImageUrl).toBe(
    'https://pub-test.r2.dev/covers/11111111-1111-4111-8111-111111111111.jpg'
  );
  expect(rows[1]?.coverImageUrl).toBeNull();
});

it('servicePackages.list carries resolved lookups as typed data', async () => {
  const client = clientFor(mockApi);
  const rows = await client.servicePackages.list();
  expect(rows).toHaveLength(1);
  expect(rows[0]?.inclusions[0]?.printSize?.code).toBe('8R');
  expect(rows[0]?.frames).toHaveLength(1);
});

it('addonServices.list returns active add-ons', async () => {
  const client = clientFor(mockApi);
  const rows = await client.addonServices.list();
  expect(rows[0]?.name).toBe('Makeup');
});

it('appointments.create returns the created record with add-ons (201)', async () => {
  const client = clientFor(mockApi);
  const record = await client.appointments.create({
    branchId: '11111111-1111-4111-8111-111111111111',
    servicePackageId: '44444444-4444-4444-8444-444444444444',
    customerName: 'Ada Lovelace',
    customerEmail: 'ada@example.com',
    customerPhone: '+63 917 222 2222',
    scheduledAt: '2026-10-01T09:00:00.000Z',
    addonServiceIds: ['33333333-3333-4333-8333-333333333333'],
  });
  expect(record.bookedPriceCents).toBe(250000); // server snapshot, not caller input
  expect(record.addonServices[0]?.name).toBe('Makeup');
  expect(record.createdAt).toBeInstanceOf(Date);
});

it('appointments.list filters by branch', async () => {
  const client = clientFor(mockApi);
  const all = await client.appointments.list();
  const filtered = await client.appointments.list({
    query: { branchId: '22222222-2222-4222-8222-222222222222' },
  });
  expect(all).toHaveLength(1);
  expect(filtered).toHaveLength(0);
});

it('a schema-mismatched 2xx payload throws ZodError through the wrapper', async () => {
  const client = clientFor(mockApiBrokenBranches);
  await expect(client.branches.list()).rejects.toBeInstanceOf(ZodError);
});

it('a 400 envelope surfaces as ApiClientError with status + details', async () => {
  const client = clientFor(mockApi);
  const err = await client.appointments
    .create({
      branchId: '99999999-9999-4999-8999-999999999999',
      servicePackageId: '44444444-4444-4444-8444-444444444444',
      customerName: 'X',
      customerEmail: 'x@example.com',
      customerPhone: 'P',
      scheduledAt: '2026-10-01T09:00:00.000Z',
    })
    .catch((e) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  expect((err as ApiClientError).status).toBe(400);
  expect((err as ApiClientError).details).toEqual({ error: 'Unknown branchId.' });
});

it('a 404 envelope surfaces as ApiClientError through the unwrap gate', async () => {
  // Drive the mock's uniform notFound envelope through the exact gate the
  // wrappers use, same assertions the $url/raw path would hit.
  const res = await mockApi.request(`${BASE}api/v1/nope`);
  expect(res.status).toBe(404);
  const err = await unwrap(res, branchSchema.array()).catch((e) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  expect((err as ApiClientError).status).toBe(404);
  expect((err as ApiClientError).details).toEqual({ error: 'Not found.' });
});

it('servicePackages.bySlug returns the package with resolved lookups', async () => {
  const client = clientFor(mockApi);
  const pkg = await client.servicePackages.bySlug({ param: { slug: 'basic-package' } });
  expect(pkg.name).toBe('Basic Package');
  expect(pkg.slug).toBe('basic-package');
  expect(pkg.inclusions[0]?.printSize?.code).toBe('8R');
  expect(pkg.frames).toHaveLength(1);
});

it('servicePackages.bySlug surfaces the uniform 404 as ApiClientError', async () => {
  const client = clientFor(mockApi);
  const err = await client.servicePackages
    .bySlug({ param: { slug: 'no-such-package' } })
    .catch((e) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  expect((err as ApiClientError).status).toBe(404);
  expect((err as ApiClientError).details).toEqual({ error: 'Package not found.' });
});

it('appointments.get returns the record with add-on entries', async () => {
  const client = clientFor(mockApi);
  const record = await client.appointments.get({
    param: { id: '99999999-9999-4999-8999-999999999999' },
  });
  expect(record.bookedPriceCents).toBe(250000);
  expect(record.servicePackageId).toBe('44444444-4444-4444-8444-444444444444');
  expect(record.studioServiceId).toBeNull();
  expect(record.addonServices[0]?.name).toBe('Makeup');
  expect(record.createdAt).toBeInstanceOf(Date);
});

it('appointments.get surfaces the uniform 404 as ApiClientError', async () => {
  const client = clientFor(mockApi);
  const err = await client.appointments
    .get({ param: { id: 'f0000000-0000-4000-8000-000000000000' } })
    .catch((e) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  expect((err as ApiClientError).status).toBe(404);
  expect((err as ApiClientError).details).toEqual({ error: 'Appointment not found.' });
});

it('appointments.get rejects a non-uuid id with the uniform 400 as ApiClientError', async () => {
  const client = clientFor(mockApi);
  const err = await client.appointments.get({ param: { id: 'not-a-uuid' } }).catch((e) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  expect((err as ApiClientError).status).toBe(400);
  // The mock mirrors the real validator envelope (error + details); assert
  // the error wording via toMatchObject so the exact details payload can
  // evolve without weakening the seam.
  expect((err as ApiClientError).details).toMatchObject({ error: 'Invalid request payload.' });
});

it('studioServices.list returns active services with bookable branch ids', async () => {
  const client = clientFor(mockApi);
  const rows = await client.studioServices.list();
  expect(rows).toHaveLength(1);
  expect(rows[0]?.name).toBe('Portraits & ID Photo');
  expect(rows[0]?.priceCents).toBe(50000);
  expect(rows[0]?.bookableBranchIds).toEqual([
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222',
  ]);
  expect(rows[0]?.createdAt).toBeInstanceOf(Date);
});

it('gallery.list parses the assembled read into typed data', async () => {
  const client = clientFor(mockApi);
  const read = await client.gallery.list();
  expect(read.categories).toHaveLength(2);
  expect(read.categories[0]?.name).toBe('Weddings');
  expect(read.photos).toHaveLength(1);
  expect(read.photos[0]?.photoUrl).toBe(
    'https://pub-test.r2.dev/gallery/aaaaaaaa-0000-4000-8000-000000000001.jpg'
  );
  expect(read.photos[0]?.categoryId).toBe(read.categories[0]?.id);
  expect(read.photos[0]?.caption).toBe('Golden hour at the amphitheater');
});

it('gallery.list surfaces the uniform 404 envelope as ApiClientError', async () => {
  const client = clientFor(mockApiBrokenGallery);
  const err = await client.gallery.list().catch((e) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  expect((err as ApiClientError).status).toBe(404);
  expect((err as ApiClientError).details).toEqual({ error: 'Not found.' });
});

it('client validates pages', async () => {
  const client = clientFor(mockApi);
  mockGalleryPageCapture.lastEligiblePath = null;
  const page = await client.admin.galleryPhotos.eligible(2);
  expect(mockGalleryPageCapture.lastEligiblePath).toBe(
    '/api/v1/admin/gallery-photos/eligible?page=2'
  );
  expect(page.page).toBe(2);
  expect(page.pageSize).toBe(12);
  expect(page.total).toBe(13);
  expect(page.items).toHaveLength(1);
  expect(page.items[0]?.updatedAt).toBeInstanceOf(Date);

  const valid = {
    items: page.items,
    page: page.page,
    pageSize: page.pageSize,
    total: page.total,
  };
  expect(galleryPhotoPageSchema.safeParse({ ...valid, pageSize: 6 }).success).toBe(false);

  await expect(
    clientFor(mockApiBrokenGalleryPageTooMany).admin.galleryPhotos.eligible(1)
  ).rejects.toBeInstanceOf(ZodError);
  await expect(
    clientFor(mockApiBrokenGalleryPageBadSize).admin.galleryPhotos.eligible(1)
  ).rejects.toBeInstanceOf(ZodError);
  await expect(
    clientFor(mockApiBrokenGalleryPageMalformed).admin.galleryPhotos.eligible(1)
  ).rejects.toBeInstanceOf(ZodError);
});

it('admin.galleryPhotos.byId surfaces the uniform 404 for an unknown photo', async () => {
  const client = clientFor(mockApi);
  const err = await client.admin.galleryPhotos
    .byId({ param: { id: 'f0000000-0000-4000-8000-000000000000' } })
    .catch((e) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  expect((err as ApiClientError).status).toBe(404);
  expect((err as ApiClientError).details).toEqual({ error: 'Photo not found.' });
});

it('testimonials.list parses the public projection into typed data', async () => {
  const client = clientFor(mockApi);
  const rows = await client.testimonials.list();
  expect(rows).toHaveLength(1);
  expect(rows[0]?.quote).toBe('The photos came out better than we hoped.');
  expect(rows[0]?.person).toBe('Maria, batch 2026');
});

it('testimonials.list surfaces the uniform 404 envelope as ApiClientError', async () => {
  const client = clientFor(mockApiBrokenTestimonials);
  const err = await client.testimonials.list().catch((e) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  expect((err as ApiClientError).status).toBe(404);
  expect((err as ApiClientError).details).toEqual({ error: 'Not found.' });
});

it('siteSettings.get parses the born-empty singleton wire into typed data', async () => {
  const client = clientFor(mockApi);
  const settings = await client.siteSettings.get();
  expect(settings.brandName).toBeNull();
  expect(settings.bannerIsActive).toBe(false);
  expect(settings.logoImageUrl).toBeNull();
  expect('logoImageKey' in settings).toBe(false);
});

it('admin.siteSettings.update round-trips the full-object save through the parse gate', async () => {
  const client = clientFor(mockApi);
  const saved = await client.admin.siteSettings.update({
    brandName: 'Sevendays Studio',
    brandTagline: null,
    homeTitle: null,
    homeDescription: null,
    packagesTitle: null,
    packagesDescription: null,
    branchesTitle: null,
    branchesDescription: null,
    servicesTitle: null,
    servicesDescription: null,
    aboutTitle: null,
    aboutDescription: null,
    aboutStory: null,
    kickerGallery: null,
    kickerPackages: null,
    kickerServices: null,
    kickerTestimonials: null,
    socialInstagram: null,
    socialFacebook: null,
    socialTiktok: null,
    bannerTitle: null,
    bannerBody: null,
    bannerIsActive: true,
    contactEmail: 'hello@sevendays.ph',
    contactPhone: null,
    logoImageKey: 'tmp/00000000-0000-4000-8000-00000000000f.jpg',
  });
  expect(saved.brandName).toBe('Sevendays Studio');
  expect(saved.logoImageUrl).toBe(
    'https://pub-test.r2.dev/brand/00000000-0000-4000-8000-0000000000e1.jpg'
  );
  // The mock's GET now answers the saved state, the editor's load-after-save.
  const after = await client.siteSettings.get();
  expect(after.brandName).toBe('Sevendays Studio');
});

it('testimonialSubmissions.create parses the generic accepted body (message, nothing else)', async () => {
  const client = clientFor(mockApi);
  const accepted = await client.testimonialSubmissions.create({
    quote: 'The photographer made our graduation shoot feel effortless.',
    person: 'Loopback Sender',
  });
  expect(accepted).toEqual({ message: 'Thank you! Your story is on its way.' });
});

it('a honeypot-filled create answers the byte-identical body (the discard is indistinguishable)', async () => {
  const client = clientFor(mockApi);
  const discarded = await client.testimonialSubmissions.create({
    quote: 'The photographer made our graduation shoot feel effortless.',
    person: 'Bot Sender',
    website: 'https://spam.example',
  });
  expect(discarded).toEqual({ message: 'Thank you! Your story is on its way.' });
  // And the queue never saw it: no row anywhere is 'Bot Sender'.
  const rows = await client.admin.testimonialSubmissions.list();
  expect(rows.some((r) => r.person === 'Bot Sender')).toBe(false);
});

it('admin.testimonialSubmissions.list parses rows newest-first with the status enum + Date fields', async () => {
  const client = clientFor(mockApi);
  const rows = await client.admin.testimonialSubmissions.list();
  // The first create it unshifted 'Loopback Sender' ahead of the two seeds
  //, newest-first, and the honeypot row from the it above is absent.
  expect(rows.map((r) => r.person)).toEqual(['Loopback Sender', 'Maria, batch 2026', 'John B.']);
  expect(rows[0]?.status).toBe('pending');
  expect(rows[0]?.createdAt).toBeInstanceOf(Date);
  expect(rows[2]?.status).toBe('rejected');
});

it('admin.testimonialSubmissions.accept applies the edit and returns the updated row', async () => {
  const client = clientFor(mockApi);
  const accepted = await client.admin.testimonialSubmissions.accept(
    'b0000000-0000-4000-8000-000000000001',
    { person: 'Maria D.' }
  );
  expect(accepted.status).toBe('accepted');
  expect(accepted.person).toBe('Maria D.');
  expect(accepted.quote).toBe('The photos came out better than we hoped.'); // absent key = kept
});

it('admin.testimonialSubmissions.reject flips the row to rejected', async () => {
  const client = clientFor(mockApi);
  // The mock mirrors the WIRE, not the pending-only transition law (the
  // api suite owns that law), row 2 answers the rejected wire shape.
  const rejected = await client.admin.testimonialSubmissions.reject(
    'b0000000-0000-4000-8000-000000000002'
  );
  expect(rejected.status).toBe('rejected');
});

it('admin.testimonialSubmissions.remove resolves void on 204', async () => {
  const client = clientFor(mockApi);
  await expect(
    client.admin.testimonialSubmissions.remove('b0000000-0000-4000-8000-000000000002')
  ).resolves.toBeUndefined();
  const rows = await client.admin.testimonialSubmissions.list();
  expect(rows.some((r) => r.id === 'b0000000-0000-4000-8000-000000000002')).toBe(false);
});

it('admin.branches.remove resolves undefined on 204, the delete seam never unwraps a body', async () => {
  const client = clientFor(mockApi);
  await expect(
    client.admin.branches.remove({ param: { id: '11111111-1111-4111-8111-111111111111' } })
  ).resolves.toBeUndefined();
});

it('a blocked delete surfaces as ApiClientError with status 400 and the blocked details', async () => {
  const client = clientFor(mockApi);
  const err = await client.admin.printSizes
    .remove({ param: { id: '66666666-6666-4666-8666-666666666666' } })
    .catch((e) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  expect((err as ApiClientError).status).toBe(400);
  expect((err as ApiClientError).details).toEqual({
    error: 'Blocked by existing references.',
    details: [{ path: ['inclusions'], message: 'used by 3 package inclusion(s)' }],
  });
});

it('admin delete 404 surfaces as ApiClientError through the unwrap gate', async () => {
  const client = clientFor(mockApi);
  const err = await client.admin.branches
    .remove({ param: { id: 'f0000000-0000-4000-8000-000000000000' } })
    .catch((e) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  expect((err as ApiClientError).status).toBe(404);
  expect((err as ApiClientError).details).toEqual({ error: 'Branch not found.' });
});

// #380 home reel: the public read projects only the public frame, the staff
// read also carries the retained ineligible pick's staff-only fields. These
// run in file order over the mock's mutable reel state (set, then clear).
const homeReelPublicPayload = {
  rotationEnabled: false,
  frames: [
    {
      id: 'a0000000-0000-4000-8000-000000000012',
      photoUrl: 'https://pub-test.r2.dev/gallery/aaaaaaaa-0000-4000-8000-000000000012.jpg',
      title: 'Golden hour at the amphitheater',
    },
    {
      id: 'a0000000-0000-4000-8000-000000000014',
      photoUrl: 'https://pub-test.r2.dev/home-reel/b0000000-0000-4000-8000-000000000014.jpg',
      title: 'Studio portrait',
    },
  ],
};
const homeReelStaffPayload = {
  rotationEnabled: false,
  frames: [
    {
      id: 'a0000000-0000-4000-8000-000000000012',
      photoUrl: 'https://pub-test.r2.dev/gallery/aaaaaaaa-0000-4000-8000-000000000012.jpg',
      title: 'Golden hour at the amphitheater',
      galleryPhotoId: 'a0000000-0000-4000-8000-000000000010',
      isPublic: true,
      source: 'gallery',
    },
    {
      id: 'a0000000-0000-4000-8000-000000000013',
      photoUrl: 'https://pub-test.r2.dev/gallery/aaaaaaaa-0000-4000-8000-000000000013.jpg',
      title: null,
      galleryPhotoId: 'a0000000-0000-4000-8000-000000000011',
      isPublic: false,
      source: 'gallery',
    },
    {
      id: 'a0000000-0000-4000-8000-000000000014',
      photoUrl: 'https://pub-test.r2.dev/home-reel/b0000000-0000-4000-8000-000000000014.jpg',
      title: 'Studio portrait',
      source: 'reel-only',
      isPublic: true,
    },
  ],
};
const homeReelEmpty = { rotationEnabled: false, frames: [] };

it('homeReel.get parses the public payload (public frame only, no staff fields, no keys)', async () => {
  const client = clientFor(mockApi);
  expect(await client.homeReel.get()).toEqual(homeReelPublicPayload);
});

it('admin.homeReel.get parses the staff payload incl. the retained ineligible pick', async () => {
  const client = clientFor(mockApi);
  expect(await client.admin.homeReel.get()).toEqual(homeReelStaffPayload);
});

it('preserves RPC source identity: mixed frames round-trip, both cleanup outcomes parse, a malformed cleanup result fails parsing', async () => {
  const client = clientFor(mockApi);
  const rawPutBody: SaveHomeReelInput = {
    rotationEnabled: false,
    frames: [
      { source: 'gallery', galleryPhotoId: 'a0000000-0000-4000-8000-000000000010' },
      {
        source: 'reel-upload',
        stagingKey: 'tmp/00000000-0000-4000-8000-000000000777.jpg',
        alt: '  Second portrait  ',
      },
    ],
    removedReelOnlyFrameIds: [],
  };
  const saved = await client.admin.homeReel.update(rawPutBody);
  expect(saved).toEqual({
    rotationEnabled: false,
    frames: [
      homeReelStaffPayload.frames[0],
      {
        id: 'a0000000-0000-4000-8000-000000000020',
        photoUrl: 'https://pub-test.r2.dev/home-reel/00000000-0000-4000-8000-000000000777.jpg',
        title: 'Second portrait',
        source: 'reel-only',
        isPublic: true,
      },
    ],
    photoCleanup: 'complete',
  });
  expect(JSON.parse(mockHomeReelCapture.lastRawBody ?? '{}')).toEqual(rawPutBody);
  // The mock's public GET now answers the two saved public frames.
  expect(await client.homeReel.get()).toEqual({
    rotationEnabled: false,
    frames: [
      homeReelPublicPayload.frames[0],
      {
        id: 'a0000000-0000-4000-8000-000000000020',
        photoUrl: 'https://pub-test.r2.dev/home-reel/00000000-0000-4000-8000-000000000777.jpg',
        title: 'Second portrait',
      },
    ],
  });
  // The unconfirmed cleanup outcome parses through the same gate.
  const unconfirmed = await clientFor(
    mockApiBrokenHomeReelUnconfirmedCleanup
  ).admin.homeReel.update({
    rotationEnabled: false,
    frames: [{ source: 'gallery', galleryPhotoId: 'a0000000-0000-4000-8000-000000000010' }],
    removedReelOnlyFrameIds: [],
  });
  expect(unconfirmed.photoCleanup).toBe('unconfirmed');
  expect(unconfirmed.frames).toEqual([homeReelStaffPayload.frames[0]]);
  // A malformed cleanup result fails parsing.
  await expect(
    clientFor(mockApiBrokenHomeReelBadCleanup).admin.homeReel.update({
      rotationEnabled: false,
      frames: [{ source: 'gallery', galleryPhotoId: 'a0000000-0000-4000-8000-000000000010' }],
      removedReelOnlyFrameIds: [],
    })
  ).rejects.toBeInstanceOf(ZodError);
});

it('admin.homeReel.update clears with the exact clear JSON and returns the empty reel', async () => {
  const client = clientFor(mockApi);
  expect(
    await client.admin.homeReel.update({
      rotationEnabled: false,
      frames: [],
      removedReelOnlyFrameIds: [],
    })
  ).toEqual({
    ...homeReelEmpty,
    photoCleanup: 'complete',
  });
  expect(mockHomeReelCapture.lastRawBody).toBe(
    '{"rotationEnabled":false,"frames":[],"removedReelOnlyFrameIds":[]}'
  );
  expect(await client.homeReel.get()).toEqual(homeReelEmpty);
});

it('admin.homeReel.update surfaces a staff 400 as the ApiClientError envelope', async () => {
  const client = clientFor(mockApi);
  const err = await client.admin.homeReel
    .update({
      rotationEnabled: true,
      frames: [{ source: 'gallery', galleryPhotoId: 'f0000000-0000-4000-8000-000000000000' }],
      removedReelOnlyFrameIds: [],
    })
    .catch((e) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  expect((err as ApiClientError).status).toBe(400);
  expect((err as ApiClientError).details).toEqual({
    error: 'Choose a public Gallery photo.',
    details: [
      { path: ['frames', '0', 'galleryPhotoId'], message: 'Choose a public Gallery photo.' },
    ],
  });
});

it('admin.homeReel.update rejects an invalid toggle as the ApiClientError envelope', async () => {
  const client = clientFor(mockApi);
  const err = await client.admin.homeReel
    .update({
      rotationEnabled: 'yes' as unknown as boolean,
      frames: [{ source: 'gallery', galleryPhotoId: 'a0000000-0000-4000-8000-000000000010' }],
      removedReelOnlyFrameIds: [],
    })
    .catch((e) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  expect((err as ApiClientError).status).toBe(400);
});

it('homeReel malformed 200s reject with ZodError (invalid URL, r2Key leak)', async () => {
  await expect(clientFor(mockApiBrokenHomeReelInvalidUrl).homeReel.get()).rejects.toBeInstanceOf(
    ZodError
  );
  await expect(clientFor(mockApiBrokenHomeReelR2Key).homeReel.get()).rejects.toBeInstanceOf(
    ZodError
  );
});

it('staff homeReel malformed 200s reject with ZodError (invalid URL, invalid isPublic)', async () => {
  const invalidUrl = clientFor(mockApiBrokenHomeReelInvalidUrl);
  await expect(invalidUrl.admin.homeReel.get()).rejects.toBeInstanceOf(ZodError);
  await expect(
    invalidUrl.admin.homeReel.update({
      rotationEnabled: false,
      frames: [{ source: 'gallery', galleryPhotoId: 'a0000000-0000-4000-8000-000000000010' }],
      removedReelOnlyFrameIds: [],
    })
  ).rejects.toBeInstanceOf(ZodError);
  const invalidIsPublic = clientFor(mockApiBrokenHomeReelInvalidIsPublic);
  await expect(invalidIsPublic.admin.homeReel.get()).rejects.toBeInstanceOf(ZodError);
  await expect(
    invalidIsPublic.admin.homeReel.update({
      rotationEnabled: false,
      frames: [{ source: 'gallery', galleryPhotoId: 'a0000000-0000-4000-8000-000000000010' }],
      removedReelOnlyFrameIds: [],
    })
  ).rejects.toBeInstanceOf(ZodError);
});

// #383: one normalized source focus round-trips through the strict wrappers.
const framingA = { x: 0.9, y: 0.2, zoom: 1.25 };
const framingB = { x: 0, y: 1, zoom: 3 };

it('homeReel framing: exact outbound frames keep omission distinct from null', async () => {
  const client = clientFor(mockApi);
  const saved = await client.admin.homeReel.update({
    rotationEnabled: false,
    frames: [
      {
        source: 'gallery',
        galleryPhotoId: 'a0000000-0000-4000-8000-000000000010',
        framing: framingA,
      },
      {
        source: 'gallery',
        galleryPhotoId: 'a0000000-0000-4000-8000-000000000011',
        framing: null,
      },
      {
        source: 'reel-upload',
        stagingKey: 'tmp/00000000-0000-4000-8000-000000000888.jpg',
        alt: 'Third',
      },
    ],
    removedReelOnlyFrameIds: [],
  });
  // The exact wire: an object, an explicit null, and an omitted key.
  expect(JSON.parse(mockHomeReelCapture.lastRawBody ?? '{}').frames).toEqual([
    {
      source: 'gallery',
      galleryPhotoId: 'a0000000-0000-4000-8000-000000000010',
      framing: framingA,
    },
    { source: 'gallery', galleryPhotoId: 'a0000000-0000-4000-8000-000000000011', framing: null },
    {
      source: 'reel-upload',
      stagingKey: 'tmp/00000000-0000-4000-8000-000000000888.jpg',
      alt: 'Third',
    },
  ]);
  // The strict Save wrapper parses the framed result; absent stays absent.
  expect(saved.frames[0]?.framing).toEqual(framingA);
  expect(saved.frames[1]).not.toHaveProperty('framing');
  expect(saved.frames[2]).not.toHaveProperty('framing');
  // The public projection carries framing only where set.
  const pub = await client.homeReel.get();
  expect(pub.frames[0]?.framing).toEqual(framingA);
  expect(pub.frames[1]).not.toHaveProperty('framing');
  expect(Object.keys(pub.frames[0] ?? {}).sort()).toEqual(['framing', 'id', 'photoUrl', 'title']);

  // Reset the mutable mock state, then pin the unframed body byte-for-byte
  // (#382 compatibility: no framing key is invented at the default).
  await client.admin.homeReel.update({
    rotationEnabled: false,
    frames: [],
    removedReelOnlyFrameIds: [],
  });
  expect(JSON.stringify(await client.homeReel.get())).toBe('{"rotationEnabled":false,"frames":[]}');
  expect(JSON.stringify(await client.admin.homeReel.get())).toBe(
    '{"rotationEnabled":false,"frames":[]}'
  );
  // A saved frame with framing b round-trips through both GETs.
  const reseeded = await client.admin.homeReel.update({
    rotationEnabled: true,
    frames: [
      {
        source: 'gallery',
        galleryPhotoId: 'a0000000-0000-4000-8000-000000000010',
        framing: framingB,
      },
    ],
    removedReelOnlyFrameIds: [],
  });
  expect(reseeded.frames[0]?.framing).toEqual(framingB);
  expect((await client.homeReel.get()).frames[0]?.framing).toEqual(framingB);
  await client.admin.homeReel.update({
    rotationEnabled: false,
    frames: [],
    removedReelOnlyFrameIds: [],
  });
});

it('homeReel wrappers reject malformed framing and unexpected framing keys', async () => {
  await expect(clientFor(mockApiBrokenHomeReelBadFraming).homeReel.get()).rejects.toBeInstanceOf(
    ZodError
  );
  await expect(
    clientFor(mockApiBrokenHomeReelUnexpectedFraming).homeReel.get()
  ).rejects.toBeInstanceOf(ZodError);
  await expect(
    clientFor(mockApiBrokenHomeReelBadFraming).admin.homeReel.get()
  ).rejects.toBeInstanceOf(ZodError);
  await expect(
    clientFor(mockApiBrokenHomeReelUnexpectedFraming).admin.homeReel.get()
  ).rejects.toBeInstanceOf(ZodError);
});

it('admin.servicePackages.thumbResponse returns the unwrapped binary response on the exact RPC path', async () => {
  const client = clientFor(mockApi);
  const id = '44444444-4444-4444-8444-444444444444';
  mockPackageThumbCapture.lastMethod = null;
  mockPackageThumbCapture.lastPath = null;
  const response = await client.admin.servicePackages.thumbResponse({ param: { id } });
  expect(mockPackageThumbCapture.lastMethod).toBe('GET');
  expect(mockPackageThumbCapture.lastPath).toBe(`/api/v1/admin/service-packages/${id}/thumb`);
  expect(response).toBeInstanceOf(Response);
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('image/webp');
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(mockPackageThumbBytes);
});

it('admin.servicePackages.thumbResponse surfaces a non-2xx envelope as ApiClientError', async () => {
  const client = clientFor(mockApi);
  const err = await client.admin.servicePackages
    .thumbResponse({ param: { id: 'f0000000-0000-4000-8000-000000000000' } })
    .catch((e) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  expect((err as ApiClientError).status).toBe(404);
  expect((err as ApiClientError).details).toEqual({ error: 'Package not found.' });
});

it('media.mediaResponse streams the public binary endpoint for site-logo and package widths (#445 Task 2)', async () => {
  const client = clientFor(mockApi);
  mockMediaCapture.lastMethod = null;
  mockMediaCapture.lastPath = null;
  const logo = await client.media.mediaResponse({ kind: 'site-logo' });
  expect(mockMediaCapture.lastMethod).toBe('GET');
  expect(mockMediaCapture.lastPath).toBe('/api/v1/media/site-logo');
  expect(logo.status).toBe(200);
  expect(logo.headers.get('content-type')).toBe('image/jpeg');
  expect(new Uint8Array(await logo.arrayBuffer())).toEqual(mockMediaPublicBytes);

  const id = '00000000-0000-4000-8000-000000000000';
  const cover = await client.media.mediaResponse({ kind: 'package-cover', id, width: 1600 });
  expect(mockMediaCapture.lastPath).toBe(`/api/v1/media/package-cover/${id}?width=1600`);
  expect(new Uint8Array(await cover.arrayBuffer())).toEqual(mockMediaPublicBytes);
});

it('admin.media.mediaResponse streams the staff binary endpoint and surfaces errors (#445 Task 2)', async () => {
  const client = clientFor(mockApi);
  const id = '00000000-0000-4000-8000-000000000000';
  const ok = await client.admin.media.mediaResponse({ kind: 'gallery-photo', id });
  expect(mockMediaCapture.lastMethod).toBe('GET');
  expect(mockMediaCapture.lastPath).toBe(`/api/v1/admin/media/gallery-photo/${id}`);
  expect(ok.status).toBe(200);
  expect(new Uint8Array(await ok.arrayBuffer())).toEqual(mockMediaPublicBytes);

  const err = await client.admin.media
    .mediaResponse({ kind: 'gallery-photo', id: 'f0000000-0000-4000-8000-000000000000' })
    .catch((e) => e);
  expect(err).toBeInstanceOf(ApiClientError);
  expect((err as ApiClientError).status).toBe(404);
  expect((err as ApiClientError).details).toEqual({ error: 'Media not found.' });
});

it('media proxy response helpers preserve error envelopes and private no-store streaming (#445 Task 2 fix)', async () => {
  const errorRes = mediaProxyErrorResponse(404, 'Media not found.');
  expect(errorRes.status).toBe(404);
  expect(errorRes.headers.get('content-type')).toBe('application/json');
  expect(errorRes.headers.get('cache-control')).toBe('private, no-store');
  expect(await errorRes.json()).toEqual({ error: 'Media not found.' });

  const streamed = mediaProxyStreamResponse(
    new Response('STREAM-BYTES', {
      status: 206,
      headers: { 'content-type': 'image/x-marker', 'cache-control': 'public, max-age=60' },
    })
  );
  expect(streamed.status).toBe(206);
  expect(streamed.headers.get('content-type')).toBe('image/x-marker');
  expect(streamed.headers.get('cache-control')).toBe('private, no-store');
  expect(await streamed.text()).toBe('STREAM-BYTES');

  const noTypeUpstream = new Response('NO-TYPE', { status: 200 });
  noTypeUpstream.headers.delete('content-type');
  const fallback = mediaProxyStreamResponse(noTypeUpstream);
  expect(fallback.headers.get('content-type')).toBe('application/octet-stream');
  expect(fallback.headers.get('cache-control')).toBe('private, no-store');

  const apiError = new ApiClientError(400, { error: 'Invalid request payload.' });
  const mapped = mediaProxyClientErrorResponse(apiError);
  expect(mapped.status).toBe(400);
  expect(mapped.headers.get('cache-control')).toBe('private, no-store');
  expect(await mapped.json()).toEqual({ error: 'Invalid request payload.' });
  const fallbackDetails = mediaProxyClientErrorResponse(new ApiClientError(502));
  expect(await fallbackDetails.json()).toEqual({
    error: 'API 502: API request failed with status 502',
  });
});
