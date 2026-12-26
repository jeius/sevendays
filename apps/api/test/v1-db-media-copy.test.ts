import { beforeAll, describe, expect, it } from 'vitest';

const SOURCE_ACCOUNT = 'acct-teaser-0001';
const DEST_ACCOUNT = 'acct-dest-0002';
const SOURCE_BUCKET = 'sevendays-media-teaser';
const DEST_BUCKET = 'sevendays-media-dest';
const SOURCE_ENDPOINT = `https://${SOURCE_ACCOUNT}.r2.cloudflarestorage.com/${SOURCE_BUCKET}`;
const DEST_ENDPOINT = `https://${DEST_ACCOUNT}.r2.cloudflarestorage.com/${DEST_BUCKET}`;

const DIRECTION = {
  sourceProjectRef: 'teaserref0000000001',
  destinationProjectRef: 'destref00000000002',
  sourceMedia: { accountId: SOURCE_ACCOUNT, bucket: SOURCE_BUCKET },
  destinationMedia: { accountId: DEST_ACCOUNT, bucket: DEST_BUCKET },
};

const GALLERY_KEY = 'gallery/secret-photo-1.jpg';
const REEL_KEY = 'home-reel/secret-frame-1.jpg';
const LOGO_KEY = 'brand/secret-logo.png';
const BRANCH_KEY = 'covers/secret-branch.jpg';
const STUDIO_KEY = 'covers/secret-studio.jpg';
const PACKAGE_ORIGINAL_KEY = 'covers/secret-package-original.jpg';
const PACKAGE_RENDITION_800_KEY = 'renditions/package-cover/secret-r-800.webp';
const PACKAGE_RENDITION_1600_KEY = 'renditions/package-cover/secret-r-1600.webp';
const PACKAGE_HANDLE = 'covers/secret-package-handle';
const UNDERIVED_HANDLE = 'covers/secret-underived-handle';
const UNDERIVED_ORIGINAL_KEY = 'covers/secret-underived-original.jpg';
const UNDERIVED_RENDITION_KEY = 'renditions/package-cover/secret-underived.webp';
const DERIVED_NO_ORIGINAL_HANDLE = 'covers/secret-derived-no-original';
const DERIVED_NO_ORIGINAL_RENDITION = 'renditions/package-cover/secret-no-original.webp';
const LEGACY_COVER_KEY = 'covers/secret-legacy-cover.jpg';
const TMP_KEY = 'tmp/secret-staging.jpg';
const UNREFERENCED_KEY = 'gallery/secret-unreferenced.jpg';
const CACHE_ONLY_KEY = 'cache/secret-derived-cache.webp';

type FakeObject = { bytes: Uint8Array; contentType: string; cacheControl: string | null };
type SeedObject = { bytes: Uint8Array | string; contentType?: string; cacheControl?: string };
type RecordedRequest = {
  method: string;
  key: string;
  headers: Headers;
  body: unknown;
};
type FakeS3Options = {
  baseUrl: string;
  objects?: Record<string, SeedObject>;
  onPut?: (input: { key: string; bytes: Uint8Array; headers: Headers }) => void;
  failGetOnKey?: string;
};

function bytesOf(value: Uint8Array | string): Uint8Array {
  return typeof value === 'string' ? new TextEncoder().encode(value) : value;
}

function normalizeSeed(seed: SeedObject): FakeObject {
  return {
    bytes: bytesOf(seed.bytes),
    contentType: seed.contentType ?? 'image/jpeg',
    cacheControl: seed.cacheControl ?? null,
  };
}

function createFakeS3(options: FakeS3Options) {
  const objects = new Map<string, FakeObject>();
  for (const [key, seed] of Object.entries(options.objects ?? {})) {
    objects.set(key, normalizeSeed(seed));
  }
  const requests: RecordedRequest[] = [];
  const putRequests: RecordedRequest[] = [];
  const basePath = new URL(options.baseUrl).pathname.replace(/\/+$/, '');

  const client = {
    async fetch(url: string | URL, init: RequestInit = {}) {
      const parsed = new URL(String(url));
      if (!parsed.pathname.startsWith(`${basePath}/`)) {
        throw new Error('unexpected endpoint path');
      }
      const rawKey = parsed.pathname.slice(basePath.length + 1);
      const key = rawKey
        .split('/')
        .map((part) => decodeURIComponent(part))
        .join('/');
      const method = (init.method ?? 'GET').toUpperCase();
      const headers = new Headers(init.headers as HeadersInit | undefined);
      const request = { method, key, headers, body: init.body };
      requests.push(request);
      if (method === 'GET') {
        if (options.failGetOnKey === key) {
          throw new Error(`synthetic read failure for ${key}`);
        }
        const stored = objects.get(key);
        if (!stored) return new Response(null, { status: 404 });
        const responseHeaders: Record<string, string> = {
          'content-type': stored.contentType,
        };
        if (stored.cacheControl) responseHeaders['cache-control'] = stored.cacheControl;
        return new Response(stored.bytes, { status: 200, headers: responseHeaders });
      }
      if (method === 'PUT') {
        putRequests.push(request);
        const bytes = bytesOf(init.body as Uint8Array);
        options.onPut?.({ key, bytes, headers });
        if (headers.get('if-none-match') === '*' && objects.has(key)) {
          return new Response(null, { status: 412 });
        }
        objects.set(key, {
          bytes,
          contentType: headers.get('content-type') ?? '',
          cacheControl: headers.get('cache-control'),
        });
        return new Response(null, { status: 200 });
      }
      if (method === 'DELETE') {
        return new Response(null, { status: 405 });
      }
      return new Response(null, { status: 405 });
    },
  };

  return {
    client,
    requests,
    putRequests,
    objects,
    get: (key: string) => objects.get(key),
    seed: (key: string, seed: SeedObject) => {
      objects.set(key, normalizeSeed(seed));
    },
  };
}

