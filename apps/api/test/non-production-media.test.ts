import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const SOURCE_ACCOUNT = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const DEST_ACCOUNT = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const SOURCE_BUCKET = 'sevendays-media-teaser';
const DEST_BUCKET = 'sevendays-dev-media';
const STAGING_BUCKET = 'sevendays-v1-staging-media';
const SOURCE_ENDPOINT = `https://${SOURCE_ACCOUNT}.r2.cloudflarestorage.com/${SOURCE_BUCKET}`;
const DEST_ENDPOINT = `https://${DEST_ACCOUNT}.r2.cloudflarestorage.com/${DEST_BUCKET}`;
const STAGING_ENDPOINT = `https://${DEST_ACCOUNT}.r2.cloudflarestorage.com/${STAGING_BUCKET}`;
const SOURCE_REF = 'teaserprojectref0001';
const STAGING_REF = 'stagingprojectref001';
const NOW = new Date('2026-12-27T10:30:00.000Z');

const GALLERY_KEY = 'gallery/secret-photo-1.jpg';
const LOGO_KEY = 'zz/secret-logo.png';
const TMP_KEY = 'tmp/secret-staging.jpg';
const UNREFERENCED_KEY = 'gallery/secret-unreferenced.jpg';

type FakeObject = {
  bytes: Uint8Array;
  contentType: string | null;
  cacheControl: string | null;
};
type SeedObject = {
  bytes: Uint8Array | string;
  contentType?: string | null;
  cacheControl?: string | null;
};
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
  transformPutObject?: (input: FakeObject & { key: string }) => FakeObject;
  failGetOnKey?: string;
};
type FakeStore = {
  get: (key: string) => Promise<FakeObject | null>;
  putIfAbsent?: (
    key: string,
    bytes: Uint8Array,
    metadata?: { contentType?: string; cacheControl?: string }
  ) => Promise<'created' | 'precondition_failed'>;
};
type MediaCounts = {
  referenced: number;
  identical: number;
  missing: number;
  missingDestination: number;
  conflicting: number;
  copied: number;
  verified: number;
};
type MediaResult = {
  mode?: string;
  environment?: string | null;
  status: string;
  counts: MediaCounts;
  digest?: string;
  blockers?: { code: string; count?: number }[];
  errorCode?: string;
  detail?: string;
};
type MediaInventoryEntry = {
  key: string;
  size: number;
  sha256: string;
  contentType?: string | null;
  cacheControl?: string | null;
};
type MediaModule = {
  computeMediaInventoryDigest: (entries: readonly MediaInventoryEntry[]) => string;
  parseArguments: (argv: string[]) => { target: string; mode: string };
  loadConfig: (argv: string[], env?: Record<string, string | undefined>) => Record<string, unknown>;
  createMediaStores: (
    config: Record<string, unknown>,
    clients?: { source?: unknown; destination?: unknown }
  ) => { source: FakeStore; destination: FakeStore };
  reconcileMediaDryRun: (input: unknown) => Promise<MediaResult>;
  reconcileMediaApply: (input: unknown) => Promise<MediaResult>;
  runCli: (
    argv: string[],
    options?: Record<string, unknown>
  ) => Promise<{ exitCode: number; result: MediaResult }>;
  main: (argv: string[], options?: Record<string, unknown>) => Promise<number>;
};

let media: MediaModule;
let inventoryDir = '';
let inventoryFiles: Record<'development' | 'v1-staging', string>;

beforeAll(async () => {
  media = (await import('../scripts/non-production-media.mjs')) as unknown as MediaModule;
  inventoryDir = mkdtempSync(join(tmpdir(), 'nonprod-media-inventory-'));
  inventoryFiles = {
    development: join(inventoryDir, 'development-inventory.json'),
    'v1-staging': join(inventoryDir, 'staging-inventory.json'),
  };
  writeFileSync(inventoryFiles.development, JSON.stringify(releaseInventory('development')));
  writeFileSync(inventoryFiles['v1-staging'], JSON.stringify(releaseInventory('v1-staging')));
});

afterAll(() => {
  if (inventoryDir) rmSync(inventoryDir, { recursive: true, force: true });
});

function releaseInventory(environment: 'development' | 'v1-staging') {
  const prefix = environment === 'development' ? 'sevendays-dev' : 'sevendays-v1-staging';
  return {
    id: `synthetic-inventory-${environment}-001`,
    environment,
    accountId: DEST_ACCOUNT,
    workers: {
      landing: `${prefix}-landing`,
      admin: `${prefix}-admin`,
      api: `${prefix}-api`,
    },
    apiBinding: `${prefix}-api`,
    bucket: environment === 'development' ? DEST_BUCKET : STAGING_BUCKET,
    projectRef: environment === 'development' ? SOURCE_REF : STAGING_REF,
    origins: {
      landing: `https://${prefix}-landing.sevendays-nonprod.workers.dev`,
      admin: `https://${prefix}-admin.sevendays-nonprod.workers.dev`,
      api: `https://${prefix}-api.sevendays-nonprod.workers.dev`,
    },
    sentryProject: prefix,
    rateLimitNamespaces: { development: '2001', 'v1-staging': '2002' },
  };
}

function inventoryIdentityFor(environment: 'development' | 'v1-staging') {
  const inventory = releaseInventory(environment);
  return {
    id: inventory.id,
    environment: inventory.environment,
    accountId: inventory.accountId,
    bucket: inventory.bucket,
    projectRef: inventory.projectRef,
  };
}

function bytesOf(value: Uint8Array | string): Uint8Array {
  return typeof value === 'string' ? new TextEncoder().encode(value) : value;
}

