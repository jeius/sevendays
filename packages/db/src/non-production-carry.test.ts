import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { migrateDatabase } from './migrate.js';
import {
  computeMediaInventoryDigest,
  NON_PRODUCTION_DATABASE_CONTENT_ACTION,
  NON_PRODUCTION_DATABASE_SCHEMA_ACTION,
  NON_PRODUCTION_GATE_KIND,
  NON_PRODUCTION_MEDIA_ACTION,
} from './non-production-transfer.js';
import {
  type CatalogColumnRow,
  shapeCatalogSnapshot,
  V1_CATALOG_COLUMNS_SQL,
  V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0020,
  V1_DB_MIGRATION_JOURNAL,
  V1_DB_MIGRATION_TABLES,
} from './v1-db-migration-plan.js';

const SOURCE_BASE_URL = process.env.SOURCE_TEST_DATABASE_URL;
const TARGET_BASE_URL = process.env.TARGET_TEST_DATABASE_URL;
const SOURCE_CA_FILE = process.env.SOURCE_TEST_DATABASE_CA_FILE;
const TARGET_CA_FILE = process.env.TARGET_TEST_DATABASE_CA_FILE;
const HAS_FIXTURES = Boolean(
  SOURCE_BASE_URL && TARGET_BASE_URL && SOURCE_CA_FILE && TARGET_CA_FILE
);
const describeCarry = HAS_FIXTURES ? describe : describe.skip;

const TRANSFER_SCRIPT = fileURLToPath(
  new URL('../scripts/non-production-transfer.mjs', import.meta.url)
);
const TRANSFER_MODULE_URL = pathToFileURL(TRANSFER_SCRIPT).href;
const V1_CARRY_MODULE_URL = new URL('../scripts/v1-db-carry.mjs', import.meta.url).href;

const SOURCE_REF = 'teaserprojectref0001';
const DESTINATION_REF = 'stagingprojectref001';
const SOURCE_MEDIA = {
  accountId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  bucket: 'sevendays-media-teaser',
};
const DESTINATION_MEDIA = {
  accountId: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  bucket: 'sevendays-v1-staging-media',
};
const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const PRIVATE_TABLES = [
  'appointments',
  'appointment_addon_services',
  'testimonial_submissions',
  'user',
  'account',
  'session',
  'verification',
  'audit_log',
  'rate_limit',
] as const;
const BUSINESS_EXCLUDED_TABLES = [
  'appointments',
  'appointment_addon_services',
  'testimonial_submissions',
] as const;
const ALL_PUBLIC_TABLES = [...V1_DB_MIGRATION_TABLES, ...PRIVATE_TABLES].sort();

const IDS = {
  branchActive: '11111111-1111-4111-8111-111111111101',
  branchInactive: '11111111-1111-4111-8111-111111111102',
  printSizeActive: '22222222-2222-4222-8222-222222222201',
  printSizeInactive: '22222222-2222-4222-8222-222222222202',
  attireActive: '33333333-3333-4333-8333-333333333301',
  attireInactive: '33333333-3333-4333-8333-333333333302',
  addonActive: '44444444-4444-4444-8444-444444444401',
  addonInactive: '44444444-4444-4444-8444-444444444402',
  studioActive: '55555555-5555-4555-8555-555555555501',
  studioInactive: '55555555-5555-4555-8555-555555555502',
  packageLegacy: '66666666-6666-4666-8666-666666666601',
  packageDerivedOriginal: '66666666-6666-4666-8666-666666666602',
  packageDerivedPruned: '66666666-6666-4666-8666-666666666603',
  packageUnderivedHandle: '66666666-6666-4666-8666-666666666604',
  packageUnderivedOriginal: '66666666-6666-4666-8666-666666666605',
  branchStudioActive: '77777777-7777-4777-8777-777777777701',
  branchStudioInactive: '77777777-7777-4777-8777-777777777702',
  studioAddonActive: '88888888-8888-4888-8888-888888888801',
  frameA: '99999999-9999-4999-8999-999999999901',
  frameB: '99999999-9999-4999-8999-999999999902',
  inclusionA: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
  inclusionB: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02',
  inclusionC: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa03',
  inclusionAttireA: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01',
  inclusionAttireB: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02',
  categoryActive: 'cccccccc-cccc-4ccc-8ccc-cccccccccc01',
  categoryInactive: 'cccccccc-cccc-4ccc-8ccc-cccccccccc02',
  photoActive: 'dddddddd-dddd-4ddd-8ddd-dddddddddd01',
  photoInactive: 'dddddddd-dddd-4ddd-8ddd-dddddddddd02',
  photoDraft: 'dddddddd-dddd-4ddd-8ddd-dddddddddd03',
  testimonialActive: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01',
  testimonialInactive: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02',
  siteSettings: 'ffffffff-ffff-4fff-8fff-ffffffffff01',
  reelGallery: '12121212-1212-4121-8121-121212121201',
  reelOnly: '12121212-1212-4121-8121-121212121202',
  reelDraftLink: '12121212-1212-4121-8121-121212121203',
  sourceAppointment: '45454545-4545-4454-8545-454545454501',
  sourceAppointmentAddon: '56565656-5656-4565-8565-565656565601',
  sourceSubmissionPending: '34343434-3434-4343-8343-343434343401',
  sourceSubmissionRejected: '34343434-3434-4343-8343-343434343402',
  sourceVerification: '67676767-6767-4676-8676-676767676701',
  sourceAudit: '78787878-7878-4787-8787-787878787801',
  targetVerification: '67676767-6767-4676-8676-676767676702',
  targetAudit: '78787878-7878-4787-8787-787878787802',
} as const;

const KEYS = {
  galleryActive: 'gallery/synthetic-gallery-active.jpg',
  galleryInactive: 'gallery/synthetic-gallery-inactive.jpg',
  galleryDraft: 'gallery/synthetic-gallery-draft.jpg',
  logo: 'brand/synthetic-logo.png',
  reelOnly: 'home-reel/synthetic-reel-only.jpg',
  branchCover: 'covers/synthetic-branch-cover.jpg',
  studioCover: 'covers/synthetic-studio-cover.jpg',
  legacyCover: 'covers/synthetic-package-legacy.jpg',
  derivedOriginalHandle: 'covers/synthetic-pkg-derived-original-handle.jpg',
  derivedOriginal: 'covers/synthetic-pkg-derived-original.jpg',
  derivedOriginalRenditions: [
    'renditions/package-cover/synthetic-derived-800.webp',
    'renditions/package-cover/synthetic-derived-1600.webp',
    'renditions/package-cover/synthetic-derived-2400.webp',
  ],
  derivedPrunedHandle: 'covers/synthetic-pkg-derived-pruned-handle.jpg',
  derivedPrunedRenditions: [
    'renditions/package-cover/synthetic-pruned-800.webp',
    'renditions/package-cover/synthetic-pruned-1600.webp',
    'renditions/package-cover/synthetic-pruned-2400.webp',
  ],
  underivedHandle: 'covers/synthetic-pkg-underived-handle.jpg',
  underivedOriginalHandle: 'covers/synthetic-pkg-underived-original-handle.jpg',
  underivedOriginal: 'covers/synthetic-pkg-underived-original.jpg',
  extras: [
    'tmp/synthetic-staging-leftover.jpg',
    'orphan/synthetic-unreferenced.jpg',
    'thumbnails/synthetic-generated-thumb.webp',
    'gallery/synthetic-orphan-extra.jpg',
  ],
} as const;

const SOURCE_PRIVATE = {
  userId: 'source-private-staff-0001',
  email: 'source.private.staff@example.test',
  credentialId: 'source-private-cred-0001',
  providerAccountId: 'source-private-account-0001',
  passwordHash: '$argon2id$synthetic-source-private-password-hash-0001',
  sessionId: 'source-private-session-0001',
  sessionToken: 'source-private-synthetic-session-token-0001',
  verificationValue: 'source-private-synthetic-verification-value',
  rateLimitKey: 'source-private-synthetic-rate-key',
  appointmentName: 'Synthetic Private Source Customer',
  appointmentEmail: 'private.source.customer@example.test',
  submissionQuote: 'Synthetic pending private submission quote',
} as const;

const DESTINATION_LOCAL = {
  userId: 'destination-local-staff-0001',
  email: 'destination.local.staff@example.test',
  credentialId: 'destination-local-cred-0001',
  providerAccountId: 'destination-local-account-0001',
  passwordHash: '$argon2id$synthetic-destination-local-password-hash-0001',
  sessionId: 'destination-local-session-0001',
  sessionToken: 'destination-local-synthetic-session-token-0001',
  verificationValue: 'destination-local-synthetic-verification-value',
  rateLimitKey: 'destination-local-synthetic-rate-key',
} as const;

type PgClient = ReturnType<typeof postgres>;
type Blocker = { code: string; count?: number; table?: string };
type CarryResult = {
  mode?: string;
  environment?: string | null;
  status?: string;
  counts?: Record<string, unknown>;
  decisions?: Record<string, boolean>;
  blockers?: Blocker[];
  digest?: string;
  errorCode?: string;
  detail?: string;
  causeCode?: string;
  appliedMigrations?: number;
  appliedRows?: number;
  applied?: boolean;
  identical?: boolean;
  verified?: boolean;
  writes?: number;
  targetJournal?: {
    entries?: number;
    state?: string;
    pendingMigrations?: number;
    revision?: string | null;
  } | null;
};
type AuditRun = {
  code: number | null;
  stdout: string;
  stderr: string;
  result: CarryResult | null;
};
type FixtureDb = { name: string; url: string; baseUrl: string };
type TransferScriptModule = {
  parseArguments: (argv: string[]) => { mode: string };
  runCli: (
    argv: string[],
    options?: Record<string, unknown>
  ) => Promise<{ exitCode: number; result: CarryResult }>;
};

const openedDatabases: FixtureDb[] = [];
let gateDir = '';
let inventoryDir = '';
let stagingInventoryFile = '';

function stagingInventory() {
  return {
    id: 'synthetic-inventory-v1-staging-001',
    environment: 'v1-staging',
    accountId: DESTINATION_MEDIA.accountId,
    workers: {
      landing: 'sevendays-v1-staging-landing',
      admin: 'sevendays-v1-staging-admin',
      api: 'sevendays-v1-staging-api',
    },
    apiBinding: 'sevendays-v1-staging-api',
    bucket: DESTINATION_MEDIA.bucket,
    projectRef: DESTINATION_REF,
    origins: {
      landing: 'https://sevendays-v1-staging-landing.sevendays-nonprod.workers.dev',
      admin: 'https://sevendays-v1-staging-admin.sevendays-nonprod.workers.dev',
      api: 'https://sevendays-v1-staging-api.sevendays-nonprod.workers.dev',
    },
    sentryProject: 'sevendays-v1-staging',
    rateLimitNamespaces: { development: '2001', 'v1-staging': '2002' },
  };
}

function requireFixtures() {
  if (!SOURCE_BASE_URL || !TARGET_BASE_URL || !SOURCE_CA_FILE || !TARGET_CA_FILE) {
    throw new Error('fixture env missing');
  }
  return {
    sourceBaseUrl: SOURCE_BASE_URL,
    targetBaseUrl: TARGET_BASE_URL,
    sourceCaFile: SOURCE_CA_FILE,
    targetCaFile: TARGET_CA_FILE,
  };
}