type MediaModule = {
  buildMediaInventoryFromRows: (rows: unknown) => {
    keys: string[];
    counts: Record<string, number>;
  };
  parseMediaEndpointIdentity: (endpointUrl: string) => {
    accountId: string;
    bucket: string;
    baseUrl: string;
  };
  createReadOnlySourceStore: (input: {
    endpointUrl: string;
    client?: unknown;
    accessKeyId?: string;
    secretAccessKey?: string;
  }) => { get: (key: string) => Promise<FakeObject | null> };
  createDestinationStore: (input: {
    endpointUrl: string;
    client?: unknown;
    accessKeyId?: string;
    secretAccessKey?: string;
  }) => {
    get: (key: string) => Promise<FakeObject | null>;
    putIfAbsent: (
      key: string,
      bytes: Uint8Array,
      metadata?: { contentType?: string; cacheControl?: string }
    ) => Promise<'created' | 'precondition_failed'>;
  };
  dryRunMediaCopy: (input: unknown) => Promise<Record<string, unknown>>;
  applyMediaCopy: (input: unknown) => Promise<Record<string, unknown>>;
};

let media: MediaModule;
let planner: typeof import('@sevendays/db/v1-db-migration-plan');

beforeAll(async () => {
  media = (await import('../scripts/v1-db-media-copy.mjs')) as unknown as MediaModule;
  planner = await import('@sevendays/db/v1-db-migration-plan');
});

function observedMedia() {
  return {
    source: (() => {
      const parsed = media.parseMediaEndpointIdentity(SOURCE_ENDPOINT);
      return { accountId: parsed.accountId, bucket: parsed.bucket };
    })(),
    destination: (() => {
      const parsed = media.parseMediaEndpointIdentity(DEST_ENDPOINT);
      return { accountId: parsed.accountId, bucket: parsed.bucket };
    })(),
  };
}

function comprehensiveRows() {
  return {
    galleryPhotos: [{ id: 'photo-1', r2Key: GALLERY_KEY }],
    homeReelFrames: [
      { reelPhotoKey: REEL_KEY, galleryPhotoId: null },
      { reelPhotoKey: null, galleryPhotoId: 'photo-1' },
    ],
    siteSettings: [{ logoImageKey: LOGO_KEY }],
    branches: [{ coverImageKey: BRANCH_KEY }],
    studioServices: [{ coverImageKey: STUDIO_KEY }],
    servicePackages: [{ coverImageKey: PACKAGE_HANDLE }],
    images: [
      {
        imageKey: PACKAGE_HANDLE,
        purpose: 'package-cover',
        status: 'derived',
        originalKey: PACKAGE_ORIGINAL_KEY,
        renditions: [
          { key: PACKAGE_RENDITION_800_KEY },
          { key: PACKAGE_RENDITION_1600_KEY },
          { nope: true },
        ],
      },
    ],
  };
}

function singleKeyRows(key = GALLERY_KEY) {
  return {
    galleryPhotos: [{ id: 'photo-1', r2Key: key }],
    homeReelFrames: [],
    siteSettings: [],
    branches: [],
    studioServices: [],
    servicePackages: [],
    images: [],
  };
}

function gateBRecord(
  inventory: { counts: Record<string, number> },
  overrides: {
    direction?: unknown;
    targetState?: unknown;
    media?: unknown;
    preview?: { referencedKeyCount: number; danglingReferenceCount: number };
    danglingRuling?: unknown;
    [key: string]: unknown;
  } = {}
) {
  const {
    direction = structuredClone(DIRECTION),
    targetState = {
      state: 'exact_current',
      journalRevision: '0020',
      pendingMigrations: 0,
    },
    media: mediaOverride,
    preview = {
      referencedKeyCount: inventory.counts.total,
      danglingReferenceCount: 0,
    },
    danglingRuling = null,
    ...rest
  } = overrides;
  return {
    gate: 'B',
    scope: 'data_media_retirement',
    recordId: 'gate-b-record-media-0001',
    approvedAt: '2026-12-23T01:00:00.000Z',
    direction,
    targetState,
    evidence: {
      previewResults: ['evidence/preview-db-media', 'evidence/preview-media-media'],
      backups: ['evidence/backup-source-media', 'evidence/backup-target-media'],
    },
    dispositions: {
      smokeIdentity: 'evidence/smoke-identity-disposition-media',
      demoAccess: 'evidence/demo-access-disposition-media',
    },
    media: mediaOverride ?? {
      preview,
      danglingRuling,
    },
    operationalDependentsDisposition: {
      appointments: 0,
      appointment_addon_services: 0,
    },
    retirementConfirmation: {
      userIds: ['demo-user-media-0001'],
      credentialIds: ['demo-cred-media-0001'],
      sessionIds: ['demo-session-media-0001'],
      operationalDependents: 0,
    },
    ...rest,
  };
}