function normalizeSeed(seed: SeedObject): FakeObject {
  return {
    bytes: bytesOf(seed.bytes),
    contentType: seed.contentType === undefined ? 'image/jpeg' : seed.contentType,
    cacheControl: seed.cacheControl === undefined ? IMMUTABLE_CACHE_CONTROL : seed.cacheControl,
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
          throw new Error('synthetic read failure');
        }
        const stored = objects.get(key);
        if (!stored) return new Response(null, { status: 404 });
        const responseHeaders: Record<string, string> = {};
        if (stored.contentType !== null) responseHeaders['content-type'] = stored.contentType;
        if (stored.cacheControl !== null) responseHeaders['cache-control'] = stored.cacheControl;
        return new Response(stored.bytes, { status: 200, headers: responseHeaders });
      }
      if (method === 'PUT') {
        putRequests.push(request);
        const bytes = bytesOf(init.body as Uint8Array);
        options.onPut?.({ key, bytes, headers });
        if (headers.get('if-none-match') === '*' && objects.has(key)) {
          return new Response(null, { status: 412 });
        }
        const baseObject = {
          key,
          bytes,
          contentType: headers.get('content-type'),
          cacheControl: headers.get('cache-control'),
        };
        const transformed = options.transformPutObject?.(baseObject) ?? baseObject;
        objects.set(key, {
          bytes: transformed.bytes,
          contentType: transformed.contentType,
          cacheControl: transformed.cacheControl,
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

function devDirection() {
  return {
    sourceProjectRef: SOURCE_REF,
    destinationProjectRef: SOURCE_REF,
    sourceMedia: { accountId: SOURCE_ACCOUNT, bucket: SOURCE_BUCKET },
    destinationMedia: { accountId: DEST_ACCOUNT, bucket: DEST_BUCKET },
  };
}

function stagingDirection() {
  return {
    sourceProjectRef: SOURCE_REF,
    destinationProjectRef: STAGING_REF,
    sourceMedia: { accountId: SOURCE_ACCOUNT, bucket: SOURCE_BUCKET },
    destinationMedia: { accountId: DEST_ACCOUNT, bucket: STAGING_BUCKET },
  };
}

function observedMedia(environment: 'development' | 'v1-staging' = 'development') {
  return {
    source: { accountId: SOURCE_ACCOUNT, bucket: SOURCE_BUCKET },
    destination: {
      accountId: DEST_ACCOUNT,
      bucket: environment === 'development' ? DEST_BUCKET : STAGING_BUCKET,
    },
  };
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function normalizedSeedHeaders(seed: SeedObject): {
  contentType: string;
  cacheControl: string;
} {
  const contentType =
    typeof seed.contentType === 'string' && seed.contentType.trim().length > 0
      ? seed.contentType.trim()
      : 'image/jpeg';
  const cacheControl =
    typeof seed.cacheControl === 'string' && seed.cacheControl.trim().length > 0
      ? seed.cacheControl.trim()
      : IMMUTABLE_CACHE_CONTROL;
  return { contentType, cacheControl };
}

function mediaEntriesFor(
  sourceObjects: Record<string, SeedObject>,
  keys: string[]
): MediaInventoryEntry[] {
  const entries: MediaInventoryEntry[] = [];
  for (const key of [...new Set(keys)].sort()) {
    const seed = sourceObjects[key];
    if (!seed) continue;
    const bytes = bytesOf(seed.bytes);
    const headers = normalizedSeedHeaders(seed);
    entries.push({
      key,
      size: bytes.byteLength,
      sha256: sha256Hex(bytes),
      contentType: headers.contentType,
      cacheControl: headers.cacheControl,
    });
  }
  return entries;
}

function inventoryFor(keys: string[]) {
  const sorted = [...new Set(keys)].sort();
  return { keys: sorted, counts: { total: sorted.length } };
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

function gateRecord(
  inventory: { keys: string[] },
  sourceObjects: Record<string, SeedObject>,
  overrides: Record<string, unknown> = {}
) {
  return {
    gate: 'non_production_transfer',
    action: 'media-reconcile',
    environment: 'development',
    recordId: 'nonprod-media-record-0001',
    deadline: '2026-12-27T12:00:00.000Z',
    inventoryDigest: media.computeMediaInventoryDigest(
      mediaEntriesFor(sourceObjects, inventory.keys)
    ),
    direction: devDirection(),
    approval: {
      status: 'approved',
      approver: 'jeius',
      approvedAt: '2026-12-27T09:30:00.000Z',
      expiresAt: '2026-12-27T11:30:00.000Z',
    },
    backupEvidence: {
      source: ['evidence/backup-source'],
      destination: ['evidence/backup-destination'],
    },
    ...overrides,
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
  const stores = media.createMediaStores(
    {
      sourceEndpointUrl: SOURCE_ENDPOINT,
      destinationEndpointUrl: DEST_ENDPOINT,
      sourceR2: {},
      destinationR2: {},
    },
    { source: source.client, destination: destination.client }
  );
  return { source, destination, sourceStore: stores.source, destinationStore: stores.destination };
}

function forbiddenValues(extra: string[] = []): string[] {
  return [
    SOURCE_ACCOUNT,
    DEST_ACCOUNT,
    SOURCE_BUCKET,
    DEST_BUCKET,
    SOURCE_ENDPOINT,
    DEST_ENDPOINT,
    SOURCE_REF,
    STAGING_REF,
    GALLERY_KEY,
    LOGO_KEY,
    TMP_KEY,
    UNREFERENCED_KEY,
    ...extra,
  ];
}

function expectRedacted(value: unknown, extra: string[] = []): void {
  const serialized = JSON.stringify(value);
  for (const forbidden of forbiddenValues(extra)) {
    expect(serialized).not.toContain(forbidden);
  }
  expect(serialized).not.toContain('"keys"');
}

async function dryRunWith(
  input: {
    inventory?: { keys: string[]; counts: { total: number } };
    sourceObjects?: Record<string, SeedObject>;
    destinationObjects?: Record<string, SeedObject>;
    direction?: unknown;
    observed?: unknown;
    environment?: string;
    action?: string;
    inventoryIdentity?: unknown;
    storeOptions?: {
      source?: Partial<FakeS3Options>;
      destination?: Partial<FakeS3Options>;
    };
  } = {}
) {
  const inventory = input.inventory ?? inventoryFor([GALLERY_KEY]);
  const environment = (input.environment ?? 'development') as 'development' | 'v1-staging';
  const stores = storesFor(input.sourceObjects, input.destinationObjects, input.storeOptions);
  const result = await media.reconcileMediaDryRun({
    environment,
    action: input.action ?? 'media-reconcile',
    direction:
      input.direction ?? (environment === 'development' ? devDirection() : stagingDirection()),
    observedMedia: input.observed ?? observedMedia(environment),
    inventoryIdentity:
      'inventoryIdentity' in input ? input.inventoryIdentity : inventoryIdentityFor(environment),
    inventory,
    source: stores.sourceStore,
    destination: stores.destinationStore,
  });
  return { result, stores, inventory };
}

async function applyWith(
  input: {
    inventory?: { keys: string[]; counts: { total: number } };
    sourceObjects?: Record<string, SeedObject>;
    destinationObjects?: Record<string, SeedObject>;
    direction?: unknown;
    observed?: unknown;
    environment?: string;
    action?: string;
    gateRecord?: unknown;
    readGateRecord?: () => unknown;
    now?: () => Date;
    inventoryIdentity?: unknown;
    sourceStore?: FakeStore;
    storeOptions?: {
      source?: Partial<FakeS3Options>;
      destination?: Partial<FakeS3Options>;
    };
  } = {}
) {
  const inventory = input.inventory ?? inventoryFor([GALLERY_KEY]);
  const environment = (input.environment ?? 'development') as 'development' | 'v1-staging';
  const sourceObjects = input.sourceObjects ?? {};
  const stores = storesFor(sourceObjects, input.destinationObjects, input.storeOptions);
  const result = await media.reconcileMediaApply({
    environment,
    action: input.action ?? 'media-reconcile',
    direction:
      input.direction ?? (environment === 'development' ? devDirection() : stagingDirection()),
    observedMedia: input.observed ?? observedMedia(environment),
    inventoryIdentity:
      'inventoryIdentity' in input ? input.inventoryIdentity : inventoryIdentityFor(environment),
    inventory,
    source: input.sourceStore ?? stores.sourceStore,
    destination: stores.destinationStore,
    gateRecord:
      input.gateRecord ??
      gateRecord(inventory, sourceObjects, {
        ...(environment === 'v1-staging'
          ? {
              environment: 'v1-staging',
              direction: stagingDirection(),
            }
          : {}),
      }),
    readGateRecord: input.readGateRecord,
    now: input.now ?? (() => NOW),
  });
  return { result, stores, inventory };
}

function codes(result: MediaResult): string[] {
  return (result.blockers ?? []).map((blocker) => blocker.code);
}

function validEnv(
  target: 'development' | 'v1-staging',
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  const destinationBucket = target === 'development' ? DEST_BUCKET : STAGING_BUCKET;
  const destinationEndpoint = target === 'development' ? DEST_ENDPOINT : STAGING_ENDPOINT;
  return {
    NON_PROD_SOURCE_DATABASE_URL: `postgresql://postgres.${SOURCE_REF}:fake-password@aws-0-test.pooler.supabase.com:5432/postgres`,
    NON_PROD_SOURCE_DATABASE_CA_FILE: '/tmp/opencode/nonprod-test-ca.pem',
    NON_PROD_SOURCE_PROJECT_REF: SOURCE_REF,
    ...(target === 'v1-staging' ? { NON_PROD_DESTINATION_PROJECT_REF: STAGING_REF } : {}),
    NON_PROD_SOURCE_MEDIA_ACCOUNT_ID: SOURCE_ACCOUNT,
    NON_PROD_SOURCE_MEDIA_BUCKET: SOURCE_BUCKET,
    NON_PROD_DESTINATION_MEDIA_ACCOUNT_ID: DEST_ACCOUNT,
    NON_PROD_DESTINATION_MEDIA_BUCKET: destinationBucket,
    NON_PROD_SOURCE_MEDIA_ENDPOINT_URL: SOURCE_ENDPOINT,
    NON_PROD_DESTINATION_MEDIA_ENDPOINT_URL: destinationEndpoint,
    NON_PROD_SOURCE_R2_ACCESS_KEY_ID: 'fake-source-access-key',
    NON_PROD_SOURCE_R2_SECRET_ACCESS_KEY: 'fake-source-secret-key',
    NON_PROD_DESTINATION_R2_ACCESS_KEY_ID: 'fake-dest-access-key',
    NON_PROD_DESTINATION_R2_SECRET_ACCESS_KEY: 'fake-dest-secret-key',
    NON_PROD_INVENTORY_FILE: inventoryFiles[target],
    NON_PROD_GATE_FILE: '/tmp/opencode/nonprod-gate.json',
    ...overrides,
  };
}

function throwing(path: string) {
  return () => {
    throw new Error(`unexpected operation: ${path}`);
  };
}

describe('source read-only and identity guards', () => {
  it('exposes a frozen GET-only source store and no delete path anywhere', async () => {
    const stores = storesFor({ [GALLERY_KEY]: { bytes: 'source-bytes' } }, {});
    expect(Object.isFrozen(stores.sourceStore)).toBe(true);
    expect(Object.keys(stores.sourceStore)).toEqual(['get']);
    expect('put' in stores.sourceStore).toBe(false);
    expect('putIfAbsent' in stores.sourceStore).toBe(false);
    expect('delete' in stores.sourceStore).toBe(false);
    expect(Object.keys(stores.destinationStore).sort()).toEqual(['get', 'putIfAbsent']);
    expect('delete' in stores.destinationStore).toBe(false);
    expect(Object.isFrozen(stores.destinationStore)).toBe(true);

    const { result, stores: applied } = await applyWith({
      sourceObjects: {
        [GALLERY_KEY]: { bytes: 'source-bytes' },
        [UNREFERENCED_KEY]: { bytes: 'orphan-bytes' },
      },
      destinationObjects: { [UNREFERENCED_KEY]: { bytes: 'dest-orphan-bytes' } },
    });
    expect(result.status).toBe('ok');
    expect(applied.source.requests.every((request) => request.method === 'GET')).toBe(true);
    expect(
      applied.destination.requests.every(
        (request) => request.method === 'GET' || request.method === 'PUT'
      )
    ).toBe(true);
    expect(applied.destination.putRequests.every((request) => request.method === 'PUT')).toBe(true);
    expect(applied.destination.putRequests.map((request) => request.key)).toEqual([GALLERY_KEY]);
    expect(new Set(applied.source.requests.map((request) => request.key))).toEqual(
      new Set([GALLERY_KEY])
    );
    expect(applied.destination.get(UNREFERENCED_KEY)?.bytes).toEqual(bytesOf('dest-orphan-bytes'));
  });

  it('rejects swapped source/destination media endpoints before any bucket request', async () => {
    const { result, stores } = await dryRunWith({
      sourceObjects: { [GALLERY_KEY]: { bytes: 'source-bytes' } },
      observed: {
        source: { accountId: DEST_ACCOUNT, bucket: DEST_BUCKET },
        destination: { accountId: SOURCE_ACCOUNT, bucket: SOURCE_BUCKET },
      },
    });
    expect(result.status).toBe('blocked');
    expect(codes(result)).toContain('media_direction_reversed');
    expect(stores.source.requests).toHaveLength(0);
    expect(stores.destination.requests).toHaveLength(0);
    expectRedacted(result);
  });

  it('rejects cross-bucket endpoints, same storage identity, and incomplete identities', async () => {
    const crossDestination = await dryRunWith({
      observed: {
        source: { accountId: SOURCE_ACCOUNT, bucket: SOURCE_BUCKET },
        destination: { accountId: DEST_ACCOUNT, bucket: 'sevendays-v1-staging-media' },
      },
    });
    expect(crossDestination.result.status).toBe('blocked');
    expect(codes(crossDestination.result)).toContain('media_destination_pin_mismatch');
    expect(crossDestination.stores.source.requests).toHaveLength(0);
    expect(crossDestination.stores.destination.requests).toHaveLength(0);

    const crossSource = await dryRunWith({
      observed: {
        source: { accountId: SOURCE_ACCOUNT, bucket: 'sevendays-wrong-source' },
        destination: { accountId: DEST_ACCOUNT, bucket: DEST_BUCKET },
      },
    });
    expect(codes(crossSource.result)).toContain('media_source_pin_mismatch');
    expect(crossSource.stores.source.requests).toHaveLength(0);

    const sameStorage = await dryRunWith({
      direction: {
        ...devDirection(),
        destinationMedia: { accountId: SOURCE_ACCOUNT, bucket: SOURCE_BUCKET },
      },
      observed: {
        source: { accountId: SOURCE_ACCOUNT, bucket: SOURCE_BUCKET },
        destination: { accountId: SOURCE_ACCOUNT, bucket: SOURCE_BUCKET },
      },
    });
    expect(codes(sameStorage.result)).toContain('media_same_identity');
    expect(sameStorage.stores.destination.requests).toHaveLength(0);

    const incomplete = await dryRunWith({
      observed: {
        source: { accountId: '', bucket: '' },
        destination: { accountId: DEST_ACCOUNT, bucket: DEST_BUCKET },
      },
    });
    expect(codes(incomplete.result)).toContain('media_identity_incomplete');
    expect(incomplete.stores.source.requests).toHaveLength(0);
  });
});

describe('create-only reconciliation semantics', () => {
  it('reports an empty destination in dry-run and copies with If-None-Match on apply', async () => {
    const sourceObject = {
      bytes: 'fresh-bytes',
      contentType: 'image/webp',
      cacheControl: 'public, max-age=123, immutable',
    };
    const dryRun = await dryRunWith({
      sourceObjects: { [GALLERY_KEY]: sourceObject },
    });
    expect(dryRun.result.status).toBe('ok');
    expect(dryRun.result.counts).toEqual({
      referenced: 1,
      identical: 0,
      missing: 0,
      missingDestination: 1,
      conflicting: 0,
      copied: 0,
      verified: 0,
    });
    expect(dryRun.stores.destination.putRequests).toHaveLength(0);
    expect(dryRun.stores.source.requests.every((request) => request.method === 'GET')).toBe(true);

    const applied = await applyWith({
      sourceObjects: { [GALLERY_KEY]: sourceObject },
    });
    expect(applied.result.status).toBe('ok');
    expect(applied.result.counts).toEqual({
      referenced: 1,
      identical: 0,
      missing: 0,
      missingDestination: 1,
      conflicting: 0,
      copied: 1,
      verified: 1,
    });
    expect(applied.stores.destination.putRequests).toHaveLength(1);
    const put = applied.stores.destination.putRequests[0];
    expect(put?.method).toBe('PUT');
    expect(put?.headers.get('if-none-match')).toBe('*');
    expect(put?.headers.get('content-type')).toBe('image/webp');
    expect(put?.headers.get('cache-control')).toBe('public, max-age=123, immutable');
    expect(applied.stores.destination.get(GALLERY_KEY)).toMatchObject({
      bytes: bytesOf('fresh-bytes'),
      contentType: 'image/webp',
      cacheControl: 'public, max-age=123, immutable',
    });
    // The reread after PUT verifies bytes and headers.
    const methods = applied.stores.destination.requests.map((request) => request.method);
    expect(methods).toEqual(['GET', 'PUT', 'GET']);
    expectRedacted(applied.result);
  });

  it('is a safe identical retry when destination objects already match', async () => {
    const sourceObject = {
      bytes: 'identical-bytes',
      contentType: 'image/jpeg',
      cacheControl: IMMUTABLE_CACHE_CONTROL,
    };
    const first = await applyWith({
      sourceObjects: { [GALLERY_KEY]: sourceObject },
    });
    expect(first.result.status).toBe('ok');
    expect(first.result.counts.copied).toBe(1);

    const retry = await media.reconcileMediaApply({
      environment: 'development',
      action: 'media-reconcile',
      direction: devDirection(),
      observedMedia: observedMedia(),
      inventoryIdentity: inventoryIdentityFor('development'),
      inventory: inventoryFor([GALLERY_KEY]),
      source: first.stores.sourceStore,
      destination: first.stores.destinationStore,
      gateRecord: gateRecord(
        inventoryFor([GALLERY_KEY]),
        { [GALLERY_KEY]: sourceObject },
        {
          recordId: 'nonprod-media-record-0002',
        }
      ),
      now: () => NOW,
    });
    expect(retry.status).toBe('ok');
    expect(retry.counts).toEqual({
      referenced: 1,
      identical: 1,
      missing: 0,
      missingDestination: 0,
      conflicting: 0,
      copied: 0,
      verified: 1,
    });
    expect(first.stores.destination.putRequests).toHaveLength(1);
    expect(first.stores.destination.get(GALLERY_KEY)?.bytes).toEqual(bytesOf('identical-bytes'));
    expectRedacted(retry);
  });

  it('classifies same-size different bytes as a conflict and never overwrites', async () => {
    const dryRun = await dryRunWith({
      sourceObjects: { [GALLERY_KEY]: { bytes: 'source-win' } },
      destinationObjects: { [GALLERY_KEY]: { bytes: 'dest-loses' } },
    });
    expect(dryRun.result.status).toBe('blocked');
    expect(codes(dryRun.result)).toContain('destination_conflict');
    expect(dryRun.result.counts).toMatchObject({ referenced: 1, conflicting: 1, copied: 0 });
    expect(dryRun.stores.destination.putRequests).toHaveLength(0);
    expect(dryRun.stores.destination.get(GALLERY_KEY)?.bytes).toEqual(bytesOf('dest-loses'));

    const applied = await applyWith({
      sourceObjects: { [GALLERY_KEY]: { bytes: 'source-win' } },
      destinationObjects: { [GALLERY_KEY]: { bytes: 'dest-loses' } },
    });
    expect(applied.result.status).toBe('blocked');
    expect(codes(applied.result)).toContain('destination_conflict');
    expect(applied.stores.destination.putRequests).toHaveLength(0);
    expect(applied.stores.destination.get(GALLERY_KEY)?.bytes).toEqual(bytesOf('dest-loses'));
  });

  it('reports a missing source object and refuses to write', async () => {
    const dryRun = await dryRunWith({
      sourceObjects: {},
      destinationObjects: {},
    });
    expect(dryRun.result.status).toBe('blocked');
    expect(codes(dryRun.result)).toContain('missing_source');
    expect(dryRun.result.counts).toEqual({
      referenced: 1,
      identical: 0,
      missing: 1,
      missingDestination: 0,
      conflicting: 0,
      copied: 0,
      verified: 0,
    });
    expect(dryRun.stores.destination.putRequests).toHaveLength(0);

    const applied = await applyWith({
      sourceObjects: {},
      destinationObjects: {},
    });
    expect(applied.result.status).toBe('blocked');
    expect(codes(applied.result)).toContain('missing_source');
    expect(applied.stores.destination.putRequests).toHaveLength(0);
  });

  it('treats a mismatch in content-type or cache-control as a conflict', async () => {
    const sourceObject = {
      bytes: 'same-bytes',
      contentType: 'image/webp',
      cacheControl: 'public, max-age=600, immutable',
    };
    const wrongContentType = await dryRunWith({
      sourceObjects: { [GALLERY_KEY]: sourceObject },
      destinationObjects: {
        [GALLERY_KEY]: {
          bytes: 'same-bytes',
          contentType: 'image/jpeg',
          cacheControl: 'public, max-age=600, immutable',
        },
      },
    });
    expect(wrongContentType.result.status).toBe('blocked');
    expect(codes(wrongContentType.result)).toContain('destination_conflict');
    expect(wrongContentType.stores.destination.putRequests).toHaveLength(0);

    const wrongCacheControl = await dryRunWith({
      sourceObjects: { [GALLERY_KEY]: sourceObject },
      destinationObjects: {
        [GALLERY_KEY]: {
          bytes: 'same-bytes',
          contentType: 'image/webp',
          cacheControl: 'public, max-age=60',
        },
      },
    });
    expect(wrongCacheControl.result.status).toBe('blocked');
    expect(codes(wrongCacheControl.result)).toContain('destination_conflict');
    expect(wrongCacheControl.stores.destination.putRequests).toHaveLength(0);

    const missingHeader = await dryRunWith({
      sourceObjects: { [GALLERY_KEY]: sourceObject },
      destinationObjects: {
        [GALLERY_KEY]: {
          bytes: 'same-bytes',
          contentType: 'image/webp',
          cacheControl: null,
        },
      },
    });
    expect(missingHeader.result.status).toBe('blocked');
    expect(codes(missingHeader.result)).toContain('destination_conflict');
  });

  it('rereads each created object and fails verification if stored bytes or headers differ', async () => {
    const headerCorruption = await applyWith({
      sourceObjects: {
        [GALLERY_KEY]: {
          bytes: 'fresh-bytes',
          contentType: 'image/webp',
          cacheControl: 'public, max-age=123, immutable',
        },
      },
      storeOptions: {
        destination: {
          transformPutObject: (object) => ({
            ...object,
            cacheControl: 'public, max-age=60',
          }),
        },
      },
    });
    expect(headerCorruption.result.status).toBe('error');
    expect(headerCorruption.result.errorCode).toBe('destination_verification_failed');
    expect(headerCorruption.stores.destination.putRequests).toHaveLength(1);
    expect(headerCorruption.stores.destination.requests.map((request) => request.method)).toEqual([
      'GET',
      'PUT',
      'GET',
    ]);

    const byteCorruption = await applyWith({
      sourceObjects: { [GALLERY_KEY]: { bytes: 'fresh-bytes' } },
      storeOptions: {
        destination: {
          transformPutObject: (object) => ({
            ...object,
            bytes: bytesOf('stored-diff'),
          }),
        },
      },
    });
    expect(byteCorruption.result.status).toBe('error');
    expect(byteCorruption.result.errorCode).toBe('destination_verification_failed');
    expect(byteCorruption.stores.destination.get(GALLERY_KEY)?.bytes).toEqual(
      bytesOf('stored-diff')
    );
  });

  it('stops safely on an interrupted copy and completes on retry without rewriting', async () => {
    const inventory = inventoryFor([GALLERY_KEY, LOGO_KEY]);
    let failedOnce = false;
    const destinationOptions = {
      onPut: ({ key }: { key: string }) => {
        if (key === LOGO_KEY && !failedOnce) {
          failedOnce = true;
          throw new Error('synthetic interruption');
        }
      },
    };
    const sourceObjects = {
      [GALLERY_KEY]: { bytes: 'gallery-bytes' },
      [LOGO_KEY]: { bytes: 'logo-bytes' },
    };
    const first = await applyWith({
      inventory,
      sourceObjects,
      storeOptions: { destination: destinationOptions },
    });
    expect(first.result.status).toBe('error');
    expect(first.result.errorCode).toBe('destination_put_failed');
    expect(first.result.counts).toMatchObject({ referenced: 2, copied: 1, verified: 1 });
    expect(first.stores.destination.get(GALLERY_KEY)?.bytes).toEqual(bytesOf('gallery-bytes'));
    expect(first.stores.destination.get(LOGO_KEY)).toBeUndefined();

    const retry = await media.reconcileMediaApply({
      environment: 'development',
      action: 'media-reconcile',
      direction: devDirection(),
      observedMedia: observedMedia(),
      inventoryIdentity: inventoryIdentityFor('development'),
      inventory,
      source: first.stores.sourceStore,
      destination: first.stores.destinationStore,
      gateRecord: gateRecord(inventory, sourceObjects, {
        recordId: 'nonprod-media-record-0003',
      }),
      now: () => NOW,
    });
    expect(retry.status).toBe('ok');
    expect(retry.counts).toEqual({
      referenced: 2,
      identical: 1,
      missing: 0,
      missingDestination: 1,
      conflicting: 0,
      copied: 1,
      verified: 2,
    });
    expect(first.stores.destination.get(GALLERY_KEY)?.bytes).toEqual(bytesOf('gallery-bytes'));
    expect(first.stores.destination.get(LOGO_KEY)?.bytes).toEqual(bytesOf('logo-bytes'));
    expect(first.stores.destination.putRequests.map((request) => request.key)).toEqual([
      GALLERY_KEY,
      LOGO_KEY,
      LOGO_KEY,
    ]);
    expect(first.stores.destination.requests.every((request) => request.method !== 'DELETE')).toBe(
      true
    );
  });

  it('rereads after a 412 and classifies a concurrent identical create', async () => {
    let raced = false;
    const sourceBytes = bytesOf('raced-identical-bytes');
    const source = createFakeS3({
      baseUrl: SOURCE_ENDPOINT,
      objects: { [GALLERY_KEY]: { bytes: sourceBytes } },
    });
    const destination = createFakeS3({
      baseUrl: DEST_ENDPOINT,
      objects: {},
      onPut: ({ key }) => {
        if (key === GALLERY_KEY && !raced) {
          raced = true;
          destination.seed(GALLERY_KEY, {
            bytes: sourceBytes,
            contentType: 'image/jpeg',
            cacheControl: IMMUTABLE_CACHE_CONTROL,
          });
        }
      },
    });
    const stores = media.createMediaStores(
      {
        sourceEndpointUrl: SOURCE_ENDPOINT,
        destinationEndpointUrl: DEST_ENDPOINT,
        sourceR2: {},
        destinationR2: {},
      },
      { source: source.client, destination: destination.client }
    );
    const inventory = inventoryFor([GALLERY_KEY]);
    const result = await media.reconcileMediaApply({
      environment: 'development',
      action: 'media-reconcile',
      direction: devDirection(),
      observedMedia: observedMedia(),
      inventoryIdentity: inventoryIdentityFor('development'),
      inventory,
      source: stores.source,
      destination: stores.destination,
      gateRecord: gateRecord(inventory, {
        [GALLERY_KEY]: { bytes: sourceBytes },
      }),
      now: () => NOW,
    });
    expect(result.status).toBe('ok');
    expect(result.counts).toEqual({
      referenced: 1,
      identical: 1,
      missing: 0,
      missingDestination: 1,
      conflicting: 0,
      copied: 0,
      verified: 1,
    });
    expect(destination.putRequests).toHaveLength(1);
    expect(destination.get(GALLERY_KEY)?.bytes).toEqual(sourceBytes);
  });

  it('classifies a conflicting concurrent 412 as a conflict without retry or overwrite', async () => {
    const sourceBytes = bytesOf('source-bytes');
    const racerBytes = bytesOf('racer-bytes');
    let raced = false;
    const source = createFakeS3({
      baseUrl: SOURCE_ENDPOINT,
      objects: { [GALLERY_KEY]: { bytes: sourceBytes } },
    });
    const destination = createFakeS3({
      baseUrl: DEST_ENDPOINT,
      objects: {},
      onPut: ({ key }) => {
        if (key === GALLERY_KEY && !raced) {
          raced = true;
          destination.seed(GALLERY_KEY, {
            bytes: racerBytes,
            contentType: 'image/jpeg',
            cacheControl: IMMUTABLE_CACHE_CONTROL,
          });
        }
      },
    });
    const stores = media.createMediaStores(
      {
        sourceEndpointUrl: SOURCE_ENDPOINT,
        destinationEndpointUrl: DEST_ENDPOINT,
        sourceR2: {},
        destinationR2: {},
      },
      { source: source.client, destination: destination.client }
    );
    const inventory = inventoryFor([GALLERY_KEY]);
    const result = await media.reconcileMediaApply({
      environment: 'development',
      action: 'media-reconcile',
      direction: devDirection(),
      observedMedia: observedMedia(),
      inventoryIdentity: inventoryIdentityFor('development'),
      inventory,
      source: stores.source,
      destination: stores.destination,
      gateRecord: gateRecord(inventory, {
        [GALLERY_KEY]: { bytes: sourceBytes },
      }),
      now: () => NOW,
    });
    expect(result.status).toBe('blocked');
    expect(codes(result)).toContain('destination_conflict');
    expect(result.counts).toMatchObject({ referenced: 1, conflicting: 1, copied: 0 });
    expect(destination.putRequests).toHaveLength(1);
    expect(destination.get(GALLERY_KEY)?.bytes).toEqual(racerBytes);
  });
});

describe('gate freshness and authority', () => {
  it('blocks expired approval, stale deadline, and mismatched inventory before bucket reads', async () => {
    const inventory = inventoryFor([GALLERY_KEY]);
    const sourceObjects = { [GALLERY_KEY]: { bytes: 'source-bytes' } };

    const expiredApproval = await applyWith({
      sourceObjects,
      gateRecord: gateRecord(inventory, sourceObjects, {
        approval: {
          status: 'approved',
          approver: 'jeius',
          approvedAt: '2026-12-27T08:00:00.000Z',
          expiresAt: '2026-12-27T10:00:00.000Z',
        },
      }),
    });
    expect(expiredApproval.result.status).toBe('blocked');
    expect(codes(expiredApproval.result)).toContain('approval_expired');
    expect(expiredApproval.stores.source.requests).toHaveLength(0);
    expect(expiredApproval.stores.destination.requests).toHaveLength(0);
    expect(expiredApproval.stores.destination.putRequests).toHaveLength(0);

    const expiredDeadline = await applyWith({
      sourceObjects,
      gateRecord: gateRecord(inventory, sourceObjects, {
        deadline: '2026-12-27T10:15:00.000Z',
      }),
    });
    expect(expiredDeadline.result.status).toBe('blocked');
    expect(codes(expiredDeadline.result)).toContain('gate_expired');
    expect(expiredDeadline.stores.destination.putRequests).toHaveLength(0);

    const staleInventory = await applyWith({
      sourceObjects,
      gateRecord: gateRecord(inventory, sourceObjects, {
        inventoryDigest: media.computeMediaInventoryDigest([
          {
            key: 'gallery/changed.jpg',
            size: 4,
            sha256: '7'.repeat(64),
            contentType: 'image/jpeg',
            cacheControl: IMMUTABLE_CACHE_CONTROL,
          },
        ]),
      }),
    });
    expect(staleInventory.result.status).toBe('blocked');
    expect(codes(staleInventory.result)).toContain('gate_inventory_mismatch');
    expect(staleInventory.stores.source.requests.length).toBeGreaterThan(0);
    expect(staleInventory.stores.destination.requests).toHaveLength(0);
    expect(staleInventory.stores.destination.putRequests).toHaveLength(0);

    const oldGateB = await applyWith({
      sourceObjects,
      gateRecord: { gate: 'B', scope: 'data_media_retirement' },
    });
    expect(oldGateB.result.status).toBe('blocked');
    expect(codes(oldGateB.result)).toContain('gate_cross_reuse_rejected');
    expect(oldGateB.stores.destination.putRequests).toHaveLength(0);
  });

  it('rechecks the fresh gate file before the first create', async () => {
    const inventory = inventoryFor([GALLERY_KEY]);
    const sourceObjects = { [GALLERY_KEY]: { bytes: 'source-bytes' } };
    const valid = gateRecord(inventory, sourceObjects);
    const expired = gateRecord(inventory, sourceObjects, {
      approval: {
        status: 'approved',
        approver: 'jeius',
        approvedAt: '2026-12-27T08:00:00.000Z',
        expiresAt: '2026-12-27T10:00:00.000Z',
      },
    });
    const { result, stores } = await applyWith({
      sourceObjects,
      gateRecord: valid,
      readGateRecord: () => expired,
    });
    expect(result.status).toBe('blocked');
    expect(codes(result)).toContain('approval_expired');
    expect(stores.destination.putRequests).toHaveLength(0);
    expect(stores.destination.get(GALLERY_KEY)).toBeUndefined();
  });
});

describe('environment pinning and inventory authority', () => {
  it('blocks matching wrong-environment bucket configuration and gate with zero storage access', async () => {
    const inventory = inventoryFor([GALLERY_KEY]);
    const sourceObjects = { [GALLERY_KEY]: { bytes: 'source-bytes' } };
    const wrongStagingDirection = {
      ...stagingDirection(),
      destinationMedia: { accountId: DEST_ACCOUNT, bucket: DEST_BUCKET },
    };
    const wrongStagingObserved = {
      source: { accountId: SOURCE_ACCOUNT, bucket: SOURCE_BUCKET },
      destination: { accountId: DEST_ACCOUNT, bucket: DEST_BUCKET },
    };
    const wrongStagingGate = gateRecord(inventory, sourceObjects, {
      environment: 'v1-staging',
      direction: wrongStagingDirection,
    });
    const stagingStores = storesFor(sourceObjects, {});
    const stagingInput = {
      environment: 'v1-staging',
      action: 'media-reconcile',
      direction: wrongStagingDirection,
      observedMedia: wrongStagingObserved,
      inventoryIdentity: inventoryIdentityFor('v1-staging'),
      inventory,
      source: stagingStores.sourceStore,
      destination: stagingStores.destinationStore,
    };
    const stagingDry = await media.reconcileMediaDryRun(stagingInput);
    expect(stagingDry.status).toBe('blocked');
    expect(codes(stagingDry)).toEqual(
      expect.arrayContaining([
        'destination_bucket_not_allowed',
        'inventory_destination_bucket_mismatch',
      ])
    );
    expect(stagingStores.source.requests).toHaveLength(0);
    expect(stagingStores.destination.requests).toHaveLength(0);

    const stagingApply = await media.reconcileMediaApply({
      ...stagingInput,
      gateRecord: wrongStagingGate,
      readGateRecord: () => wrongStagingGate,
      now: () => NOW,
    });
    expect(stagingApply.status).toBe('blocked');
    expect(codes(stagingApply)).toEqual(
      expect.arrayContaining([
        'destination_bucket_not_allowed',
        'inventory_destination_bucket_mismatch',
      ])
    );
    expect(stagingStores.source.requests).toHaveLength(0);
    expect(stagingStores.destination.requests).toHaveLength(0);
    expect(stagingStores.destination.putRequests).toHaveLength(0);
    expectRedacted(stagingApply);

    const wrongDevelopmentDirection = {
      ...devDirection(),
      destinationMedia: { accountId: DEST_ACCOUNT, bucket: STAGING_BUCKET },
    };
    const wrongDevelopmentObserved = {
      source: { accountId: SOURCE_ACCOUNT, bucket: SOURCE_BUCKET },
      destination: { accountId: DEST_ACCOUNT, bucket: STAGING_BUCKET },
    };
    const developmentStores = storesFor(sourceObjects, {});
    const developmentDry = await media.reconcileMediaDryRun({
      environment: 'development',
      action: 'media-reconcile',
      direction: wrongDevelopmentDirection,
      observedMedia: wrongDevelopmentObserved,
      inventoryIdentity: inventoryIdentityFor('development'),
      inventory,
      source: developmentStores.sourceStore,
      destination: developmentStores.destinationStore,
    });
    expect(developmentDry.status).toBe('blocked');
    expect(codes(developmentDry)).toEqual(
      expect.arrayContaining([
        'destination_bucket_not_allowed',
        'inventory_destination_bucket_mismatch',
      ])
    );
    expect(developmentStores.source.requests).toHaveLength(0);
    expect(developmentStores.destination.requests).toHaveLength(0);
  });

  it('cannot bypass the independent inventory identity through programmatic reconciliation', async () => {
    const inventory = inventoryFor([GALLERY_KEY]);
    const sourceObjects = { [GALLERY_KEY]: { bytes: 'source-bytes' } };
    const stores = storesFor(sourceObjects, {});

    const missingDry = await media.reconcileMediaDryRun({
      environment: 'development',
      action: 'media-reconcile',
      direction: devDirection(),
      observedMedia: observedMedia(),
      inventory,
      source: stores.sourceStore,
      destination: stores.destinationStore,
    });
    expect(missingDry.status).toBe('blocked');
    expect(codes(missingDry)).toContain('inventory_identity_missing');
    expect(stores.source.requests).toHaveLength(0);
    expect(stores.destination.requests).toHaveLength(0);

    const validGate = gateRecord(inventory, sourceObjects);
    const missingApply = await media.reconcileMediaApply({
      environment: 'development',
      action: 'media-reconcile',
      direction: devDirection(),
      observedMedia: observedMedia(),
      inventory,
      source: stores.sourceStore,
      destination: stores.destinationStore,
      gateRecord: validGate,
      now: () => NOW,
    });
    expect(missingApply.status).toBe('blocked');
    expect(codes(missingApply)).toContain('inventory_identity_missing');
    expect(stores.source.requests).toHaveLength(0);
    expect(stores.destination.requests).toHaveLength(0);
    expect(stores.destination.putRequests).toHaveLength(0);

    const driftedAccount = {
      accountId: 'cccccccccccccccccccccccccccccccc',
      bucket: DEST_BUCKET,
    };
    const driftedDirection = { ...devDirection(), destinationMedia: driftedAccount };
    const driftedStores = storesFor(sourceObjects, {});
    const driftDry = await media.reconcileMediaDryRun({
      environment: 'development',
      action: 'media-reconcile',
      direction: driftedDirection,
      observedMedia: {
        source: { accountId: SOURCE_ACCOUNT, bucket: SOURCE_BUCKET },
        destination: driftedAccount,
      },
      inventoryIdentity: inventoryIdentityFor('development'),
      inventory,
      source: driftedStores.sourceStore,
      destination: driftedStores.destinationStore,
    });
    expect(driftDry.status).toBe('blocked');
    expect(codes(driftDry)).toContain('inventory_destination_account_mismatch');
    expect(driftedStores.source.requests).toHaveLength(0);
    expect(driftedStores.destination.requests).toHaveLength(0);
  });
});

describe('mutation-boundary gate authority', () => {
  it('re-reads a revoked gate after the source download and blocks the create', async () => {
    const inventory = inventoryFor([GALLERY_KEY]);
    const sourceObjects = { [GALLERY_KEY]: { bytes: 'source-bytes' } };
    const validGate = gateRecord(inventory, sourceObjects);
    const revokedGate = gateRecord(inventory, sourceObjects, {
      approval: {
        status: 'approved',
        approver: 'jeius',
        approvedAt: '2026-12-27T08:00:00.000Z',
        expiresAt: '2026-12-27T10:00:00.000Z',
      },
    });
    const baseStores = storesFor(sourceObjects, {});
    let currentGate = validGate;
    let sourceReads = 0;
    const sourceStore = {
      async get(key: string) {
        const object = await baseStores.sourceStore.get(key);
        sourceReads += 1;
        if (sourceReads === 2) currentGate = revokedGate;
        return object;
      },
    };
    const { result, stores } = await applyWith({
      inventory,
      sourceObjects,
      sourceStore,
      gateRecord: validGate,
      readGateRecord: () => currentGate,
    });
    expect(sourceReads).toBeGreaterThanOrEqual(2);
    expect(result.status).toBe('blocked');
    expect(codes(result)).toContain('approval_expired');
    expect(stores.destination.putRequests).toHaveLength(0);
    expect(stores.destination.get(GALLERY_KEY)).toBeUndefined();
    expectRedacted(result);
  });

  it('uses a fresh injected clock after the source download and refuses an expired grant', async () => {
    const inventory = inventoryFor([GALLERY_KEY]);
    const sourceObjects = { [GALLERY_KEY]: { bytes: 'source-bytes' } };
    const validGate = gateRecord(inventory, sourceObjects);
    const baseStores = storesFor(sourceObjects, {});
    let currentTime = NOW;
    let sourceReads = 0;
    const sourceStore = {
      async get(key: string) {
        const object = await baseStores.sourceStore.get(key);
        sourceReads += 1;
        if (sourceReads === 2) currentTime = new Date('2026-12-27T11:31:00.000Z');
        return object;
      },
    };
    const { result, stores } = await applyWith({
      inventory,
      sourceObjects,
      sourceStore,
      gateRecord: validGate,
      now: () => currentTime,
    });
    expect(sourceReads).toBeGreaterThanOrEqual(2);
    expect(result.status).toBe('blocked');
    expect(codes(result)).toContain('approval_expired');
    expect(stores.destination.putRequests).toHaveLength(0);
    expect(stores.destination.get(GALLERY_KEY)).toBeUndefined();
  });
});

describe('media inventory digest approval binding', () => {
  it('returns a redacted digest and counts missing destination objects in dry-run', async () => {
    const inventory = inventoryFor([GALLERY_KEY, LOGO_KEY]);
    const sourceObjects = {
      [GALLERY_KEY]: {
        bytes: 'gallery-bytes',
        contentType: 'image/webp',
        cacheControl: 'public, max-age=600, immutable',
      },
      [LOGO_KEY]: { bytes: 'logo-bytes', contentType: null, cacheControl: null },
    };
    const dry = await dryRunWith({ inventory, sourceObjects });
    expect(dry.result.status).toBe('ok');
    expect(dry.result.digest).toMatch(/^[0-9a-f]{64}$/);
    const expectedDigest = media.computeMediaInventoryDigest(
      mediaEntriesFor(sourceObjects, inventory.keys)
    );
    expect(dry.result.digest).toBe(expectedDigest);
    expect(dry.result.counts).toEqual({
      referenced: 2,
      identical: 0,
      missing: 0,
      missingDestination: 2,
      conflicting: 0,
      copied: 0,
      verified: 0,
    });
    expectRedacted(dry.result);

    const identical = await dryRunWith({
      inventory,
      sourceObjects,
      destinationObjects: {
        [GALLERY_KEY]: sourceObjects[GALLERY_KEY],
        [LOGO_KEY]: {
          bytes: 'logo-bytes',
          contentType: 'image/jpeg',
          cacheControl: IMMUTABLE_CACHE_CONTROL,
        },
      },
    });
    expect(identical.result.status).toBe('ok');
    expect(identical.result.counts).toEqual({
      referenced: 2,
      identical: 2,
      missing: 0,
      missingDestination: 0,
      conflicting: 0,
      copied: 0,
      verified: 2,
    });
    expect(identical.result.digest).toBe(expectedDigest);
  });

  it('rejects bytes, size, header, and key drift across separate dry-run and apply invocations', async () => {
    const inventory = inventoryFor([GALLERY_KEY]);
    const baselineObject = {
      bytes: 'source-v1',
      contentType: 'image/webp',
      cacheControl: 'public, max-age=600, immutable',
    };
    const baseline = { [GALLERY_KEY]: baselineObject };
    const dryRun = await dryRunWith({ inventory, sourceObjects: baseline });
    expect(dryRun.result.status).toBe('ok');
    const approvedDigest = dryRun.result.digest;
    expect(approvedDigest).toMatch(/^[0-9a-f]{64}$/);
    const approvedGate = gateRecord(inventory, baseline, {
      inventoryDigest: approvedDigest,
    });

    const unchanged = await applyWith({
      inventory,
      sourceObjects: baseline,
      gateRecord: approvedGate,
    });
    expect(unchanged.result.status).toBe('ok');
    expect(unchanged.result.counts.copied).toBe(1);
    expect(unchanged.result.digest).toBe(approvedDigest);

    const drifts: Array<{
      name: string;
      sourceObjects: Record<string, SeedObject>;
      inventory?: { keys: string[]; counts: { total: number } };
    }> = [
      {
        name: 'same-size bytes drift',
        sourceObjects: { [GALLERY_KEY]: { ...baselineObject, bytes: 'source-v2' } },
      },
      {
        name: 'size drift',
        sourceObjects: { [GALLERY_KEY]: { ...baselineObject, bytes: 'source-v1-longer' } },
      },
      {
        name: 'content-type drift',
        sourceObjects: { [GALLERY_KEY]: { ...baselineObject, contentType: 'image/jpeg' } },
      },
      {
        name: 'cache-control drift',
        sourceObjects: {
          [GALLERY_KEY]: { ...baselineObject, cacheControl: 'public, max-age=60' },
        },
      },
      {
        name: 'identity drift',
        sourceObjects: {
          [LOGO_KEY]: { ...baselineObject },
        },
        inventory: inventoryFor([LOGO_KEY]),
      },
    ];
    for (const drift of drifts) {
      const drifted = await applyWith({
        inventory: drift.inventory ?? inventory,
        sourceObjects: drift.sourceObjects,
        gateRecord: approvedGate,
      });
      expect(drifted.result.status, drift.name).toBe('blocked');
      expect(codes(drifted.result), drift.name).toContain('gate_inventory_mismatch');
      expect(drifted.stores.destination.requests, drift.name).toHaveLength(0);
      expect(drifted.stores.destination.putRequests, drift.name).toHaveLength(0);
    }
  });

  it('rejects an old key-only approval digest before any destination access', async () => {
    const inventory = inventoryFor([GALLERY_KEY]);
    const sourceObjects = { [GALLERY_KEY]: { bytes: 'source-v1' } };
    const dryRun = await dryRunWith({ inventory, sourceObjects });
    const oldKeyOnlyDigest = createHash('sha256')
      .update(JSON.stringify([GALLERY_KEY]))
      .digest('hex');
    expect(dryRun.result.digest).toBeDefined();
    expect(dryRun.result.digest).not.toBe(oldKeyOnlyDigest);
    const oldGate = gateRecord(inventory, sourceObjects, {
      inventoryDigest: oldKeyOnlyDigest,
    });
    const applied = await applyWith({
      inventory,
      sourceObjects,
      gateRecord: oldGate,
    });
    expect(applied.result.status).toBe('blocked');
    expect(codes(applied.result)).toContain('gate_inventory_mismatch');
    expect(applied.stores.destination.requests).toHaveLength(0);
    expect(applied.stores.destination.putRequests).toHaveLength(0);
  });
});

describe('explicit CLI, no .env fallback, and Development database exclusion', () => {
  it('requires exactly one target and one mode', async () => {
    const fail = throwing('cli');
    const cases = [
      [],
      ['--target', 'development'],
      ['--target', 'development', '--dry-run', '--apply'],
      ['--target', 'v1', '--dry-run'],
      ['--target', 'production', '--dry-run'],
      ['--target', 'development', '--target', 'v1-staging', '--dry-run'],
      ['--target', 'development', '--dry-run', '--schema'],
      ['--target', 'development', '--upgrade-target'],
    ];
    for (const argv of cases) {
      const { exitCode, result } = await media.runCli(argv, {
        env: {},
        readRows: fail,
        createStores: fail,
      });
      expect(exitCode).toBe(1);
      expect(result.errorCode).toBe('usage_error');
    }
    expect(media.parseArguments(['--target', 'development', '--dry-run'])).toEqual({
      target: 'development',
      mode: 'dry-run',
    });
    expect(media.parseArguments(['--target', 'v1-staging', '--apply'])).toEqual({
      target: 'v1-staging',
      mode: 'apply',
    });
  });

  it('never reads a .env fallback or prints secret values', () => {
    const temp = mkdtempSync(join(tmpdir(), 'nonprod-media-env-'));
    const scriptPath = resolve(
      fileURLToPath(new URL('../scripts/non-production-media.mjs', import.meta.url))
    );
    const fakeSecret = 'fake-secret-token-should-not-appear';
    try {
      writeFileSync(
        join(temp, '.env'),
        [
          `NON_PROD_SOURCE_DATABASE_URL=${validEnv('development').NON_PROD_SOURCE_DATABASE_URL}`,
          'NON_PROD_SOURCE_DATABASE_CA_FILE=/tmp/opencode/fake-ca.pem',
          `NON_PROD_SOURCE_PROJECT_REF=${SOURCE_REF}`,
          `NON_PROD_SOURCE_MEDIA_ACCOUNT_ID=${SOURCE_ACCOUNT}`,
          `NON_PROD_SOURCE_MEDIA_BUCKET=${SOURCE_BUCKET}`,
          `NON_PROD_DESTINATION_MEDIA_ACCOUNT_ID=${DEST_ACCOUNT}`,
          `NON_PROD_DESTINATION_MEDIA_BUCKET=${DEST_BUCKET}`,
          `NON_PROD_SOURCE_MEDIA_ENDPOINT_URL=${SOURCE_ENDPOINT}`,
          `NON_PROD_DESTINATION_MEDIA_ENDPOINT_URL=${DEST_ENDPOINT}`,
          `NON_PROD_SOURCE_R2_ACCESS_KEY_ID=${fakeSecret}`,
          `NON_PROD_SOURCE_R2_SECRET_ACCESS_KEY=${fakeSecret}`,
          `NON_PROD_DESTINATION_R2_ACCESS_KEY_ID=${fakeSecret}`,
          `NON_PROD_DESTINATION_R2_SECRET_ACCESS_KEY=${fakeSecret}`,
          'NON_PROD_GATE_FILE=/tmp/opencode/fake-gate.json',
        ].join('\n')
      );
      const run = spawnSync(
        process.execPath,
        [scriptPath, '--target', 'development', '--dry-run'],
        {
          cwd: temp,
          env: { PATH: process.env.PATH ?? '' },
          encoding: 'utf8',
        }
      );
      expect(run.status).toBe(1);
      const parsed = JSON.parse(run.stdout) as MediaResult;
      expect(parsed.status).toBe('error');
      expect(parsed.errorCode).toBe('configuration_error');
      expect(run.stdout).not.toContain(fakeSecret);
      expect(run.stdout).not.toContain(SOURCE_ENDPOINT);
      expect(run.stdout).not.toContain(SOURCE_BUCKET);
      expect(run.stdout).not.toContain(SOURCE_ACCOUNT);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it('loads explicit environment inputs and requires NON_PROD_GATE_FILE only for apply', () => {
    const dryConfig = media.loadConfig(
      ['--target', 'development', '--dry-run'],
      validEnv('development')
    );
    expect(dryConfig.environment).toBe('development');
    expect((dryConfig.direction as Record<string, unknown>).destinationProjectRef).toBe(SOURCE_REF);
    expect(dryConfig.inventoryIdentity).toEqual(inventoryIdentityFor('development'));
    expect(dryConfig.gateFile).toBeNull();
    expect(dryConfig.destinationDb).toBeUndefined();

    const applyConfig = media.loadConfig(
      ['--target', 'v1-staging', '--apply'],
      validEnv('v1-staging')
    );
    expect(applyConfig.environment).toBe('v1-staging');
    expect(applyConfig.inventoryIdentity).toEqual(inventoryIdentityFor('v1-staging'));
    expect(applyConfig.gateFile).toBe('/tmp/opencode/nonprod-gate.json');

    const envWithoutGate = validEnv('development');
    delete envWithoutGate.NON_PROD_GATE_FILE;
    envWithoutGate.V1_DB_GATE_B_RECORD_FILE = '/tmp/opencode/old-gate-b.json';
    expect(() => media.loadConfig(['--target', 'development', '--apply'], envWithoutGate)).toThrow(
      /NON_PROD_GATE_FILE/
    );

    let mismatchedSource: unknown = null;
    try {
      media.loadConfig(
        ['--target', 'development', '--dry-run'],
        validEnv('development', {
          NON_PROD_SOURCE_DATABASE_URL:
            'postgresql://postgres.otherproject00000001:fake-password@aws-0-test.pooler.supabase.com:5432/postgres',
        })
      );
    } catch (error) {
      mismatchedSource = error;
    }
    expect((mismatchedSource as { safeCode?: string }).safeCode).toBe(
      'database_source_pin_mismatch'
    );
  });

  it('requires a valid independently pinned inventory file before any DB, storage, or gate IO', async () => {
    const temp = mkdtempSync(join(tmpdir(), 'nonprod-media-inventory-errors-'));
    try {
      const invalidJsonFile = join(temp, 'invalid.json');
      writeFileSync(invalidJsonFile, '{not-json', 'utf8');
      const wrongBucketFile = join(temp, 'wrong-bucket.json');
      writeFileSync(
        wrongBucketFile,
        JSON.stringify({ ...releaseInventory('development'), bucket: STAGING_BUCKET }),
        'utf8'
      );

      const runZero = async (
        target: 'development' | 'v1-staging',
        env: Record<string, string | undefined>
      ) => {
        const sourceStores = storesFor({}, {});
        let readRowsCalls = 0;
        let createStoresCalls = 0;
        let gateReads = 0;
        const { exitCode, result } = await media.runCli(['--target', target, '--apply'], {
          env,
          now: () => NOW,
          readRows: async () => {
            readRowsCalls += 1;
            return singleKeyRows();
          },
          createStores: () => {
            createStoresCalls += 1;
            return {
              source: sourceStores.sourceStore,
              destination: sourceStores.destinationStore,
            };
          },
          readGateFile: () => {
            gateReads += 1;
            return gateRecord(inventoryFor([GALLERY_KEY]), {});
          },
        });
        return { exitCode, result, readRowsCalls, createStoresCalls, gateReads };
      };

      const missingEnv = validEnv('development');
      delete missingEnv.NON_PROD_INVENTORY_FILE;
      const missing = await runZero('development', missingEnv);
      expect(missing.exitCode).toBe(1);
      expect(missing.result.status).toBe('error');
      expect(missing.result.errorCode).toBe('configuration_error');
      expect(missing.result.detail).toContain('NON_PROD_INVENTORY_FILE');
      expect(missing.readRowsCalls).toBe(0);
      expect(missing.createStoresCalls).toBe(0);
      expect(missing.gateReads).toBe(0);

      const unreadable = await runZero(
        'development',
        validEnv('development', { NON_PROD_INVENTORY_FILE: join(temp, 'missing.json') })
      );
      expect(unreadable.exitCode).toBe(1);
      expect(unreadable.result.errorCode).toBe('configuration_error');
      expect(unreadable.readRowsCalls).toBe(0);
      expect(unreadable.createStoresCalls).toBe(0);
      expect(unreadable.gateReads).toBe(0);

      const invalidJson = await runZero(
        'development',
        validEnv('development', { NON_PROD_INVENTORY_FILE: invalidJsonFile })
      );
      expect(invalidJson.exitCode).toBe(1);
      expect(invalidJson.result.errorCode).toBe('configuration_error');
      expect(invalidJson.result.detail).toContain('NON_PROD_INVENTORY_FILE');
      expect(invalidJson.readRowsCalls).toBe(0);
      expect(invalidJson.createStoresCalls).toBe(0);
      expect(invalidJson.gateReads).toBe(0);

      const wrongEnvironment = await runZero(
        'development',
        validEnv('development', {
          NON_PROD_INVENTORY_FILE: inventoryFiles['v1-staging'],
        })
      );
      expect(wrongEnvironment.exitCode).toBe(1);
      expect(wrongEnvironment.result.errorCode).toBe('inventory_validation_failed');
      expect(wrongEnvironment.readRowsCalls).toBe(0);
      expect(wrongEnvironment.createStoresCalls).toBe(0);
      expect(wrongEnvironment.gateReads).toBe(0);

      const wrongBucket = await runZero(
        'development',
        validEnv('development', { NON_PROD_INVENTORY_FILE: wrongBucketFile })
      );
      expect(wrongBucket.exitCode).toBe(1);
      expect(wrongBucket.result.errorCode).toBe('inventory_validation_failed');
      expect(wrongBucket.readRowsCalls).toBe(0);
      expect(wrongBucket.createStoresCalls).toBe(0);
      expect(wrongBucket.gateReads).toBe(0);
      expect(JSON.stringify(missing.result)).not.toContain(temp);
      expect(JSON.stringify(wrongBucket.result)).not.toContain(wrongBucketFile);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it('rejects destination account, bucket, and project drift from the pinned inventory before IO', async () => {
    const temp = mkdtempSync(join(tmpdir(), 'nonprod-media-inventory-drift-'));
    try {
      const driftProjectFile = join(temp, 'dev-project-drift.json');
      writeFileSync(
        driftProjectFile,
        JSON.stringify({
          ...releaseInventory('development'),
          projectRef: STAGING_REF,
        }),
        'utf8'
      );
      const wrongStagingDirection = {
        ...stagingDirection(),
        destinationMedia: { accountId: DEST_ACCOUNT, bucket: DEST_BUCKET },
      };
      const wrongStagingGate = gateRecord(
        inventoryFor([GALLERY_KEY]),
        { [GALLERY_KEY]: { bytes: 'source-bytes' } },
        {
          environment: 'v1-staging',
          direction: wrongStagingDirection,
        }
      );

      const runZero = async (
        target: 'development' | 'v1-staging',
        env: Record<string, string | undefined>,
        gate: unknown = wrongStagingGate
      ) => {
        const baseStores = storesFor({}, {});
        let readRowsCalls = 0;
        let createStoresCalls = 0;
        let gateReads = 0;
        const { exitCode, result } = await media.runCli(['--target', target, '--apply'], {
          env,
          now: () => NOW,
          readRows: async () => {
            readRowsCalls += 1;
            return singleKeyRows();
          },
          createStores: () => {
            createStoresCalls += 1;
            return {
              source: baseStores.sourceStore,
              destination: baseStores.destinationStore,
            };
          },
          readGateFile: () => {
            gateReads += 1;
            return gate;
          },
        });
        expect(baseStores.source.requests).toHaveLength(0);
        expect(baseStores.destination.requests).toHaveLength(0);
        expect(baseStores.destination.putRequests).toHaveLength(0);
        return { exitCode, result, readRowsCalls, createStoresCalls, gateReads };
      };

      const accountDrift = await runZero(
        'development',
        validEnv('development', {
          NON_PROD_DESTINATION_MEDIA_ACCOUNT_ID: 'cccccccccccccccccccccccccccccccc',
        })
      );
      expect(accountDrift.exitCode).toBe(1);
      expect(accountDrift.result.status).toBe('blocked');
      expect(codes(accountDrift.result)).toContain('inventory_destination_account_mismatch');
      expect(accountDrift.readRowsCalls).toBe(0);
      expect(accountDrift.createStoresCalls).toBe(0);
      expect(accountDrift.gateReads).toBe(0);

      const projectFileDrift = await runZero(
        'development',
        validEnv('development', { NON_PROD_INVENTORY_FILE: driftProjectFile })
      );
      expect(projectFileDrift.exitCode).toBe(1);
      expect(projectFileDrift.result.status).toBe('blocked');
      expect(codes(projectFileDrift.result)).toContain('inventory_destination_project_mismatch');
      expect(projectFileDrift.readRowsCalls).toBe(0);
      expect(projectFileDrift.createStoresCalls).toBe(0);
      expect(projectFileDrift.gateReads).toBe(0);

      const stagingBucketDrift = await runZero(
        'v1-staging',
        validEnv('v1-staging', {
          NON_PROD_DESTINATION_MEDIA_BUCKET: DEST_BUCKET,
          NON_PROD_DESTINATION_MEDIA_ENDPOINT_URL: DEST_ENDPOINT,
        })
      );
      expect(stagingBucketDrift.exitCode).toBe(1);
      expect(stagingBucketDrift.result.status).toBe('blocked');
      expect(codes(stagingBucketDrift.result)).toEqual(
        expect.arrayContaining([
          'destination_bucket_not_allowed',
          'inventory_destination_bucket_mismatch',
        ])
      );
      expect(stagingBucketDrift.readRowsCalls).toBe(0);
      expect(stagingBucketDrift.createStoresCalls).toBe(0);
      expect(stagingBucketDrift.gateReads).toBe(0);

      const stagingProjectDrift = await runZero(
        'v1-staging',
        validEnv('v1-staging', {
          NON_PROD_DESTINATION_PROJECT_REF: 'thirdprojectref00001',
        })
      );
      expect(stagingProjectDrift.exitCode).toBe(1);
      expect(stagingProjectDrift.result.status).toBe('blocked');
      expect(codes(stagingProjectDrift.result)).toContain('inventory_destination_project_mismatch');
      expect(stagingProjectDrift.readRowsCalls).toBe(0);
      expect(stagingProjectDrift.createStoresCalls).toBe(0);
      expect(stagingProjectDrift.gateReads).toBe(0);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it('rejects any Development database destination or schema/DB apply request', async () => {
    for (const value of [
      {
        NON_PROD_DESTINATION_DATABASE_URL: `postgresql://postgres.${STAGING_REF}:fake@db.test:5432/postgres`,
      },
      { NON_PROD_DESTINATION_DATABASE_CA_FILE: '/tmp/opencode/dest-ca.pem' },
      { NON_PROD_DESTINATION_PROJECT_REF: STAGING_REF },
    ]) {
      let caught: unknown = null;
      try {
        media.loadConfig(['--target', 'development', '--dry-run'], validEnv('development', value));
      } catch (error) {
        caught = error;
      }
      expect(caught).not.toBeNull();
      expect((caught as { safeCode?: string }).safeCode).toBe(
        'development_database_destination_rejected'
      );
    }

    const fail = throwing('database');
    for (const action of ['db-carry', 'db-apply', 'schema-upgrade']) {
      const { exitCode, result } = await media.runCli(['--target', 'development', '--apply'], {
        env: validEnv('development'),
        now: () => NOW,
        readRows: fail,
        createStores: fail,
        readGateFile: () =>
          gateRecord(
            inventoryFor([GALLERY_KEY]),
            {},
            {
              action,
            }
          ),
      });
      expect(exitCode).toBe(1);
      expect(result.status).toBe('blocked');
      expect(codes(result)).toContain('development_database_action_rejected');
      expect(result.counts).toEqual({
        referenced: 0,
        identical: 0,
        missing: 0,
        missingDestination: 0,
        conflicting: 0,
        copied: 0,
        verified: 0,
      });
    }
  });

  it('fails closed when a Development source DB username is not a pinned project pooler user', async () => {
    const stores = storesFor({ [GALLERY_KEY]: { bytes: 'source-bytes' } }, {});
    let readRowsCalls = 0;
    const { exitCode, result } = await media.runCli(['--target', 'development', '--dry-run'], {
      env: validEnv('development', {
        NON_PROD_SOURCE_DATABASE_URL: `postgresql://postgres:fake-password@db.${SOURCE_REF}.supabase.co:5432/postgres`,
      }),
      now: () => NOW,
      readRows: async () => {
        readRowsCalls += 1;
        return singleKeyRows();
      },
      createStores: () => ({
        source: stores.sourceStore,
        destination: stores.destinationStore,
      }),
    });
    expect(exitCode).toBe(1);
    expect(result.status).toBe('blocked');
    expect(codes(result)).toContain('database_pooler_username_invalid');
    expect(readRowsCalls).toBe(0);
    expect(stores.source.requests).toHaveLength(0);
    expect(stores.destination.requests).toHaveLength(0);
    expectRedacted(result, ['fake-password', `db.${SOURCE_REF}.supabase.co`]);
  });

  it('binds a loopback fixture source DB username to the single pinned Development project', async () => {
    const loopbackEnv = validEnv('development', {
      NON_PROD_SOURCE_DATABASE_URL:
        'postgresql://postgres:fake-password@127.0.0.1:5432/sevendays_test',
    });
    const config = media.loadConfig(['--target', 'development', '--dry-run'], loopbackEnv);
    expect(
      (
        config.observedDatabase as {
          source: { poolerUsername: string; providerProjectRef: string };
        }
      ).source
    ).toEqual({
      poolerUsername: `postgres.${SOURCE_REF}`,
      providerProjectRef: SOURCE_REF,
    });
    const stores = storesFor({ [GALLERY_KEY]: { bytes: 'source-bytes' } }, {});
    let readRowsCalls = 0;
    const { exitCode, result } = await media.runCli(['--target', 'development', '--dry-run'], {
      env: loopbackEnv,
      now: () => NOW,
      readRows: async () => {
        readRowsCalls += 1;
        return singleKeyRows();
      },
      createStores: () => ({
        source: stores.sourceStore,
        destination: stores.destinationStore,
      }),
    });
    expect(exitCode).toBe(0);
    expect(result.status).toBe('ok');
    expect(readRowsCalls).toBe(1);
  });

  it('rejects same-project Staging identities before any database read', async () => {
    const fail = throwing('database');
    const { exitCode, result } = await media.runCli(['--target', 'v1-staging', '--dry-run'], {
      env: validEnv('v1-staging', {
        NON_PROD_DESTINATION_PROJECT_REF: SOURCE_REF,
      }),
      readRows: fail,
      createStores: fail,
    });
    expect(exitCode).toBe(1);
    expect(result.status).toBe('blocked');
    expect(codes(result)).toContain('database_same_project');
  });

  it('returns nonzero on unresolved differences through the CLI', async () => {
    const stores = storesFor({}, {});
    const { exitCode, result } = await media.runCli(['--target', 'development', '--dry-run'], {
      env: validEnv('development'),
      now: () => NOW,
      readRows: async () => singleKeyRows(),
      createStores: () => ({
        source: stores.sourceStore,
        destination: stores.destinationStore,
      }),
    });
    expect(exitCode).toBe(1);
    expect(result.status).toBe('blocked');
    expect(codes(result)).toContain('missing_source');
    expect(result.counts.missing).toBe(1);
    expect(stores.destination.putRequests).toHaveLength(0);
  });

  it('enumerates only referenced approved keys and emits redacted counts through the CLI', async () => {
    const rows = {
      ...singleKeyRows(),
      galleryPhotos: [
        { id: 'photo-1', r2Key: GALLERY_KEY },
        { id: 'photo-2', r2Key: TMP_KEY },
      ],
    };
    const stores = storesFor(
      {
        [GALLERY_KEY]: { bytes: 'gallery-bytes' },
        [TMP_KEY]: { bytes: 'tmp-bytes' },
        [UNREFERENCED_KEY]: { bytes: 'orphan-bytes' },
      },
      { [UNREFERENCED_KEY]: { bytes: 'dest-orphan' } }
    );
    const inventory = inventoryFor([GALLERY_KEY]);
    const readRowsCalls: unknown[] = [];
    const outputs: string[] = [];
    const code = await media.main(['--target', 'development', '--apply'], {
      env: validEnv('development'),
      now: () => NOW,
      readRows: async (sourceDb: unknown) => {
        readRowsCalls.push(sourceDb);
        return rows;
      },
      createStores: () => ({
        source: stores.sourceStore,
        destination: stores.destinationStore,
      }),
      readGateFile: () => gateRecord(inventory, { [GALLERY_KEY]: { bytes: 'gallery-bytes' } }),
      write: (line: string) => outputs.push(line),
    });
    expect(code).toBe(0);
    expect(readRowsCalls).toHaveLength(1);
    expect(outputs).toHaveLength(1);
    const result = JSON.parse(outputs[0] ?? '') as MediaResult;
    expect(result.status).toBe('ok');
    expect(result.counts).toEqual({
      referenced: 1,
      identical: 0,
      missing: 0,
      missingDestination: 1,
      conflicting: 0,
      copied: 1,
      verified: 1,
    });
    expect(new Set(stores.source.requests.map((request) => request.key))).toEqual(
      new Set([GALLERY_KEY])
    );
    expect(stores.destination.putRequests.map((request) => request.key)).toEqual([GALLERY_KEY]);
    expect(stores.source.requests.every((request) => request.method === 'GET')).toBe(true);
    expect(stores.destination.get(UNREFERENCED_KEY)?.bytes).toEqual(bytesOf('dest-orphan'));
    expectRedacted(result, [
      validEnv('development').NON_PROD_SOURCE_DATABASE_URL ?? '',
      'fake-source-access-key',
      'fake-source-secret-key',
      'fake-dest-access-key',
      'fake-dest-secret-key',
    ]);
    expect(JSON.parse(outputs[0] ?? '')).not.toHaveProperty('keys');
  });
});
