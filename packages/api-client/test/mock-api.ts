import { zValidator } from '@hono/zod-validator';
import {
  acceptTestimonialSubmissionSchema,
  createAppointmentSchema,
  createTestimonialSubmissionSchema,
  saveHomeReelSchema,
  saveSiteSettingsSchema,
  TESTIMONIAL_SUBMISSION_ACCEPTED,
} from '@sevendays/types';
import { Hono } from 'hono';
import { type ZodSchema, z } from 'zod';

// Fixture rows shaped to the shared schemas (valid v4 uuids, zod's z.uuid()
// enforces RFC 4122 version/variant bits, so all-ones constants fail parse).
const NOW = new Date('2026-09-04T00:00:00.000Z');

export const mockMediaPublicBytes = new Uint8Array([9, 8, 7, 6]);
export const mockMediaCapture: { lastMethod: string | null; lastPath: string | null } = {
  lastMethod: null,
  lastPath: null,
};

const BRANCHES = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Main Studio',
    address: '123 Main St',
    phone: '+63 917 000 0000',
    acceptsWalkIns: true,
    latitude: null,
    longitude: null,
    googleMapsUrl: null,
    appleMapsUrl: null,
    coverImageUrl: 'https://pub-test.r2.dev/covers/11111111-1111-4111-8111-111111111111.jpg',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'North Branch',
    address: '45 North Ave',
    phone: '+63 917 111 1111',
    acceptsWalkIns: false,
    latitude: null,
    longitude: null,
    googleMapsUrl: null,
    appleMapsUrl: null,
    coverImageUrl: null,
    createdAt: NOW,
    updatedAt: NOW,
  },
];

const ADDONS = [
  {
    id: '33333333-3333-4333-8333-333333333333',
    name: 'Makeup',
    description: 'Professional makeup',
    priceCents: 150000,
    isActive: true,
    createdAt: NOW,
    updatedAt: NOW,
  },
];