function storesFor(
  sourceObjects: Record<string, SeedObject> = {},
  destinationObjects: Record<string, SeedObject> = {},
  options: {
    source?: Partial<FakeS3Options>;
    destination?: Partial<FakeS3Options>;
  } = {}
) {
  const source = createFakeS3({
    baseUrl: SOURCE_ENDPOINT,
    objects: sourceObjects,
    ...options.source,
  });
  const destination = createFakeS3({
    baseUrl: DEST_ENDPOINT,
    objects: destinationObjects,
    ...options.destination,
  });
  const sourceStore = media.createReadOnlySourceStore({
    endpointUrl: SOURCE_ENDPOINT,
    client: source.client,
  });
  const destinationStore = media.createDestinationStore({
    endpointUrl: DEST_ENDPOINT,
    client: destination.client,
  });
  return { source, destination, sourceStore, destinationStore };
}

function forbiddenValues(extraKeys: string[] = []) {
  return [
    SOURCE_ACCOUNT,
    DEST_ACCOUNT,
    SOURCE_BUCKET,
    DEST_BUCKET,
    SOURCE_ENDPOINT,
    DEST_ENDPOINT,
    GALLERY_KEY,
    REEL_KEY,
    LOGO_KEY,
    BRANCH_KEY,
    STUDIO_KEY,
    PACKAGE_ORIGINAL_KEY,
    PACKAGE_RENDITION_800_KEY,
    PACKAGE_RENDITION_1600_KEY,
    PACKAGE_HANDLE,
    UNDERIVED_HANDLE,
    UNDERIVED_ORIGINAL_KEY,
    UNDERIVED_RENDITION_KEY,
    DERIVED_NO_ORIGINAL_HANDLE,
    DERIVED_NO_ORIGINAL_RENDITION,
    LEGACY_COVER_KEY,
    TMP_KEY,
    UNREFERENCED_KEY,
    CACHE_ONLY_KEY,
    ...extraKeys,
  ];
}

function expectCountsOnly(value: unknown, extraKeys: string[] = []): void {
  const serialized = JSON.stringify(value);
  for (const forbidden of forbiddenValues(extraKeys)) {
    expect(serialized).not.toContain(forbidden);
  }
  expect(serialized).not.toContain('"keys"');
}

async function applyWithGate(input: {
  rows?: unknown;
  inventory?: { keys: string[]; counts: Record<string, number> };
  sourceObjects?: Record<string, SeedObject>;
  destinationObjects?: Record<string, SeedObject>;
  gateRecord?: unknown;
  readGateRecord?: () => unknown;
  direction?: unknown;
  observed?: unknown;
  storeOptions?: {
    source?: Partial<FakeS3Options>;
    destination?: Partial<FakeS3Options>;
  };
}) {
  const rows = input.rows ?? singleKeyRows();
  const inventory = input.inventory ?? media.buildMediaInventoryFromRows(rows);
  const stores = storesFor(
    input.sourceObjects ?? { GALLERY_KEY: { bytes: 'source-bytes' } },
    input.destinationObjects ?? {},
    input.storeOptions
  );
  const record = input.gateRecord ?? gateBRecord(inventory);
  const result = await media.applyMediaCopy({
    inventory,
    source: stores.sourceStore,
    destination: stores.destinationStore,
    direction: input.direction ?? DIRECTION,
    observedMedia: input.observed ?? observedMedia(),
    readGateRecord: input.readGateRecord ?? (() => record),
  });
  return { result, stores, inventory };
}