function urlForDatabase(baseUrl: string, database: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

function urlWithUsername(url: string, username: string): string {
  const parsed = new URL(url);
  parsed.username = username;
  return parsed.toString();
}

async function openPlain(url: string): Promise<PgClient> {
  return postgres(url, { prepare: false, max: 1, onnotice: () => {} });
}

async function loadTransferModule(): Promise<TransferScriptModule> {
  return (await import(/* @vite-ignore */ TRANSFER_MODULE_URL)) as TransferScriptModule;
}

async function loadV1CarryHelpers(): Promise<{
  createReadOnlySourceClient: (input: { connectionString: string; ca: string }) => Promise<unknown>;
  SafeError: new (
    code: string,
    detail?: string
  ) => Error & { safeCode: string; safeDetail: string | null };
}> {
  return (await import(/* @vite-ignore */ V1_CARRY_MODULE_URL)) as {
    createReadOnlySourceClient: (input: {
      connectionString: string;
      ca: string;
    }) => Promise<unknown>;
    SafeError: new (
      code: string,
      detail?: string
    ) => Error & { safeCode: string; safeDetail: string | null };
  };
}

async function createPrefixFolder(count: number): Promise<{
  folder: string;
  cleanup: () => Promise<void>;
}> {
  const folder = await mkdtemp(path.join(tmpdir(), 'sevendays-np-carry-migrations-'));
  const metaDir = path.join(folder, 'meta');
  await mkdir(metaDir, { recursive: true });
  const journal = JSON.parse(
    await readFile(path.join(defaultMigrationsFolderForFixture(), 'meta', '_journal.json'), 'utf8')
  ) as { version: string; dialect: string; entries: { tag: string }[] };
  const entries = journal.entries.slice(0, count);
  for (const entry of entries) {
    await cp(
      path.join(defaultMigrationsFolderForFixture(), `${entry.tag}.sql`),
      path.join(folder, `${entry.tag}.sql`)
    );
  }
  await writeFile(
    path.join(metaDir, '_journal.json'),
    JSON.stringify({ ...journal, entries }),
    'utf8'
  );
  return { folder, cleanup: () => rm(folder, { recursive: true, force: true }) };
}

function defaultMigrationsFolderForFixture(): string {
  return fileURLToPath(new URL('../migrations', import.meta.url));
}

async function createFixtureDb(
  baseUrl: string,
  migrations: 'none' | 'current' | number
): Promise<FixtureDb> {
  const name = `np_carry_${randomBytes(8).toString('hex')}`;
  const admin = postgres(urlForDatabase(baseUrl, 'postgres'), {
    prepare: false,
    max: 1,
    onnotice: () => {},
  });
  try {
    await admin.unsafe(`create database "${name}"`);
  } finally {
    await admin.end({ timeout: 5 });
  }
  const db: FixtureDb = { name, url: urlForDatabase(baseUrl, name), baseUrl };
  openedDatabases.push(db);
  try {
    if (migrations === 'none') return db;
    if (migrations === 'current') {
      await migrateDatabase(db.url);
      return db;
    }
    const prefix = await createPrefixFolder(migrations);
    try {
      await migrateDatabase(db.url, { migrationsFolder: prefix.folder });
    } finally {
      await prefix.cleanup();
    }
    return db;
  } catch (error) {
    await dropFixtureDb(baseUrl, db);
    throw error;
  }
}

async function dropFixtureDb(baseUrl: string, db: FixtureDb): Promise<void> {
  const admin = postgres(urlForDatabase(baseUrl, 'postgres'), {
    prepare: false,
    max: 1,
    onnotice: () => {},
  });
  try {
    await admin.unsafe(`drop database if exists "${db.name}" with (force)`).catch(() => {});
  } finally {
    await admin.end({ timeout: 5 });
  }
}

async function createPair(
  targetMigrations: 'none' | 'current' | number = 'current'
): Promise<{ source: FixtureDb; target: FixtureDb }> {
  const fixtures = requireFixtures();
  const source = await createFixtureDb(fixtures.sourceBaseUrl, 'current');
  const target = await createFixtureDb(fixtures.targetBaseUrl, targetMigrations);
  return { source, target };
}

function directionBinding() {
  return {
    sourceProjectRef: SOURCE_REF,
    destinationProjectRef: DESTINATION_REF,
    sourceMedia: { ...SOURCE_MEDIA },
    destinationMedia: { ...DESTINATION_MEDIA },
  };
}

function baseDbEnv(
  sourceUrl: string,
  targetUrl: string,
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  const fixtures = requireFixtures();
  return {
    NON_PROD_SOURCE_DATABASE_URL: sourceUrl,
    NON_PROD_SOURCE_DATABASE_CA_FILE: fixtures.sourceCaFile,
    NON_PROD_SOURCE_PROJECT_REF: SOURCE_REF,
    NON_PROD_DESTINATION_DATABASE_URL: targetUrl,
    NON_PROD_DESTINATION_DATABASE_CA_FILE: fixtures.targetCaFile,
    NON_PROD_DESTINATION_PROJECT_REF: DESTINATION_REF,
    NON_PROD_SOURCE_MEDIA_ACCOUNT_ID: SOURCE_MEDIA.accountId,
    NON_PROD_SOURCE_MEDIA_BUCKET: SOURCE_MEDIA.bucket,
    NON_PROD_DESTINATION_MEDIA_ACCOUNT_ID: DESTINATION_MEDIA.accountId,
    NON_PROD_DESTINATION_MEDIA_BUCKET: DESTINATION_MEDIA.bucket,
    NON_PROD_INVENTORY_FILE: stagingInventoryFile,
    ...overrides,
  };
}

function mediaEnv(
  sourceUrl: string,
  gateFile?: string,
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  const fixtures = requireFixtures();
  return {
    NON_PROD_SOURCE_DATABASE_URL: sourceUrl,
    NON_PROD_SOURCE_DATABASE_CA_FILE: fixtures.sourceCaFile,
    NON_PROD_SOURCE_PROJECT_REF: SOURCE_REF,
    NON_PROD_DESTINATION_PROJECT_REF: DESTINATION_REF,
    NON_PROD_SOURCE_MEDIA_ACCOUNT_ID: SOURCE_MEDIA.accountId,
    NON_PROD_SOURCE_MEDIA_BUCKET: SOURCE_MEDIA.bucket,
    NON_PROD_DESTINATION_MEDIA_ACCOUNT_ID: DESTINATION_MEDIA.accountId,
    NON_PROD_DESTINATION_MEDIA_BUCKET: DESTINATION_MEDIA.bucket,
    NON_PROD_SOURCE_MEDIA_ENDPOINT_URL: `https://${SOURCE_MEDIA.accountId}.r2.cloudflarestorage.com/${SOURCE_MEDIA.bucket}`,
    NON_PROD_DESTINATION_MEDIA_ENDPOINT_URL: `https://${DESTINATION_MEDIA.accountId}.r2.cloudflarestorage.com/${DESTINATION_MEDIA.bucket}`,
    NON_PROD_SOURCE_R2_ACCESS_KEY_ID: 'synthetic-source-access-key-id',
    NON_PROD_SOURCE_R2_SECRET_ACCESS_KEY: 'synthetic-source-secret-access-key',
    NON_PROD_DESTINATION_R2_ACCESS_KEY_ID: 'synthetic-destination-access-key-id',
    NON_PROD_DESTINATION_R2_SECRET_ACCESS_KEY: 'synthetic-destination-secret-access-key',
    NON_PROD_INVENTORY_FILE: stagingInventoryFile,
    ...(gateFile ? { NON_PROD_GATE_FILE: gateFile } : {}),
    ...overrides,
  };
}

function futureIso(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

function databaseGateRecord(
  action: string,
  digest: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    gate: NON_PRODUCTION_GATE_KIND,
    action,
    environment: 'v1-staging',
    recordId: `nonprod-${action}-record-0001`,
    deadline: futureIso(2 * 60 * 60 * 1000),
    inventoryDigest: digest,
    direction: directionBinding(),
    approval: {
      status: 'approved',
      approver: 'jeius',
      approvedAt: futureIso(-60 * 1000),
      expiresAt: futureIso(60 * 60 * 1000),
    },
    backupEvidence: {
      source: ['evidence/source-backup-0001'],
      destination: ['evidence/destination-backup-0001'],
    },
    ...overrides,
  };
}

function contentGateRecord(digest: string, overrides: Record<string, unknown> = {}) {
  return databaseGateRecord(NON_PRODUCTION_DATABASE_CONTENT_ACTION, digest, overrides);
}

function schemaGateRecord(digest: string, overrides: Record<string, unknown> = {}) {
  return databaseGateRecord(NON_PRODUCTION_DATABASE_SCHEMA_ACTION, digest, overrides);
}

async function writeGateRecord(name: string, record: Record<string, unknown>): Promise<string> {
  const file = path.join(gateDir, `${name}-${randomBytes(4).toString('hex')}.json`);
  await writeFile(file, JSON.stringify(record), 'utf8');
  return file;
}

function runCarryArgs(
  args: string[],
  envOverrides: Record<string, string | undefined>,
  options: { cwd?: string } = {}
): Promise<AuditRun> {
  const env: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (
      key.startsWith('NON_PROD_') ||
      key.startsWith('V1_DB_') ||
      key === 'DATABASE_URL' ||
      key === 'DATABASE_MIGRATE_URL' ||
      key.startsWith('PG')
    ) {
      continue;
    }
    env[key] = value;
  }
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [TRANSFER_SCRIPT, ...args], {
      env,
      cwd: options.cwd ?? path.dirname(TRANSFER_SCRIPT),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', () => resolve({ code: null, stdout, stderr, result: null }));
    child.on('close', (code) => {
      let result: CarryResult | null = null;
      const trimmed = stdout.trim();
      if (trimmed.length > 0) {
        try {
          result = JSON.parse(trimmed) as CarryResult;
        } catch {
          result = null;
        }
      }
      resolve({ code, stdout, stderr, result });
    });
  });
}

function runCarry(
  mode: string,
  envOverrides: Record<string, string | undefined>
): Promise<AuditRun> {
  return runCarryArgs([`--${mode}`], envOverrides);
}

function blockerCodes(result: CarryResult | null): string[] {
  return (result?.blockers ?? []).map((blocker) => blocker.code);
}

function expectSanitized(run: AuditRun, forbidden: readonly string[] = []): void {
  const combined = `${run.stdout}\n${run.stderr}`;
  for (const value of forbidden) {
    if (!value) continue;
    expect(combined).not.toContain(value);
  }
  expect(combined).not.toContain('postgres://');
  expect(combined).not.toContain('postgresql://');
  expect(combined).not.toContain('BEGIN CERTIFICATE');
}

function forbiddenValues(): string[] {
  const fixtures = requireFixtures();
  return [
    fixtures.sourceCaFile,
    fixtures.targetCaFile,
    SOURCE_REF,
    DESTINATION_REF,
    SOURCE_MEDIA.accountId,
    SOURCE_MEDIA.bucket,
    DESTINATION_MEDIA.accountId,
    DESTINATION_MEDIA.bucket,
    gateDir,
    stagingInventoryFile,
    SOURCE_PRIVATE.email,
    SOURCE_PRIVATE.passwordHash,
    SOURCE_PRIVATE.sessionToken,
    SOURCE_PRIVATE.verificationValue,
    SOURCE_PRIVATE.rateLimitKey,
    SOURCE_PRIVATE.appointmentEmail,
    SOURCE_PRIVATE.submissionQuote,
    DESTINATION_LOCAL.email,
    DESTINATION_LOCAL.passwordHash,
    DESTINATION_LOCAL.sessionToken,
    KEYS.galleryActive,
    KEYS.logo,
    KEYS.derivedOriginal,
  ];
}

async function readMediaSourceRows(client: PgClient) {
  const galleryPhotoRows = await client.unsafe<Array<{ id: string; r2_key: string }>>(
    'select id::text as id, r2_key::text as r2_key from gallery_photos order by id'
  );
  const homeReelFrameRows = await client.unsafe<
    Array<{ gallery_photo_id: string | null; reel_photo_key: string | null }>
  >(
    'select gallery_photo_id::text as gallery_photo_id, reel_photo_key::text as reel_photo_key from home_reel_frames order by id'
  );
  const siteSettingsRows = await client.unsafe<Array<{ logo_image_key: string | null }>>(
    'select logo_image_key::text as logo_image_key from site_settings order by id'
  );
  const branchRows = await client.unsafe<Array<{ cover_image_key: string | null }>>(
    'select cover_image_key::text as cover_image_key from branches order by id'
  );
  const studioServiceRows = await client.unsafe<Array<{ cover_image_key: string | null }>>(
    'select cover_image_key::text as cover_image_key from studio_services order by id'
  );
  const servicePackageRows = await client.unsafe<Array<{ cover_image_key: string | null }>>(
    'select cover_image_key::text as cover_image_key from service_packages order by id'
  );
  const imageRows = await client.unsafe<
    Array<{
      image_key: string;
      purpose: string;
      status: string;
      original_key: string | null;
      renditions: unknown;
    }>
  >(
    'select image_key::text as image_key, purpose::text as purpose, status::text as status, original_key::text as original_key, renditions from images order by image_key'
  );
  return {
    galleryPhotos: galleryPhotoRows.map((row) => ({ id: row.id, r2Key: row.r2_key })),
    homeReelFrames: homeReelFrameRows.map((row) => ({
      galleryPhotoId: row.gallery_photo_id,
      reelPhotoKey: row.reel_photo_key,
    })),
    siteSettings: siteSettingsRows.map((row) => ({ logoImageKey: row.logo_image_key })),
    branches: branchRows.map((row) => ({ coverImageKey: row.cover_image_key })),
    studioServices: studioServiceRows.map((row) => ({ coverImageKey: row.cover_image_key })),
    servicePackages: servicePackageRows.map((row) => ({ coverImageKey: row.cover_image_key })),
    images: imageRows.map((row) => ({
      imageKey: row.image_key,
      purpose: row.purpose,
      status: row.status,
      originalKey: row.original_key,
      renditions: row.renditions,
    })),
  };
}

async function readSelectorEntities(client: PgClient) {
  const galleryPhotos = await client.unsafe<Array<{ id: string }>>(
    'select id::text as id from gallery_photos order by id'
  );
  const branches = await client.unsafe<Array<{ id: string }>>(
    'select id::text as id from branches order by id'
  );
  const studioServices = await client.unsafe<Array<{ id: string }>>(
    'select id::text as id from studio_services order by id'
  );
  const homeReelFrames = await client.unsafe<Array<{ id: string }>>(
    'select id::text as id from home_reel_frames order by id'
  );
  const servicePackages = await client.unsafe<Array<{ id: string }>>(
    'select id::text as id from service_packages order by id'
  );
  return {
    galleryPhotos: galleryPhotos.map((row) => row.id),
    branches: branches.map((row) => row.id),
    studioServices: studioServices.map((row) => row.id),
    homeReelFrames: homeReelFrames.map((row) => row.id),
    servicePackages: servicePackages.map((row) => row.id),
  };
}