const PACKAGES = [
  {
    id: '44444444-4444-4444-8444-444444444444',
    name: 'Basic Package',
    description: 'The basic studio package',
    priceCents: 250000,
    durationMinutes: null,
    isActive: true,
    coverImageUrl: null,
    slug: 'basic-package',
    isFeatured: true,
    createdAt: NOW,
    updatedAt: NOW,
    inclusions: [
      {
        id: '55555555-5555-4555-8555-555555555555',
        kind: 'framed_picture',
        quantity: 1,
        printSize: {
          id: '66666666-6666-4666-8666-666666666666',
          code: '8R',
          description: '8R print',
        },
        attires: [{ id: '77777777-7777-4777-8777-777777777777', name: 'Toga' }],
        frameId: '88888888-8888-4888-8888-888888888888',
        description: 'One framed 8R',
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    frames: [
      {
        id: '88888888-8888-4888-8888-888888888888',
        servicePackageId: '44444444-4444-4444-8444-444444444444',
        frameNumber: 1,
      },
    ],
  },
];

const BRANCH_LINKS = [
  {
    studioServiceId: '55555555-5555-4555-8555-555555555555',
    branchId: '11111111-1111-4111-8111-111111111111',
  },
  {
    studioServiceId: '55555555-5555-4555-8555-555555555555',
    branchId: '22222222-2222-4222-8222-222222222222',
  },
  {
    studioServiceId: 'e0000000-0000-4000-8000-000000000000',
    branchId: '11111111-1111-4111-8111-111111111111',
  },
];

const STUDIO_SERVICES = [
  {
    id: '55555555-5555-4555-8555-555555555555',
    name: 'Portraits & ID Photo',
    description: 'Studio portraits and ID photos.',
    priceCents: 50000,
    isActive: true,
    coverImageUrl: null,
    createdAt: NOW,
    updatedAt: NOW,
    applicableAddonServiceIds: [],
  },
  {
    id: 'e0000000-0000-4000-8000-000000000000',
    name: 'Retired Studio Service',
    description: 'No longer offered.',
    priceCents: 60000,
    isActive: false,
    coverImageUrl: null,
    createdAt: NOW,
    updatedAt: NOW,
    applicableAddonServiceIds: [],
  },
];

const APPOINTMENTS = [
  {
    id: '99999999-9999-4999-8999-999999999999',
    branchId: '11111111-1111-4111-8111-111111111111',
    servicePackageId: '44444444-4444-4444-8444-444444444444',
    studioServiceId: null,
    customerName: 'Ada Lovelace',
    customerEmail: 'ada@example.com',
    customerPhone: '+63 917 222 2222',
    scheduledAt: NOW,
    status: 'pending',
    kind: 'scheduled',
    bookedPriceCents: 250000,
    notes: null,
    createdAt: NOW,
    updatedAt: NOW,
    addonServiceIds: ['33333333-3333-4333-8333-333333333333'],
  },
];

// #138's public reads (#154 loopback coverage): the assembled gallery and
// the testimonials projection, shaped to the public schemas.
const GALLERY = {
  categories: [
    { id: 'a0000000-0000-4000-8000-000000000000', name: 'Weddings' },
    { id: 'a0000000-0000-4000-8000-000000000001', name: 'Graduation' },
  ],
  photos: [
    {
      id: 'a0000000-0000-4000-8000-000000000002',
      photoUrl: 'https://pub-test.r2.dev/gallery/aaaaaaaa-0000-4000-8000-000000000001.jpg',
      title: null,
      caption: 'Golden hour at the amphitheater',
      categoryId: 'a0000000-0000-4000-8000-000000000000',
    },
  ],
};

// #394: the staff-only eligible Gallery page fixtures (full admin DTOs).
const ADMIN_GALLERY_PHOTOS = [
  {
    id: 'c0000000-0000-4000-8000-000000000001',
    title: 'Toga portrait',
    caption: null,
    categoryId: 'a0000000-0000-4000-8000-000000000000',
    position: 1,
    isActive: true,
    photoUrl: 'https://pub-test.r2.dev/gallery/cccccccc-0000-4000-8000-000000000001.jpg',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'c0000000-0000-4000-8000-000000000002',
    title: 'Campus morning',
    caption: 'Before the ceremony',
    categoryId: 'a0000000-0000-4000-8000-000000000001',
    position: 2,
    isActive: true,
    photoUrl: 'https://pub-test.r2.dev/gallery/cccccccc-0000-4000-8000-000000000002.jpg',
    createdAt: NOW,
    updatedAt: NOW,
  },
];

export const mockGalleryPageCapture: { lastEligiblePath: string | null } = {
  lastEligiblePath: null,
};

// #411: the Service Package table thumbnail loopback fixture: raw non-UTF8
// bytes prove the binary wrapper returns the body untouched (no JSON parse),
// and the capture pins method + path.
export const mockPackageThumbBytes = Uint8Array.from([0, 255, 1, 254, 2]);
export const mockPackageThumbCapture: {
  lastMethod: string | null;
  lastPath: string | null;
} = { lastMethod: null, lastPath: null };

const TESTIMONIALS = [
  {
    id: 'a0000000-0000-4000-8000-000000000003',
    quote: 'The photos came out better than we hoped.',
    person: 'Maria, batch 2026',
  },
];

// M7 #215: the born-empty singleton (the mock answers the saved state after
// any PUT, the loopback's update round-trip).
let MOCK_SITE_SETTINGS_SAVED = false;
const SITE_SETTINGS_EMPTY = {
  brandName: null,
  brandTagline: null,
  logoImageUrl: null,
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
  bannerIsActive: false,
  contactEmail: null,
  contactPhone: null,
};

const SITE_SETTINGS_SAVED = {
  ...SITE_SETTINGS_EMPTY,
  brandName: 'Sevendays Studio',
  contactEmail: 'hello@sevendays.ph',
  bannerIsActive: true,
  logoImageUrl: 'https://pub-test.r2.dev/brand/00000000-0000-4000-8000-0000000000e1.jpg',
};

// M7 #216: the submissions subtree's state, mutable module state like
// MOCK_SITE_SETTINGS_SAVED, seeded newest-first; the loopback's mutation
// its run in file order over these two rows.
const SUBMISSION_NOW = new Date('2026-10-14T00:00:00.000Z');
const SUBMISSION_OLDER = new Date('2026-10-13T00:00:00.000Z');
let MOCK_SUBMISSIONS = [
  {
    id: 'b0000000-0000-4000-8000-000000000001',
    quote: 'The photos came out better than we hoped.',
    person: 'Maria, batch 2026',
    status: 'pending',
    createdAt: SUBMISSION_NOW,
    updatedAt: SUBMISSION_NOW,
  },
  {
    id: 'b0000000-0000-4000-8000-000000000002',
    quote: 'Quick turnaround and lovely prints.',
    person: 'John B.',
    status: 'rejected',
    createdAt: SUBMISSION_OLDER,
    updatedAt: SUBMISSION_OLDER,
  },
];

// #380: the home-reel wires. The staff read carries a retained ineligible
// pick (isPublic false) beside a public frame; the public read projects
// only the public frame. Mutable module state like the submissions queue
// above: a PUT re-seeds the slot (set one / clear), so the loopback runs
// its home-reel cases in file order over this state.
// The last raw PUT body the mock received, so the loopback can pin the
// exact clear JSON on the wire.
export const mockHomeReelCapture: { lastRawBody: string | null } = { lastRawBody: null };
const HOME_REEL_PUBLIC_GALLERY_ID = 'a0000000-0000-4000-8000-000000000010';
const HOME_REEL_INELIGIBLE_GALLERY_ID = 'a0000000-0000-4000-8000-000000000011';
// #383: one normalized source focus; absent at the default.
type MockHomeReelFraming = { x: number; y: number; zoom: number };
type MockGalleryStaffFrame = {
  id: string;
  photoUrl: string;
  title: string | null;
  galleryPhotoId: string;
  isPublic: boolean;
  source: 'gallery';
  framing?: MockHomeReelFraming;
};
type MockReelOnlyFrame = {
  id: string;
  photoUrl: string;
  title: string;
  source: 'reel-only';
  isPublic: true;
  framing?: MockHomeReelFraming;
};
type MockStaffFrame = MockGalleryStaffFrame | MockReelOnlyFrame;
const HOME_REEL_REEL_ONLY_FRAME: MockReelOnlyFrame = {
  id: 'a0000000-0000-4000-8000-000000000014',
  photoUrl: 'https://pub-test.r2.dev/home-reel/b0000000-0000-4000-8000-000000000014.jpg',
  title: 'Studio portrait',
  source: 'reel-only',
  isPublic: true,
};
const HOME_REEL_STAFF_FRAMES: MockStaffFrame[] = [
  {
    id: 'a0000000-0000-4000-8000-000000000012',
    photoUrl: 'https://pub-test.r2.dev/gallery/aaaaaaaa-0000-4000-8000-000000000012.jpg',
    title: 'Golden hour at the amphitheater',
    galleryPhotoId: HOME_REEL_PUBLIC_GALLERY_ID,
    isPublic: true,
    source: 'gallery',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000013',
    photoUrl: 'https://pub-test.r2.dev/gallery/aaaaaaaa-0000-4000-8000-000000000013.jpg',
    title: null,
    galleryPhotoId: HOME_REEL_INELIGIBLE_GALLERY_ID,
    isPublic: false,
    source: 'gallery',
  },
  HOME_REEL_REEL_ONLY_FRAME,
];
// Saved reel-only frames by ID (seeded with the initial frame; reel-upload
// Saves mint + register new ones), so a retained reel-only write resolves.
const MOCK_REEL_ONLY_FRAMES = new Map<string, MockReelOnlyFrame>([
  [HOME_REEL_REEL_ONLY_FRAME.id, HOME_REEL_REEL_ONLY_FRAME],
]);
let nextMockReelFrameN = 20;
let MOCK_HOME_REEL_STAFF_FRAMES: MockStaffFrame[] = [...HOME_REEL_STAFF_FRAMES];
let MOCK_HOME_REEL_ROTATION = false;
const homeReelStaffFrameFor = (galleryPhotoId: string) =>
  HOME_REEL_STAFF_FRAMES.find((f) => f.source === 'gallery' && f.galleryPhotoId === galleryPhotoId);
type BrokenHomeReelKind =
  | 'invalid-url'
  | 'r2key'
  | 'invalid-is-public'
  | 'bad-cleanup'
  | 'unconfirmed-cleanup'
  | 'bad-framing'
  | 'unexpected-framing';

// The API's uniform-error hook, mirrored. Duplicated (not runtime-imported
// from apps/api) because the API is consumed types-only by rule.
const validatedJson = <S extends ZodSchema>(schema: S) =>
  zValidator('json', schema, (result, c) => {
    if (!result.success) {
      return c.json(
        {
          error: 'Invalid request payload.',
          details: result.error.issues.map((issue) => ({
            path: issue.path,
            message: issue.message,
          })),
        },
        400
      );
    }
  });

// Chained registration, mirroring apps/api's registration style (the mock
// must answer exactly the surface AppType describes).
const makeApi = ({
  brokenBranches = false,
  brokenGallery = false,
  brokenTestimonials = false,
  brokenHomeReel,
  brokenGalleryPage,
}: {
  brokenBranches?: boolean;
  brokenGallery?: boolean;
  brokenTestimonials?: boolean;
  brokenHomeReel?: BrokenHomeReelKind;
  brokenGalleryPage?: 'too-many' | 'bad-page-size' | 'malformed';
} = {}) => {
  type MockEnv = { Bindings: Record<string, never> };

  const branches = new Hono<MockEnv>().get('/', (c) =>
    c.json(
      brokenBranches
        ? [{ unexpected: 'shape' }] // schema-mismatch fixture for the unwrap test
        : BRANCHES
    )
  );

  const servicePackages = new Hono<MockEnv>()
    .get('/', (c) => c.json(PACKAGES))
    .get('/:slug', (c) => {
      const slug = c.req.param('slug');
      const pkg = PACKAGES.find((p) => p.slug === slug);
      if (!pkg) {
        return c.json({ error: 'Package not found.' }, 404);
      }
      return c.json(pkg);
    });

  const addonServices = new Hono<MockEnv>().get('/', (c) => c.json(ADDONS));

  const gallery = new Hono<MockEnv>().get('/', (c) =>
    brokenGallery ? c.json({ error: 'Not found.' }, 404) : c.json(GALLERY)
  );

  const testimonials = new Hono<MockEnv>().get('/', (c) =>
    brokenTestimonials ? c.json({ error: 'Not found.' }, 404) : c.json(TESTIMONIALS)
  );

  // M7 #216: the public POST, the generic body for inserts AND honeypot
  // discards alike (byte-identical, the no-echo law).
  const testimonialSubmissions = new Hono<MockEnv>().post(
    '/',
    validatedJson(createTestimonialSubmissionSchema),
    (c) => {
      const input = c.req.valid('json');
      if (!input.website) {
        MOCK_SUBMISSIONS = [
          {
            id: 'b0000000-0000-4000-8000-000000000003',
            quote: input.quote,
            person: input.person,
            status: 'pending',
            createdAt: SUBMISSION_NOW,
            updatedAt: SUBMISSION_NOW,
          },
          ...MOCK_SUBMISSIONS,
        ];
      }
      return c.json(TESTIMONIAL_SUBMISSION_ACCEPTED, 201);
    }
  );

  const siteSettingsRoutes = new Hono<MockEnv>().get('/', (c) =>
    c.json(MOCK_SITE_SETTINGS_SAVED ? SITE_SETTINGS_SAVED : SITE_SETTINGS_EMPTY)
  );

  // #380 public read: only the public frames, staff fields projected away;
  // broken variants answer a malformed 200 for the unwrap ZodError pins.
  const homeReelRoutes = new Hono<MockEnv>().get('/', (c) => {
    const source = brokenHomeReel ? HOME_REEL_STAFF_FRAMES : MOCK_HOME_REEL_STAFF_FRAMES;
    const frames = source
      .filter((f) => f.isPublic)
      .map((f) => ({
        id: f.id,
        photoUrl: f.photoUrl,
        title: f.title,
        // #383: absent at the default, exactly like the real projection.
        ...(f.framing ? { framing: f.framing } : {}),
      }));
    if (brokenHomeReel === 'invalid-url') {
      return c.json({
        rotationEnabled: false,
        frames: frames.map((f) => ({ ...f, photoUrl: 'not-a-url' })),
      });
    }
    if (brokenHomeReel === 'r2key') {
      return c.json({
        rotationEnabled: false,
        frames: frames.map((f) => ({ ...f, r2Key: 'gallery/secret-key.jpg' })),
      });
    }
    if (brokenHomeReel === 'bad-framing') {
      return c.json({
        rotationEnabled: false,
        frames: frames.map((f) => ({ ...f, framing: { x: 2, y: 0, zoom: 1 } })),
      });
    }
    if (brokenHomeReel === 'unexpected-framing') {
      return c.json({
        rotationEnabled: false,
        frames: frames.map((f) => ({
          ...f,
          framing: { x: 0, y: 0, zoom: 1, phone: { width: 1, height: 1 } },
        })),
      });
    }
    return c.json({ rotationEnabled: MOCK_HOME_REEL_ROTATION, frames });
  });

  const studioServices = new Hono<MockEnv>().get('/', (c) =>
    c.json(
      STUDIO_SERVICES.filter((s) => s.isActive).map((s) => ({
        ...s,
        bookableBranchIds: BRANCH_LINKS.filter((l) => l.studioServiceId === s.id).map(
          (l) => l.branchId
        ),
      }))
    )
  );

  const appointments = new Hono<MockEnv>()
    .get('/', (c) => {
      const branchId = c.req.query('branchId');
      const rows = branchId ? APPOINTMENTS.filter((a) => a.branchId === branchId) : APPOINTMENTS;
      // Populate addonServices from addonServiceIds for each record.
      return c.json(
        rows.map((record) => ({
          ...record,
          addonServices: (record.addonServiceIds ?? []).map((addonId) => {
            const addon = ADDONS.find((a) => a.id === addonId);
            return {
              addonServiceId: addonId,
              name: addon?.name ?? 'Unknown Add-on',
              priceCents: addon?.priceCents ?? 0,
            };
          }),
        }))
      );
    })
    .get('/:id', (c) => {
      const id = c.req.param('id');
      // The real API z.uuid()-validates this param; the mock mirrors the
      // validator's exact 400 envelope (same wording + details shape).
      if (!z.uuid().safeParse(id).success) {
        return c.json(
          {
            error: 'Invalid request payload.',
            details: [{ path: ['id'], message: 'Invalid UUID' }],
          },
          400
        );
      }
      const record = APPOINTMENTS.find((a) => a.id === id);
      if (!record) {
        return c.json({ error: 'Appointment not found.' }, 404);
      }
      // Populate addonServices from addonServiceIds (mirrors the real API join).
      const addonServices = (record.addonServiceIds ?? []).map((addonId) => {
        const addon = ADDONS.find((a) => a.id === addonId);
        return {
          addonServiceId: addonId,
          name: addon?.name ?? 'Unknown Add-on',
          priceCents: addon?.priceCents ?? 0,
        };
      });
      return c.json({ ...record, addonServices });
    })
    .post('/', validatedJson(createAppointmentSchema), async (c) => {
      const input = c.req.valid('json');
      if (!BRANCHES.some((b) => b.id === input.branchId)) {
        return c.json({ error: 'Unknown branchId.' }, 400);
      }
      const record = {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        branchId: input.branchId,
        servicePackageId: input.servicePackageId,
        studioServiceId: input.studioServiceId,
        customerName: input.customerName,
        customerEmail: input.customerEmail,
        customerPhone: input.customerPhone,
        scheduledAt: input.scheduledAt,
        status: 'pending',
        kind: 'scheduled',
        bookedPriceCents: 250000,
        notes: input.notes ?? null,
        createdAt: NOW,
        updatedAt: NOW,
        addonServices: input.addonServiceIds.map((id) => {
          const addon = ADDONS.find((a) => a.id === id);
          return {
            addonServiceId: id,
            name: addon?.name ?? 'Unknown Add-on',
            priceCents: addon?.priceCents ?? 0,
          };
        }),
      };
      return c.json(record, 201);
    });

  const staffHomeReelPayload = () => {
    if (brokenHomeReel === 'invalid-url') {
      return {
        rotationEnabled: false,
        frames: HOME_REEL_STAFF_FRAMES.map((f) => ({ ...f, photoUrl: 'not-a-url' })),
      };
    }
    if (brokenHomeReel === 'r2key') {
      return {
        rotationEnabled: false,
        frames: HOME_REEL_STAFF_FRAMES.map((f) => ({ ...f, r2Key: 'gallery/secret-key.jpg' })),
      };
    }
    if (brokenHomeReel === 'invalid-is-public') {
      return {
        rotationEnabled: false,
        frames: HOME_REEL_STAFF_FRAMES.map((f) => ({ ...f, isPublic: 'yes' })),
      };
    }
    if (brokenHomeReel === 'bad-framing') {
      return {
        rotationEnabled: false,
        frames: HOME_REEL_STAFF_FRAMES.map((f) => ({ ...f, framing: { x: 2, y: 0, zoom: 1 } })),
      };
    }
    if (brokenHomeReel === 'unexpected-framing') {
      return {
        rotationEnabled: false,
        frames: HOME_REEL_STAFF_FRAMES.map((f) => ({
          ...f,
          framing: { x: 0, y: 0, zoom: 1, phone: { width: 1, height: 1 } },
        })),
      };
    }
    return { rotationEnabled: MOCK_HOME_REEL_ROTATION, frames: MOCK_HOME_REEL_STAFF_FRAMES };
  };

  // #394: the staff eligible page and by-ID read, registered static-first
  // like the real router. The capture pins the exact page-2 query path.
  const adminGalleryPhotos = new Hono<MockEnv>()
    .get('/eligible', (c) => {
      const url = new URL(c.req.url);
      mockGalleryPageCapture.lastEligiblePath = `${url.pathname}${url.search}`;
      const page = Number(c.req.query('page') ?? '1');
      if (brokenGalleryPage === 'too-many') {
        return c.json({
          items: Array.from({ length: 13 }, () => ADMIN_GALLERY_PHOTOS[0]),
          page,
          pageSize: 12,
          total: 13,
        });
      }
      if (brokenGalleryPage === 'bad-page-size') {
        return c.json({ items: [ADMIN_GALLERY_PHOTOS[0]], page, pageSize: 6, total: 1 });
      }
      if (brokenGalleryPage === 'malformed') {
        return c.json({ items: 'not-a-list', page, pageSize: 12, total: 1 });
      }
      const items = page === 2 ? ADMIN_GALLERY_PHOTOS.slice(1) : ADMIN_GALLERY_PHOTOS.slice(0, 1);
      return c.json({ items, page, pageSize: 12, total: 13 });
    })
    .get('/:id', (c) => {
      const id = c.req.param('id');
      if (!z.uuid().safeParse(id).success) {
        return c.json(
          {
            error: 'Invalid request payload.',
            details: [{ path: ['id'], message: 'Invalid UUID' }],
          },
          400
        );
      }
      const photo = ADMIN_GALLERY_PHOTOS.find((p) => p.id === id);
      if (!photo) return c.json({ error: 'Photo not found.' }, 404);
      return c.json(photo);
    });

  // #411: the staff-only package thumbnail binary route.
  const adminServicePackages = new Hono<MockEnv>().get('/:id/thumb', (c) => {
    const url = new URL(c.req.url);
    mockPackageThumbCapture.lastMethod = c.req.method;
    mockPackageThumbCapture.lastPath = url.pathname;
    if (c.req.param('id') === 'f0000000-0000-4000-8000-000000000000') {
      return c.json({ error: 'Package not found.' }, 404);
    }
    return new Response(mockPackageThumbBytes, {
      status: 200,
      headers: { 'content-type': 'image/webp' },
    });
  });

  const mediaRoutes = new Hono<MockEnv>()
    .get('/site-logo', (c) => {
      const url = new URL(c.req.url);
      mockMediaCapture.lastMethod = c.req.method;
      mockMediaCapture.lastPath = url.pathname;
      return new Response(mockMediaPublicBytes, {
        status: 200,
        headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store' },
      });
    })
    .get('/:kind/:id', (c) => {
      const url = new URL(c.req.url);
      mockMediaCapture.lastMethod = c.req.method;
      mockMediaCapture.lastPath = `${url.pathname}${url.search}`;
      if (c.req.param('id') === 'f0000000-0000-4000-8000-000000000000') {
        return c.json({ error: 'Media not found.' }, 404);
      }
      return new Response(mockMediaPublicBytes, {
        status: 200,
        headers: { 'content-type': 'image/webp', 'cache-control': 'private, no-store' },
      });
    });
  const adminMediaRoutes = new Hono<MockEnv>()
    .get('/site-logo', (c) => {
      const url = new URL(c.req.url);
      mockMediaCapture.lastMethod = c.req.method;
      mockMediaCapture.lastPath = url.pathname;
      return new Response(mockMediaPublicBytes, {
        status: 200,
        headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store' },
      });
    })
    .get('/:kind/:id', (c) => {
      const url = new URL(c.req.url);
      mockMediaCapture.lastMethod = c.req.method;
      mockMediaCapture.lastPath = `${url.pathname}${url.search}`;
      if (c.req.param('id') === 'f0000000-0000-4000-8000-000000000000') {
        return c.json({ error: 'Media not found.' }, 404);
      }
      return new Response(mockMediaPublicBytes, {
        status: 200,
        headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store' },
      });
    });

  // M7 #213: a minimal admin subtree, the delete wrappers' loopback leg.
  // The mock mirrors the real DELETE envelopes: 204 with no body on success,
  // the blocked 400 with details, the per-entity 404, and the uuid-param 400.
  const admin = new Hono<MockEnv>()
    .route('/media', adminMediaRoutes)
    .route('/gallery-photos', adminGalleryPhotos)
    .route('/service-packages', adminServicePackages)
    .delete('/branches/:id', (c) => {
      const id = c.req.param('id');
      if (!z.uuid().safeParse(id).success) {
        return c.json(
          {
            error: 'Invalid request payload.',
            details: [{ path: ['id'], message: 'Invalid UUID' }],
          },
          400
        );
      }
      if (id !== '11111111-1111-4111-8111-111111111111') {
        return c.json({ error: 'Branch not found.' }, 404);
      }
      return c.body(null, 204);
    })
    .delete('/print-sizes/:id', (c) => {
      const id = c.req.param('id');
      if (id === '66666666-6666-4666-8666-666666666666') {
        return c.json(
          {
            error: 'Blocked by existing references.',
            details: [{ path: ['inclusions'], message: 'used by 3 package inclusion(s)' }],
          },
          400
        );
      }
      return c.body(null, 204);
    })
    .get('/site-settings', (c) =>
      c.json(MOCK_SITE_SETTINGS_SAVED ? SITE_SETTINGS_SAVED : SITE_SETTINGS_EMPTY)
    )
    .put('/site-settings', validatedJson(saveSiteSettingsSchema), (c) => {
      const input = c.req.valid('json');
      MOCK_SITE_SETTINGS_SAVED = true;
      const { logoImageKey: _key, ...fields } = input;
      return c.json({
        ...fields,
        logoImageUrl:
          typeof input.logoImageKey === 'string'
            ? 'https://pub-test.r2.dev/brand/00000000-0000-4000-8000-0000000000e1.jpg'
            : null,
      });
    })
    .get('/home-reel', (c) => c.json(staffHomeReelPayload()))
    .put(
      '/home-reel',
      async (c, next) => {
        mockHomeReelCapture.lastRawBody = await c.req.raw.clone().text();
        await next();
      },
      validatedJson(saveHomeReelSchema),
      (c) => {
        if (
          brokenHomeReel === 'invalid-url' ||
          brokenHomeReel === 'r2key' ||
          brokenHomeReel === 'invalid-is-public' ||
          brokenHomeReel === 'bad-framing' ||
          brokenHomeReel === 'unexpected-framing'
        ) {
          return c.json(staffHomeReelPayload());
        }
        const input = c.req.valid('json');
        MOCK_HOME_REEL_ROTATION = input.rotationEnabled;
        // #383: omitted preserves a retained frame's framing (or defaults a
        // new row), an object sets it, null resets it.
        const resolveFraming = (
          requested: MockHomeReelFraming | null | undefined,
          retained: MockHomeReelFraming | undefined
        ): MockHomeReelFraming | undefined =>
          requested === undefined ? retained : requested === null ? undefined : requested;
        const frames: MockStaffFrame[] = [];
        for (const [index, frame] of input.frames.entries()) {
          if (frame.source === 'gallery') {
            const found = homeReelStaffFrameFor(frame.galleryPhotoId);
            if (!found) {
              return c.json(
                {
                  error: 'Choose a public Gallery photo.',
                  details: [
                    {
                      path: ['frames', String(index), 'galleryPhotoId'],
                      message: 'Choose a public Gallery photo.',
                    },
                  ],
                },
                400
              );
            }
            const framing = resolveFraming(frame.framing, found.framing);
            frames.push({ ...found, isPublic: true, ...(framing ? { framing } : {}) });
          } else if (frame.source === 'reel-upload') {
            const framing = resolveFraming(frame.framing, undefined);
            const stored: MockReelOnlyFrame = {
              id: `a0000000-0000-4000-8000-${String(nextMockReelFrameN).padStart(12, '0')}`,
              photoUrl: `https://pub-test.r2.dev/home-reel/${frame.stagingKey.replace('tmp/', '')}`,
              title: frame.alt,
              source: 'reel-only',
              isPublic: true,
              ...(framing ? { framing } : {}),
            };
            nextMockReelFrameN += 1;
            MOCK_REEL_ONLY_FRAMES.set(stored.id, stored);
            frames.push(stored);
          } else {
            const found = MOCK_REEL_ONLY_FRAMES.get(frame.frameId);
            if (!found) {
              return c.json(
                {
                  error: 'Choose a saved reel photo.',
                  details: [
                    {
                      path: ['frames', String(index), 'frameId'],
                      message: 'Choose a saved reel photo.',
                    },
                  ],
                },
                400
              );
            }
            const framing = resolveFraming(frame.framing, found.framing);
            const retained: MockReelOnlyFrame = {
              ...found,
              title: frame.alt,
              ...(framing ? { framing } : {}),
            };
            MOCK_REEL_ONLY_FRAMES.set(retained.id, retained);
            frames.push(retained);
          }
        }
        for (const removedId of input.removedReelOnlyFrameIds) {
          MOCK_REEL_ONLY_FRAMES.delete(removedId);
        }
        MOCK_HOME_REEL_STAFF_FRAMES = frames;
        const photoCleanup =
          brokenHomeReel === 'unconfirmed-cleanup'
            ? 'unconfirmed'
            : brokenHomeReel === 'bad-cleanup'
              ? 'sometimes'
              : 'complete';
        return c.json({
          rotationEnabled: MOCK_HOME_REEL_ROTATION,
          frames: MOCK_HOME_REEL_STAFF_FRAMES,
          photoCleanup,
        });
      }
    )
    .get('/testimonial-submissions', (c) => c.json(MOCK_SUBMISSIONS))
    .post(
      '/testimonial-submissions/:id/accept',
      validatedJson(acceptTestimonialSubmissionSchema),
      (c) => {
        const row = MOCK_SUBMISSIONS.find((s) => s.id === c.req.param('id'));
        if (!row) return c.json({ error: 'Testimonial submission not found.' }, 404);
        const input = c.req.valid('json');
        row.quote = input.quote ?? row.quote;
        row.person = input.person ?? row.person;
        row.status = 'accepted';
        return c.json(row);
      }
    )
    .post('/testimonial-submissions/:id/reject', (c) => {
      const row = MOCK_SUBMISSIONS.find((s) => s.id === c.req.param('id'));
      if (!row) return c.json({ error: 'Testimonial submission not found.' }, 404);
      row.status = 'rejected';
      return c.json(row);
    })
    .delete('/testimonial-submissions/:id', (c) => {
      MOCK_SUBMISSIONS = MOCK_SUBMISSIONS.filter((s) => s.id !== c.req.param('id'));
      return c.body(null, 204);
    });

  const v1 = new Hono<MockEnv>()
    .use('*', async (_c, next) => {
      await next();
    })
    .route('/branches', branches)
    .route('/service-packages', servicePackages)
    .route('/studio-services', studioServices)
    .route('/addon-services', addonServices)
    .route('/gallery', gallery)
    .route('/testimonials', testimonials)
    .route('/testimonial-submissions', testimonialSubmissions)
    .route('/site-settings', siteSettingsRoutes)
    .route('/home-reel', homeReelRoutes)
    .route('/media', mediaRoutes)
    .route('/appointments', appointments)
    .route('/admin', admin);

  return new Hono<MockEnv>()
    .use('*', async (_c, next) => {
      await next();
    })
    .onError((error, c) => {
      console.error(`[mock] ${c.req.method} ${c.req.path} failed:`, error);
      return c.json({ error: 'Internal server error.' }, 500);
    })
    .notFound((c) => c.json({ error: 'Not found.' }, 404))
    .route('/api/v1', v1);
};

export type MockApi = ReturnType<typeof makeApi>;
export const mockApi = makeApi();
export const mockApiBrokenBranches = makeApi({ brokenBranches: true });
export const mockApiBrokenGallery = makeApi({ brokenGallery: true });
export const mockApiBrokenTestimonials = makeApi({ brokenTestimonials: true });
export const mockApiBrokenHomeReelInvalidUrl = makeApi({ brokenHomeReel: 'invalid-url' });
export const mockApiBrokenHomeReelR2Key = makeApi({ brokenHomeReel: 'r2key' });
export const mockApiBrokenHomeReelInvalidIsPublic = makeApi({
  brokenHomeReel: 'invalid-is-public',
});
export const mockApiBrokenHomeReelBadCleanup = makeApi({ brokenHomeReel: 'bad-cleanup' });
export const mockApiBrokenHomeReelUnconfirmedCleanup = makeApi({
  brokenHomeReel: 'unconfirmed-cleanup',
});
export const mockApiBrokenHomeReelBadFraming = makeApi({ brokenHomeReel: 'bad-framing' });
export const mockApiBrokenHomeReelUnexpectedFraming = makeApi({
  brokenHomeReel: 'unexpected-framing',
});
export const mockApiBrokenGalleryPageTooMany = makeApi({ brokenGalleryPage: 'too-many' });
export const mockApiBrokenGalleryPageBadSize = makeApi({ brokenGalleryPage: 'bad-page-size' });
export const mockApiBrokenGalleryPageMalformed = makeApi({ brokenGalleryPage: 'malformed' });