describe('media key inventory shaping', () => {
  it('resolves image-backed covers to retained original plus every rendition and all row categories', () => {
    const inventory = media.buildMediaInventoryFromRows(comprehensiveRows());
    expect(inventory.keys).toEqual(
      [
        BRANCH_KEY,
        GALLERY_KEY,
        LOGO_KEY,
        PACKAGE_ORIGINAL_KEY,
        PACKAGE_RENDITION_1600_KEY,
        PACKAGE_RENDITION_800_KEY,
        REEL_KEY,
        STUDIO_KEY,
      ].sort()
    );
    expect(inventory.keys).not.toContain(PACKAGE_HANDLE);
    expect(inventory.counts.total).toBe(8);
    expect(inventory.counts.galleryPhotos).toBe(1);
    expect(inventory.counts.siteLogos).toBe(1);
    expect(inventory.counts.homeReelFrames).toBe(2);
    expect(inventory.counts.branchCovers).toBe(1);
    expect(inventory.counts.studioServiceCovers).toBe(1);
    expect(inventory.counts.packageCovers).toBe(3);
    expectCountsOnly(inventory.counts);
  });

  it('unions the underived read-projection fallback and keeps derived/legacy semantics', () => {
    const rows = {
      galleryPhotos: [],
      homeReelFrames: [],
      siteSettings: [],
      branches: [],
      studioServices: [],
      servicePackages: [
        { coverImageKey: UNDERIVED_HANDLE },
        { coverImageKey: DERIVED_NO_ORIGINAL_HANDLE },
        { coverImageKey: LEGACY_COVER_KEY },
      ],
      images: [
        {
          imageKey: UNDERIVED_HANDLE,
          purpose: 'package-cover',
          status: 'underived',
          originalKey: null,
          renditions: [],
        },
        {
          imageKey: 'covers/secret-underived-with-original',
          purpose: 'package-cover',
          status: 'underived',
          originalKey: UNDERIVED_ORIGINAL_KEY,
          renditions: [{ key: UNDERIVED_RENDITION_KEY }],
        },
        {
          imageKey: DERIVED_NO_ORIGINAL_HANDLE,
          purpose: 'package-cover',
          status: 'derived',
          originalKey: null,
          renditions: [{ key: DERIVED_NO_ORIGINAL_RENDITION }],
        },
      ],
    };
    const inventory = media.buildMediaInventoryFromRows(rows);
    expect(inventory.keys).toEqual(
      [
        UNDERIVED_HANDLE,
        UNDERIVED_ORIGINAL_KEY,
        UNDERIVED_RENDITION_KEY,
        DERIVED_NO_ORIGINAL_RENDITION,
        LEGACY_COVER_KEY,
      ].sort()
    );
    expect(inventory.keys).not.toContain(DERIVED_NO_ORIGINAL_HANDLE);
    expect(inventory.keys).not.toContain('covers/secret-underived-with-original');
    expectCountsOnly(inventory.counts);
  });

  it('matches packageCoverOwnedKeys for image-backed, underived, and legacy covers', async () => {
    const { packageCoverOwnedKeys } = await import('../src/services/package-cover.js');
    const derivedImage = {
      imageKey: PACKAGE_HANDLE,
      purpose: 'package-cover',
      status: 'derived',
      originalKey: PACKAGE_ORIGINAL_KEY,
      width: 1600,
      height: 900,
      renditions: [{ key: PACKAGE_RENDITION_800_KEY }, { key: PACKAGE_RENDITION_1600_KEY }],
    } as Parameters<typeof packageCoverOwnedKeys>[1];
    const underivedImage = {
      imageKey: UNDERIVED_HANDLE,
      purpose: 'package-cover',
      status: 'underived',
      originalKey: null,
      width: null,
      height: null,
      renditions: [],
    } as Parameters<typeof packageCoverOwnedKeys>[1];
    const rows = {
      galleryPhotos: [],
      homeReelFrames: [],
      siteSettings: [],
      branches: [],
      studioServices: [],
      servicePackages: [
        { coverImageKey: PACKAGE_HANDLE },
        { coverImageKey: UNDERIVED_HANDLE },
        { coverImageKey: LEGACY_COVER_KEY },
      ],
      images: [derivedImage, underivedImage],
    };
    const inventory = media.buildMediaInventoryFromRows(rows);
    const owned = new Set<string>([
      ...packageCoverOwnedKeys(PACKAGE_HANDLE, derivedImage),
      ...packageCoverOwnedKeys(UNDERIVED_HANDLE, underivedImage),
      ...packageCoverOwnedKeys(LEGACY_COVER_KEY, null),
    ]);
    for (const key of owned) expect(inventory.keys).toContain(key);
    expect(inventory.keys).toContain(UNDERIVED_HANDLE);
    expect(inventory.keys).not.toContain(PACKAGE_HANDLE);
  });

  it('excludes tmp, unreferenced, and cache-only objects and never lists a bucket', async () => {
    const rows = {
      ...singleKeyRows(),
      galleryPhotos: [
        { id: 'photo-1', r2Key: GALLERY_KEY },
        { id: 'photo-2', r2Key: TMP_KEY },
      ],
    };
    const inventory = media.buildMediaInventoryFromRows(rows);
    expect(inventory.keys).toEqual([GALLERY_KEY]);
    expect(inventory.counts.tmpExcluded).toBe(1);
    const stores = storesFor(
      {
        [GALLERY_KEY]: { bytes: 'source-bytes' },
        [TMP_KEY]: { bytes: 'staged-bytes' },
        [UNREFERENCED_KEY]: { bytes: 'orphan-bytes' },
        [CACHE_ONLY_KEY]: { bytes: 'cache-bytes' },
      },
      {
        [UNREFERENCED_KEY]: { bytes: 'dest-orphan-bytes' },
        [CACHE_ONLY_KEY]: { bytes: 'dest-cache-bytes' },
      }
    );
    const result = await media.dryRunMediaCopy({
      inventory,
      source: stores.sourceStore,
      destination: stores.destinationStore,
      direction: DIRECTION,
      observedMedia: observedMedia(),
    });
    expect(result.status).toBe('ok');
    expect(stores.source.requests.map((request) => request.key)).toEqual([GALLERY_KEY]);
    expect(stores.source.requests.every((request) => request.method === 'GET')).toBe(true);
    expect(stores.destination.requests.map((request) => request.key)).toEqual([GALLERY_KEY]);
    expect(stores.destination.requests.every((request) => request.method === 'GET')).toBe(true);
    expect(stores.destination.putRequests).toHaveLength(0);
    expectCountsOnly(result);
  });
});