async function insertApprovedContent(client: PgClient): Promise<void> {
  await client`
    insert into branches
      (id, name, address, phone, accepts_walk_ins, is_active, cover_image_key,
       latitude, longitude, google_maps_url, apple_maps_url, created_at, updated_at)
    values
      (${IDS.branchActive}, 'Synthetic Active Branch', '1 Synthetic Way', '555-0100',
       true, true, ${KEYS.branchCover}, 14.5995, 120.9842,
       'https://maps.example.test/branch-active', 'https://maps.example.test/apple-active',
       '2026-12-01 01:02:03.123456+00', '2026-12-02 04:05:06.654321+00'),
      (${IDS.branchInactive}, 'Synthetic Inactive Branch', '2 Inactive Way', '555-0101',
       false, false, null, null, null, null, null,
       '2026-12-03 01:02:03.000001+00', '2026-12-03 01:02:04.000002+00')
  `;
  await client`
    insert into print_sizes (id, code, description, is_active)
    values
      (${IDS.printSizeActive}, 'SYNTH-8R', 'Synthetic active print size', true),
      (${IDS.printSizeInactive}, 'SYNTH-8X10', 'Synthetic inactive print size', false)
  `;
  await client`
    insert into attires (id, name, is_active)
    values
      (${IDS.attireActive}, 'Synthetic Active Attire', true),
      (${IDS.attireInactive}, 'Synthetic Inactive Attire', false)
  `;
  await client`
    insert into addon_services (id, name, description, price_cents, is_active)
    values
      (${IDS.addonActive}, 'Synthetic Active Add-on', 'Synthetic active add-on', 4500, true),
      (${IDS.addonInactive}, 'Synthetic Inactive Add-on', 'Synthetic inactive add-on', null, false)
  `;
  await client`
    insert into studio_services
      (id, name, description, price_cents, is_active, cover_image_key)
    values
      (${IDS.studioActive}, 'Synthetic Active Studio Service', 'Synthetic studio service',
       2500, true, ${KEYS.studioCover}),
      (${IDS.studioInactive}, 'Synthetic Inactive Studio Service', 'Synthetic inactive service',
       null, false, null)
  `;
  await client`
    insert into service_packages
      (id, name, description, slug, is_featured, price_cents, duration_minutes,
       is_active, cover_image_key)
    values
      (${IDS.packageLegacy}, 'Synthetic Legacy Cover Package', 'Synthetic legacy cover package',
       'synthetic-legacy-cover-package', true, 99000, 60, true, ${KEYS.legacyCover}),
      (${IDS.packageDerivedOriginal}, 'Synthetic Derived Original Package',
       'Synthetic derived original package', 'synthetic-derived-original-package',
       false, null, null, true, ${KEYS.derivedOriginalHandle}),
      (${IDS.packageDerivedPruned}, 'Synthetic Derived Pruned Package',
       'Synthetic derived pruned package', 'synthetic-derived-pruned-package',
       false, 12000, 45, false, ${KEYS.derivedPrunedHandle}),
      (${IDS.packageUnderivedHandle}, 'Synthetic Underived Handle Package',
       'Synthetic underived handle package', 'synthetic-underived-handle-package',
       false, 5000, 30, true, ${KEYS.underivedHandle}),
      (${IDS.packageUnderivedOriginal}, 'Synthetic Underived Original Package',
       'Synthetic underived original package', 'synthetic-underived-original-package',
       false, null, 15, false, ${KEYS.underivedOriginalHandle})
  `;
  await client`
    insert into branch_studio_services (id, branch_id, studio_service_id)
    values
      (${IDS.branchStudioActive}, ${IDS.branchActive}, ${IDS.studioActive}),
      (${IDS.branchStudioInactive}, ${IDS.branchInactive}, ${IDS.studioInactive})
  `;
  await client`
    insert into studio_service_addon_services (id, studio_service_id, addon_service_id)
    values
      (${IDS.studioAddonActive}, ${IDS.studioActive}, ${IDS.addonActive})
  `;
  await client`
    insert into frames (id, service_package_id, frame_number)
    values
      (${IDS.frameA}, ${IDS.packageDerivedOriginal}, 2),
      (${IDS.frameB}, ${IDS.packageLegacy}, 1)
  `;
  await client`
    insert into package_inclusions
      (id, service_package_id, kind, quantity, print_size_id, frame_id, description, position)
    values
      (${IDS.inclusionA}, ${IDS.packageDerivedOriginal}, 'framed_picture', 1,
       ${IDS.printSizeActive}, ${IDS.frameA}, 'Synthetic framed inclusion', 2),
      (${IDS.inclusionB}, ${IDS.packageDerivedOriginal}, 'print', 8,
       ${IDS.printSizeInactive}, null, null, 1),
      (${IDS.inclusionC}, ${IDS.packageLegacy}, 'privilege', null,
       null, null, 'Synthetic privilege inclusion', 3)
  `;
  await client`
    insert into package_inclusion_attires (id, inclusion_id, attire_id, position)
    values
      (${IDS.inclusionAttireA}, ${IDS.inclusionA}, ${IDS.attireActive}, 2),
      (${IDS.inclusionAttireB}, ${IDS.inclusionA}, ${IDS.attireInactive}, 1)
  `;
  await client`
    insert into gallery_categories (id, name, position, is_active)
    values
      (${IDS.categoryActive}, 'Synthetic Active Category', 2, true),
      (${IDS.categoryInactive}, 'Synthetic Inactive Category', 1, false)
  `;
  await client`
    insert into gallery_photos
      (id, r2_key, title, caption, category_id, position, is_active)
    values
      (${IDS.photoActive}, ${KEYS.galleryActive}, 'Synthetic Gallery Photo',
       'Synthetic gallery caption', ${IDS.categoryActive}, 2, true),
      (${IDS.photoInactive}, ${KEYS.galleryInactive}, 'Synthetic Inactive Photo',
       'Synthetic inactive caption', ${IDS.categoryActive}, 1, false),
      (${IDS.photoDraft}, ${KEYS.galleryDraft}, 'Synthetic Draft Photo',
       'Synthetic draft caption', null, 3, true)
  `;
  await client`
    insert into testimonials (id, quote, person, position, is_active)
    values
      (${IDS.testimonialActive}, 'Synthetic accepted testimonial quote',
       'Synthetic Accepted Person', 2, true),
      (${IDS.testimonialInactive}, 'Synthetic inactive testimonial quote',
       'Synthetic Inactive Person', 1, false)
  `;
  await client`
    insert into site_settings
      (id, logo_image_key, brand_name, brand_tagline, home_title, home_description,
       packages_title, packages_description, branches_title, branches_description,
       services_title, services_description, about_title, about_description, about_story,
       kicker_gallery, kicker_packages, kicker_services, kicker_testimonials,
       social_instagram, social_facebook, social_tiktok, banner_title, banner_body,
       banner_is_active, contact_email, contact_phone, updated_at)
    values
      (${IDS.siteSettings}, ${KEYS.logo}, 'Synthetic Staging Brand', 'Synthetic staging tagline',
       'Synthetic home title', 'Synthetic home description', 'Synthetic packages title',
       'Synthetic packages description', 'Synthetic branches title',
       'Synthetic branches description', 'Synthetic services title',
       'Synthetic services description', 'Synthetic about title', 'Synthetic about description',
       'Synthetic about story', 'Synthetic gallery kicker', 'Synthetic packages kicker',
       'Synthetic services kicker', 'Synthetic testimonials kicker',
       'https://instagram.example.test/synthetic', 'https://facebook.example.test/synthetic',
       'https://tiktok.example.test/synthetic', 'Synthetic banner title',
       'Synthetic banner body', false, 'content@example.test', '555-0102',
       '2026-12-03 07:08:09.101112+00')
  `;
  await client`
    insert into home_reel_frames
      (id, position, gallery_photo_id, reel_photo_key, reel_photo_alt,
       focus_x, focus_y, zoom_ticks)
    values
      (${IDS.reelOnly}, 1, null, ${KEYS.reelOnly}, 'Synthetic reel only alt',
       null, null, null),
      (${IDS.reelGallery}, 2, ${IDS.photoActive}, null, null, 0.25, 0.75, 40),
      (${IDS.reelDraftLink}, 3, ${IDS.photoDraft}, null, null, 0, 1, 20)
  `;
  await client`
    insert into home_reel_settings (id, rotation_enabled) values (1, false)
  `;
  const derivedOriginalRenditions = JSON.stringify([
    { key: KEYS.derivedOriginalRenditions[0], format: 'webp', width: 800, height: 533 },
    { key: KEYS.derivedOriginalRenditions[1], format: 'webp', width: 1600, height: 1067 },
    { key: KEYS.derivedOriginalRenditions[2], format: 'webp', width: 2400, height: 1600 },
  ]);
  const derivedPrunedRenditions = JSON.stringify([
    { key: KEYS.derivedPrunedRenditions[0], format: 'webp', width: 800, height: 533 },
    { key: KEYS.derivedPrunedRenditions[1], format: 'webp', width: 1600, height: 1067 },
    { key: KEYS.derivedPrunedRenditions[2], format: 'webp', width: 2400, height: 1600 },
  ]);
  await client`
    insert into images (image_key, purpose, status, original_key, width, height, renditions)
    values
      (${KEYS.derivedOriginalHandle}, 'package-cover', 'derived', ${KEYS.derivedOriginal},
       2400, 1600, ${derivedOriginalRenditions}::text::jsonb),
      (${KEYS.derivedPrunedHandle}, 'package-cover', 'derived', null,
       2400, 1600, ${derivedPrunedRenditions}::text::jsonb),
      (${KEYS.underivedHandle}, 'package-cover', 'underived', null, null, null,
       '[]'::text::jsonb),
      (${KEYS.underivedOriginalHandle}, 'package-cover', 'underived',
       ${KEYS.underivedOriginal}, 1200, 800, '[]'::text::jsonb)
  `;
}

async function insertSourcePrivateData(client: PgClient): Promise<void> {
  await client`
    insert into "user" (id, name, email, email_verified, role, banned)
    values (${SOURCE_PRIVATE.userId}, 'Synthetic Source Private Staff',
      ${SOURCE_PRIVATE.email}, true, 'admin', false)
  `;
  await client`
    insert into account (id, account_id, provider_id, user_id, password, created_at, updated_at)
    values (${SOURCE_PRIVATE.credentialId}, ${SOURCE_PRIVATE.providerAccountId},
      'credential', ${SOURCE_PRIVATE.userId}, ${SOURCE_PRIVATE.passwordHash}, now(), now())
  `;
  await client`
    insert into session (id, expires_at, token, user_id, updated_at)
    values (${SOURCE_PRIVATE.sessionId}, now() + interval '1 day',
      ${SOURCE_PRIVATE.sessionToken}, ${SOURCE_PRIVATE.userId}, now())
  `;
  await client`
    insert into verification (id, identifier, value, expires_at)
    values (${IDS.sourceVerification}, 'source.private.verify@example.test',
      ${SOURCE_PRIVATE.verificationValue}, now() + interval '1 day')
  `;
  await client`
    insert into audit_log
      (id, actor_id, actor_email, entity, entity_id, action, summary, request_id)
    values (${IDS.sourceAudit}, ${SOURCE_PRIVATE.userId}, ${SOURCE_PRIVATE.email},
      'testimonial', 'synthetic-private-entity', 'source-private-action',
      'Synthetic private audit summary', 'req-source-private-0001')
  `;
  await client`
    insert into rate_limit (id, key, count, last_request)
    values ('source-private-rate-0001', ${SOURCE_PRIVATE.rateLimitKey}, 7, 123456789)
  `;
  await client`
    insert into appointments
      (id, branch_id, service_package_id, customer_name, customer_email, customer_phone,
       scheduled_at, status, kind, booked_price_cents, notes)
    values (${IDS.sourceAppointment}, ${IDS.branchActive}, ${IDS.packageLegacy},
      ${SOURCE_PRIVATE.appointmentName}, ${SOURCE_PRIVATE.appointmentEmail}, '555-0199',
      now() + interval '2 days', 'pending', 'scheduled', 99000, 'Synthetic private appointment')
  `;
  await client`
    insert into appointment_addon_services (id, appointment_id, addon_service_id, price_cents)
    values (${IDS.sourceAppointmentAddon}, ${IDS.sourceAppointment}, ${IDS.addonActive}, 4500)
  `;
  await client`
    insert into testimonial_submissions (id, quote, person, status)
    values
      (${IDS.sourceSubmissionPending}, ${SOURCE_PRIVATE.submissionQuote},
       'Synthetic Private Submitter', 'pending'),
      (${IDS.sourceSubmissionRejected}, 'Synthetic rejected private submission quote',
       'Synthetic Rejected Submitter', 'rejected')
  `;
}

async function insertDestinationLocalRows(client: PgClient): Promise<void> {
  await client`
    insert into "user" (id, name, email, email_verified, role, banned)
    values (${DESTINATION_LOCAL.userId}, 'Synthetic Destination Local Staff',
      ${DESTINATION_LOCAL.email}, true, 'admin', false)
  `;
  await client`
    insert into account (id, account_id, provider_id, user_id, password, created_at, updated_at)
    values (${DESTINATION_LOCAL.credentialId}, ${DESTINATION_LOCAL.providerAccountId},
      'credential', ${DESTINATION_LOCAL.userId}, ${DESTINATION_LOCAL.passwordHash}, now(), now())
  `;
  await client`
    insert into session (id, expires_at, token, user_id, updated_at)
    values (${DESTINATION_LOCAL.sessionId}, now() + interval '1 day',
      ${DESTINATION_LOCAL.sessionToken}, ${DESTINATION_LOCAL.userId}, now())
  `;
  await client`
    insert into verification (id, identifier, value, expires_at)
    values (${IDS.targetVerification}, 'destination.local.verify@example.test',
      ${DESTINATION_LOCAL.verificationValue}, now() + interval '1 day')
  `;
  await client`
    insert into audit_log
      (id, actor_id, actor_email, entity, entity_id, action, summary, request_id)
    values (${IDS.targetAudit}, ${DESTINATION_LOCAL.userId}, ${DESTINATION_LOCAL.email},
      'branch', ${IDS.branchActive}, 'destination-local-action',
      'Synthetic destination local audit', 'req-destination-local-0001')
  `;
  await client`
    insert into rate_limit (id, key, count, last_request)
    values ('destination-local-rate-0001', ${DESTINATION_LOCAL.rateLimitKey}, 2, 987654321)
  `;
}

async function snapshotTables(
  client: PgClient,
  tables: readonly string[]
): Promise<Record<string, string[]>> {
  const snapshot: Record<string, string[]> = {};
  for (const table of [...tables].sort()) {
    const presentRows = await client.unsafe<Array<{ present: boolean }>>(
      'select to_regclass($1) is not null as present',
      [`public."${table}"`]
    );
    if (presentRows[0]?.present !== true) {
      snapshot[table] = [];
      continue;
    }
    const rows = await client.unsafe<Array<{ row: string }>>(
      `select row_to_json(t)::text as row from "${table}" t`
    );
    snapshot[table] = rows.map((row) => row.row).sort();
  }
  return snapshot;
}

async function schemaObjectSignature(client: PgClient): Promise<string[]> {
  const rows = await client.unsafe<Array<{ signature: string }>>(`
    select 'relation:' || c.relname || ':' || c.relkind::text as signature
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
    union all
    select 'function:' || p.proname || ':' || pg_get_function_identity_arguments(p.oid)
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
    union all
    select 'type:' || t.typname || ':' || t.typtype::text
      from pg_type t
      join pg_namespace n on n.oid = t.typnamespace
     where n.nspname = 'public'
       and t.typtype in ('e', 'd', 'c', 'r', 'm')
    order by signature
  `);
  return rows.map((row) => row.signature);
}

async function readJournalRows(
  client: PgClient
): Promise<Array<{ id: number; hash: string; created_at: string }>> {
  const present = await client.unsafe<Array<{ present: boolean }>>(
    "select to_regclass('drizzle.__drizzle_migrations') is not null as present"
  );
  if (present[0]?.present !== true) return [];
  return client.unsafe<Array<{ id: number; hash: string; created_at: string }>>(
    'select id, hash, created_at::text as created_at from drizzle.__drizzle_migrations order by id'
  );
}

async function readInventoryForTest(client: unknown) {
  const typedClient = client as PgClient;
  const journal = await readJournalRows(typedClient);
  const signatures = await schemaObjectSignature(typedClient);
  return {
    journal,
    journalPresent: journal.length > 0,
    journalEntries: journal.length,
    objectCount: signatures.length,
    relationCount: signatures.filter((signature) => signature.startsWith('relation:')).length,
    functionCount: signatures.filter((signature) => signature.startsWith('function:')).length,
    typeCount: signatures.filter((signature) => signature.startsWith('type:')).length,
  };
}

function wrappedTargetWriter(targetClient: PgClient, onUnsafe?: (query: string) => void) {
  return {
    async begin(
      callback: (tx: { unsafe: (...args: unknown[]) => Promise<unknown> }) => Promise<unknown>
    ) {
      return targetClient.begin(async (tx) => {
        const wrapped = {
          unsafe: async (...args: unknown[]) => {
            const query = typeof args[0] === 'string' ? args[0] : '';
            onUnsafe?.(query);
            return (tx.unsafe as (...inner: unknown[]) => Promise<unknown>)(...args);
          },
        };
        return callback(wrapped);
      });
    },
    async end() {},
  };
}

function expectJournalPinned(
  rows: Array<{ id: number; hash: string; created_at: string }>,
  count: number
): void {
  expect(rows).toHaveLength(count);
  expect(rows.map((row) => row.id)).toEqual(
    Array.from({ length: count }, (_value, index) => index + 1)
  );
  expect(rows.map((row) => ({ hash: row.hash, when: Number(row.created_at) }))).toEqual(
    V1_DB_MIGRATION_JOURNAL.slice(0, count).map((entry) => ({
      hash: entry.hash,
      when: entry.when,
    }))
  );
}

async function expectCatalogMatchesCurrent(client: PgClient): Promise<void> {
  const rows = await client.unsafe<CatalogColumnRow[]>(V1_CATALOG_COLUMNS_SQL, [
    [...V1_DB_MIGRATION_TABLES],
  ]);
  const snapshot = shapeCatalogSnapshot(rows, [...V1_DB_MIGRATION_TABLES]);
  for (const table of V1_DB_MIGRATION_TABLES) {
    const expected = V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0020[table];
    const actual = snapshot.tables[table];
    expect(actual, table).not.toBeNull();
    const actualColumns = actual?.columns ?? [];
    expect(
      [...actualColumns].sort((a, b) => a.name.localeCompare(b.name)),
      table
    ).toEqual([...(expected ?? [])].sort((a, b) => a.name.localeCompare(b.name)));
  }
}

async function readTableCounts(
  client: PgClient,
  tables: readonly string[]
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of tables) {
    const rows = await client.unsafe<Array<{ n: number }>>(
      `select count(*)::int as n from "${table}"`
    );
    counts[table] = rows[0]?.n ?? 0;
  }
  return counts;
}

async function getDryRunDigest(sourceUrl: string, targetUrl: string) {
  const dry = await runCarry('dry-run', baseDbEnv(sourceUrl, targetUrl));
  if (!dry.result?.digest) {
    throw new Error(`dry-run did not produce a digest (exit ${dry.code}): ${dry.stdout}`);
  }
  return { dry, digest: dry.result.digest };
}

