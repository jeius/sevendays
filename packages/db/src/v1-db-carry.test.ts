import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { defaultMigrationsFolder, migrateDatabase } from './migrate.js';
import {
  type CatalogColumnRow,
  type SchemaSnapshot,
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

const CARRY_SCRIPT = fileURLToPath(new URL('../scripts/v1-db-carry.mjs', import.meta.url));
const CARRY_MODULE_URL = pathToFileURL(CARRY_SCRIPT).href;

const SOURCE_REF = 'teaserref0000000001';
const DEST_REF = 'destref00000000002';
const SOURCE_MEDIA = { accountId: 'acct-teaser-0001', bucket: 'sevendays-media-teaser' };
const DEST_MEDIA = { accountId: 'acct-dest-0002', bucket: 'sevendays-media-dest' };

const STAFF_USER_ID = 'staff-user-0001';
const STAFF_EMAIL = 'synthetic.staff@example.test';
const STAFF_NAME = 'Synthetic Staff';
const STAFF_PASSWORD_HASH = '$argon2id$synthetic-password-hash-not-a-real-credential-0001';
const STAFF_CREDENTIAL_ID = 'cred-row-0001';
const STAFF_PROVIDER_ACCOUNT_ID = 'provider-account-0001';

const DEMO_USER_ID = 'demo-user-0001';
const DEMO_EMAIL = 'demo.user@example.test';
const DEMO_CREDENTIAL_ID = 'demo-cred-0001';
const DEMO_PROVIDER_ACCOUNT_ID = 'demo-provider-account-0001';
const DEMO_SESSION_ID = 'demo-session-0001';
const SMOKE_USER_ID = 'smoke-staff-0001';
const SMOKE_EMAIL = 'smoke.staff@example.test';
const SMOKE_CREDENTIAL_ID = 'smoke-cred-0001';
const SMOKE_SESSION_ID = 'smoke-session-0001';

const UUID = {
  branch: '11111111-1111-4111-8111-111111111111',
  printSize: '22222222-2222-4222-8222-222222222222',
  attire: '33333333-3333-4333-8333-333333333333',
  addon: '44444444-4444-4444-8444-444444444444',
  studioService: '55555555-5555-4555-8555-555555555555',
  servicePackage: '66666666-6666-4666-8666-666666666666',
  branchStudio: '77777777-7777-4777-8777-777777777777',
  studioAddon: '88888888-8888-4888-8888-888888888888',
  frame: '99999999-9999-4999-8999-999999999999',
  inclusion: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  inclusionAttire: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  galleryCategory: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  galleryPhoto: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  testimonial: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  siteSettings: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
  reelFrame: '12121212-1212-4121-8121-121212121212',
  destinationBranch: '23232323-2323-4232-8232-232323232323',
  submission: '34343434-3434-4343-8343-343434343434',
  appointment: '45454545-4545-4454-8545-454545454545',
  appointmentAddon: '56565656-5656-4565-8565-565656565656',
  sourceVerification: '67676767-6767-4676-8676-676767676767',
  sourceAudit: '78787878-7878-4787-8787-787878787878',
};

const ALL_PUBLIC_TABLES = [
  'account',
  'addon_services',
  'appointment_addon_services',
  'appointments',
  'attires',
  'audit_log',
  'branch_studio_services',
  'branches',
  'frames',
  'gallery_categories',
  'gallery_photos',
  'home_reel_frames',
  'home_reel_settings',
  'images',
  'package_inclusion_attires',
  'package_inclusions',
  'print_sizes',
  'rate_limit',
  'service_packages',
  'session',
  'site_settings',
  'studio_service_addon_services',
  'studio_services',
  'testimonial_submissions',
  'testimonials',
  'user',
  'verification',
];

type PgClient = ReturnType<typeof postgres>;
type ReadOnlyCarryClient = {
  (strings: TemplateStringsArray, ...args: unknown[]): Promise<Array<Record<string, unknown>>>;
  unsafe: (...args: unknown[]) => Promise<Array<Record<string, unknown>>>;
  end: (...args: unknown[]) => Promise<void>;
};
type CarryScriptModule = {
  createReadOnlySourceClient: (options: {
    connectionString: string;
    ca: string;
  }) => Promise<ReadOnlyCarryClient>;
  wrapReadOnlyTransactionClient: (client: PgClient) => ReadOnlyCarryClient;
  assertSessionPoolerEndpoint: (connection: { host: string; port: number }, label: string) => void;
};
type Blocker = { code: string; count?: number; table?: string };
type CarryResult = {
  mode?: string;
  status?: string;
  errorCode?: string;
  causeCode?: string;
  detail?: string;
  blockers?: Blocker[];
  decision?: string;
  appliedMigrations?: number;
  schemaVerified?: boolean;
  verified?: boolean;
  transferredStaffPreserved?: boolean;
  smokeIdentityPreserved?: boolean;
  counts?: {
    outOfScopeDependencies?: { total: number; byTable: Record<string, number> };
    demoInventory?: Record<string, number>;
    collisions?: Record<string, number>;
  };
  plan?: {
    counts: {
      journals: { sourceEntries: number; targetEntries: number; pendingMigrations: number };
      outOfScopeDependencies: { total: number; byTable: Record<string, number> };
      demoInventory: Record<string, number>;
      collisions: Record<string, number>;
      tableRows: Record<string, number>;
    };
    decisions: Record<string, unknown>;
    blockers: Blocker[];
  };
  targetJournal?: {
    entries: number;
    state: string;
    pendingMigrations: number;
    revision: string | null;
  } | null;
  carried?: {
    tableCount: number;
    tableRows: Record<string, number>;
    totalRows: number;
    staffUsersCopied: number;
    credentialsCopied: number;
    sessionsCopied: number;
    verificationCopied: number;
    auditCopied: number;
    rateLimitCopied: number;
    outOfScopeDisposed: { appointments: number; appointment_addon_services: number };
    outOfScopeDisposedTotal: number;
  };
  removed?: { users: number; credentials: number; sessions: number };
  remaining?: { users: number; credentials: number; sessions: number };
};
type AuditRun = { code: number | null; stdout: string; stderr: string; result: CarryResult | null };
type FixtureDb = { name: string; url: string; baseUrl: string };
type GateRecord = Record<string, unknown>;

const openedDatabases: FixtureDb[] = [];
let gateDir = '';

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

function withHost(url: string, host: string): string {
  const parsed = new URL(url);
  parsed.hostname = host;
  return parsed.toString();
}

function withHostPort(url: string, host: string, port: string): string {
  const parsed = new URL(url);
  parsed.hostname = host;
  parsed.port = port;
  return parsed.toString();
}

async function openPlain(url: string): Promise<PgClient> {
  return postgres(url, { prepare: false, max: 1, onnotice: () => {} });
}

async function loadCarryModule(): Promise<CarryScriptModule> {
  return (await import(/* @vite-ignore */ CARRY_MODULE_URL)) as CarryScriptModule;
}

async function createPrefixFolder(count: number): Promise<{
  folder: string;
  cleanup: () => Promise<void>;
}> {
  const folder = await mkdtemp(path.join(tmpdir(), 'sevendays-v1-carry-migrations-'));
  const metaDir = path.join(folder, 'meta');
  await mkdir(metaDir, { recursive: true });
  const journal = JSON.parse(
    await readFile(path.join(defaultMigrationsFolder, 'meta', '_journal.json'), 'utf8')
  ) as { version: string; dialect: string; entries: { tag: string }[] };
  const entries = journal.entries.slice(0, count);
  for (const entry of entries) {
    await cp(
      path.join(defaultMigrationsFolder, `${entry.tag}.sql`),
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

async function createFixtureDb(
  baseUrl: string,
  migrations: 'current' | number
): Promise<FixtureDb> {
  const name = `v1_carry_${randomBytes(8).toString('hex')}`;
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
    if (migrations === 'current') {
      await migrateDatabase(db.url);
    } else {
      const prefix = await createPrefixFolder(migrations);
      try {
        await migrateDatabase(db.url, { migrationsFolder: prefix.folder });
      } finally {
        await prefix.cleanup();
      }
    }
  } catch (error) {
    await dropFixtureDb(baseUrl, db);
    throw error;
  }
  return db;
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
  targetMigrations: 'current' | number = 'current'
): Promise<{ source: FixtureDb; target: FixtureDb }> {
  const fixtures = requireFixtures();
  const source = await createFixtureDb(fixtures.sourceBaseUrl, 'current');
  const target = await createFixtureDb(fixtures.targetBaseUrl, targetMigrations);
  return { source, target };
}

async function runCarry(
  mode: string,
  envOverrides: Record<string, string | undefined>
): Promise<AuditRun> {
  const env: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (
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
    const child = spawn(process.execPath, [CARRY_SCRIPT, `--${mode}`], {
      env,
      cwd: path.dirname(CARRY_SCRIPT),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 30_000);
    child.stdout.on('data', (chunk: Buffer | string) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let result: CarryResult | null = null;
      try {
        result = JSON.parse(stdout) as CarryResult;
      } catch {
        result = null;
      }
      resolve({ code, stdout, stderr, result });
    });
  });
}

function directionBinding(swapped = false) {
  if (!swapped) {
    return {
      sourceProjectRef: SOURCE_REF,
      destinationProjectRef: DEST_REF,
      sourceMedia: { ...SOURCE_MEDIA },
      destinationMedia: { ...DEST_MEDIA },
    };
  }
  return {
    sourceProjectRef: DEST_REF,
    destinationProjectRef: SOURCE_REF,
    sourceMedia: { ...DEST_MEDIA },
    destinationMedia: { ...SOURCE_MEDIA },
  };
}

function validGateU(
  overrides: {
    direction?: unknown;
    targetPreUpgrade?: unknown;
    targetPostUpgrade?: unknown;
    evidence?: unknown;
    [key: string]: unknown;
  } = {}
): GateRecord {
  return {
    gate: 'U',
    scope: 'schema_only',
    recordId: 'gate-u-record-0001',
    approvedAt: '2026-12-23T00:00:00.000Z',
    direction: directionBinding(),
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
    evidence: {
      previewResults: ['evidence/preview-db-0001'],
      backups: ['evidence/backup-source-0001', 'evidence/backup-target-0001'],
    },
    ...overrides,
  };
}

function validGateB(
  overrides: {
    direction?: unknown;
    targetState?: unknown;
    evidence?: unknown;
    dispositions?: unknown;
    operationalDependentsDisposition?: {
      appointments?: number;
      appointment_addon_services?: number;
    };
    retirementConfirmation?: {
      userIds?: string[];
      credentialIds?: string[];
      sessionIds?: string[];
      operationalDependents?: number;
    };
    [key: string]: unknown;
  } = {}
): GateRecord {
  const baseRetirement = {
    userIds: [DEMO_USER_ID],
    credentialIds: [DEMO_CREDENTIAL_ID],
    sessionIds: [DEMO_SESSION_ID],
    operationalDependents: 0,
  };
  const retirementConfirmation = overrides.retirementConfirmation
    ? {
        userIds: overrides.retirementConfirmation.userIds ?? baseRetirement.userIds,
        credentialIds:
          overrides.retirementConfirmation.credentialIds ?? baseRetirement.credentialIds,
        sessionIds: overrides.retirementConfirmation.sessionIds ?? baseRetirement.sessionIds,
        operationalDependents: overrides.retirementConfirmation.operationalDependents ?? 0,
      }
    : baseRetirement;
  const operationalDependentsDisposition = {
    appointments: overrides.operationalDependentsDisposition?.appointments ?? 0,
    appointment_addon_services:
      overrides.operationalDependentsDisposition?.appointment_addon_services ?? 0,
  };
  const {
    retirementConfirmation: _ignoredRetirement,
    operationalDependentsDisposition: _ignoredDisposition,
    ...rest
  } = overrides;
  return {
    gate: 'B',
    scope: 'data_media_retirement',
    recordId: 'gate-b-record-0001',
    approvedAt: '2026-12-23T01:00:00.000Z',
    direction: directionBinding(),
    targetState: {
      state: 'exact_current',
      journalRevision: '0020',
      pendingMigrations: 0,
    },
    evidence: {
      previewResults: ['evidence/preview-db-0002', 'evidence/preview-media-0002'],
      backups: ['evidence/backup-source-0002', 'evidence/backup-target-0002'],
    },
    dispositions: {
      smokeIdentity: 'evidence/smoke-identity-disposition-0001',
      demoAccess: 'evidence/demo-access-disposition-0001',
    },
    media: {
      preview: { referencedKeyCount: 0, danglingReferenceCount: 0 },
      danglingRuling: null,
    },
    operationalDependentsDisposition,
    retirementConfirmation,
    ...rest,
  };
}

async function writeGateRecord(name: string, record: GateRecord): Promise<string> {
  const file = path.join(gateDir, `${name}-${randomBytes(4).toString('hex')}.json`);
  await writeFile(file, JSON.stringify(record), 'utf8');
  return file;
}

function baseScriptEnv(
  sourceUrl: string,
  targetUrl: string,
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  const fixtures = requireFixtures();
  return {
    V1_DB_SOURCE_DATABASE_URL: sourceUrl,
    V1_DB_TARGET_DATABASE_URL: targetUrl,
    V1_DB_SOURCE_CA_FILE: fixtures.sourceCaFile,
    V1_DB_TARGET_CA_FILE: fixtures.targetCaFile,
    V1_DB_SOURCE_PROJECT_REF: SOURCE_REF,
    V1_DB_DESTINATION_PROJECT_REF: DEST_REF,
    V1_DB_SOURCE_PROVIDER_PROJECT_REF: SOURCE_REF,
    V1_DB_DESTINATION_PROVIDER_PROJECT_REF: DEST_REF,
    V1_DB_SOURCE_OBSERVED_POOLER_USERNAME: `postgres.${SOURCE_REF}`,
    V1_DB_DESTINATION_OBSERVED_POOLER_USERNAME: `postgres.${DEST_REF}`,
    V1_DB_SOURCE_MEDIA_ACCOUNT_ID: SOURCE_MEDIA.accountId,
    V1_DB_SOURCE_MEDIA_BUCKET: SOURCE_MEDIA.bucket,
    V1_DB_DESTINATION_MEDIA_ACCOUNT_ID: DEST_MEDIA.accountId,
    V1_DB_DESTINATION_MEDIA_BUCKET: DEST_MEDIA.bucket,
    V1_DB_STAFF_SELECTOR: STAFF_EMAIL,
    V1_DB_SMOKE_IDENTITY_USER_ID: SMOKE_USER_ID,
    ...overrides,
  };
}

function blockerCodes(result: CarryResult | null): string[] {
  return (result?.blockers ?? []).map((blocker) => blocker.code);
}

function blockedHas(result: CarryResult | null, code: string): boolean {
  return blockerCodes(result).includes(code);
}

async function insertCatalogRows(client: PgClient): Promise<void> {
  await client`
    insert into branches (id, name, address, phone)
    values (${UUID.branch}, 'Synthetic Branch', '1 Synthetic Way', '555-0100')
  `;
  await client`
    insert into print_sizes (id, code, description)
    values (${UUID.printSize}, 'SYNTH-8R', 'Synthetic print size')
  `;
  await client`
    insert into attires (id, name) values (${UUID.attire}, 'Synthetic Attire')
  `;
  await client`
    insert into addon_services (id, name, description, price_cents)
    values (${UUID.addon}, 'Synthetic Add-on', 'Synthetic add-on', 1000)
  `;
  await client`
    insert into studio_services (id, name, description, price_cents, cover_image_key)
    values (${UUID.studioService}, 'Synthetic Studio Service', 'Synthetic studio service', 2000, 'covers/synthetic-studio.jpg')
  `;
  await client`
    insert into service_packages (id, name, description, slug, price_cents, duration_minutes)
    values (${UUID.servicePackage}, 'Synthetic Package', 'Synthetic package', 'synthetic-package', 3000, 60)
  `;
  await client`
    insert into branch_studio_services (id, branch_id, studio_service_id)
    values (${UUID.branchStudio}, ${UUID.branch}, ${UUID.studioService})
  `;
  await client`
    insert into studio_service_addon_services (id, studio_service_id, addon_service_id)
    values (${UUID.studioAddon}, ${UUID.studioService}, ${UUID.addon})
  `;
  await client`
    insert into frames (id, service_package_id, frame_number)
    values (${UUID.frame}, ${UUID.servicePackage}, 1)
  `;
  await client`
    insert into package_inclusions (id, service_package_id, kind, quantity, print_size_id, frame_id, description, position)
    values (${UUID.inclusion}, ${UUID.servicePackage}, 'framed_picture', 1, ${UUID.printSize}, ${UUID.frame}, 'Synthetic inclusion', 1)
  `;
  await client`
    insert into package_inclusion_attires (id, inclusion_id, attire_id, position)
    values (${UUID.inclusionAttire}, ${UUID.inclusion}, ${UUID.attire}, 1)
  `;
  await client`
    insert into gallery_categories (id, name, position)
    values (${UUID.galleryCategory}, 'Synthetic Category', 1)
  `;
  await client`
    insert into gallery_photos (id, r2_key, title, caption, category_id, position)
    values (${UUID.galleryPhoto}, 'gallery/synthetic-photo-key', 'Synthetic Photo', 'Synthetic caption', ${UUID.galleryCategory}, 1)
  `;
  await client`
    insert into testimonials (id, quote, person, position)
    values (${UUID.testimonial}, 'Synthetic quote', 'Synthetic Person', 1)
  `;
  await client`
    insert into site_settings (id, logo_image_key, brand_name, brand_tagline, home_title, contact_email)
    values (${UUID.siteSettings}, 'site/synthetic-logo.png', 'Synthetic Brand', 'Synthetic tagline', 'Synthetic Home', 'contact@example.test')
  `;
  await client`
    insert into home_reel_frames (id, position, gallery_photo_id)
    values (${UUID.reelFrame}, 1, ${UUID.galleryPhoto})
  `;
  await client`
    insert into home_reel_settings (id, rotation_enabled) values (1, true)
  `;
  await client`
    insert into images (image_key, purpose, status, original_key, width, height, renditions)
    values ('covers/synthetic-package-key', 'package-cover', 'derived', 'covers/synthetic-original.jpg', 1200, 800, ${JSON.stringify([{ key: 'covers/synthetic-package-key.webp', width: 600, height: 400 }])}::jsonb)
  `;
}

async function insertUser(
  client: PgClient,
  options: {
    id: string;
    email: string;
    name?: string;
    role?: string | null;
    banned?: boolean;
    emailVerified?: boolean;
  }
): Promise<void> {
  await client`
    insert into "user" (id, name, email, email_verified, role, banned)
    values (
      ${options.id},
      ${options.name ?? 'Synthetic Staff'},
      ${options.email},
      ${options.emailVerified ?? true},
      ${options.role === undefined ? 'admin' : options.role},
      ${options.banned ?? false}
    )
  `;
}

async function insertCredential(
  client: PgClient,
  options: {
    id: string;
    userId: string;
    accountId: string;
    password: string | null;
    providerId?: string;
  }
): Promise<void> {
  await client`
    insert into account (id, account_id, provider_id, user_id, password, created_at, updated_at)
    values (
      ${options.id},
      ${options.accountId},
      ${options.providerId ?? 'credential'},
      ${options.userId},
      ${options.password},
      now(),
      now()
    )
  `;
}

async function insertSelectedStaff(client: PgClient): Promise<void> {
  await insertUser(client, {
    id: STAFF_USER_ID,
    email: STAFF_EMAIL,
    name: STAFF_NAME,
    role: 'admin',
    banned: false,
    emailVerified: true,
  });
  await insertCredential(client, {
    id: STAFF_CREDENTIAL_ID,
    userId: STAFF_USER_ID,
    accountId: STAFF_PROVIDER_ACCOUNT_ID,
    password: STAFF_PASSWORD_HASH,
  });
}

async function insertSourceNoise(client: PgClient): Promise<void> {
  await insertUser(client, {
    id: 'other-staff-0001',
    email: 'other.staff@example.test',
    name: 'Other Staff',
    role: 'staff',
    banned: false,
  });
  await insertCredential(client, {
    id: 'other-cred-0001',
    userId: 'other-staff-0001',
    accountId: 'other-provider-account-0001',
    password: 'other-synthetic-password-hash',
  });
  await client`
    insert into session (id, expires_at, token, user_id, updated_at)
    values ('src-session-0001', now() + interval '1 day', 'src-session-token-0001', ${STAFF_USER_ID}, now())
  `;
  await client`
    insert into verification (id, identifier, value, expires_at)
    values (${UUID.sourceVerification}, 'synthetic-verify', 'synthetic-verification-value', now() + interval '1 day')
  `;
  await client`
    insert into audit_log (id, actor_id, actor_email, entity, entity_id, action, summary, request_id)
    values (${UUID.sourceAudit}, ${STAFF_USER_ID}, ${STAFF_EMAIL}, 'testimonial', 'synthetic-entity', 'synthetic-action', 'synthetic summary', 'req-synthetic-0001')
  `;
  await client`
    insert into rate_limit (id, key, count, last_request)
    values ('src-rate-0001', 'synthetic-rate-key', 3, 123456789)
  `;
  await client`
    insert into appointments (id, branch_id, service_package_id, customer_name, customer_email, customer_phone, scheduled_at, status, kind, booked_price_cents)
    values (${UUID.appointment}, ${UUID.branch}, ${UUID.servicePackage}, 'Synthetic Customer', 'customer@example.test', '555-0199', now() + interval '2 days', 'pending', 'scheduled', 3000)
  `;
  await client`
    insert into appointment_addon_services (id, appointment_id, addon_service_id, price_cents)
    values (${UUID.appointmentAddon}, ${UUID.appointment}, ${UUID.addon}, 1000)
  `;
}

async function insertTargetDemoFixture(
  client: PgClient,
  options: { includeDestinationBranch?: boolean; includeSubmission?: boolean } = {}
): Promise<void> {
  await insertUser(client, {
    id: DEMO_USER_ID,
    email: DEMO_EMAIL,
    name: 'Demo User',
    role: 'staff',
    banned: false,
  });
  await insertCredential(client, {
    id: DEMO_CREDENTIAL_ID,
    userId: DEMO_USER_ID,
    accountId: DEMO_PROVIDER_ACCOUNT_ID,
    password: 'demo-synthetic-password-hash',
  });
  await client`
    insert into session (id, expires_at, token, user_id, updated_at)
    values (${DEMO_SESSION_ID}, now() + interval '1 day', 'demo-session-token-0001', ${DEMO_USER_ID}, now())
  `;
  await insertUser(client, {
    id: SMOKE_USER_ID,
    email: SMOKE_EMAIL,
    name: 'Smoke Staff',
    role: 'staff',
    banned: false,
  });
  await insertCredential(client, {
    id: SMOKE_CREDENTIAL_ID,
    userId: SMOKE_USER_ID,
    accountId: 'smoke-provider-account-0001',
    password: 'smoke-synthetic-password-hash',
  });
  await client`
    insert into session (id, expires_at, token, user_id, updated_at)
    values (${SMOKE_SESSION_ID}, now() + interval '1 day', 'smoke-session-token-0001', ${SMOKE_USER_ID}, now())
  `;
  if (options.includeDestinationBranch) {
    await client`
      insert into branches (id, name, address, phone)
      values (${UUID.destinationBranch}, 'Destination Demo Branch', '2 Demo Way', '555-0200')
    `;
  }
  if (options.includeSubmission) {
    await client`
      insert into testimonial_submissions (id, quote, person, status)
      values (${UUID.submission}, 'Synthetic submission', 'Synthetic Person', 'pending')
    `;
  }
}

async function snapshotTables(
  client: PgClient,
  tables: readonly string[] = ALL_PUBLIC_TABLES
): Promise<Record<string, string[]>> {
  const snapshot: Record<string, string[]> = {};
  for (const table of [...tables].sort()) {
    const presentRows = await client.unsafe('select to_regclass($1) is not null as present', [
      `public."${table}"`,
    ]);
    if (presentRows[0]?.present !== true) {
      snapshot[table] = [];
      continue;
    }
    const rows = (await client.unsafe(
      `select row_to_json(t)::text as row from "${table}" t`
    )) as Array<{ row: string }>;
    snapshot[table] = rows.map((row) => row.row).sort();
  }
  return snapshot;
}

async function readJournalRows(
  client: PgClient
): Promise<Array<{ id: number; hash: string; created_at: string }>> {
  const present = await client.unsafe(
    "select to_regclass('drizzle.__drizzle_migrations') is not null as present"
  );
  if (present[0]?.present !== true) return [];
  const rows = await client.unsafe(
    'select id, hash, created_at::text as created_at from drizzle.__drizzle_migrations order by id'
  );
  return rows as unknown as Array<{ id: number; hash: string; created_at: string }>;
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

async function readMe(
  client: PgClient,
  sqlText: string,
  params: (string | number | boolean | null)[] = []
): Promise<unknown[]> {
  return client.unsafe(sqlText, params);
}

async function readCatalogMatchesCurrent(client: PgClient): Promise<void> {
  const rows = await client.unsafe<CatalogColumnRow[]>(V1_CATALOG_COLUMNS_SQL, [
    [...V1_DB_MIGRATION_TABLES],
  ]);
  const snapshot: SchemaSnapshot = shapeCatalogSnapshot(rows, [...V1_DB_MIGRATION_TABLES]);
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

function expectSanitized(run: AuditRun, forbidden: readonly string[]): void {
  const combined = `${run.stdout}\n${run.stderr}`;
  for (const value of forbidden) {
    if (!value) continue;
    expect(combined).not.toContain(value);
  }
  expect(combined).not.toContain('postgres://');
  expect(combined).not.toContain('postgresql://');
  expect(combined).not.toContain('BEGIN CERTIFICATE');
}

describeCarry('v1 db carry (disposable local TLS PG17 fixtures)', () => {
  beforeAll(async () => {
    gateDir = await mkdtemp(path.join(tmpdir(), 'sevendays-v1-carry-gates-'));
  });

  afterAll(async () => {
    if (gateDir) await rm(gateDir, { recursive: true, force: true });
  });

  afterEach(async () => {
    const pending = openedDatabases.splice(0);
    for (const db of pending) {
      await dropFixtureDb(db.baseUrl, db);
    }
  });

  it('dry-run on a pinned 0008-prefix target reports 12 pending and writes nothing', async () => {
    const { source, target } = await createPair(9);
    const sourceClient = await openPlain(source.url);
    const targetClient = await openPlain(target.url);
    try {
      await insertCatalogRows(sourceClient);
      await insertSelectedStaff(sourceClient);
      await insertSourceNoise(sourceClient);
      await insertTargetDemoFixture(targetClient, {
        includeDestinationBranch: true,
        includeSubmission: false,
      });
      const sourceBefore = await snapshotTables(sourceClient);
      const targetBefore = await snapshotTables(targetClient);
      const sourceJournalBefore = await readJournalRows(sourceClient);
      const targetJournalBefore = await readJournalRows(targetClient);

      const run = await runCarry('dry-run', baseScriptEnv(source.url, target.url));
      expect(run.code).toBe(0);
      expect(run.result?.status).toBe('ok');
      expect(run.result?.plan?.decisions.targetUpgrade).toBe('apply_pending_12');
      expect(run.result?.plan?.decisions.previewClear).toBe(true);
      expect(run.result?.plan?.decisions.applyAllowed).toBe(false);
      expect(run.result?.plan?.decisions.writesPlanned).toBe(0);
      expect(run.result?.plan?.counts.journals).toEqual({
        sourceEntries: 21,
        targetEntries: 9,
        pendingMigrations: 12,
      });
      expect(run.result?.plan?.blockers).toEqual([]);
      expectSanitized(run, [STAFF_EMAIL, STAFF_PASSWORD_HASH, DEMO_EMAIL, SMOKE_EMAIL]);

      expect(await snapshotTables(sourceClient)).toEqual(sourceBefore);
      expect(await snapshotTables(targetClient)).toEqual(targetBefore);
      expect(await readJournalRows(sourceClient)).toEqual(sourceJournalBefore);
      expect(await readJournalRows(targetClient)).toEqual(targetJournalBefore);
    } finally {
      await sourceClient.end({ timeout: 5 });
      await targetClient.end({ timeout: 5 });
    }
  });

  it('upgrade-target under valid Gate U migrates 0008 to 0020, preserves demo rows, and re-previews clear', async () => {
    const { source, target } = await createPair(9);
    const sourceClient = await openPlain(source.url);
    const targetClient = await openPlain(target.url);
    try {
      await insertCatalogRows(sourceClient);
      await insertSelectedStaff(sourceClient);
      await insertTargetDemoFixture(targetClient, { includeDestinationBranch: true });
      await targetClient`
        insert into print_sizes (id, code, description)
        values (${UUID.printSize}, 'SYNTH-0008', 'synthetic print size row')
      `;
      const targetAuthBefore = await snapshotTables(targetClient, [
        'user',
        'account',
        'session',
        'print_sizes',
      ]);
      const targetBranchBefore = await targetClient.unsafe(
        'select id, name, address, phone, accepts_walk_ins from branches where id = $1',
        [UUID.destinationBranch]
      );
      const gateFile = await writeGateRecord('gate-u', validGateU());
      const run = await runCarry(
        'upgrade-target',
        baseScriptEnv(source.url, target.url, { V1_DB_GATE_U_RECORD_FILE: gateFile })
      );
      expect(run.code).toBe(0);
      expect(run.result?.decision).toBe('apply_pending_12');
      expect(run.result?.appliedMigrations).toBe(12);
      expect(run.result?.schemaVerified).toBe(true);
      expect(run.result?.targetJournal).toEqual({
        entries: 21,
        state: 'exact_current_plus_0',
        pendingMigrations: 0,
        revision: '0020',
      });
      expectJournalPinned(await readJournalRows(targetClient), 21);
      await readCatalogMatchesCurrent(targetClient);
      const targetAfterSnapshot = await snapshotTables(targetClient, [
        'user',
        'account',
        'session',
        'print_sizes',
      ]);
      expect(targetAfterSnapshot).toEqual(targetAuthBefore);
      const targetBranchAfter = await targetClient.unsafe(
        'select id, name, address, phone, accepts_walk_ins from branches where id = $1',
        [UUID.destinationBranch]
      );
      expect(targetBranchAfter).toEqual(targetBranchBefore);
      expectSanitized(run, [STAFF_EMAIL, STAFF_PASSWORD_HASH, source.url, target.url]);

      const previewRun = await runCarry('dry-run', baseScriptEnv(source.url, target.url));
      expect(previewRun.code).toBe(0);
      expect(previewRun.result?.plan?.decisions.targetUpgrade).toBe('noop_plus_0');
      expect(previewRun.result?.plan?.decisions.previewClear).toBe(true);
      expect(previewRun.result?.plan?.decisions.applyAllowed).toBe(true);
      expect(previewRun.result?.plan?.counts.journals).toEqual({
        sourceEntries: 21,
        targetEntries: 21,
        pendingMigrations: 0,
      });
    } finally {
      await sourceClient.end({ timeout: 5 });
      await targetClient.end({ timeout: 5 });
    }
  });

  it('upgrade-target on an already-current target records the +0 proof without applying and without a gate', async () => {
    const { source, target } = await createPair('current');
    const targetClient = await openPlain(target.url);
    try {
      await insertTargetDemoFixture(targetClient);
      const before = await snapshotTables(targetClient);
      const journalBefore = await readJournalRows(targetClient);
      const run = await runCarry(
        'upgrade-target',
        baseScriptEnv(source.url, target.url, { V1_DB_GATE_U_RECORD_FILE: undefined })
      );
      expect(run.code).toBe(0);
      expect(run.result?.decision).toBe('noop_plus_0');
      expect(run.result?.appliedMigrations).toBe(0);
      expect(run.result?.schemaVerified).toBe(true);
      expect(run.result?.targetJournal).toEqual({
        entries: 21,
        state: 'exact_current_plus_0',
        pendingMigrations: 0,
        revision: '0020',
      });
      expect(await snapshotTables(targetClient)).toEqual(before);
      expect(await readJournalRows(targetClient)).toEqual(journalBefore);
    } finally {
      await targetClient.end({ timeout: 5 });
    }
  });

  it('upgrade-target refuses missing, cross-gate, direction-mismatched, revision-mismatched, state-mismatched, and evidence-less Gate U records with zero writes', {
    timeout: 30_000,
  }, async () => {
    const { source, target } = await createPair(9);
    const targetClient = await openPlain(target.url);
    try {
      const before = await snapshotTables(targetClient);
      const journalBefore = await readJournalRows(targetClient);
      const cases: Array<{ name: string; env: Record<string, string | undefined>; code: string }> =
        [
          { name: 'missing', env: {}, code: 'gate_not_provided' },
          {
            name: 'cross-gate',
            env: { __record: 'B' },
            code: 'gate_cross_reuse_rejected',
          },
          {
            name: 'direction',
            env: { __record: 'swapped' },
            code: 'gate_direction_mismatch',
          },
          {
            name: 'revision',
            env: { __record: 'revision' },
            code: 'gate_revision_mismatch',
          },
          {
            name: 'state',
            env: { __record: 'state' },
            code: 'gate_state_mismatch',
          },
          {
            name: 'evidence',
            env: { __record: 'evidence' },
            code: 'gate_evidence_missing',
          },
        ];
      for (const testCase of cases) {
        let gateFile: string | undefined;
        if (testCase.env.__record === 'B') {
          gateFile = await writeGateRecord('cross-gate', validGateB());
        } else if (testCase.env.__record === 'swapped') {
          gateFile = await writeGateRecord(
            'direction',
            validGateU({ direction: directionBinding(true) })
          );
        } else if (testCase.env.__record === 'revision') {
          gateFile = await writeGateRecord(
            'revision',
            validGateU({
              targetPreUpgrade: {
                state: 'pinned_prefix',
                journalRevision: '0009',
                pendingMigrations: 12,
              },
            })
          );
        } else if (testCase.env.__record === 'state') {
          gateFile = await writeGateRecord(
            'state',
            validGateU({
              targetPostUpgrade: {
                state: 'pinned_prefix',
                journalRevision: '0020',
                pendingMigrations: 0,
              },
            })
          );
        } else if (testCase.env.__record === 'evidence') {
          gateFile = await writeGateRecord(
            'evidence',
            validGateU({ evidence: { previewResults: [], backups: ['evidence/backup'] } })
          );
        }
        const run = await runCarry(
          'upgrade-target',
          baseScriptEnv(source.url, target.url, {
            V1_DB_GATE_U_RECORD_FILE: gateFile,
          })
        );
        expect(run.code, testCase.name).toBe(1);
        expect(blockedHas(run.result, testCase.code), testCase.name).toBe(true);
        expect(await snapshotTables(targetClient), testCase.name).toEqual(before);
        expect(await readJournalRows(targetClient), testCase.name).toEqual(journalBefore);
      }
    } finally {
      await targetClient.end({ timeout: 5 });
    }
  });

  it('upgrade-target refuses an unexpected target journal state with zero writes', async () => {
    const { source, target } = await createPair(11);
    const targetClient = await openPlain(target.url);
    try {
      const journalBefore = await readJournalRows(targetClient);
      expectJournalPinned(journalBefore, 11);
      const gateFile = await writeGateRecord('gate-u', validGateU());
      const run = await runCarry(
        'upgrade-target',
        baseScriptEnv(source.url, target.url, { V1_DB_GATE_U_RECORD_FILE: gateFile })
      );
      expect(run.code).toBe(1);
      expect(blockedHas(run.result, 'journal_target_count_mismatch')).toBe(true);
      expect(await readJournalRows(targetClient)).toEqual(journalBefore);
    } finally {
      await targetClient.end({ timeout: 5 });
    }
  });

  it('upgrade-target fails closed on wrong CA, wrong host, and missing explicit target with zero writes', {
    timeout: 30_000,
  }, async () => {
    const { source, target } = await createPair(9);
    const fixtures = requireFixtures();
    const targetClient = await openPlain(target.url);
    try {
      const before = await snapshotTables(targetClient);
      const journalBefore = await readJournalRows(targetClient);
      const gateFile = await writeGateRecord('gate-u', validGateU());

      const wrongCa = await runCarry(
        'upgrade-target',
        baseScriptEnv(source.url, target.url, {
          V1_DB_GATE_U_RECORD_FILE: gateFile,
          V1_DB_TARGET_CA_FILE: fixtures.sourceCaFile,
        })
      );
      expect(wrongCa.code).toBe(1);
      expect(wrongCa.result?.status).toBe('error');
      expect(await snapshotTables(targetClient)).toEqual(before);
      expect(await readJournalRows(targetClient)).toEqual(journalBefore);
      expectSanitized(wrongCa, [fixtures.sourceCaFile, fixtures.targetCaFile]);

      const wrongHost = await runCarry(
        'upgrade-target',
        baseScriptEnv(source.url, withHost(target.url, '127.0.0.1'), {
          V1_DB_GATE_U_RECORD_FILE: gateFile,
        })
      );
      expect(wrongHost.code).toBe(1);
      expect(wrongHost.result?.status).toBe('error');
      expect(await snapshotTables(targetClient)).toEqual(before);
      expect(await readJournalRows(targetClient)).toEqual(journalBefore);

      const missing = await runCarry(
        'upgrade-target',
        baseScriptEnv(source.url, target.url, {
          V1_DB_GATE_U_RECORD_FILE: gateFile,
          V1_DB_TARGET_DATABASE_URL: undefined,
          DATABASE_URL: source.url,
          DATABASE_MIGRATE_URL: source.url,
          PGHOST: '127.0.0.1',
        })
      );
      expect(missing.code).toBe(1);
      expect(missing.result?.status).toBe('error');
      expect(missing.result?.detail).toContain('V1_DB_TARGET_DATABASE_URL');
      expect(await snapshotTables(targetClient)).toEqual(before);
      expect(await readJournalRows(targetClient)).toEqual(journalBefore);
      expectSanitized(missing, [source.url, target.url]);

      const sourceCa = await readFile(fixtures.sourceCaFile, 'utf8');
      const targetCa = await readFile(fixtures.targetCaFile, 'utf8');
      await expect(
        migrateDatabase('', {
          explicitTarget: true,
          verifyFullCa: sourceCa,
          noFallback: true,
        })
      ).rejects.toThrow('explicit target connection string is required');
      await expect(
        migrateDatabase(target.url, {
          explicitTarget: true,
          verifyFullCa: sourceCa,
          noFallback: true,
        })
      ).rejects.toBeDefined();
      await expect(
        migrateDatabase(withHost(target.url, '127.0.0.1'), {
          explicitTarget: true,
          verifyFullCa: targetCa,
          noFallback: true,
        })
      ).rejects.toBeDefined();
      expect(await snapshotTables(targetClient)).toEqual(before);
      expect(await readJournalRows(targetClient)).toEqual(journalBefore);
    } finally {
      await targetClient.end({ timeout: 5 });
    }
  });

  it('upgrade-target injected mid-chain failure stops and reports the re-read journal state', async () => {
    const { source, target } = await createPair(9);
    const targetClient = await openPlain(target.url);
    try {
      await targetClient`
        create type public.testimonial_submission_status as enum ('synthetic_conflict')
      `;
      const journalBefore = await readJournalRows(targetClient);
      expectJournalPinned(journalBefore, 9);
      const gateFile = await writeGateRecord('gate-u', validGateU());
      const run = await runCarry(
        'upgrade-target',
        baseScriptEnv(source.url, target.url, { V1_DB_GATE_U_RECORD_FILE: gateFile })
      );
      expect(run.code).toBe(1);
      expect(run.result?.status).toBe('error');
      expect(run.result?.errorCode).toBe('migration_failed');
      expect(run.result?.targetJournal).toEqual({
        entries: 9,
        state: 'pinned_prefix_pending_12',
        pendingMigrations: 12,
        revision: '0008',
      });
      expect(await readJournalRows(targetClient)).toEqual(journalBefore);
      const schemaCheck = await targetClient.unsafe(
        "select to_regclass('public.site_settings') is not null as present"
      );
      expect(schemaCheck[0]?.present).toBe(false);
    } finally {
      await targetClient.end({ timeout: 5 });
    }
  });

  it('dry-run reports a missing target journal table as blocker metadata, not an error', async () => {
    const { source, target } = await createPair('current');
    const sourceClient = await openPlain(source.url);
    const targetClient = await openPlain(target.url);
    try {
      await insertSelectedStaff(sourceClient);
      await targetClient.unsafe('drop schema drizzle cascade');
      const run = await runCarry('dry-run', baseScriptEnv(source.url, target.url));
      expect(run.code).toBe(0);
      expect(run.result?.status).toBe('ok');
      expect(run.result?.plan?.counts.journals.targetEntries).toBe(0);
      expect(
        run.result?.plan?.blockers.some((blocker) => blocker.code === 'journal_target_missing')
      ).toBe(true);
    } finally {
      await sourceClient.end({ timeout: 5 });
      await targetClient.end({ timeout: 5 });
    }
  });

  it('apply refuses missing, cross-gate, direction-mismatched, and state-mismatched Gate B records with zero writes', {
    timeout: 30_000,
  }, async () => {
    const { source, target } = await createPair('current');
    const sourceClient = await openPlain(source.url);
    const targetClient = await openPlain(target.url);
    try {
      await insertCatalogRows(sourceClient);
      await insertSelectedStaff(sourceClient);
      await insertTargetDemoFixture(targetClient);
      const before = await snapshotTables(targetClient);
      const cases: Array<{ name: string; record?: GateRecord; code: string }> = [
        { name: 'missing', code: 'gate_not_provided' },
        { name: 'cross-gate', record: validGateU(), code: 'gate_cross_reuse_rejected' },
        {
          name: 'direction',
          record: validGateB({ direction: directionBinding(true) }),
          code: 'gate_direction_mismatch',
        },
        {
          name: 'state',
          record: validGateB({
            targetState: {
              state: 'exact_current',
              journalRevision: '0008',
              pendingMigrations: 0,
            },
          }),
          code: 'gate_revision_mismatch',
        },
      ];
      for (const testCase of cases) {
        const gateFile = testCase.record
          ? await writeGateRecord('gate-b-refusal', testCase.record)
          : undefined;
        const run = await runCarry(
          'apply',
          baseScriptEnv(source.url, target.url, { V1_DB_GATE_B_RECORD_FILE: gateFile })
        );
        expect(run.code, testCase.name).toBe(1);
        expect(blockedHas(run.result, testCase.code), testCase.name).toBe(true);
        expect(await snapshotTables(targetClient), testCase.name).toEqual(before);
      }
    } finally {
      await sourceClient.end({ timeout: 5 });
      await targetClient.end({ timeout: 5 });
    }
  });

  it('apply refuses a prefix target without opening writes', async () => {
    const { source, target } = await createPair(9);
    const sourceClient = await openPlain(source.url);
    const targetClient = await openPlain(target.url);
    try {
      await insertCatalogRows(sourceClient);
      await insertSelectedStaff(sourceClient);
      await insertTargetDemoFixture(targetClient);
      const before = await snapshotTables(targetClient);
      const journalBefore = await readJournalRows(targetClient);
      const gateFile = await writeGateRecord('gate-b-prefix', validGateB());
      const run = await runCarry(
        'apply',
        baseScriptEnv(source.url, target.url, { V1_DB_GATE_B_RECORD_FILE: gateFile })
      );
      expect(run.code).toBe(1);
      expect(blockedHas(run.result, 'target_journal_not_current')).toBe(true);
      expect(await snapshotTables(targetClient)).toEqual(before);
      expect(await readJournalRows(targetClient)).toEqual(journalBefore);
    } finally {
      await sourceClient.end({ timeout: 5 });
      await targetClient.end({ timeout: 5 });
    }
  });

  it('apply replaces the 18 tables in FK order, preserves out-of-scope demo rows, and copies exactly one staff credential with no sessions/audit/rate-limit/verification rows', async () => {
    const { source, target } = await createPair('current');
    const sourceClient = await openPlain(source.url);
    const targetClient = await openPlain(target.url);
    try {
      await insertCatalogRows(sourceClient);
      await insertSelectedStaff(sourceClient);
      await insertSourceNoise(sourceClient);
      await insertTargetDemoFixture(targetClient, {
        includeDestinationBranch: true,
        includeSubmission: true,
      });
      const sourceBefore = await snapshotTables(sourceClient);
      const sourceJournalBefore = await readJournalRows(sourceClient);
      const targetBefore = await snapshotTables(targetClient);
      const gateFile = await writeGateRecord('gate-b', validGateB());
      const run = await runCarry(
        'apply',
        baseScriptEnv(source.url, target.url, { V1_DB_GATE_B_RECORD_FILE: gateFile })
      );
      expect(run.code).toBe(0);
      expect(run.result?.status).toBe('ok');
      expect(run.result?.verified).toBe(true);
      expect(run.result?.carried?.tableCount).toBe(18);
      expect(run.result?.carried?.staffUsersCopied).toBe(1);
      expect(run.result?.carried?.credentialsCopied).toBe(1);
      expect(run.result?.carried?.sessionsCopied).toBe(0);
      expect(run.result?.carried?.verificationCopied).toBe(0);
      expect(run.result?.carried?.auditCopied).toBe(0);
      expect(run.result?.carried?.rateLimitCopied).toBe(0);
      expect(run.result?.carried?.tableRows).toEqual(
        Object.fromEntries(V1_DB_MIGRATION_TABLES.map((table) => [table, 1]))
      );
      expectSanitized(run, [
        STAFF_EMAIL,
        STAFF_PASSWORD_HASH,
        'other.staff@example.test',
        'other-synthetic-password-hash',
        DEMO_EMAIL,
        SMOKE_EMAIL,
        source.url,
        target.url,
      ]);

      expect(await snapshotTables(sourceClient, V1_DB_MIGRATION_TABLES)).toEqual(
        await snapshotTables(targetClient, V1_DB_MIGRATION_TABLES)
      );
      expect(await snapshotTables(sourceClient)).toEqual(sourceBefore);
      expect(await readJournalRows(sourceClient)).toEqual(sourceJournalBefore);

      const targetAfter = await snapshotTables(targetClient);
      expect(targetAfter.testimonial_submissions).toEqual(targetBefore.testimonial_submissions);
      expect(targetAfter.testimonial_submissions).toHaveLength(1);
      expect(targetAfter.appointment_addon_services).toEqual([]);
      expect(targetAfter.appointments).toEqual([]);
      expect(targetAfter.verification).toEqual([]);
      expect(targetAfter.audit_log).toEqual([]);
      expect(targetAfter.rate_limit).toEqual([]);
      expect(targetAfter.user).toEqual(
        [
          ...(targetBefore.user ?? []),
          ...(sourceBefore.user ?? []).filter((row) => row.includes(STAFF_USER_ID)),
        ].sort()
      );
      expect(targetAfter.account).toEqual(
        [
          ...(targetBefore.account ?? []),
          ...(sourceBefore.account ?? []).filter((row) => row.includes(STAFF_CREDENTIAL_ID)),
        ].sort()
      );
      expect(targetAfter.session).toEqual(targetBefore.session);
      expect(targetAfter.session).toHaveLength(2);
      const selectedTarget = await readMe(
        targetClient,
        'select id, email, role, banned, email_verified from "user" where id = $1',
        [STAFF_USER_ID]
      );
      expect(selectedTarget).toEqual([
        {
          id: STAFF_USER_ID,
          email: STAFF_EMAIL,
          role: 'admin',
          banned: false,
          email_verified: true,
        },
      ]);
      const selectedCredential = await readMe(
        targetClient,
        'select id, account_id, provider_id, user_id, password from account where id = $1',
        [STAFF_CREDENTIAL_ID]
      );
      expect(selectedCredential).toEqual([
        {
          id: STAFF_CREDENTIAL_ID,
          account_id: STAFF_PROVIDER_ACCOUNT_ID,
          provider_id: 'credential',
          user_id: STAFF_USER_ID,
          password: STAFF_PASSWORD_HASH,
        },
      ]);
      expectJournalPinned(await readJournalRows(targetClient), 21);
    } finally {
      await sourceClient.end({ timeout: 5 });
      await targetClient.end({ timeout: 5 });
    }
  });

  it('apply blocks nonzero out-of-scope appointment-style FK rows without a recorded Gate B disposition, then disposes them when recorded', {
    timeout: 30_000,
  }, async () => {
    const { source, target } = await createPair('current');
    const sourceClient = await openPlain(source.url);
    const targetClient = await openPlain(target.url);
    try {
      await insertCatalogRows(sourceClient);
      await insertSelectedStaff(sourceClient);
      await insertCatalogRows(targetClient);
      await insertTargetDemoFixture(targetClient, { includeSubmission: true });
      await targetClient`
        insert into appointments (id, branch_id, service_package_id, customer_name, customer_email, customer_phone, scheduled_at, status, kind, booked_price_cents)
        values (${UUID.appointment}, ${UUID.branch}, ${UUID.servicePackage}, 'Demo Customer', 'demo.customer@example.test', '555-0300', now() + interval '2 days', 'pending', 'scheduled', 3000)
      `;
      await targetClient`
        insert into appointment_addon_services (id, appointment_id, addon_service_id, price_cents)
        values (${UUID.appointmentAddon}, ${UUID.appointment}, ${UUID.addon}, 1000)
      `;
      const before = await snapshotTables(targetClient);

      // The old retirement count is deliberately nonzero here: the dedicated
      // operationalDependentsDisposition field is what authorizes disposal,
      // so this must still block with the per-table disposition missing.
      const missingDispositionFile = await writeGateRecord(
        'gate-b-no-disposition',
        validGateB({
          operationalDependentsDisposition: {
            appointments: 0,
            appointment_addon_services: 0,
          },
          retirementConfirmation: { operationalDependents: 2 },
        })
      );
      const blocked = await runCarry(
        'apply',
        baseScriptEnv(source.url, target.url, {
          V1_DB_GATE_B_RECORD_FILE: missingDispositionFile,
        })
      );
      expect(blocked.code).toBe(1);
      expect(blocked.result?.status).toBe('blocked');
      expect(blockedHas(blocked.result, 'out_of_scope_dependencies')).toBe(true);
      expect(blockedHas(blocked.result, 'out_of_scope_disposition_missing')).toBe(true);
      expect(blocked.result?.counts?.outOfScopeDependencies?.total).toBe(2);
      expect(blocked.result?.counts?.outOfScopeDependencies?.byTable).toEqual({
        appointments: 1,
        appointment_addon_services: 1,
      });
      expect(await snapshotTables(targetClient)).toEqual(before);

      const partialDispositionFile = await writeGateRecord(
        'gate-b-partial-disposition',
        validGateB({
          operationalDependentsDisposition: {
            appointments: 1,
            appointment_addon_services: 0,
          },
          retirementConfirmation: { operationalDependents: 1 },
        })
      );
      const partialBlocked = await runCarry(
        'apply',
        baseScriptEnv(source.url, target.url, {
          V1_DB_GATE_B_RECORD_FILE: partialDispositionFile,
        })
      );
      expect(partialBlocked.code).toBe(1);
      expect(blockedHas(partialBlocked.result, 'out_of_scope_disposition_missing')).toBe(true);
      expect(await snapshotTables(targetClient)).toEqual(before);

      const recordedGateFile = await writeGateRecord(
        'gate-b-disposition',
        validGateB({
          operationalDependentsDisposition: {
            appointments: 1,
            appointment_addon_services: 1,
          },
          retirementConfirmation: { operationalDependents: 0 },
        })
      );
      const applied = await runCarry(
        'apply',
        baseScriptEnv(source.url, target.url, { V1_DB_GATE_B_RECORD_FILE: recordedGateFile })
      );
      expect(applied.code).toBe(0);
      expect(applied.result?.carried?.outOfScopeDisposed).toEqual({
        appointments: 1,
        appointment_addon_services: 1,
      });
      expect(applied.result?.carried?.outOfScopeDisposedTotal).toBe(2);
      const after = await snapshotTables(targetClient);
      expect(after.appointments).toEqual([]);
      expect(after.appointment_addon_services).toEqual([]);
      expect(await snapshotTables(targetClient, V1_DB_MIGRATION_TABLES)).toEqual(
        await snapshotTables(sourceClient, V1_DB_MIGRATION_TABLES)
      );
      expect(after.testimonial_submissions).toEqual(before.testimonial_submissions);
    } finally {
      await sourceClient.end({ timeout: 5 });
      await targetClient.end({ timeout: 5 });
    }
  });

  it.each([
    { name: 'user id', code: 'collision_user_id' },
    { name: 'account email', code: 'collision_account_email' },
    { name: 'credential row id', code: 'collision_credential_identifier' },
    { name: 'credential provider account id', code: 'collision_credential_identifier' },
  ])(
    'apply collision by $name aborts pre-transaction and leaves conflicting target rows byte-identical',
    async (testCase) => {
      const { source, target } = await createPair('current');
      const sourceClient = await openPlain(source.url);
      const targetClient = await openPlain(target.url);
      try {
        await insertCatalogRows(sourceClient);
        await insertSelectedStaff(sourceClient);
        await insertTargetDemoFixture(targetClient);
        if (testCase.name === 'user id') {
          await insertUser(targetClient, {
            id: STAFF_USER_ID,
            email: 'conflict-user-id@example.test',
            name: 'Conflicting User',
            role: 'staff',
          });
        } else if (testCase.name === 'account email') {
          await insertUser(targetClient, {
            id: 'conflict-email-user-0001',
            email: STAFF_EMAIL,
            name: 'Conflicting Email User',
            role: 'staff',
          });
        } else if (testCase.name === 'credential row id') {
          await insertCredential(targetClient, {
            id: STAFF_CREDENTIAL_ID,
            userId: DEMO_USER_ID,
            accountId: 'conflict-cred-provider-id-0001',
            password: 'conflict-hash',
          });
        } else {
          await insertCredential(targetClient, {
            id: 'conflict-provider-cred-0001',
            userId: DEMO_USER_ID,
            accountId: STAFF_PROVIDER_ACCOUNT_ID,
            password: 'conflict-hash',
          });
        }
        const before = await snapshotTables(targetClient);
        const targetBeforeText = JSON.stringify(before);
        const gateFile = await writeGateRecord('gate-b-collision', validGateB());
        const run = await runCarry(
          'apply',
          baseScriptEnv(source.url, target.url, { V1_DB_GATE_B_RECORD_FILE: gateFile })
        );
        expect(run.code).toBe(1);
        expect(run.result?.status).toBe('blocked');
        expect(blockedHas(run.result, testCase.code)).toBe(true);
        expect(JSON.stringify(await snapshotTables(targetClient))).toBe(targetBeforeText);
        expectSanitized(run, [STAFF_EMAIL, STAFF_PASSWORD_HASH, 'conflict-hash']);
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    }
  );

  it('apply selector stop cases abort pre-transaction with no reset or promote path in the output', {
    timeout: 30_000,
  }, async () => {
    const cases: Array<{
      name: string;
      selector: string;
      code: string;
      seed: (client: PgClient) => Promise<void>;
    }> = [
      {
        name: 'missing',
        selector: 'missing-selector@example.test',
        code: 'staff_selection_missing',
        seed: async (client) => {
          await insertUser(client, {
            id: 'someone-else-0001',
            email: 'someone.else@example.test',
            name: 'Someone Else',
          });
        },
      },
      {
        name: 'ambiguous',
        selector: 'ambiguous-selector-value',
        code: 'staff_selection_ambiguous',
        seed: async (client) => {
          await insertUser(client, {
            id: 'ambiguous-selector-value',
            email: 'ambiguous-a@example.test',
            name: 'Ambiguous A',
          });
          await insertUser(client, {
            id: 'ambiguous-user-b',
            email: 'ambiguous-selector-value',
            name: 'Ambiguous B',
          });
        },
      },
      {
        name: 'inactive',
        selector: 'inactive-staff@example.test',
        code: 'staff_selection_inactive',
        seed: async (client) => {
          await insertUser(client, {
            id: 'inactive-user-0001',
            email: 'inactive-staff@example.test',
            name: 'Inactive Staff',
            banned: true,
          });
          await insertCredential(client, {
            id: 'inactive-cred-0001',
            userId: 'inactive-user-0001',
            accountId: 'inactive-provider-0001',
            password: 'inactive-synthetic-hash',
          });
        },
      },
      {
        name: 'credential-less',
        selector: 'credentialless-staff@example.test',
        code: 'staff_selection_credential_less',
        seed: async (client) => {
          await insertUser(client, {
            id: 'credential-less-user-0001',
            email: 'credentialless-staff@example.test',
            name: 'Credential-less Staff',
          });
        },
      },
      {
        name: 'multi-credential',
        selector: 'multi-credential-staff@example.test',
        code: 'staff_selection_multi_credential',
        seed: async (client) => {
          await insertUser(client, {
            id: 'multi-credential-user-0001',
            email: 'multi-credential-staff@example.test',
            name: 'Multi Credential Staff',
          });
          await insertCredential(client, {
            id: 'multi-cred-a-0001',
            userId: 'multi-credential-user-0001',
            accountId: 'multi-provider-a-0001',
            password: 'multi-hash-a',
          });
          await insertCredential(client, {
            id: 'multi-cred-b-0001',
            userId: 'multi-credential-user-0001',
            accountId: 'multi-provider-b-0001',
            password: 'multi-hash-b',
          });
        },
      },
    ];
    for (const testCase of cases) {
      const { source, target } = await createPair('current');
      const sourceClient = await openPlain(source.url);
      const targetClient = await openPlain(target.url);
      try {
        await testCase.seed(sourceClient);
        await insertTargetDemoFixture(targetClient);
        const before = await snapshotTables(targetClient);
        const gateFile = await writeGateRecord('gate-b-selector', validGateB());
        const run = await runCarry(
          'apply',
          baseScriptEnv(source.url, target.url, {
            V1_DB_GATE_B_RECORD_FILE: gateFile,
            V1_DB_STAFF_SELECTOR: testCase.selector,
          })
        );
        expect(run.code, testCase.name).toBe(1);
        expect(run.result?.status, testCase.name).toBe('blocked');
        expect(blockedHas(run.result, testCase.code), testCase.name).toBe(true);
        expect(JSON.stringify(await snapshotTables(targetClient)), testCase.name).toBe(
          JSON.stringify(before)
        );
        expectSanitized(run, [testCase.selector, 'inactive-synthetic-hash', 'multi-hash-a']);
        const serialized = JSON.stringify(run.result);
        expect(serialized.toLowerCase()).not.toContain('reset');
        expect(serialized.toLowerCase()).not.toContain('promote');
      } finally {
        await sourceClient.end({ timeout: 5 });
        await targetClient.end({ timeout: 5 });
      }
    }
  });

  it('apply injected mid-copy failure rolls the destination back atomically row-for-row', async () => {
    const { source, target } = await createPair('current');
    const sourceClient = await openPlain(source.url);
    const targetClient = await openPlain(target.url);
    try {
      await insertCatalogRows(sourceClient);
      await insertSelectedStaff(sourceClient);
      await insertTargetDemoFixture(targetClient, {
        includeDestinationBranch: true,
        includeSubmission: true,
      });
      await targetClient.unsafe(`
        create function public.v1_test_fail_gallery_insert() returns trigger
        language plpgsql as $$
        begin
          raise exception 'synthetic mid-copy failure';
        end;
        $$
      `);
      await targetClient.unsafe(`
        create trigger v1_test_fail_gallery_insert
        before insert on public.gallery_photos
        for each row execute function public.v1_test_fail_gallery_insert()
      `);
      const before = await snapshotTables(targetClient);
      const journalBefore = await readJournalRows(targetClient);
      const gateFile = await writeGateRecord('gate-b-midcopy', validGateB());
      const run = await runCarry(
        'apply',
        baseScriptEnv(source.url, target.url, { V1_DB_GATE_B_RECORD_FILE: gateFile })
      );
      expect(run.code).toBe(1);
      expect(run.result?.status).toBe('error');
      expect(JSON.stringify(await snapshotTables(targetClient))).toBe(JSON.stringify(before));
      expect(await readJournalRows(targetClient)).toEqual(journalBefore);
    } finally {
      await sourceClient.end({ timeout: 5 });
      await targetClient.end({ timeout: 5 });
    }
  });

  it('the real source client configuration refuses writes', async () => {
    const fixtures = requireFixtures();
    const { source } = await createPair('current');
    const scriptModule = await loadCarryModule();
    const ca = await readFile(fixtures.sourceCaFile, 'utf8');
    const sourceClient = await scriptModule.createReadOnlySourceClient({
      connectionString: source.url,
      ca,
    });
    try {
      const readOnly = await sourceClient.unsafe(
        "select current_setting('transaction_read_only') as read_only"
      );
      expect(readOnly[0]?.read_only).toBe('on');
      await expect(
        sourceClient`insert into print_sizes (code, description) values ('READONLY-NEGATIVE', 'x')`
      ).rejects.toMatchObject({ code: '25006' });
      await expect(
        sourceClient.unsafe(
          "insert into print_sizes (code, description) values ('READONLY-NEGATIVE-UNSAFE', 'x')"
        )
      ).rejects.toMatchObject({ code: '25006' });
    } finally {
      await sourceClient.end({ timeout: 5 });
    }
    const check = await openPlain(source.url);
    try {
      const rows = await check.unsafe(
        "select count(*)::int as n from print_sizes where code like 'READONLY-NEGATIVE%'"
      );
      expect(rows[0]?.n).toBe(0);
    } finally {
      await check.end({ timeout: 5 });
    }
  });

  it('the read-only transaction wrapper enforces READ ONLY independently of startup options and forwards query forms', async () => {
    const { source } = await createPair('current');
    const scriptModule = await loadCarryModule();
    const raw = await openPlain(source.url);
    const wrapped = scriptModule.wrapReadOnlyTransactionClient(raw);
    try {
      const rawDefault = await raw.unsafe('show default_transaction_read_only');
      expect(rawDefault[0]?.default_transaction_read_only).toBe('off');
      const tagged =
        await wrapped`select current_setting('transaction_read_only') as read_only, ${7}::int as n`;
      expect(tagged[0]).toEqual({ read_only: 'on', n: 7 });
      const unsafeResult = await wrapped.unsafe(
        "select $1::int as n, current_setting('transaction_read_only') as read_only",
        [11],
        { prepare: false }
      );
      expect(unsafeResult[0]).toEqual({ n: 11, read_only: 'on' });
      await expect(
        wrapped.unsafe(
          "insert into print_sizes (code, description) values ('READONLY-WRAP-UNSAFE', 'x')"
        )
      ).rejects.toMatchObject({ code: '25006' });
      await expect(
        wrapped`insert into print_sizes (code, description) values ('READONLY-WRAP-TAGGED', 'x')`
      ).rejects.toMatchObject({ code: '25006' });
    } finally {
      await wrapped.end({ timeout: 5 }).catch(() => {});
    }
    const check = await openPlain(source.url);
    try {
      const rows = await check.unsafe(
        "select count(*)::int as n from print_sizes where code in ('READONLY-WRAP-UNSAFE', 'READONLY-WRAP-TAGGED')"
      );
      expect(rows[0]?.n).toBe(0);
    } finally {
      await check.end({ timeout: 5 });
    }
  });

  it('dry-run rejects non-loopback transaction-pooler port 6543 pre-connect for source and target while loopback is exempt', async () => {
    const { source, target } = await createPair('current');
    const sourceClient = await openPlain(source.url);
    const targetClient = await openPlain(target.url);
    try {
      const sourceBefore = await snapshotTables(sourceClient);
      const targetBefore = await snapshotTables(targetClient);
      const sourceJournalBefore = await readJournalRows(sourceClient);
      const targetJournalBefore = await readJournalRows(targetClient);
      const scriptModule = await loadCarryModule();
      const startedAt = Date.now();
      const sourceRun = await runCarry(
        'dry-run',
        baseScriptEnv(withHostPort(source.url, '203.0.113.10', '6543'), target.url)
      );
      expect(sourceRun.code).toBe(1);
      expect(sourceRun.result?.status).toBe('error');
      expect(sourceRun.result?.errorCode).toBe('session_pooler_required');
      expect(sourceRun.result?.detail).toContain('source');
      expectSanitized(sourceRun, [source.url, target.url, '203.0.113.10']);
      expect(await snapshotTables(sourceClient)).toEqual(sourceBefore);
      expect(await snapshotTables(targetClient)).toEqual(targetBefore);
      expect(await readJournalRows(sourceClient)).toEqual(sourceJournalBefore);
      expect(await readJournalRows(targetClient)).toEqual(targetJournalBefore);

      const targetRun = await runCarry(
        'dry-run',
        baseScriptEnv(source.url, withHostPort(target.url, '203.0.113.10', '6543'))
      );
      expect(targetRun.code).toBe(1);
      expect(targetRun.result?.status).toBe('error');
      expect(targetRun.result?.errorCode).toBe('session_pooler_required');
      expect(targetRun.result?.detail).toContain('target');
      expectSanitized(targetRun, [source.url, target.url, '203.0.113.10']);
      expect(Date.now() - startedAt).toBeLessThan(5000);
      expect(await snapshotTables(sourceClient)).toEqual(sourceBefore);
      expect(await snapshotTables(targetClient)).toEqual(targetBefore);
      expect(await readJournalRows(sourceClient)).toEqual(sourceJournalBefore);
      expect(await readJournalRows(targetClient)).toEqual(targetJournalBefore);

      expect(() =>
        scriptModule.assertSessionPoolerEndpoint({ host: 'localhost', port: 6543 }, 'source')
      ).not.toThrow();
      expect(() =>
        scriptModule.assertSessionPoolerEndpoint({ host: '127.0.0.1', port: 6543 }, 'source')
      ).not.toThrow();
      expect(() =>
        scriptModule.assertSessionPoolerEndpoint({ host: '::1', port: 6543 }, 'source')
      ).not.toThrow();
      expect(() =>
        scriptModule.assertSessionPoolerEndpoint({ host: '203.0.113.10', port: 5432 }, 'source')
      ).not.toThrow();
      let thrown: unknown;
      try {
        scriptModule.assertSessionPoolerEndpoint({ host: '203.0.113.10', port: 6543 }, 'target');
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toMatchObject({ safeCode: 'session_pooler_required' });
      expect((thrown as { safeDetail?: string }).safeDetail).toContain('target');
    } finally {
      await sourceClient.end({ timeout: 5 });
      await targetClient.end({ timeout: 5 });
    }
  });

  it('carry and empty-list retirement work against a smoke-only destination auth shape with zero demo users', {
    timeout: 30_000,
  }, async () => {
    const { source, target } = await createPair('current');
    const sourceClient = await openPlain(source.url);
    const targetClient = await openPlain(target.url);
    try {
      await insertCatalogRows(sourceClient);
      await insertSelectedStaff(sourceClient);
      await insertUser(targetClient, {
        id: SMOKE_USER_ID,
        email: SMOKE_EMAIL,
        name: 'Smoke Staff',
        role: 'staff',
        banned: false,
        emailVerified: true,
      });
      await insertCredential(targetClient, {
        id: SMOKE_CREDENTIAL_ID,
        userId: SMOKE_USER_ID,
        accountId: 'smoke-provider-account-0001',
        password: 'smoke-synthetic-password-hash',
      });
      await targetClient`
        insert into session (id, expires_at, token, user_id, updated_at)
        values (${SMOKE_SESSION_ID}, now() + interval '1 day', 'smoke-session-token-0001', ${SMOKE_USER_ID}, now())
      `;
      const sourceBefore = await snapshotTables(sourceClient);
      const sourceJournalBefore = await readJournalRows(sourceClient);
      const targetJournalBefore = await readJournalRows(targetClient);
      const smokeBefore = {
        user: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from "user" t where id = $1',
          [SMOKE_USER_ID]
        ),
        credential: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from account t where id = $1',
          [SMOKE_CREDENTIAL_ID]
        ),
        session: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from session t where id = $1',
          [SMOKE_SESSION_ID]
        ),
      };
      const demoAuthCounts = await targetClient.unsafe(
        'select (select count(*)::int from "user") as users, (select count(*)::int from account) as credentials, (select count(*)::int from session) as sessions'
      );
      expect(demoAuthCounts[0]).toEqual({ users: 1, credentials: 1, sessions: 1 });

      const dryRun = await runCarry('dry-run', baseScriptEnv(source.url, target.url));
      expect(dryRun.code).toBe(0);
      expect(dryRun.result?.status).toBe('ok');
      expect(dryRun.result?.plan?.counts.demoInventory).toMatchObject({
        users: 0,
        credentials: 0,
        sessions: 0,
        smokeIdentityDependents: 2,
        operationalDependents: 0,
      });
      expect(dryRun.result?.plan?.decisions.demoInventoryClear).toBe(true);
      expect(dryRun.result?.plan?.blockers).toEqual([]);

      const gateFile = await writeGateRecord(
        'gate-b-smoke-only',
        validGateB({
          retirementConfirmation: {
            userIds: [],
            credentialIds: [],
            sessionIds: [],
            operationalDependents: 0,
          },
        })
      );
      const applyRun = await runCarry(
        'apply',
        baseScriptEnv(source.url, target.url, { V1_DB_GATE_B_RECORD_FILE: gateFile })
      );
      expect(applyRun.code).toBe(0);
      expect(applyRun.result?.status).toBe('ok');
      expect(applyRun.result?.verified).toBe(true);
      expect(applyRun.result?.carried?.tableCount).toBe(18);
      expect(applyRun.result?.carried?.tableRows).toEqual(
        Object.fromEntries(V1_DB_MIGRATION_TABLES.map((table) => [table, 1]))
      );
      expect(applyRun.result?.carried?.staffUsersCopied).toBe(1);
      expect(applyRun.result?.carried?.credentialsCopied).toBe(1);
      expect(applyRun.result?.carried?.sessionsCopied).toBe(0);
      expect(await snapshotTables(sourceClient, V1_DB_MIGRATION_TABLES)).toEqual(
        await snapshotTables(targetClient, V1_DB_MIGRATION_TABLES)
      );
      const smokeAfterApply = {
        user: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from "user" t where id = $1',
          [SMOKE_USER_ID]
        ),
        credential: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from account t where id = $1',
          [SMOKE_CREDENTIAL_ID]
        ),
        session: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from session t where id = $1',
          [SMOKE_SESSION_ID]
        ),
      };
      expect(smokeAfterApply).toEqual(smokeBefore);
      const selectedUserRow = await readMe(
        targetClient,
        'select row_to_json(t)::text as row from "user" t where id = $1',
        [STAFF_USER_ID]
      );
      const sourceSelectedUserRow = await readMe(
        sourceClient,
        'select row_to_json(t)::text as row from "user" t where id = $1',
        [STAFF_USER_ID]
      );
      expect(selectedUserRow).toEqual(sourceSelectedUserRow);
      const selectedCredentialRow = await readMe(
        targetClient,
        'select row_to_json(t)::text as row from account t where id = $1',
        [STAFF_CREDENTIAL_ID]
      );
      const sourceSelectedCredentialRow = await readMe(
        sourceClient,
        'select row_to_json(t)::text as row from account t where id = $1',
        [STAFF_CREDENTIAL_ID]
      );
      expect(selectedCredentialRow).toEqual(sourceSelectedCredentialRow);
      const authCountsAfterApply = await targetClient.unsafe(
        'select (select count(*)::int from "user") as users, (select count(*)::int from account) as credentials, (select count(*)::int from session) as sessions, (select count(*)::int from verification) as verifications, (select count(*)::int from audit_log) as audits, (select count(*)::int from rate_limit) as rate_limits'
      );
      expect(authCountsAfterApply[0]).toEqual({
        users: 2,
        credentials: 2,
        sessions: 1,
        verifications: 0,
        audits: 0,
        rate_limits: 0,
      });

      const beforeRetire = await snapshotTables(targetClient);
      const retireRun = await runCarry(
        'retire-demo-access',
        baseScriptEnv(source.url, target.url, { V1_DB_GATE_B_RECORD_FILE: gateFile })
      );
      expect(retireRun.code).toBe(0);
      expect(retireRun.result?.status).toBe('ok');
      expect(retireRun.result?.blockers).toBeUndefined();
      expect(retireRun.result?.removed).toEqual({ users: 0, credentials: 0, sessions: 0 });
      expect(retireRun.result?.remaining).toEqual({ users: 2, credentials: 2, sessions: 1 });
      expect(retireRun.result?.transferredStaffPreserved).toBe(true);
      expect(retireRun.result?.smokeIdentityPreserved).toBe(true);
      expectSanitized(retireRun, [
        STAFF_EMAIL,
        SMOKE_EMAIL,
        STAFF_PASSWORD_HASH,
        'smoke-synthetic-password-hash',
        source.url,
        target.url,
      ]);
      expect(await snapshotTables(targetClient)).toEqual(beforeRetire);
      expect(await snapshotTables(sourceClient)).toEqual(sourceBefore);
      expect(await readJournalRows(sourceClient)).toEqual(sourceJournalBefore);
      expect(await readJournalRows(targetClient)).toEqual(targetJournalBefore);
    } finally {
      await sourceClient.end({ timeout: 5 });
      await targetClient.end({ timeout: 5 });
    }
  });

  it('retire-demo-access removes only confirmed demo ids and preserves the transferred staff and smoke identity byte-identically', async () => {
    const { source, target } = await createPair('current');
    const sourceClient = await openPlain(source.url);
    const targetClient = await openPlain(target.url);
    try {
      await insertSelectedStaff(sourceClient);
      await insertTargetDemoFixture(targetClient, { includeSubmission: true });
      await insertUser(targetClient, {
        id: STAFF_USER_ID,
        email: STAFF_EMAIL,
        name: STAFF_NAME,
        role: 'admin',
        banned: false,
        emailVerified: true,
      });
      await insertCredential(targetClient, {
        id: STAFF_CREDENTIAL_ID,
        userId: STAFF_USER_ID,
        accountId: STAFF_PROVIDER_ACCOUNT_ID,
        password: STAFF_PASSWORD_HASH,
      });
      const sourceBefore = await snapshotTables(sourceClient);
      const protectedBefore = {
        transferredUser: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from "user" t where id = $1',
          [STAFF_USER_ID]
        ),
        transferredCredential: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from account t where id = $1',
          [STAFF_CREDENTIAL_ID]
        ),
        smokeUser: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from "user" t where id = $1',
          [SMOKE_USER_ID]
        ),
        smokeCredential: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from account t where id = $1',
          [SMOKE_CREDENTIAL_ID]
        ),
        smokeSession: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from session t where id = $1',
          [SMOKE_SESSION_ID]
        ),
      };
      const gateFile = await writeGateRecord('gate-b-retire', validGateB());
      const run = await runCarry(
        'retire-demo-access',
        baseScriptEnv(source.url, target.url, { V1_DB_GATE_B_RECORD_FILE: gateFile })
      );
      expect(run.code).toBe(0);
      expect(run.result?.status).toBe('ok');
      expect(run.result?.removed).toEqual({ users: 1, credentials: 1, sessions: 1 });
      expect(run.result?.remaining).toEqual({ users: 2, credentials: 2, sessions: 1 });
      expect(run.result?.transferredStaffPreserved).toBe(true);
      expect(run.result?.smokeIdentityPreserved).toBe(true);
      expectSanitized(run, [
        STAFF_EMAIL,
        STAFF_PASSWORD_HASH,
        DEMO_EMAIL,
        SMOKE_EMAIL,
        'demo-synthetic-password-hash',
      ]);
      const demoRemains = await targetClient.unsafe(
        'select count(*)::int as n from "user" where id = $1',
        [DEMO_USER_ID]
      );
      expect(demoRemains[0]?.n).toBe(0);
      const demoCredentialRemains = await targetClient.unsafe(
        'select count(*)::int as n from account where id = $1',
        [DEMO_CREDENTIAL_ID]
      );
      expect(demoCredentialRemains[0]?.n).toBe(0);
      const demoSessionRemains = await targetClient.unsafe(
        'select count(*)::int as n from session where id = $1',
        [DEMO_SESSION_ID]
      );
      expect(demoSessionRemains[0]?.n).toBe(0);
      const protectedAfter = {
        transferredUser: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from "user" t where id = $1',
          [STAFF_USER_ID]
        ),
        transferredCredential: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from account t where id = $1',
          [STAFF_CREDENTIAL_ID]
        ),
        smokeUser: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from "user" t where id = $1',
          [SMOKE_USER_ID]
        ),
        smokeCredential: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from account t where id = $1',
          [SMOKE_CREDENTIAL_ID]
        ),
        smokeSession: await readMe(
          targetClient,
          'select row_to_json(t)::text as row from session t where id = $1',
          [SMOKE_SESSION_ID]
        ),
      };
      expect(protectedAfter).toEqual(protectedBefore);
      const transferred = await targetClient.unsafe(
        'select role, banned from "user" where id = $1',
        [STAFF_USER_ID]
      );
      expect(transferred).toEqual([{ role: 'admin', banned: false }]);
      expect(await snapshotTables(sourceClient)).toEqual(sourceBefore);
      expect(
        (await snapshotTables(targetClient, ['testimonial_submissions'])).testimonial_submissions
      ).toHaveLength(1);
    } finally {
      await sourceClient.end({ timeout: 5 });
      await targetClient.end({ timeout: 5 });
    }
  });

  it('retire-demo-access rejects retirement ids containing the transferred staff or smoke identity and refuses without Gate B, all with zero writes', {
    timeout: 30_000,
  }, async () => {
    const { source, target } = await createPair('current');
    const sourceClient = await openPlain(source.url);
    const targetClient = await openPlain(target.url);
    try {
      await insertSelectedStaff(sourceClient);
      await insertTargetDemoFixture(targetClient);
      await insertUser(targetClient, {
        id: STAFF_USER_ID,
        email: STAFF_EMAIL,
        name: STAFF_NAME,
        role: 'admin',
        banned: false,
      });
      await insertCredential(targetClient, {
        id: STAFF_CREDENTIAL_ID,
        userId: STAFF_USER_ID,
        accountId: STAFF_PROVIDER_ACCOUNT_ID,
        password: STAFF_PASSWORD_HASH,
      });
      const before = await snapshotTables(targetClient);
      const cases: Array<{
        name: string;
        record?: GateRecord;
        code: string;
      }> = [
        { name: 'missing gate', code: 'gate_not_provided' },
        { name: 'cross-gate', record: validGateU(), code: 'gate_cross_reuse_rejected' },
        {
          name: 'transferred user id',
          record: validGateB({
            retirementConfirmation: { userIds: [DEMO_USER_ID, STAFF_USER_ID] },
          }),
          code: 'retirement_targets_transferred_staff',
        },
        {
          name: 'transferred credential id',
          record: validGateB({
            retirementConfirmation: {
              credentialIds: [DEMO_CREDENTIAL_ID, STAFF_CREDENTIAL_ID],
            },
          }),
          code: 'retirement_targets_transferred_staff',
        },
        {
          name: 'smoke user id',
          record: validGateB({
            retirementConfirmation: { userIds: [DEMO_USER_ID, SMOKE_USER_ID] },
          }),
          code: 'retirement_targets_smoke_identity',
        },
        {
          name: 'smoke credential id',
          record: validGateB({
            retirementConfirmation: {
              credentialIds: [DEMO_CREDENTIAL_ID, SMOKE_CREDENTIAL_ID],
            },
          }),
          code: 'retirement_targets_smoke_identity',
        },
        {
          name: 'smoke session id',
          record: validGateB({
            retirementConfirmation: { sessionIds: [DEMO_SESSION_ID, SMOKE_SESSION_ID] },
          }),
          code: 'retirement_targets_smoke_identity',
        },
      ];
      for (const testCase of cases) {
        const gateFile = testCase.record
          ? await writeGateRecord('gate-b-retire-reject', testCase.record)
          : undefined;
        const run = await runCarry(
          'retire-demo-access',
          baseScriptEnv(source.url, target.url, { V1_DB_GATE_B_RECORD_FILE: gateFile })
        );
        expect(run.code, testCase.name).toBe(1);
        expect(run.result?.status, testCase.name).toBe('blocked');
        expect(blockedHas(run.result, testCase.code), testCase.name).toBe(true);
        expect(JSON.stringify(await snapshotTables(targetClient)), testCase.name).toBe(
          JSON.stringify(before)
        );
      }
    } finally {
      await sourceClient.end({ timeout: 5 });
      await targetClient.end({ timeout: 5 });
    }
  });

  it('retire-demo-access aborts before any removal on unexpected dependents or missing confirmed rows', {
    timeout: 30_000,
  }, async () => {
    const { source, target } = await createPair('current');
    const sourceClient = await openPlain(source.url);
    const targetClient = await openPlain(target.url);
    try {
      await insertSelectedStaff(sourceClient);
      await insertTargetDemoFixture(targetClient);
      await insertUser(targetClient, {
        id: STAFF_USER_ID,
        email: STAFF_EMAIL,
        name: STAFF_NAME,
        role: 'admin',
        banned: false,
      });
      await insertCredential(targetClient, {
        id: STAFF_CREDENTIAL_ID,
        userId: STAFF_USER_ID,
        accountId: STAFF_PROVIDER_ACCOUNT_ID,
        password: STAFF_PASSWORD_HASH,
      });
      await targetClient`
        insert into session (id, expires_at, token, user_id, updated_at)
        values ('demo-extra-session-0001', now() + interval '1 day', 'demo-extra-token-0001', ${DEMO_USER_ID}, now())
      `;
      const before = await snapshotTables(targetClient);
      const gateFile = await writeGateRecord('gate-b-extra-dep', validGateB());
      const run = await runCarry(
        'retire-demo-access',
        baseScriptEnv(source.url, target.url, { V1_DB_GATE_B_RECORD_FILE: gateFile })
      );
      expect(run.code).toBe(1);
      expect(blockedHas(run.result, 'retirement_unexpected_dependents')).toBe(true);
      expect(JSON.stringify(await snapshotTables(targetClient))).toBe(JSON.stringify(before));

      const missingGateFile = await writeGateRecord(
        'gate-b-missing-row',
        validGateB({
          retirementConfirmation: {
            credentialIds: [DEMO_CREDENTIAL_ID, 'missing-credential-0001'],
          },
        })
      );
      const missingRun = await runCarry(
        'retire-demo-access',
        baseScriptEnv(source.url, target.url, {
          V1_DB_GATE_B_RECORD_FILE: missingGateFile,
        })
      );
      expect(missingRun.code).toBe(1);
      expect(blockedHas(missingRun.result, 'retirement_counts_mismatch')).toBe(true);
      expect(JSON.stringify(await snapshotTables(targetClient))).toBe(JSON.stringify(before));
    } finally {
      await sourceClient.end({ timeout: 5 });
      await targetClient.end({ timeout: 5 });
    }
  });
});