describe('identity pins and direction guards', () => {
  it('parses the actual endpoint configuration and maps mismatches, reversed, and same pairs', () => {
    expect(media.parseMediaEndpointIdentity(SOURCE_ENDPOINT)).toEqual({
      accountId: SOURCE_ACCOUNT,
      bucket: SOURCE_BUCKET,
      baseUrl: SOURCE_ENDPOINT,
    });
    expect(() =>
      media.parseMediaEndpointIdentity('http://acct.r2.cloudflarestorage.com/bucket')
    ).toThrow();
    expect(() => media.parseMediaEndpointIdentity('https://acct.example.test/bucket')).toThrow();

    const matched = planner.validateMediaIdentityPin({
      pin: { source: DIRECTION.sourceMedia, destination: DIRECTION.destinationMedia },
      observed: observedMedia(),
    });
    expect(matched.valid).toBe(true);

    const swappedObserved = {
      source: mediaEndpointIdentity(DEST_ENDPOINT),
      destination: mediaEndpointIdentity(SOURCE_ENDPOINT),
    };
    expect(
      planner
        .validateMediaIdentityPin({
          pin: { source: DIRECTION.sourceMedia, destination: DIRECTION.destinationMedia },
          observed: swappedObserved,
        })
        .blockers.map((blocker) => blocker.code)
    ).toContain('media_direction_reversed');

    const samePairPins = {
      ...DIRECTION,
      destinationMedia: { ...DIRECTION.sourceMedia },
    };
    expect(
      planner
        .validateMediaIdentityPin({
          pin: { source: samePairPins.sourceMedia, destination: samePairPins.destinationMedia },
          observed: {
            source: mediaEndpointIdentity(SOURCE_ENDPOINT),
            destination: mediaEndpointIdentity(SOURCE_ENDPOINT),
          },
        })
        .blockers.map((blocker) => blocker.code)
    ).toContain('media_same_identity');

    const mismatchedObserved = {
      source: { accountId: DEST_ACCOUNT, bucket: 'different-bucket' },
      destination: mediaEndpointIdentity(DEST_ENDPOINT),
    };
    expect(
      planner
        .validateMediaIdentityPin({
          pin: { source: DIRECTION.sourceMedia, destination: DIRECTION.destinationMedia },
          observed: mismatchedObserved,
        })
        .blockers.map((blocker) => blocker.code)
    ).toContain('media_source_pin_mismatch');
  });

  function mediaEndpointIdentity(endpointUrl: string) {
    const parsed = media.parseMediaEndpointIdentity(endpointUrl);
    return { accountId: parsed.accountId, bucket: parsed.bucket };
  }

  it('aborts before any bucket read or write on reversed, same-pair, or mismatched endpoints', async () => {
    const rows = singleKeyRows();
    const inventory = media.buildMediaInventoryFromRows(rows);

    const reversed = await applyWithGate({
      rows,
      inventory,
      observed: {
        source: mediaEndpointIdentity(DEST_ENDPOINT),
        destination: mediaEndpointIdentity(SOURCE_ENDPOINT),
      },
    });
    expect(reversed.result.status).toBe('blocked');
    expect(
      (reversed.result.blockers as { code: string }[]).map((blocker) => blocker.code)
    ).toContain('media_direction_reversed');
    expect(reversed.stores.source.requests).toHaveLength(0);
    expect(reversed.stores.destination.requests).toHaveLength(0);
    expectCountsOnly(reversed.result);

    const samePair = await applyWithGate({
      rows,
      inventory,
      direction: {
        ...DIRECTION,
        destinationMedia: { ...DIRECTION.sourceMedia },
      },
      observed: {
        source: mediaEndpointIdentity(SOURCE_ENDPOINT),
        destination: mediaEndpointIdentity(SOURCE_ENDPOINT),
      },
    });
    expect(samePair.result.status).toBe('blocked');
    expect(
      (samePair.result.blockers as { code: string }[]).map((blocker) => blocker.code)
    ).toContain('media_same_identity');
    expect(samePair.stores.destination.putRequests).toHaveLength(0);

    const mismatch = await applyWithGate({
      rows,
      inventory,
      observed: {
        source: { accountId: DEST_ACCOUNT, bucket: 'different-bucket' },
        destination: mediaEndpointIdentity(DEST_ENDPOINT),
      },
    });
    expect(mismatch.result.status).toBe('blocked');
    expect(
      (mismatch.result.blockers as { code: string }[]).map((blocker) => blocker.code)
    ).toContain('media_source_pin_mismatch');
    expect(mismatch.stores.destination.putRequests).toHaveLength(0);
  });
});