async function prepareApprovedImport() {
  const { source, target } = await createPair('current');
  const sourceClient = await openPlain(source.url);
  const targetClient = await openPlain(target.url);
  await insertApprovedContent(sourceClient);
  await insertSourcePrivateData(sourceClient);
  await insertDestinationLocalRows(targetClient);
  const { dry, digest } = await getDryRunDigest(source.url, target.url);
  expect(dry.code).toBe(0);
  expect(dry.result?.status).toBe('ok');
  const gateFile = await writeGateRecord('content-import', contentGateRecord(digest));
  const applyEnv = baseDbEnv(source.url, target.url, { NON_PROD_GATE_FILE: gateFile });
  return { source, target, sourceClient, targetClient, dry, digest, gateFile, applyEnv };
}

const MEDIA_SCRIPT_URL = new URL(
  '../../../apps/api/scripts/non-production-media.mjs',
  import.meta.url
).href;
const MEDIA_COPY_SCRIPT_URL = new URL(
  '../../../apps/api/scripts/v1-db-media-copy.mjs',
  import.meta.url
).href;

async function loadMediaModule(): Promise<Record<string, unknown>> {
  return (await import(/* @vite-ignore */ MEDIA_SCRIPT_URL)) as Record<string, unknown>;
}

async function loadMediaInventoryBuilder(): Promise<
  (rows: unknown) => {
    keys: string[];
    counts: Record<string, number>;
  }
> {
  const mod = (await import(/* @vite-ignore */ MEDIA_COPY_SCRIPT_URL)) as {
    buildMediaInventoryFromRows: (rows: unknown) => {
      keys: string[];
      counts: Record<string, number>;
    };
  };
  return mod.buildMediaInventoryFromRows;
}