describe('preflight and create-only copy semantics', () => {
  it('counts dangling references with counts-only output and fails before any create', async () => {
    const rows = singleKeyRows();
    const inventory = media.buildMediaInventoryFromRows(rows);
    const stores = storesFor({}, {});
    const result = await media.dryRunMediaCopy({
      inventory,
      source: stores.sourceStore,
      destination: stores.destinationStore,
      direction: DIRECTION,
      observedMedia: observedMedia(),
    });
    expect(result.status).toBe('blocked');
    expect((result.preflight as Record<string, number>).danglingReferenceCount).toBe(1);
    expect(
      (result.blockers as { code: string; count?: number }[]).find(
        (blocker) => blocker.code === 'dangling_media_references'
      )?.count
    ).toBe(1);
    expect(stores.destination.putRequests).toHaveLength(0);
    expectCountsOnly(result, [GALLERY_KEY]);
  });

  it('fails a nonzero dangling count without a ruling before any create, and permits it with an exact ruling', async () => {
    const rows = singleKeyRows();
    const inventory = media.buildMediaInventoryFromRows(rows);

    const withoutRuling = await applyWithGate({
      rows,
      inventory,
      sourceObjects: {},
    });
    expect(withoutRuling.result.status).toBe('blocked');
    expect(
      (withoutRuling.result.blockers as { code: string }[]).map((blocker) => blocker.code)
    ).toContain('dangling_media_references');
    expect(withoutRuling.stores.destination.putRequests).toHaveLength(0);

    const ruledGate = gateBRecord(inventory, {
      preview: { referencedKeyCount: 1, danglingReferenceCount: 1 },
      danglingRuling: {
        approved: true,
        count: 1,
        disposition: 'evidence/dangling-ruling-media',
      },
    });
    const ruled = await applyWithGate({
      rows,
      inventory,
      sourceObjects: {},
      gateRecord: ruledGate,
    });
    expect(ruled.result.status).toBe('ok');
    expect(ruled.result.created).toBe(0);
    expect(ruled.result.skippedDangling).toBe(1);
    expect(ruled.stores.destination.putRequests).toHaveLength(0);

    const presentInventory = media.buildMediaInventoryFromRows({
      ...singleKeyRows(),
      galleryPhotos: [
        { id: 'photo-1', r2Key: GALLERY_KEY },
        { id: 'photo-2', r2Key: REEL_KEY },
      ],
    });
    const presentGate = gateBRecord(presentInventory, {
      preview: { referencedKeyCount: 2, danglingReferenceCount: 1 },
      danglingRuling: {
        approved: true,
        count: 1,
        disposition: 'evidence/dangling-ruling-media',
      },
    });
    const allowed = await applyWithGate({
      rows: {
        ...singleKeyRows(),
        galleryPhotos: [
          { id: 'photo-1', r2Key: GALLERY_KEY },
          { id: 'photo-2', r2Key: REEL_KEY },
        ],
      },
      inventory: presentInventory,
      sourceObjects: { [GALLERY_KEY]: { bytes: 'source-bytes' } },
      gateRecord: presentGate,
    });
    expect(allowed.result.status).toBe('ok');
    expect(allowed.result.created).toBe(1);
    expect(allowed.result.skippedDangling).toBe(1);
    expect(allowed.stores.destination.putRequests.map((request) => request.key)).toEqual([
      GALLERY_KEY,
    ]);
    expectCountsOnly(allowed.result);
  });

  it('fails a destination conflict before any create', async () => {
    const rows = singleKeyRows();
    const inventory = media.buildMediaInventoryFromRows(rows);
    const result = await applyWithGate({
      rows,
      inventory,
      sourceObjects: { [GALLERY_KEY]: { bytes: 'same-size-source' } },
      destinationObjects: { [GALLERY_KEY]: { bytes: 'same-size-destin' } },
    });
    expect(result.result.status).toBe('blocked');
    expect(
      (result.result.blockers as { code: string; count?: number }[]).find(
        (blocker) => blocker.code === 'destination_conflict'
      )?.count
    ).toBe(1);
    expect(result.stores.destination.putRequests).toHaveLength(0);
    expect(result.stores.destination.get(GALLERY_KEY)?.bytes).toEqual(bytesOf('same-size-destin'));
    expectCountsOnly(result.result);
  });

  it('skips destination objects identical by size and strong content', async () => {
    const rows = singleKeyRows();
    const inventory = media.buildMediaInventoryFromRows(rows);
    const result = await applyWithGate({
      rows,
      inventory,
      sourceObjects: { [GALLERY_KEY]: { bytes: 'identical-bytes' } },
      destinationObjects: { [GALLERY_KEY]: { bytes: 'identical-bytes' } },
    });
    expect(result.result.status).toBe('ok');
    expect(result.result.created).toBe(0);
    expect(result.result.skippedIdentical).toBe(1);
    expect(result.stores.destination.putRequests).toHaveLength(0);
  });

  it('sends create-only If-None-Match PUTs and preserves content type and cache control', async () => {
    const rows = singleKeyRows();
    const inventory = media.buildMediaInventoryFromRows(rows);
    const result = await applyWithGate({
      rows,
      inventory,
      sourceObjects: {
        [GALLERY_KEY]: {
          bytes: 'fresh-bytes',
          contentType: 'image/webp',
          cacheControl: 'public, max-age=123, immutable',
        },
      },
    });
    expect(result.result.status).toBe('ok');
    expect(result.result.created).toBe(1);
    expect(result.stores.destination.putRequests).toHaveLength(1);
    const put = result.stores.destination.putRequests[0];
    expect(put?.method).toBe('PUT');
    expect(put?.headers.get('if-none-match')).toBe('*');
    expect(put?.headers.get('content-type')).toBe('image/webp');
    expect(put?.headers.get('cache-control')).toBe('public, max-age=123, immutable');
    expect(result.stores.destination.get(GALLERY_KEY)).toMatchObject({
      bytes: bytesOf('fresh-bytes'),
      contentType: 'image/webp',
      cacheControl: 'public, max-age=123, immutable',
    });
    expect(result.stores.source.requests.every((request) => request.method === 'GET')).toBe(true);
    expect(result.stores.destination.requests.some((request) => request.method === 'DELETE')).toBe(
      false
    );
  });

  it('tolerates a 412 when the raced destination object is identical', async () => {
    const rows = singleKeyRows();
    const inventory = media.buildMediaInventoryFromRows(rows);
    const raceBytes = bytesOf('raced-identical-bytes');
    let raced = false;
    // Seed the destination map immediately before the conditional check to
    // model a racing writer that won after preflight observed absence.
    const destinationWithSeed = createFakeS3({
      baseUrl: DEST_ENDPOINT,
      objects: {},
      onPut: ({ key }) => {
        if (key === GALLERY_KEY && !raced) {
          raced = true;
          destinationWithSeed.objects.set(GALLERY_KEY, {
            bytes: raceBytes,
            contentType: 'image/jpeg',
            cacheControl: null,
          });
        }
      },
    });
    const result = await media.applyMediaCopy({
      inventory,
      source: media.createReadOnlySourceStore({
        endpointUrl: SOURCE_ENDPOINT,
        client: createFakeS3({
          baseUrl: SOURCE_ENDPOINT,
          objects: { [GALLERY_KEY]: { bytes: raceBytes } },
        }).client,
      }),
      destination: media.createDestinationStore({
        endpointUrl: DEST_ENDPOINT,
        client: destinationWithSeed.client,
      }),
      direction: DIRECTION,
      observedMedia: observedMedia(),
      readGateRecord: () => gateBRecord(inventory),
    });
    expect(result.status).toBe('ok');
    expect(result.created).toBe(0);
    expect(result.skippedRaced).toBe(1);
    expect(destinationWithSeed.putRequests).toHaveLength(1);
    expect(destinationWithSeed.get(GALLERY_KEY)?.bytes).toEqual(raceBytes);
  });

  it('aborts on a 412 when the raced destination object differs, with no overwrite or retry', async () => {
    const rows = singleKeyRows();
    const inventory = media.buildMediaInventoryFromRows(rows);
    const sourceBytes = bytesOf('source-win-bytes');
    const racedBytes = bytesOf('racer-different-bytes');
    let raced = false;
    const destination = createFakeS3({
      baseUrl: DEST_ENDPOINT,
      objects: {},
      onPut: ({ key }) => {
        if (key === GALLERY_KEY && !raced) {
          raced = true;
          destination.objects.set(GALLERY_KEY, {
            bytes: racedBytes,
            contentType: 'image/jpeg',
            cacheControl: null,
          });
        }
      },
    });
    const result = await media.applyMediaCopy({
      inventory,
      source: media.createReadOnlySourceStore({
        endpointUrl: SOURCE_ENDPOINT,
        client: createFakeS3({
          baseUrl: SOURCE_ENDPOINT,
          objects: { [GALLERY_KEY]: { bytes: sourceBytes } },
        }).client,
      }),
      destination: media.createDestinationStore({
        endpointUrl: DEST_ENDPOINT,
        client: destination.client,
      }),
      direction: DIRECTION,
      observedMedia: observedMedia(),
      readGateRecord: () => gateBRecord(inventory),
    });
    expect(result.status).toBe('error');
    expect(result.errorCode).toBe('destination_conflict');
    expect(destination.putRequests).toHaveLength(1);
    expect(destination.get(GALLERY_KEY)?.bytes).toEqual(racedBytes);
    expectCountsOnly(result);
  });
});

describe('source read-only construction and gate binding', () => {
  it('exposes no write or delete call on the source store and no deletes anywhere', () => {
    const source = createFakeS3({ baseUrl: SOURCE_ENDPOINT, objects: {} });
    const destination = createFakeS3({ baseUrl: DEST_ENDPOINT, objects: {} });
    const sourceStore = media.createReadOnlySourceStore({
      endpointUrl: SOURCE_ENDPOINT,
      client: source.client,
    });
    const destinationStore = media.createDestinationStore({
      endpointUrl: DEST_ENDPOINT,
      client: destination.client,
    });
    expect(Object.isFrozen(sourceStore)).toBe(true);
    expect(Object.keys(sourceStore)).toEqual(['get']);
    expect('put' in sourceStore).toBe(false);
    expect('putIfAbsent' in sourceStore).toBe(false);
    expect('delete' in sourceStore).toBe(false);
    expect(Object.keys(destinationStore).sort()).toEqual(['get', 'putIfAbsent']);
    expect('delete' in destinationStore).toBe(false);
    expect(source.requests).toHaveLength(0);
    expect(destination.requests).toHaveLength(0);
  });

  it('refuses missing, cross-gate, wrong-direction, wrong-state, and unbound Gate B records before any write', async () => {
    const rows = singleKeyRows();
    const inventory = media.buildMediaInventoryFromRows(rows);

    const missing = await applyWithGate({
      rows,
      inventory,
      readGateRecord: () => null,
    });
    expect(missing.result.status).toBe('blocked');
    expect(
      (missing.result.blockers as { code: string }[]).map((blocker) => blocker.code)
    ).toContain('gate_not_provided');
    expect(missing.stores.source.requests).toHaveLength(0);
    expect(missing.stores.destination.putRequests).toHaveLength(0);

    const crossGate = await applyWithGate({
      rows,
      inventory,
      gateRecord: {
        gate: 'U',
        scope: 'schema_only',
        recordId: 'gate-u-record',
        approvedAt: '2026-12-23T00:00:00.000Z',
        direction: structuredClone(DIRECTION),
        targetPreUpgrade: {
          state: 'pinned_prefix',
          journalRevision: '0008',
          pendingMigrations: 12,
        },
        targetPostUpgrade: {
          state: 'exact_current',
          journalRevision: '0020',
          pendingMigrations: 0,
        },
        evidence: { previewResults: ['evidence/p'], backups: ['evidence/b'] },
      },
    });
    expect(crossGate.result.status).toBe('blocked');
    expect(
      (crossGate.result.blockers as { code: string }[]).map((blocker) => blocker.code)
    ).toContain('gate_cross_reuse_rejected');
    expect(crossGate.stores.destination.putRequests).toHaveLength(0);

    const wrongDirection = await applyWithGate({
      rows,
      inventory,
      gateRecord: gateBRecord(inventory, {
        direction: {
          ...structuredClone(DIRECTION),
          sourceMedia: { ...DIRECTION.destinationMedia },
          destinationMedia: { ...DIRECTION.sourceMedia },
        },
      }),
    });
    expect(wrongDirection.result.status).toBe('blocked');
    expect(
      (wrongDirection.result.blockers as { code: string }[]).map((blocker) => blocker.code)
    ).toContain('gate_direction_mismatch');
    expect(wrongDirection.stores.destination.putRequests).toHaveLength(0);

    const wrongState = await applyWithGate({
      rows,
      inventory,
      gateRecord: gateBRecord(inventory, {
        targetState: {
          state: 'exact_current',
          journalRevision: '0008',
          pendingMigrations: 12,
        },
      }),
    });
    expect(wrongState.result.status).toBe('blocked');
    expect(
      (wrongState.result.blockers as { code: string }[]).map((blocker) => blocker.code)
    ).toContain('gate_revision_mismatch');
    expect(wrongState.stores.destination.putRequests).toHaveLength(0);

    const previewMismatch = await applyWithGate({
      rows,
      inventory,
      gateRecord: gateBRecord(inventory, {
        preview: { referencedKeyCount: 99, danglingReferenceCount: 0 },
      }),
    });
    expect(previewMismatch.result.status).toBe('blocked');
    expect(
      (previewMismatch.result.blockers as { code: string }[]).map((blocker) => blocker.code)
    ).toContain('media_preview_mismatch');
    expect(previewMismatch.stores.destination.putRequests).toHaveLength(0);
  });

  it('revalidates the Gate B record immediately before the first create', async () => {
    const rows = singleKeyRows();
    const inventory = media.buildMediaInventoryFromRows(rows);
    const valid = gateBRecord(inventory);
    let reads = 0;
    const stores = storesFor({ [GALLERY_KEY]: { bytes: 'source-bytes' } }, {});
    const result = await media.applyMediaCopy({
      inventory,
      source: stores.sourceStore,
      destination: stores.destinationStore,
      direction: DIRECTION,
      observedMedia: observedMedia(),
      readGateRecord: () => {
        reads += 1;
        return reads === 1 ? valid : { ...valid, gate: 'U', scope: 'schema_only' };
      },
    });
    expect(reads).toBe(2);
    expect(result.status).toBe('blocked');
    expect((result.blockers as { code: string }[]).map((blocker) => blocker.code)).toContain(
      'gate_cross_reuse_rejected'
    );
    expect(stores.destination.putRequests).toHaveLength(0);
  });

  it('sanitizes store error paths without leaking keys or names', async () => {
    const rows = singleKeyRows();
    const inventory = media.buildMediaInventoryFromRows(rows);
    const stores = storesFor({ [GALLERY_KEY]: { bytes: 'source-bytes' } }, {});
    const sourceWithFault = createFakeS3({
      baseUrl: SOURCE_ENDPOINT,
      objects: { [GALLERY_KEY]: { bytes: 'source-bytes' } },
      failGetOnKey: GALLERY_KEY,
    });
    const result = await media.applyMediaCopy({
      inventory,
      source: media.createReadOnlySourceStore({
        endpointUrl: SOURCE_ENDPOINT,
        client: sourceWithFault.client,
      }),
      destination: stores.destinationStore,
      direction: DIRECTION,
      observedMedia: observedMedia(),
      readGateRecord: () => gateBRecord(inventory),
    });
    expect(result.status).toBe('error');
    expect(result.errorCode).toBe('source_object_read_failed');
    expectCountsOnly(result, [GALLERY_KEY]);
  });
});