function memoryMediaStore(
  seed: Map<string, { bytes: Uint8Array; contentType: string; cacheControl: string }>,
  writable: boolean
) {
  const objects = new Map(
    [...seed.entries()].map(([key, value]) => [
      key,
      {
        bytes: Uint8Array.from(value.bytes),
        contentType: value.contentType,
        cacheControl: value.cacheControl,
      },
    ])
  );
  const puts: string[] = [];
  const store = {
    async get(key: string) {
      const object = objects.get(key);
      if (!object) return null;
      return {
        bytes: Uint8Array.from(object.bytes),
        contentType: object.contentType,
        cacheControl: object.cacheControl,
      };
    },
    ...(writable
      ? {
          async putIfAbsent(
            key: string,
            bytes: Uint8Array,
            metadata?: { contentType?: string; cacheControl?: string }
          ) {
            if (objects.has(key)) return 'precondition_failed' as const;
            objects.set(key, {
              bytes: Uint8Array.from(bytes),
              contentType: metadata?.contentType ?? '',
              cacheControl: metadata?.cacheControl ?? '',
            });
            puts.push(key);
            return 'created' as const;
          },
        }
      : {}),
  };
  return { store, objects, puts };
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

beforeAll(async () => {
  gateDir = await mkdtemp(path.join(tmpdir(), 'sevendays-np-carry-gates-'));
  inventoryDir = await mkdtemp(path.join(tmpdir(), 'sevendays-np-carry-inventory-'));
  stagingInventoryFile = path.join(inventoryDir, 'staging-inventory.json');
  await writeFile(stagingInventoryFile, JSON.stringify(stagingInventory()), 'utf8');
});

afterAll(async () => {
  if (gateDir) await rm(gateDir, { recursive: true, force: true });
  if (inventoryDir) await rm(inventoryDir, { recursive: true, force: true });
});

afterEach(async () => {
  const pending = openedDatabases.splice(0);
  for (const db of pending) {
    await dropFixtureDb(db.baseUrl, db);
  }
});

describeCarry(
  'non-production Staging content transfer (disposable TLS PG17 fixtures)',
  { timeout: 120_000 },
  () => {
    it('imports the 18 approved CMS tables exactly, preserves inactive/draft records and destination-local staff, and excludes private records', async () => {
      const { sourceClient, targetClient, dry, digest, applyEnv } = await prepareApprovedImport();
      try {
        expect(dry.result?.counts?.scopeTableCount).toBe(18);
        expect(digest).toMatch(/^[0-9a-f]{64}$/);
        expect(dry.result?.decisions?.dryRunClear).toBe(true);
        expectSanitized(dry, forbiddenValues());

        const sourceContentBefore = await snapshotTables(sourceClient, V1_DB_MIGRATION_TABLES);
        const sourcePrivateBefore = await snapshotTables(sourceClient, PRIVATE_TABLES);
        const sourceAllBefore = await snapshotTables(sourceClient, ALL_PUBLIC_TABLES);
        const targetContentBefore = await snapshotTables(targetClient, V1_DB_MIGRATION_TABLES);
        const targetPrivateBefore = await snapshotTables(targetClient, PRIVATE_TABLES);
        const targetJournalBefore = await readJournalRows(targetClient);
        for (const counts of Object.values(targetContentBefore)) {
          expect(counts).toHaveLength(0);
        }

        const dryTargetAfter = await snapshotTables(targetClient, V1_DB_MIGRATION_TABLES);
        expect(dryTargetAfter).toEqual(targetContentBefore);

        const apply = await runCarry('apply', applyEnv);
        expect(apply.code).toBe(0);
        expect(apply.result?.status).toBe('ok');
        expect(apply.result?.verified).toBe(true);
        expect(apply.result?.applied).toBe(true);
        expect(apply.result?.identical).toBe(false);
        expect(apply.result?.appliedRows).toBeGreaterThan(0);
        expect(apply.result?.digest).toBe(digest);
        expectSanitized(apply, forbiddenValues());

        const targetContentAfter = await snapshotTables(targetClient, V1_DB_MIGRATION_TABLES);
        expect(targetContentAfter).toEqual(sourceContentBefore);
        expect(await snapshotTables(sourceClient, ALL_PUBLIC_TABLES)).toEqual(sourceAllBefore);
        expect(await snapshotTables(sourceClient, PRIVATE_TABLES)).toEqual(sourcePrivateBefore);
        expect(await snapshotTables(targetClient, PRIVATE_TABLES)).toEqual(targetPrivateBefore);
        expect(await readJournalRows(targetClient)).toEqual(targetJournalBefore);

        const targetUsers = await targetClient.unsafe<Array<{ id: string; email: string }>>(
          'select id, email from "user" order by id'
        );
        expect(targetUsers).toEqual([
          { id: DESTINATION_LOCAL.userId, email: DESTINATION_LOCAL.email },
        ]);
        const targetBusinessCounts = await readTableCounts(targetClient, BUSINESS_EXCLUDED_TABLES);
        expect(targetBusinessCounts).toEqual({
          appointments: 0,
          appointment_addon_services: 0,
          testimonial_submissions: 0,
        });

        const targetSnapshots = JSON.stringify(targetContentAfter);
        for (const privateValue of [
          SOURCE_PRIVATE.userId,
          SOURCE_PRIVATE.email,
          SOURCE_PRIVATE.credentialId,
          SOURCE_PRIVATE.providerAccountId,
          SOURCE_PRIVATE.passwordHash,
          SOURCE_PRIVATE.sessionId,
          SOURCE_PRIVATE.sessionToken,
          SOURCE_PRIVATE.verificationValue,
          SOURCE_PRIVATE.rateLimitKey,
          SOURCE_PRIVATE.appointmentName,
          SOURCE_PRIVATE.appointmentEmail,
          SOURCE_PRIVATE.submissionQuote,
        ]) {
          expect(targetSnapshots).not.toContain(privateValue);
        }

        const inactiveAndDraft = await targetClient.unsafe<
          Array<{
            branch_active: boolean;
            package_active: boolean;
            gallery_category_active: boolean;
            inactive_photo_active: boolean;
            draft_photo_category: string | null;
            draft_photo_active: boolean;
            testimonial_active: boolean;
            banner_active: boolean;
            reel_rotation: boolean;
          }>
        >(`
        select
          (select is_active from branches where id = '${IDS.branchInactive}') as branch_active,
          (select is_active from service_packages where id = '${IDS.packageDerivedPruned}') as package_active,
          (select is_active from gallery_categories where id = '${IDS.categoryInactive}') as gallery_category_active,
          (select is_active from gallery_photos where id = '${IDS.photoInactive}') as inactive_photo_active,
          (select category_id::text from gallery_photos where id = '${IDS.photoDraft}') as draft_photo_category,
          (select is_active from gallery_photos where id = '${IDS.photoDraft}') as draft_photo_active,
          (select is_active from testimonials where id = '${IDS.testimonialInactive}') as testimonial_active,
          (select banner_is_active from site_settings where id = '${IDS.siteSettings}') as banner_active,
          (select rotation_enabled from home_reel_settings where id = 1) as reel_rotation
      `);
        expect(inactiveAndDraft).toEqual([
          {
            branch_active: false,
            package_active: false,
            gallery_category_active: false,
            inactive_photo_active: false,
            draft_photo_category: null,
            draft_photo_active: true,
            testimonial_active: false,
            banner_active: false,
            reel_rotation: false,
          },
        ]);

        const ordering = await targetClient.unsafe<
          Array<{
            category_positions: unknown;
            photo_positions: unknown;
            testimonial_positions: unknown;
            inclusion_positions: unknown;
            attire_positions: unknown;
            reel_positions: unknown;
          }>
        >(`
        select
          (select string_agg(position::text, ',' order by position) from gallery_categories) as category_positions,
          (select string_agg(position::text, ',' order by position) from gallery_photos) as photo_positions,
          (select string_agg(position::text, ',' order by position) from testimonials) as testimonial_positions,
          (select string_agg(position::text, ',' order by position) from package_inclusions) as inclusion_positions,
          (select string_agg(position::text, ',' order by position) from package_inclusion_attires) as attire_positions,
          (select string_agg(position::text, ',' order by position) from home_reel_frames) as reel_positions
      `);
        expect(ordering).toEqual([
          {
            category_positions: '1,2',
            photo_positions: '1,2,3',
            testimonial_positions: '1,2',
            inclusion_positions: '1,2,3',
            attire_positions: '1,2',
            reel_positions: '1,2,3',
          },
        ]);

        const reelRelations = await targetClient.unsafe<
          Array<{
            position: number;
            gallery_photo_id: string | null;
            reel_photo_key: string | null;
            focus_x: number | null;
            focus_y: number | null;
            zoom_ticks: number | null;
            joined_gallery_key: string | null;
          }>
        >(`
        select f.position, f.gallery_photo_id::text as gallery_photo_id,
               f.reel_photo_key, f.focus_x, f.focus_y, f.zoom_ticks,
               g.r2_key as joined_gallery_key
          from home_reel_frames f
          left join gallery_photos g on g.id = f.gallery_photo_id
         order by f.position
      `);
        expect(reelRelations).toEqual([
          {
            position: 1,
            gallery_photo_id: null,
            reel_photo_key: KEYS.reelOnly,
            focus_x: null,
            focus_y: null,
            zoom_ticks: null,
            joined_gallery_key: null,
          },
          {
            position: 2,
            gallery_photo_id: IDS.photoActive,
            reel_photo_key: null,
            focus_x: 0.25,
            focus_y: 0.75,
            zoom_ticks: 40,
            joined_gallery_key: KEYS.galleryActive,
          },
          {
            position: 3,
            gallery_photo_id: IDS.photoDraft,
            reel_photo_key: null,
            focus_x: 0,
            focus_y: 1,
            zoom_ticks: 20,
            joined_gallery_key: KEYS.galleryDraft,
          },
        ]);

        const testimonialRows = await targetClient.unsafe<
          Array<{ quote: string; person: string; position: number; is_active: boolean }>
        >('select quote, person, position, is_active from testimonials order by position');
        expect(testimonialRows).toEqual([
          {
            quote: 'Synthetic inactive testimonial quote',
            person: 'Synthetic Inactive Person',
            position: 1,
            is_active: false,
          },
          {
            quote: 'Synthetic accepted testimonial quote',
            person: 'Synthetic Accepted Person',
            position: 2,
            is_active: true,
          },
        ]);

        const verify = await runCarry('verify', applyEnv);
        expect(verify.code).toBe(0);
        expect(verify.result?.status).toBe('ok');
        expect(verify.result?.verified).toBe(true);
        expect(verify.result?.writes).toBe(0);
        expectSanitized(verify, forbiddenValues());
        expect(await snapshotTables(targetClient, V1_DB_MIGRATION_TABLES)).toEqual(
          sourceContentBefore
        );
        expect(await snapshotTables(targetClient, PRIVATE_TABLES)).toEqual(targetPrivateBefore);
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    });

    it('treats an identical apply retry as harmless and keeps verify read-only', async () => {
      const { sourceClient, targetClient, applyEnv } = await prepareApprovedImport();
      try {
        const first = await runCarry('apply', applyEnv);
        expect(first.code).toBe(0);
        expect(first.result?.applied).toBe(true);
        const before = await snapshotTables(targetClient, ALL_PUBLIC_TABLES);
        const sourceBefore = await snapshotTables(sourceClient, ALL_PUBLIC_TABLES);
        const journalBefore = await readJournalRows(targetClient);

        await targetClient.unsafe(`
        create function public.np_carry_no_write_trigger() returns trigger
        language plpgsql as $$
        begin
          raise exception 'synthetic no-write guard fired';
        end;
        $$
      `);
        for (const table of ['branches', 'gallery_photos', 'service_packages']) {
          await targetClient.unsafe(
            `create trigger np_carry_no_write_before_${table} before insert or update or delete on "${table}" for each row execute function public.np_carry_no_write_trigger()`
          );
        }

        const retry = await runCarry('apply', applyEnv);
        expect(retry.code).toBe(0);
        expect(retry.result?.status).toBe('ok');
        expect(retry.result?.applied).toBe(false);
        expect(retry.result?.identical).toBe(true);
        expect(retry.result?.appliedRows).toBe(0);
        expect(retry.result?.writes).toBe(0);
        expectSanitized(retry, forbiddenValues());
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(before);

        const verify = await runCarry('verify', applyEnv);
        expect(verify.code).toBe(0);
        expect(verify.result?.status).toBe('ok');
        expect(verify.result?.verified).toBe(true);
        expect(verify.result?.writes).toBe(0);
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(before);
        expect(await readJournalRows(targetClient)).toEqual(journalBefore);
        expect(await snapshotTables(sourceClient, ALL_PUBLIC_TABLES)).toEqual(sourceBefore);
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    });

    it('leaves no partial catalog after an interrupted transaction and completes on a safe retry', async () => {
      const { sourceClient, targetClient, source, target, applyEnv } =
        await prepareApprovedImport();
      try {
        const sourceBefore = await snapshotTables(sourceClient, ALL_PUBLIC_TABLES);
        const targetContentBefore = await snapshotTables(targetClient, V1_DB_MIGRATION_TABLES);
        const targetPrivateBefore = await snapshotTables(targetClient, PRIVATE_TABLES);
        const journalBefore = await readJournalRows(targetClient);

        await targetClient.unsafe(`
        create function public.np_carry_interrupt_gallery_insert() returns trigger
        language plpgsql as $$
        begin
          raise exception 'synthetic interrupted import';
        end;
        $$
      `);
        await targetClient.unsafe(`
        create trigger np_carry_interrupt_gallery_insert
          before insert on gallery_photos
          for each row execute function public.np_carry_interrupt_gallery_insert()
      `);

        const interrupted = await runCarry('apply', applyEnv);
        expect(interrupted.code).toBe(1);
        expect(interrupted.result?.status).toBe('error');
        expect(interrupted.result?.errorCode).toBe('apply_failed');
        expectSanitized(interrupted, forbiddenValues());
        expect(await snapshotTables(targetClient, V1_DB_MIGRATION_TABLES)).toEqual(
          targetContentBefore
        );
        expect(await snapshotTables(targetClient, PRIVATE_TABLES)).toEqual(targetPrivateBefore);
        expect(await readJournalRows(targetClient)).toEqual(journalBefore);
        expect(await snapshotTables(sourceClient, ALL_PUBLIC_TABLES)).toEqual(sourceBefore);

        await targetClient.unsafe(
          'drop trigger np_carry_interrupt_gallery_insert on gallery_photos'
        );
        await targetClient.unsafe('drop function public.np_carry_interrupt_gallery_insert()');

        const retry = await runCarry('apply', applyEnv);
        expect(retry.code).toBe(0);
        expect(retry.result?.status).toBe('ok');
        expect(retry.result?.applied).toBe(true);
        expect(retry.result?.verified).toBe(true);
        expect(await snapshotTables(targetClient, V1_DB_MIGRATION_TABLES)).toEqual(
          await snapshotTables(sourceClient, V1_DB_MIGRATION_TABLES)
        );
        expect(await snapshotTables(targetClient, PRIVATE_TABLES)).toEqual(targetPrivateBefore);

        const verify = await runCarry('verify', applyEnv);
        expect(verify.code).toBe(0);
        expect(verify.result?.verified).toBe(true);
        expect(source.url).not.toBe(target.url);
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    });

    it('reports a post-commit verification failure distinctly and preserves the committed catalog for read-only disambiguation', async () => {
      const { sourceClient, targetClient, applyEnv } = await prepareApprovedImport();
      try {
        const targetPrivateBefore = await snapshotTables(targetClient, PRIVATE_TABLES);
        const targetContentBefore = await snapshotTables(targetClient, V1_DB_MIGRATION_TABLES);
        for (const rows of Object.values(targetContentBefore)) expect(rows).toHaveLength(0);

        const script = await loadTransferModule();
        const carryHelpers = await loadV1CarryHelpers();
        let targetReadClientCalls = 0;
        const outcome = await script.runCli(['--apply'], {
          env: applyEnv,
          createTargetReadClient: async (config: unknown) => {
            targetReadClientCalls += 1;
            if (targetReadClientCalls === 2) {
              throw new Error('synthetic post-commit verification reopen outage');
            }
            const loaded = config as {
              destinationDb: { connectionString: string; ca: string };
            };
            return carryHelpers.createReadOnlySourceClient({
              connectionString: loaded.destinationDb.connectionString,
              ca: loaded.destinationDb.ca,
            });
          },
        });

        expect(targetReadClientCalls).toBe(2);
        expect(outcome.exitCode).toBe(1);
        expect(outcome.result).toMatchObject({
          mode: 'apply',
          environment: 'v1-staging',
          status: 'error',
          errorCode: 'post_apply_verification_failed',
          applied: true,
          verified: false,
        });
        expect(outcome.result.counts?.copiedRows).toBeGreaterThan(0);

        // The transaction committed before the verification reopen failed: the
        // catalog is present and destination-local private rows are unchanged.
        expect(await snapshotTables(targetClient, V1_DB_MIGRATION_TABLES)).toEqual(
          await snapshotTables(sourceClient, V1_DB_MIGRATION_TABLES)
        );
        expect(await snapshotTables(targetClient, PRIVATE_TABLES)).toEqual(targetPrivateBefore);
        const disabled = await targetClient.unsafe<Array<{ n: number }>>(
          `select count(*)::int as n from gallery_photos where is_active = false`
        );
        expect(disabled[0]?.n).toBe(1);

        // Read-only verify (with no injected failure) confirms the committed
        // state and does not mutate it.
        const verify = await runCarry('verify', applyEnv);
        expect(verify.code).toBe(0);
        expect(verify.result?.status).toBe('ok');
        expect(verify.result?.verified).toBe(true);
        expect(verify.result?.writes).toBe(0);
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    });

    it('revalidates the gate and injected clock at the apply mutation boundary before any write', async () => {
      const { sourceClient, targetClient, digest, applyEnv } = await prepareApprovedImport();
      const script = await loadTransferModule();
      try {
        const targetBefore = await snapshotTables(targetClient, ALL_PUBLIC_TABLES);
        const validGate = contentGateRecord(digest);
        const unauthorizedGate = contentGateRecord(digest, {
          approval: {
            ...(validGate.approval as Record<string, unknown>),
            status: 'revoked',
          },
        });
        const expiresAtMs = Date.parse((validGate.approval as { expiresAt: string }).expiresAt);
        let currentGate = validGate;
        let currentTime = new Date(expiresAtMs - 60_000);
        let boundaryMutation: () => void = () => {};
        let boundaryPrimed = false;
        let inserts = 0;

        const runAtBoundary = () =>
          script.runCli(['--apply'], {
            env: applyEnv,
            now: () => currentTime,
            readGateFile: () => currentGate,
            createTargetWriteClient: async () =>
              wrappedTargetWriter(targetClient, (query) => {
                if (!boundaryPrimed) {
                  boundaryPrimed = true;
                  boundaryMutation();
                }
                if (query.trimStart().toLowerCase().startsWith('insert ')) inserts += 1;
              }),
          });

        boundaryMutation = () => {
          currentGate = unauthorizedGate;
        };
        const revoked = await runAtBoundary();
        expect(revoked.exitCode).toBe(1);
        expect(revoked.result.status).toBe('blocked');
        expect(blockerCodes(revoked.result)).toContain('gate_not_approved');
        expect(inserts).toBe(0);
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(targetBefore);

        currentGate = validGate;
        currentTime = new Date(expiresAtMs - 60_000);
        boundaryPrimed = false;
        boundaryMutation = () => {
          currentTime = new Date(expiresAtMs);
        };
        const expired = await runAtBoundary();
        expect(expired.exitCode).toBe(1);
        expect(expired.result.status).toBe('blocked');
        expect(blockerCodes(expired.result)).toContain('approval_expired');
        expect(inserts).toBe(0);
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(targetBefore);
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    });

    it('rechecks a revoked gate before commit and rolls back the transaction writes', async () => {
      const { sourceClient, targetClient, digest, applyEnv } = await prepareApprovedImport();
      const script = await loadTransferModule();
      try {
        const targetBefore = await snapshotTables(targetClient, ALL_PUBLIC_TABLES);
        const validGate = contentGateRecord(digest);
        const revokedGate = contentGateRecord(digest, {
          approval: {
            ...(validGate.approval as Record<string, unknown>),
            status: 'revoked',
          },
        });
        let currentGate = validGate;
        let inserts = 0;
        const outcome = await script.runCli(['--apply'], {
          env: applyEnv,
          readGateFile: () => currentGate,
          createTargetWriteClient: async () =>
            wrappedTargetWriter(targetClient, (query) => {
              if (!query.trimStart().toLowerCase().startsWith('insert ')) return;
              inserts += 1;
              if (inserts === 1) currentGate = revokedGate;
            }),
        });
        expect(inserts).toBeGreaterThan(0);
        expect(outcome.exitCode).toBe(1);
        expect(outcome.result.status).toBe('blocked');
        expect(blockerCodes(outcome.result)).toContain('gate_not_approved');
        expect(outcome.result.counts?.copiedRows).toBe(0);
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(targetBefore);
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    });

    it('aborts a stale apply after a source edit and requires a fresh plan and gate', async () => {
      const { source, target, sourceClient, targetClient, digest, gateFile } =
        await prepareApprovedImport();
      try {
        const targetBefore = await snapshotTables(targetClient, ALL_PUBLIC_TABLES);
        await sourceClient.unsafe(
          `update service_packages set description = 'Late source edit after plan', price_cents = 123456 where id = $1`,
          [IDS.packageLegacy]
        );
        const stale = await runCarry(
          'apply',
          baseDbEnv(source.url, target.url, { NON_PROD_GATE_FILE: gateFile })
        );
        expect(stale.code).toBe(1);
        expect(stale.result?.status).toBe('blocked');
        expect(blockerCodes(stale.result)).toContain('gate_inventory_mismatch');
        expectSanitized(stale, forbiddenValues());
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(targetBefore);

        const staleVerify = await runCarry(
          'verify',
          baseDbEnv(source.url, target.url, { NON_PROD_GATE_FILE: gateFile })
        );
        expect(staleVerify.code).toBe(1);
        expect(staleVerify.result?.status).toBe('blocked');
        expect(blockerCodes(staleVerify.result)).toContain('gate_inventory_mismatch');
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(targetBefore);

        const { dry: freshDry, digest: freshDigest } = await getDryRunDigest(
          source.url,
          target.url
        );
        expect(freshDry.code).toBe(0);
        expect(freshDigest).not.toBe(digest);
        const freshGate = await writeGateRecord('fresh-content', contentGateRecord(freshDigest));
        const freshApply = await runCarry(
          'apply',
          baseDbEnv(source.url, target.url, { NON_PROD_GATE_FILE: freshGate })
        );
        expect(freshApply.code).toBe(0);
        expect(freshApply.result?.status).toBe('ok');
        const row = await targetClient.unsafe<Array<{ description: string; price_cents: number }>>(
          'select description, price_cents from service_packages where id = $1',
          [IDS.packageLegacy]
        );
        expect(row).toEqual([{ description: 'Late source edit after plan', price_cents: 123456 }]);
        const verify = await runCarry(
          'verify',
          baseDbEnv(source.url, target.url, { NON_PROD_GATE_FILE: freshGate })
        );
        expect(verify.code).toBe(0);
        expect(verify.result?.status).toBe('ok');
        expect(verify.result?.verified).toBe(true);
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    });

    it('rejects unknown destination data and late destination edits without overwriting them', async () => {
      const { source, target, sourceClient, targetClient, digest } = await prepareApprovedImport();
      try {
        await targetClient.unsafe(`
        insert into gallery_photos (id, r2_key, title, category_id, position, is_active)
        values ('dddddddd-dddd-4ddd-8ddd-dddddddddd99', 'gallery/unknown-destination.jpg',
                'Unknown Destination Photo', null, 9, true)
      `);
        const unknownBefore = await snapshotTables(targetClient, ALL_PUBLIC_TABLES);
        const unknownGate = await writeGateRecord('unknown-target', contentGateRecord(digest));
        const unknownApply = await runCarry(
          'apply',
          baseDbEnv(source.url, target.url, { NON_PROD_GATE_FILE: unknownGate })
        );
        expect(unknownApply.code).toBe(1);
        expect(unknownApply.result?.status).toBe('blocked');
        expect(blockerCodes(unknownApply.result)).toContain('unknown_destination_data');
        expectSanitized(unknownApply, forbiddenValues());
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(unknownBefore);

        const unknownVerify = await runCarry(
          'verify',
          baseDbEnv(source.url, target.url, { NON_PROD_GATE_FILE: unknownGate })
        );
        expect(unknownVerify.code).toBe(1);
        expect(blockerCodes(unknownVerify.result)).toContain('unknown_destination_data');
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(unknownBefore);
        expect(source.url).not.toBe(target.url);
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }

      const late = await prepareApprovedImport();
      try {
        const first = await runCarry('apply', late.applyEnv);
        expect(first.code).toBe(0);
        await late.targetClient.unsafe(
          `update service_packages set description = 'Handoff destination edit', price_cents = 777 where id = $1`,
          [IDS.packageLegacy]
        );
        const editedBefore = await snapshotTables(late.targetClient, ALL_PUBLIC_TABLES);
        const verify = await runCarry('verify', late.applyEnv);
        expect(verify.code).toBe(1);
        expect(verify.result?.status).toBe('blocked');
        expect(blockerCodes(verify.result)).toContain('prior_handoff_detected');
        expect(await snapshotTables(late.targetClient, ALL_PUBLIC_TABLES)).toEqual(editedBefore);

        const replay = await runCarry('apply', late.applyEnv);
        expect(replay.code).toBe(1);
        expect(replay.result?.status).toBe('blocked');
        expect(blockerCodes(replay.result)).toContain('prior_handoff_detected');
        expect(await snapshotTables(late.targetClient, ALL_PUBLIC_TABLES)).toEqual(editedBefore);
      } finally {
        await late.sourceClient.end({ timeout: 5 });
        await late.targetClient.end({ timeout: 5 });
      }
    });

    it('requires exact current journal and schema parity for content import', async () => {
      const schemaDrift = await prepareApprovedImport();
      try {
        await schemaDrift.targetClient.unsafe(
          'alter table gallery_photos add column rogue_destination_column text'
        );
        const before = await snapshotTables(schemaDrift.targetClient, V1_DB_MIGRATION_TABLES);
        const apply = await runCarry('apply', schemaDrift.applyEnv);
        expect(apply.code).toBe(1);
        expect(apply.result?.status).toBe('blocked');
        const codes = blockerCodes(apply.result);
        expect(
          codes.some((code) =>
            ['schema_column_mismatch', 'table_absent_target', 'schema_unexpected_table'].includes(
              code
            )
          )
        ).toBe(true);
        expect(await snapshotTables(schemaDrift.targetClient, V1_DB_MIGRATION_TABLES)).toEqual(
          before
        );
      } finally {
        await schemaDrift.sourceClient.end({ timeout: 5 });
        await schemaDrift.targetClient.end({ timeout: 5 });
      }

      const journalDrift = await prepareApprovedImport();
      try {
        await journalDrift.targetClient.unsafe(
          'delete from drizzle.__drizzle_migrations where id = 21'
        );
        const journalBefore = await readJournalRows(journalDrift.targetClient);
        const contentBefore = await snapshotTables(
          journalDrift.targetClient,
          V1_DB_MIGRATION_TABLES
        );
        const apply = await runCarry('apply', journalDrift.applyEnv);
        expect(apply.code).toBe(1);
        expect(apply.result?.status).toBe('blocked');
        expect(blockerCodes(apply.result)).toContain('journal_target_count_mismatch');
        expect(await readJournalRows(journalDrift.targetClient)).toEqual(journalBefore);
        expect(await snapshotTables(journalDrift.targetClient, V1_DB_MIGRATION_TABLES)).toEqual(
          contentBefore
        );
      } finally {
        await journalDrift.sourceClient.end({ timeout: 5 });
        await journalDrift.targetClient.end({ timeout: 5 });
      }

      const uninitialized = await createPair('none');
      const sourceClient = await openPlain(uninitialized.source.url);
      const targetClient = await openPlain(uninitialized.target.url);
      try {
        await insertApprovedContent(sourceClient);
        await insertSourcePrivateData(sourceClient);
        const { dry, digest } = await getDryRunDigest(
          uninitialized.source.url,
          uninitialized.target.url
        );
        expect(dry.code).toBe(1);
        expect(dry.result?.status).toBe('blocked');
        expect(dry.result?.digest).toBe(digest);
        const gateFile = await writeGateRecord('pre-upgrade-content', contentGateRecord(digest));
        const apply = await runCarry(
          'apply',
          baseDbEnv(uninitialized.source.url, uninitialized.target.url, {
            NON_PROD_GATE_FILE: gateFile,
          })
        );
        expect(apply.code).toBe(1);
        expect(apply.result?.status).toBe('blocked');
        expect(
          blockerCodes(apply.result).some((code) =>
            ['target_schema_not_initialized', 'journal_target_missing'].includes(code)
          )
        ).toBe(true);
        expect(await readJournalRows(targetClient)).toEqual([]);
        expect(await schemaObjectSignature(targetClient)).toEqual([]);
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    });

    it('separates schema and content grants and aborts expired, reuse, reversed and same-project requests', async () => {
      const { source, target, sourceClient, targetClient, digest, applyEnv } =
        await prepareApprovedImport();
      try {
        const targetBefore = await snapshotTables(targetClient, ALL_PUBLIC_TABLES);
        const schemaGate = await writeGateRecord(
          'schema-gate-for-content',
          schemaGateRecord(digest)
        );
        const schemaForContent = await runCarry(
          'apply',
          baseDbEnv(source.url, target.url, { NON_PROD_GATE_FILE: schemaGate })
        );
        expect(schemaForContent.code).toBe(1);
        expect(schemaForContent.result?.status).toBe('blocked');
        expect(blockerCodes(schemaForContent.result)).toContain('gate_action_mismatch');
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(targetBefore);

        const oldGate = await writeGateRecord(
          'old-gate-b',
          contentGateRecord(digest, { gate: 'B' })
        );
        const oldForContent = await runCarry(
          'apply',
          baseDbEnv(source.url, target.url, { NON_PROD_GATE_FILE: oldGate })
        );
        expect(oldForContent.code).toBe(1);
        expect(blockerCodes(oldForContent.result)).toContain('gate_cross_reuse_rejected');
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(targetBefore);

        const expiredGate = await writeGateRecord(
          'expired-content',
          contentGateRecord(digest, {
            approval: {
              status: 'approved',
              approver: 'jeius',
              approvedAt: futureIso(-2 * 60 * 60 * 1000),
              expiresAt: futureIso(-60 * 60 * 1000),
            },
            deadline: futureIso(-30 * 60 * 1000),
          })
        );
        const expiredApply = await runCarry(
          'apply',
          baseDbEnv(source.url, target.url, { NON_PROD_GATE_FILE: expiredGate })
        );
        expect(expiredApply.code).toBe(1);
        expect(expiredApply.result?.status).toBe('blocked');
        expect(
          blockerCodes(expiredApply.result).some((code) =>
            ['gate_expired', 'approval_expired'].includes(code)
          )
        ).toBe(true);
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(targetBefore);

        const expiredVerify = await runCarry(
          'verify',
          baseDbEnv(source.url, target.url, { NON_PROD_GATE_FILE: expiredGate })
        );
        expect(expiredVerify.code).toBe(1);
        expect(expiredVerify.result?.status).toBe('blocked');
        expect(
          blockerCodes(expiredVerify.result).some((code) =>
            ['gate_expired', 'approval_expired'].includes(code)
          )
        ).toBe(true);
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(targetBefore);

        const reversedEnv = baseDbEnv(source.url, target.url, {
          NON_PROD_GATE_FILE: applyEnv.NON_PROD_GATE_FILE,
          NON_PROD_SOURCE_DATABASE_URL: urlWithUsername(source.url, `postgres.${DESTINATION_REF}`),
          NON_PROD_DESTINATION_DATABASE_URL: urlWithUsername(target.url, `postgres.${SOURCE_REF}`),
        });
        const reversed = await runCarry('apply', reversedEnv);
        expect(reversed.code).toBe(1);
        expect(reversed.result?.status).toBe('blocked');
        expect(blockerCodes(reversed.result)).toContain('database_direction_reversed');
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(targetBefore);

        const sameProject = await runCarry(
          'apply',
          baseDbEnv(source.url, target.url, {
            NON_PROD_GATE_FILE: applyEnv.NON_PROD_GATE_FILE,
            NON_PROD_DESTINATION_PROJECT_REF: SOURCE_REF,
          })
        );
        expect(sameProject.code).toBe(1);
        expect(sameProject.result?.status).toBe('blocked');
        expect(blockerCodes(sameProject.result)).toContain('database_same_project');
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(targetBefore);

        const wrongProject = await runCarry(
          'apply',
          baseDbEnv(source.url, target.url, {
            NON_PROD_GATE_FILE: applyEnv.NON_PROD_GATE_FILE,
            NON_PROD_SOURCE_DATABASE_URL: urlWithUsername(
              source.url,
              'postgres.wrongref0000000009'
            ),
          })
        );
        expect(wrongProject.code).toBe(1);
        expect(wrongProject.result?.status).toBe('blocked');
        expect(blockerCodes(wrongProject.result)).toContain('database_source_pin_mismatch');
        expect(await snapshotTables(targetClient, ALL_PUBLIC_TABLES)).toEqual(targetBefore);
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    });

    it('bootstraps a verified fresh Staging project with the full 0000-0020 chain and is idempotent', async () => {
      const { source, target } = await createPair('none');
      const sourceClient = await openPlain(source.url);
      const targetClient = await openPlain(target.url);
      try {
        await insertApprovedContent(sourceClient);
        await insertSourcePrivateData(sourceClient);
        const { dry, digest } = await getDryRunDigest(source.url, target.url);
        expect(dry.code).toBe(1);
        expect(dry.result?.status).toBe('blocked');
        expect(dry.result?.digest).toBe(digest);
        expect(await readJournalRows(targetClient)).toEqual([]);
        expect(await schemaObjectSignature(targetClient)).toEqual([]);

        const schemaGate = await writeGateRecord('schema-upgrade', schemaGateRecord(digest));
        const env = baseDbEnv(source.url, target.url, { NON_PROD_GATE_FILE: schemaGate });
        const upgrade = await runCarry('upgrade-target', env);
        expect(upgrade.code).toBe(0);
        expect(upgrade.result?.status).toBe('ok');
        expect(upgrade.result?.appliedMigrations).toBe(21);
        expect(upgrade.result?.verified).toBe(true);
        expect(upgrade.result?.targetJournal).toEqual({
          entries: 21,
          state: 'exact_current_plus_0',
          pendingMigrations: 0,
          revision: '0020',
        });
        expectSanitized(upgrade, forbiddenValues());

        const journalAfter = await readJournalRows(targetClient);
        expectJournalPinned(journalAfter, 21);
        await expectCatalogMatchesCurrent(targetClient);
        const targetCounts = await readTableCounts(targetClient, ALL_PUBLIC_TABLES);
        for (const table of ALL_PUBLIC_TABLES) {
          expect(targetCounts[table], table).toBe(0);
        }
        const sourceJournal = await readJournalRows(sourceClient);
        expectJournalPinned(sourceJournal, 21);

        const noop = await runCarry('upgrade-target', env);
        expect(noop.code).toBe(0);
        expect(noop.result?.status).toBe('ok');
        expect(noop.result?.appliedMigrations).toBe(0);
        expect(noop.result?.verified).toBe(true);
        expect(noop.result?.targetJournal).toEqual({
          entries: 21,
          state: 'exact_current_plus_0',
          pendingMigrations: 0,
          revision: '0020',
        });
        expect(await readJournalRows(targetClient)).toEqual(journalAfter);
        expect(await readTableCounts(targetClient, ALL_PUBLIC_TABLES)).toEqual(targetCounts);

        await insertDestinationLocalRows(targetClient);
        const localBefore = await snapshotTables(targetClient, PRIVATE_TABLES);
        const afterUpgradeDry = await getDryRunDigest(source.url, target.url);
        expect(afterUpgradeDry.dry.code).toBe(0);
        expect(afterUpgradeDry.dry.result?.status).toBe('ok');
        const contentGate = await writeGateRecord(
          'post-upgrade-content',
          contentGateRecord(afterUpgradeDry.digest)
        );
        const apply = await runCarry(
          'apply',
          baseDbEnv(source.url, target.url, { NON_PROD_GATE_FILE: contentGate })
        );
        expect(apply.code).toBe(0);
        expect(apply.result?.status).toBe('ok');
        expect(apply.result?.verified).toBe(true);
        expect(await snapshotTables(targetClient, V1_DB_MIGRATION_TABLES)).toEqual(
          await snapshotTables(sourceClient, V1_DB_MIGRATION_TABLES)
        );
        expect(await snapshotTables(targetClient, PRIVATE_TABLES)).toEqual(localBefore);
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    });

    it('refreshes bootstrap destination emptiness immediately before migration', async () => {
      const { source, target } = await createPair('none');
      const sourceClient = await openPlain(source.url);
      const targetClient = await openPlain(target.url);
      try {
        await insertApprovedContent(sourceClient);
        await insertSourcePrivateData(sourceClient);
        const { digest } = await getDryRunDigest(source.url, target.url);
        const gate = await writeGateRecord('bootstrap-refresh', schemaGateRecord(digest));
        const env = baseDbEnv(source.url, target.url, { NON_PROD_GATE_FILE: gate });
        const script = await loadTransferModule();
        let inspections = 0;
        let migrations = 0;
        const outcome = await script.runCli(['--upgrade-target'], {
          env,
          inspectTargetInventory: async (client: unknown) => {
            inspections += 1;
            const inventory = await readInventoryForTest(client);
            if (inspections === 1) {
              await targetClient.unsafe('create table public.np_carry_bootstrap_race (id int)');
            }
            return inventory;
          },
          migrateTarget: async () => {
            migrations += 1;
          },
        });
        expect(inspections).toBeGreaterThanOrEqual(2);
        expect(migrations).toBe(0);
        expect(outcome.exitCode).toBe(1);
        expect(outcome.result.status).toBe('blocked');
        expect(blockerCodes(outcome.result)).toContain('destination_changed_before_write');
        expect(await readJournalRows(targetClient)).toEqual([]);
        const signatures = await schemaObjectSignature(targetClient);
        expect(signatures.some((signature) => signature.includes('np_carry_bootstrap_race'))).toBe(
          true
        );
        expect(
          signatures.filter((signature) => !signature.includes('np_carry_bootstrap_race'))
        ).toEqual([]);
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    });

    it('revalidates the gate with an injected fresh clock immediately before bootstrap migration', async () => {
      const { source, target } = await createPair('none');
      const sourceClient = await openPlain(source.url);
      const targetClient = await openPlain(target.url);
      try {
        await insertApprovedContent(sourceClient);
        await insertSourcePrivateData(sourceClient);
        const { digest } = await getDryRunDigest(source.url, target.url);
        const gateRecord = schemaGateRecord(digest);
        const gate = await writeGateRecord('bootstrap-clock', gateRecord);
        const env = baseDbEnv(source.url, target.url, { NON_PROD_GATE_FILE: gate });
        const expiresAtMs = Date.parse((gateRecord.approval as { expiresAt: string }).expiresAt);
        let currentTime = new Date(expiresAtMs - 60_000);
        let inspections = 0;
        let migrations = 0;
        const script = await loadTransferModule();
        const outcome = await script.runCli(['--upgrade-target'], {
          env,
          now: () => currentTime,
          inspectTargetInventory: async (client: unknown) => {
            inspections += 1;
            if (inspections === 2) currentTime = new Date(expiresAtMs + 1);
            return readInventoryForTest(client);
          },
          migrateTarget: async () => {
            migrations += 1;
          },
        });
        expect(inspections).toBeGreaterThanOrEqual(2);
        expect(migrations).toBe(0);
        expect(outcome.exitCode).toBe(1);
        expect(outcome.result.status).toBe('blocked');
        expect(blockerCodes(outcome.result)).toContain('approval_expired');
        expect(await readJournalRows(targetClient)).toEqual([]);
        expect(await schemaObjectSignature(targetClient)).toEqual([]);
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    });

    it('refuses fresh-project bootstrap on existing schema without journal, unexpected prefix, unreadable inventory, content gate and wrong CA with zero writes', async () => {
      const existingSchema = await createPair('none');
      const existingSource = await openPlain(existingSchema.source.url);
      const existingTarget = await openPlain(existingSchema.target.url);
      try {
        await insertApprovedContent(existingSource);
        await existingTarget.unsafe('create table public.gallery_photos (id text)');
        const objectsBefore = await schemaObjectSignature(existingTarget);
        const { digest } = await getDryRunDigest(
          existingSchema.source.url,
          existingSchema.target.url
        );
        const gate = await writeGateRecord('existing-schema', schemaGateRecord(digest));
        const upgrade = await runCarry(
          'upgrade-target',
          baseDbEnv(existingSchema.source.url, existingSchema.target.url, {
            NON_PROD_GATE_FILE: gate,
          })
        );
        expect(upgrade.code).toBe(1);
        expect(upgrade.result?.status).toBe('blocked');
        expect(
          blockerCodes(upgrade.result).some((code) =>
            ['target_schema_without_journal', 'journal_target_missing'].includes(code)
          )
        ).toBe(true);
        expect(await readJournalRows(existingTarget)).toEqual([]);
        expect(await schemaObjectSignature(existingTarget)).toEqual(objectsBefore);
      } finally {
        await existingSource.end({ timeout: 5 });
        await existingTarget.end({ timeout: 5 });
      }

      const prefix = await createPair(9);
      const prefixSource = await openPlain(prefix.source.url);
      const prefixTarget = await openPlain(prefix.target.url);
      try {
        await insertApprovedContent(prefixSource);
        const journalBefore = await readJournalRows(prefixTarget);
        expectJournalPinned(journalBefore, 9);
        const objectsBefore = await schemaObjectSignature(prefixTarget);
        const { digest } = await getDryRunDigest(prefix.source.url, prefix.target.url);
        const gate = await writeGateRecord('prefix-target', schemaGateRecord(digest));
        const env = baseDbEnv(prefix.source.url, prefix.target.url, {
          NON_PROD_GATE_FILE: gate,
        });
        const upgrade = await runCarry('upgrade-target', env);
        expect(upgrade.code).toBe(1);
        expect(upgrade.result?.status).toBe('blocked');
        expect(
          blockerCodes(upgrade.result).some((code) =>
            ['journal_target_unexpected_prefix', 'journal_target_count_mismatch'].includes(code)
          )
        ).toBe(true);
        expect(await readJournalRows(prefixTarget)).toEqual(journalBefore);
        expect(await schemaObjectSignature(prefixTarget)).toEqual(objectsBefore);

        const contentGate = await writeGateRecord('content-for-upgrade', contentGateRecord(digest));
        const contentForUpgrade = await runCarry(
          'upgrade-target',
          baseDbEnv(prefix.source.url, prefix.target.url, {
            NON_PROD_GATE_FILE: contentGate,
          })
        );
        expect(contentForUpgrade.code).toBe(1);
        expect(contentForUpgrade.result?.status).toBe('blocked');
        expect(blockerCodes(contentForUpgrade.result)).toContain('gate_action_mismatch');
        expect(await readJournalRows(prefixTarget)).toEqual(journalBefore);
        expect(await schemaObjectSignature(prefixTarget)).toEqual(objectsBefore);

        const wrongCa = await runCarry(
          'upgrade-target',
          baseDbEnv(prefix.source.url, prefix.target.url, {
            NON_PROD_GATE_FILE: gate,
            NON_PROD_DESTINATION_DATABASE_CA_FILE: requireFixtures().sourceCaFile,
          })
        );
        expect(wrongCa.code).toBe(1);
        expect(wrongCa.result?.status).toBe('error');
        expectSanitized(wrongCa, forbiddenValues());
        expect(await readJournalRows(prefixTarget)).toEqual(journalBefore);
        expect(await schemaObjectSignature(prefixTarget)).toEqual(objectsBefore);
      } finally {
        await prefixSource.end({ timeout: 5 });
        await prefixTarget.end({ timeout: 5 });
      }

      const unreadable = await createPair('none');
      const unreadableSource = await openPlain(unreadable.source.url);
      const unreadableTarget = await openPlain(unreadable.target.url);
      try {
        await insertApprovedContent(unreadableSource);
        const { digest } = await getDryRunDigest(unreadable.source.url, unreadable.target.url);
        const gate = await writeGateRecord('unreadable-inventory', schemaGateRecord(digest));
        const script = await loadTransferModule();
        const env = baseDbEnv(unreadable.source.url, unreadable.target.url, {
          NON_PROD_GATE_FILE: gate,
        });
        const outcome = await script.runCli(['--upgrade-target'], {
          env,
          inspectTargetInventory: () => {
            throw new Error('synthetic unreadable target inventory');
          },
        });
        expect(outcome.exitCode).toBe(1);
        expect(outcome.result.status).toBe('error');
        expect(outcome.result.errorCode).toBe('target_inventory_unreadable');
        expect(await readJournalRows(unreadableTarget)).toEqual([]);
        expect(await schemaObjectSignature(unreadableTarget)).toEqual([]);

        const wrongProject = await runCarry(
          'upgrade-target',
          baseDbEnv(unreadable.source.url, unreadable.target.url, {
            NON_PROD_GATE_FILE: gate,
            NON_PROD_SOURCE_DATABASE_URL: urlWithUsername(
              unreadable.source.url,
              'postgres.wrongref0000000009'
            ),
          })
        );
        expect(wrongProject.code).toBe(1);
        expect(wrongProject.result?.status).toBe('blocked');
        expect(blockerCodes(wrongProject.result)).toContain('database_source_pin_mismatch');
        expect(await readJournalRows(unreadableTarget)).toEqual([]);
        expect(await schemaObjectSignature(unreadableTarget)).toEqual([]);
      } finally {
        await unreadableSource.end({ timeout: 5 });
        await unreadableTarget.end({ timeout: 5 });
      }
    });

    it('verifies every asset relation and image metadata after import', async () => {
      const { sourceClient, targetClient, applyEnv } = await prepareApprovedImport();
      try {
        const apply = await runCarry('apply', applyEnv);
        expect(apply.code).toBe(0);
        expect(apply.result?.status).toBe('ok');

        expect(await readMediaSourceRows(targetClient)).toEqual(
          await readMediaSourceRows(sourceClient)
        );
        expect(await readSelectorEntities(targetClient)).toEqual(
          await readSelectorEntities(sourceClient)
        );

        const rows = await readMediaSourceRows(targetClient);
        expect(rows.galleryPhotos.map((row) => row.r2Key).sort()).toEqual([
          KEYS.galleryActive,
          KEYS.galleryDraft,
          KEYS.galleryInactive,
        ]);
        expect(rows.siteSettings[0]?.logoImageKey).toBe(KEYS.logo);
        expect(rows.homeReelFrames).toEqual([
          { galleryPhotoId: IDS.photoActive, reelPhotoKey: null },
          { galleryPhotoId: null, reelPhotoKey: KEYS.reelOnly },
          { galleryPhotoId: IDS.photoDraft, reelPhotoKey: null },
        ]);
        expect(rows.branches).toEqual([
          { coverImageKey: KEYS.branchCover },
          { coverImageKey: null },
        ]);
        expect(rows.studioServices).toEqual([
          { coverImageKey: KEYS.studioCover },
          { coverImageKey: null },
        ]);
        expect(rows.servicePackages).toEqual([
          { coverImageKey: KEYS.legacyCover },
          { coverImageKey: KEYS.derivedOriginalHandle },
          { coverImageKey: KEYS.derivedPrunedHandle },
          { coverImageKey: KEYS.underivedHandle },
          { coverImageKey: KEYS.underivedOriginalHandle },
        ]);

        const images = await targetClient.unsafe<
          Array<{
            image_key: string;
            purpose: string;
            status: string;
            original_key: string | null;
            width: number | null;
            height: number | null;
            renditions: Array<{ key: string; format: string; width: number; height: number }>;
          }>
        >(`
        select image_key::text as image_key, purpose::text as purpose, status::text as status,
               original_key::text as original_key, width, height, renditions
          from images
         order by image_key
      `);
        expect(images).toEqual([
          {
            image_key: KEYS.derivedOriginalHandle,
            purpose: 'package-cover',
            status: 'derived',
            original_key: KEYS.derivedOriginal,
            width: 2400,
            height: 1600,
            renditions: [
              { key: KEYS.derivedOriginalRenditions[0], format: 'webp', width: 800, height: 533 },
              {
                key: KEYS.derivedOriginalRenditions[1],
                format: 'webp',
                width: 1600,
                height: 1067,
              },
              {
                key: KEYS.derivedOriginalRenditions[2],
                format: 'webp',
                width: 2400,
                height: 1600,
              },
            ],
          },
          {
            image_key: KEYS.derivedPrunedHandle,
            purpose: 'package-cover',
            status: 'derived',
            original_key: null,
            width: 2400,
            height: 1600,
            renditions: [
              { key: KEYS.derivedPrunedRenditions[0], format: 'webp', width: 800, height: 533 },
              {
                key: KEYS.derivedPrunedRenditions[1],
                format: 'webp',
                width: 1600,
                height: 1067,
              },
              {
                key: KEYS.derivedPrunedRenditions[2],
                format: 'webp',
                width: 2400,
                height: 1600,
              },
            ],
          },
          {
            image_key: KEYS.underivedHandle,
            purpose: 'package-cover',
            status: 'underived',
            original_key: null,
            width: null,
            height: null,
            renditions: [],
          },
          {
            image_key: KEYS.underivedOriginalHandle,
            purpose: 'package-cover',
            status: 'underived',
            original_key: KEYS.underivedOriginal,
            width: 1200,
            height: 800,
            renditions: [],
          },
        ]);

        const packageRelations = await targetClient.unsafe<
          Array<{
            package_id: string;
            cover_image_key: string | null;
            image_key: string | null;
            status: string | null;
            original_key: string | null;
          }>
        >(`
        select p.id::text as package_id, p.cover_image_key, i.image_key,
               i.status::text as status, i.original_key
          from service_packages p
          left join images i on i.image_key = p.cover_image_key
         order by p.slug
      `);
        expect(packageRelations).toEqual([
          {
            package_id: IDS.packageDerivedOriginal,
            cover_image_key: KEYS.derivedOriginalHandle,
            image_key: KEYS.derivedOriginalHandle,
            status: 'derived',
            original_key: KEYS.derivedOriginal,
          },
          {
            package_id: IDS.packageDerivedPruned,
            cover_image_key: KEYS.derivedPrunedHandle,
            image_key: KEYS.derivedPrunedHandle,
            status: 'derived',
            original_key: null,
          },
          {
            package_id: IDS.packageLegacy,
            cover_image_key: KEYS.legacyCover,
            image_key: null,
            status: null,
            original_key: null,
          },
          {
            package_id: IDS.packageUnderivedHandle,
            cover_image_key: KEYS.underivedHandle,
            image_key: KEYS.underivedHandle,
            status: 'underived',
            original_key: null,
          },
          {
            package_id: IDS.packageUnderivedOriginal,
            cover_image_key: KEYS.underivedOriginalHandle,
            image_key: KEYS.underivedOriginalHandle,
            status: 'underived',
            original_key: KEYS.underivedOriginal,
          },
        ]);
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    });

    it('reconciles imported assets through Task 5 media tool with checksum, header and rendered URL parity and no tmp/orphan/thumbnail transfer', async () => {
      const { source, sourceClient, targetClient, applyEnv } = await prepareApprovedImport();
      try {
        const apply = await runCarry('apply', applyEnv);
        expect(apply.code).toBe(0);
        const rows = await readMediaSourceRows(targetClient);
        const sourceRows = await readMediaSourceRows(sourceClient);
        expect(rows).toEqual(sourceRows);
        const buildInventory = await loadMediaInventoryBuilder();
        const inventory = buildInventory(rows);
        const expectedKeys = [
          KEYS.galleryActive,
          KEYS.galleryInactive,
          KEYS.galleryDraft,
          KEYS.logo,
          KEYS.reelOnly,
          KEYS.branchCover,
          KEYS.studioCover,
          KEYS.legacyCover,
          KEYS.derivedOriginal,
          ...KEYS.derivedOriginalRenditions,
          ...KEYS.derivedPrunedRenditions,
          KEYS.underivedHandle,
          KEYS.underivedOriginal,
        ].sort();
        expect(inventory.keys).toEqual(expectedKeys);
        expect(inventory.keys).not.toContain(KEYS.derivedOriginalHandle);
        expect(inventory.keys).not.toContain(KEYS.derivedPrunedHandle);
        expect(inventory.keys).not.toContain(KEYS.underivedOriginalHandle);
        expect(inventory.keys).not.toContain(KEYS.derivedPrunedHandle);
        expect(inventory.keys.some((key) => key.startsWith('tmp/'))).toBe(false);
        expect(inventory.counts.galleryPhotos).toBeGreaterThan(0);
        expect(inventory.counts.siteLogos).toBe(1);
        expect(inventory.counts.homeReelFrames).toBeGreaterThan(0);
        expect(inventory.counts.branchCovers).toBe(1);
        expect(inventory.counts.studioServiceCovers).toBe(1);
        expect(inventory.counts.packageCovers).toBeGreaterThan(0);
        expect(inventory.counts.images).toBeGreaterThan(0);

        const seed = new Map<
          string,
          { bytes: Uint8Array; contentType: string; cacheControl: string }
        >();
        for (const key of [...expectedKeys, ...KEYS.extras]) {
          const contentType = key.endsWith('.png')
            ? 'image/png'
            : key.endsWith('.webp')
              ? 'image/webp'
              : 'image/jpeg';
          seed.set(key, {
            bytes: new TextEncoder().encode(`synthetic-media-bytes:${key}:v1`),
            contentType,
            cacheControl: IMMUTABLE_CACHE_CONTROL,
          });
        }
        const sourceStore = memoryMediaStore(seed, false);
        const destinationStore = memoryMediaStore(new Map(), true);
        const sourceStoreBefore = new Map(
          [...sourceStore.objects.entries()].map(([key, value]) => [
            key,
            { ...value, bytes: Uint8Array.from(value.bytes) },
          ])
        );

        const media = await loadMediaModule();
        const runMediaCli = media.runCli as (
          argv: string[],
          options?: Record<string, unknown>
        ) => Promise<{
          exitCode: number;
          result: {
            status?: string;
            digest?: string;
            counts?: Record<string, number>;
            blockers?: Blocker[];
          };
        }>;
        const now = new Date();
        const runMedia = (args: string[], gateRecord?: Record<string, unknown>) =>
          runMediaCli(args, {
            env: mediaEnv(source.url, gateRecord ? '/protected/media-gate.json' : undefined),
            now: () => now,
            readRows: async () => rows,
            createStores: () => ({
              source: sourceStore.store,
              destination: destinationStore.store,
            }),
            ...(gateRecord ? { readGateFile: () => gateRecord } : {}),
          });

        const mediaDigest = computeMediaInventoryDigest(
          expectedKeys.map((key) => {
            const object = seed.get(key);
            if (!object) throw new Error(`missing synthetic seed for ${key}`);
            return {
              key,
              size: object.bytes.byteLength,
              sha256: sha256(object.bytes),
              contentType: object.contentType,
              cacheControl: object.cacheControl,
            };
          })
        );

        const mediaDry = await runMedia(['--target', 'v1-staging', '--dry-run']);
        expect(mediaDry.exitCode).toBe(0);
        expect(mediaDry.result.status).toBe('ok');
        expect(mediaDry.result.digest).toBe(mediaDigest);
        expect(mediaDry.result.counts?.referenced).toBe(expectedKeys.length);
        expect(mediaDry.result.counts?.missing).toBe(0);
        expect(mediaDry.result.counts?.missingDestination).toBe(expectedKeys.length);
        expect(mediaDry.result.counts?.conflicting).toBe(0);
        expect(destinationStore.objects.size).toBe(0);

        const mediaGate = {
          gate: NON_PRODUCTION_GATE_KIND,
          action: NON_PRODUCTION_MEDIA_ACTION,
          environment: 'v1-staging',
          recordId: 'media-reconcile-record-0001',
          deadline: new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString(),
          inventoryDigest: mediaDigest,
          direction: directionBinding(),
          approval: {
            status: 'approved',
            approver: 'jeius',
            approvedAt: new Date(now.getTime() - 60 * 1000).toISOString(),
            expiresAt: new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
          },
          backupEvidence: {
            source: ['evidence/source-backup-0001'],
            destination: ['evidence/destination-backup-0001'],
          },
        };
        const mediaApply = await runMedia(['--target', 'v1-staging', '--apply'], mediaGate);
        expect(mediaApply.exitCode).toBe(0);
        expect(mediaApply.result.status).toBe('ok');
        expect(mediaApply.result.digest).toBe(mediaDigest);
        expect(mediaApply.result.counts?.referenced).toBe(expectedKeys.length);
        expect(mediaApply.result.counts?.copied).toBe(expectedKeys.length);
        expect(mediaApply.result.counts?.verified).toBe(expectedKeys.length);
        expect(mediaApply.result.counts?.identical).toBe(0);
        expect(mediaApply.result.counts?.missing).toBe(0);
        expect(mediaApply.result.counts?.missingDestination).toBe(expectedKeys.length);
        expect(mediaApply.result.counts?.conflicting).toBe(0);

        expect([...destinationStore.objects.keys()].sort()).toEqual(expectedKeys);
        expect(destinationStore.puts.sort()).toEqual(expectedKeys);
        for (const key of expectedKeys) {
          const sourceObject = sourceStore.objects.get(key);
          const destinationObject = destinationStore.objects.get(key);
          expect(sourceObject).toBeDefined();
          expect(destinationObject).toBeDefined();
          if (!sourceObject || !destinationObject) continue;
          expect(sha256(destinationObject.bytes)).toBe(sha256(sourceObject.bytes));
          expect(destinationObject.bytes).toEqual(sourceObject.bytes);
          expect(destinationObject.contentType).toBe(sourceObject.contentType);
          expect(destinationObject.cacheControl).toBe(sourceObject.cacheControl);
        }
        for (const extraKey of KEYS.extras) {
          expect(destinationStore.objects.has(extraKey)).toBe(false);
        }
        expect(sourceStore.puts).toEqual([]);
        expect([...sourceStore.objects.keys()].sort()).toEqual(
          [...sourceStoreBefore.keys()].sort()
        );
        for (const [key, value] of sourceStoreBefore) {
          expect(sourceStore.objects.get(key)?.bytes).toEqual(value.bytes);
        }

        const mediaSourceKeys = new Set(sourceStore.objects.keys());
        for (const key of expectedKeys) {
          expect(mediaSourceKeys.has(key)).toBe(true);
        }
        const { mediaReadUrl } = await import('@sevendays/types');
        const siteOrigin = 'https://sevendays-v1-staging-landing.sevendays-nonprod.workers.dev';
        const adminOrigin = 'https://sevendays-v1-staging-admin.sevendays-nonprod.workers.dev';
        const renderUrls = (entities: Awaited<ReturnType<typeof readSelectorEntities>>) => ({
          logo: mediaReadUrl(siteOrigin, { kind: 'site-logo' }),
          adminLogo: mediaReadUrl(adminOrigin, { kind: 'site-logo' }),
          gallery: entities.galleryPhotos.map((id) =>
            mediaReadUrl(siteOrigin, { kind: 'gallery-photo', id })
          ),
          branches: entities.branches.map((id) =>
            mediaReadUrl(siteOrigin, { kind: 'branch-cover', id })
          ),
          studioServices: entities.studioServices.map((id) =>
            mediaReadUrl(siteOrigin, { kind: 'service-cover', id })
          ),
          reelFrames: entities.homeReelFrames.map((id) =>
            mediaReadUrl(siteOrigin, { kind: 'home-reel-frame', id })
          ),
          packages: entities.servicePackages.map((id) => ({
            default: mediaReadUrl(siteOrigin, { kind: 'package-cover', id }),
            width800: mediaReadUrl(siteOrigin, { kind: 'package-cover', id, width: 800 }),
            width1600: mediaReadUrl(siteOrigin, { kind: 'package-cover', id, width: 1600 }),
            width2400: mediaReadUrl(siteOrigin, { kind: 'package-cover', id, width: 2400 }),
          })),
        });
        const sourceRendered = renderUrls(await readSelectorEntities(sourceClient));
        const targetRendered = renderUrls(await readSelectorEntities(targetClient));
        expect(targetRendered).toEqual(sourceRendered);
        expect(targetRendered.logo).toBe(`${siteOrigin}/media/site-logo`);
        expect(targetRendered.gallery).toContain(
          `${siteOrigin}/media/gallery-photo/${IDS.photoActive}`
        );
        expect(targetRendered.reelFrames).toContain(
          `${siteOrigin}/media/home-reel-frame/${IDS.reelGallery}`
        );
        expect(targetRendered.packages).toContainEqual({
          default: `${siteOrigin}/media/package-cover/${IDS.packageDerivedOriginal}`,
          width800: `${siteOrigin}/media/package-cover/${IDS.packageDerivedOriginal}?width=800`,
          width1600: `${siteOrigin}/media/package-cover/${IDS.packageDerivedOriginal}?width=1600`,
          width2400: `${siteOrigin}/media/package-cover/${IDS.packageDerivedOriginal}?width=2400`,
        });
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    });

    it('classifies predecessor configuration failures as configuration_error with redacted detail before any IO', async () => {
      const validSource = 'postgres://syntheticuser:syntheticpass@localhost:5432/syntheticdb';
      const validDestination =
        'postgres://syntheticuser:syntheticpass@localhost:5432/syntheticdestination';
      const cases: Array<{
        name: string;
        overrides: Record<string, string>;
        errorCode?: string;
        detail: string;
      }> = [
        {
          name: 'malformed URL',
          overrides: { NON_PROD_SOURCE_DATABASE_URL: 'synthetic not a valid url' },
          detail: 'source database URL is invalid',
        },
        {
          name: 'wrong protocol',
          overrides: {
            NON_PROD_SOURCE_DATABASE_URL:
              'http://syntheticuser:syntheticpass@localhost:5432/syntheticdb',
          },
          detail: 'source database URL must use postgres:// or postgresql://',
        },
        {
          name: 'missing host',
          overrides: {
            NON_PROD_SOURCE_DATABASE_URL:
              'postgres://syntheticuser:syntheticpass@:5432/syntheticdb',
          },
          detail: 'source database URL is invalid',
        },
        {
          name: 'missing user',
          overrides: {
            NON_PROD_SOURCE_DATABASE_URL: 'postgres://:syntheticpass@localhost:5432/syntheticdb',
          },
          detail: 'source database URL must include an explicit host, user, password, and database',
        },
        {
          name: 'missing password',
          overrides: {
            NON_PROD_SOURCE_DATABASE_URL: 'postgres://syntheticuser@localhost:5432/syntheticdb',
          },
          detail: 'source database URL must include an explicit host, user, password, and database',
        },
        {
          name: 'missing database',
          overrides: {
            NON_PROD_SOURCE_DATABASE_URL: 'postgres://syntheticuser:syntheticpass@localhost:5432/',
          },
          detail: 'source database URL must include an explicit host, user, password, and database',
        },
        {
          name: 'invalid port',
          overrides: {
            NON_PROD_SOURCE_DATABASE_URL:
              'postgres://syntheticuser:syntheticpass@localhost:0/syntheticdb',
          },
          detail: 'source database URL has an invalid port',
        },
        {
          name: 'session pooler required',
          overrides: {
            NON_PROD_SOURCE_DATABASE_URL:
              'postgres://syntheticuser:syntheticpass@db.example.test:6543/syntheticdb',
          },
          errorCode: 'session_pooler_required',
          detail: 'source database connection must use the session pooler (port 5432)',
        },
        {
          name: 'malformed destination URL',
          overrides: {
            NON_PROD_SOURCE_DATABASE_URL: validSource,
            NON_PROD_DESTINATION_DATABASE_URL: 'synthetic not a valid url',
          },
          detail: 'destination database URL is invalid',
        },
      ];
      for (const testCase of cases) {
        const run = await runCarry(
          'dry-run',
          baseDbEnv(validSource, validDestination, testCase.overrides)
        );
        expect(run.code, testCase.name).toBe(1);
        expect(run.result, testCase.name).toMatchObject({
          mode: 'dry-run',
          environment: 'v1-staging',
          status: 'error',
          errorCode: testCase.errorCode ?? 'configuration_error',
          detail: testCase.detail,
        });
        expect(run.stdout, testCase.name).not.toContain('syntheticuser');
        expect(run.stdout, testCase.name).not.toContain('syntheticpass');
        expect(run.stdout, testCase.name).not.toContain('db.example.test');
        for (const forbidden of forbiddenValues()) {
          expect(run.stdout, testCase.name).not.toContain(forbidden);
          expect(run.stderr, testCase.name).not.toContain(forbidden);
        }
        expect(run.stderr, testCase.name).not.toContain('BEGIN CERTIFICATE');
      }
    });

    it('requires a validated independently pinned Staging inventory before any database IO', async () => {
      const validSource = 'postgres://syntheticuser:syntheticpass@localhost:5432/syntheticdb';
      const validDestination =
        'postgres://syntheticuser:syntheticpass@localhost:5432/syntheticdestination';
      const baseEnv = baseDbEnv(validSource, validDestination);
      const script = await loadTransferModule();
      const tempDir = await mkdtemp(path.join(tmpdir(), 'sevendays-np-carry-inventory-errors-'));
      try {
        const invalidJson = path.join(tempDir, 'invalid.json');
        await writeFile(invalidJson, '{not-json', 'utf8');
        const wrongEnvironment = path.join(tempDir, 'development.json');
        await writeFile(
          wrongEnvironment,
          JSON.stringify({
            ...stagingInventory(),
            id: 'synthetic-inventory-development-001',
            environment: 'development',
          }),
          'utf8'
        );
        const wrongBucket = path.join(tempDir, 'wrong-bucket.json');
        await writeFile(
          wrongBucket,
          JSON.stringify({ ...stagingInventory(), bucket: 'sevendays-dev-media' }),
          'utf8'
        );

        const withOverrides = (overrides: Record<string, string | undefined>) => {
          const env = { ...baseEnv };
          for (const [key, value] of Object.entries(overrides)) {
            if (value === undefined) delete env[key];
            else env[key] = value;
          }
          return env;
        };

        const runZero = async (env: Record<string, string | undefined>) => {
          let sourceCalls = 0;
          let targetCalls = 0;
          const outcome = await script.runCli(['--dry-run'], {
            env,
            createSourceClient: async () => {
              sourceCalls += 1;
              throw new Error('unexpected source client');
            },
            createTargetReadClient: async () => {
              targetCalls += 1;
              throw new Error('unexpected target client');
            },
          });
          expect(sourceCalls).toBe(0);
          expect(targetCalls).toBe(0);
          return outcome;
        };

        const missing = await runZero(withOverrides({ NON_PROD_INVENTORY_FILE: undefined }));
        expect(missing.exitCode).toBe(1);
        expect(missing.result).toMatchObject({
          status: 'error',
          errorCode: 'configuration_error',
        });
        expect(missing.result.detail).toContain('NON_PROD_INVENTORY_FILE');

        const invalid = await runZero(withOverrides({ NON_PROD_INVENTORY_FILE: invalidJson }));
        expect(invalid.exitCode).toBe(1);
        expect(invalid.result).toMatchObject({
          status: 'error',
          errorCode: 'configuration_error',
        });
        expect(invalid.result.detail).toContain('NON_PROD_INVENTORY_FILE');

        for (const inventoryFile of [wrongEnvironment, wrongBucket]) {
          const rejected = await runZero(withOverrides({ NON_PROD_INVENTORY_FILE: inventoryFile }));
          expect(rejected.exitCode).toBe(1);
          expect(rejected.result).toMatchObject({
            status: 'error',
            errorCode: 'inventory_validation_failed',
          });
        }

        const projectDrift = await runZero(
          withOverrides({ NON_PROD_DESTINATION_PROJECT_REF: 'thirdprojectref00001' })
        );
        expect(projectDrift.exitCode).toBe(1);
        expect(projectDrift.result.status).toBe('blocked');
        expect(blockerCodes(projectDrift.result)).toContain(
          'inventory_destination_project_mismatch'
        );

        const accountDrift = await runZero(
          withOverrides({
            NON_PROD_DESTINATION_MEDIA_ACCOUNT_ID: 'cccccccccccccccccccccccccccccccc',
          })
        );
        expect(accountDrift.exitCode).toBe(1);
        expect(accountDrift.result.status).toBe('blocked');
        expect(blockerCodes(accountDrift.result)).toContain(
          'inventory_destination_account_mismatch'
        );

        const bucketDrift = await runZero(
          withOverrides({ NON_PROD_DESTINATION_MEDIA_BUCKET: 'sevendays-dev-media' })
        );
        expect(bucketDrift.exitCode).toBe(1);
        expect(bucketDrift.result.status).toBe('blocked');
        expect(blockerCodes(bucketDrift.result)).toEqual(
          expect.arrayContaining([
            'destination_bucket_not_allowed',
            'inventory_destination_bucket_mismatch',
          ])
        );
        for (const outcome of [missing, invalid, projectDrift, accountDrift, bucketDrift]) {
          expect(JSON.stringify(outcome.result)).not.toContain(tempDir);
        }
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    it('preserves predecessor SafeError classification and detail without trusting arbitrary errors', async () => {
      const validSource = 'postgres://syntheticuser:syntheticpass@localhost:5432/syntheticdb';
      const validDestination =
        'postgres://syntheticuser:syntheticpass@localhost:5432/syntheticdestination';
      const script = await loadTransferModule();
      const helpers = await loadV1CarryHelpers();
      const env = baseDbEnv(validSource, validDestination);
      const predecessorError = new helpers.SafeError(
        'unsafe_identifier_refused',
        'synthetic unsafe identifier diagnostic'
      );
      const classified = await script.runCli(['--dry-run'], {
        env,
        createSourceClient: async () => {
          throw predecessorError;
        },
      });
      expect(classified.exitCode).toBe(1);
      expect(classified.result).toMatchObject({
        status: 'error',
        errorCode: 'unsafe_identifier_refused',
        detail: 'synthetic unsafe identifier diagnostic',
      });

      const arbitrary = await script.runCli(['--dry-run'], {
        env,
        createSourceClient: async () => {
          throw new Error('arbitrary untrusted diagnostic text');
        },
      });
      expect(arbitrary.exitCode).toBe(1);
      expect(arbitrary.result).toMatchObject({
        status: 'error',
        errorCode: 'source_connection_failed',
      });
      expect(arbitrary.result.detail).toBeUndefined();
      const arbitraryOutput = JSON.stringify(arbitrary.result);
      expect(arbitraryOutput).not.toContain('arbitrary untrusted diagnostic text');
    });

    it('rejects missing, combined and old modes and never reads .env or predecessor env fallback', async () => {
      const bootstrap = await createPair('none');
      try {
        for (const args of [
          [],
          ['--retire-demo-access'],
          ['--target', 'v1-staging', '--dry-run'],
          ['--dry-run', '--apply'],
          ['--dry-run', '--dry-run'],
          ['--apply', '--unknown'],
        ]) {
          const run = await runCarryArgs(
            args,
            baseDbEnv(bootstrap.source.url, bootstrap.target.url)
          );
          expect(run.code).toBe(1);
          expect(run.result?.status).toBe('error');
          expect(run.result?.errorCode).toBe('usage_error');
          expectSanitized(run, forbiddenValues());
        }

        const tempDir = await mkdtemp(path.join(tmpdir(), 'sevendays-np-carry-env-'));
        try {
          const fakeSource = 'postgresql://fake-user:fake-pass@localhost:54329/fake';
          await writeFile(
            path.join(tempDir, '.env'),
            [
              `NON_PROD_SOURCE_DATABASE_URL=${fakeSource}`,
              'NON_PROD_SOURCE_DATABASE_CA_FILE=/fake/ca.pem',
              `NON_PROD_SOURCE_PROJECT_REF=${SOURCE_REF}`,
            ].join('\n'),
            'utf8'
          );
          const noEnv = await runCarryArgs(['--dry-run'], {}, { cwd: tempDir });
          expect(noEnv.code).toBe(1);
          expect(noEnv.result?.status).toBe('error');
          expect(noEnv.result?.errorCode).toBe('configuration_error');
          expect(noEnv.stdout).not.toContain(fakeSource);
          expect(noEnv.stdout).not.toContain('fake-pass');

          const legacyFallback = await runCarryArgs(
            ['--dry-run'],
            {
              V1_DB_SOURCE_DATABASE_URL: fakeSource,
              V1_DB_TARGET_DATABASE_URL: fakeSource,
              V1_DB_SOURCE_CA_FILE: '/fake/source-ca.pem',
              V1_DB_TARGET_CA_FILE: '/fake/target-ca.pem',
              V1_DB_SOURCE_PROJECT_REF: SOURCE_REF,
              V1_DB_DESTINATION_PROJECT_REF: DESTINATION_REF,
            },
            { cwd: tempDir }
          );
          expect(legacyFallback.code).toBe(1);
          expect(legacyFallback.result?.status).toBe('error');
          expect(legacyFallback.result?.errorCode).toBe('configuration_error');
          expect(legacyFallback.stdout).not.toContain(fakeSource);
        } finally {
          await rm(tempDir, { recursive: true, force: true });
        }
      } finally {
        const pending = openedDatabases.splice(0);
        for (const db of pending) {
          await dropFixtureDb(db.baseUrl, db);
        }
      }
    });
  }
);
