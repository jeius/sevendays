import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDbClient } from '@sevendays/db';
import { migrateDatabase } from '@sevendays/db/migrate';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { admin, bearer } from 'better-auth/plugins';
import { Hono } from 'hono';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { acquireDb } from '../src/routes/v1.js';
import { requireSession } from '../src/services/auth.js';
import type { ApiEnv } from '../src/services/db.js';
import { signUpSession } from './helpers/auth.js';
import { TEST_AUTH_SECRET, testEnv } from './helpers/env.js';

const SOURCE_BASE_URL = process.env.SOURCE_TEST_DATABASE_URL;
const TARGET_BASE_URL = process.env.TARGET_TEST_DATABASE_URL;
const SOURCE_CA_FILE = process.env.SOURCE_TEST_DATABASE_CA_FILE;
const TARGET_CA_FILE = process.env.TARGET_TEST_DATABASE_CA_FILE;
const HAS_FIXTURES = Boolean(
  SOURCE_BASE_URL && TARGET_BASE_URL && SOURCE_CA_FILE && TARGET_CA_FILE
);
const describeSignIn = HAS_FIXTURES ? describe : describe.skip;

const CARRY_SCRIPT = fileURLToPath(
  new URL('../../../packages/db/scripts/v1-db-carry.mjs', import.meta.url)
);

const SOURCE_REF = 'teaserref0000000001';
const DEST_REF = 'destref00000000002';
const SOURCE_MEDIA = { accountId: 'acct-teaser-0001', bucket: 'sevendays-media-teaser' };
const DEST_MEDIA = { accountId: 'acct-dest-0002', bucket: 'sevendays-media-dest' };
const SYNTHETIC_EMAIL = 'synthetic.carry.signin@example.test';
const SYNTHETIC_PASSWORD = 'test-password-123456';
const SYNTHETIC_NAME = 'Synthetic Carry Staff';

const DEMO_USER_ID = 'signin-demo-user-0001';
const DEMO_EMAIL = 'signin.demo@example.test';
const DEMO_CREDENTIAL_ID = 'signin-demo-cred-0001';
const DEMO_SESSION_ID = 'signin-demo-session-0001';
const SMOKE_USER_ID = 'signin-smoke-user-0001';
const SMOKE_EMAIL = 'signin.smoke@example.test';
const SMOKE_CREDENTIAL_ID = 'signin-smoke-cred-0001';
const SMOKE_SESSION_ID = 'signin-smoke-session-0001';

type PgClient = ReturnType<typeof postgres>;
type EphemeralDb = { name: string; url: string; baseUrl: string };
type AuditRun = { code: number | null; stdout: string; stderr: string };

const openedDatabases: EphemeralDb[] = [];
let gateDir = '';

function urlForDatabase(baseUrl: string, database: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

async function openPlain(url: string): Promise<PgClient> {
  return postgres(url, { prepare: false, max: 1, onnotice: () => {} });
}

async function createEphemeralDb(baseUrl: string): Promise<EphemeralDb> {
  const name = `v1_signin_${randomBytes(8).toString('hex')}`;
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
  const db = { name, url: urlForDatabase(baseUrl, name), baseUrl };
  openedDatabases.push(db);
  try {
    await migrateDatabase(db.url);
  } catch (error) {
    await dropEphemeralDb(db);
    throw error;
  }
  return db;
}

async function dropEphemeralDb(db: EphemeralDb): Promise<void> {
  const admin = postgres(urlForDatabase(db.baseUrl, 'postgres'), {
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
      resolve({ code, stdout, stderr });
    });
  });
}

function scriptEnv(
  sourceUrl: string,
  targetUrl: string,
  overrides: Record<string, string | undefined>
): Record<string, string | undefined> {
  if (!SOURCE_CA_FILE || !TARGET_CA_FILE) throw new Error('fixture env missing');
  return {
    V1_DB_SOURCE_DATABASE_URL: sourceUrl,
    V1_DB_TARGET_DATABASE_URL: targetUrl,
    V1_DB_SOURCE_CA_FILE: SOURCE_CA_FILE,
    V1_DB_TARGET_CA_FILE: TARGET_CA_FILE,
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
    V1_DB_STAFF_SELECTOR: SYNTHETIC_EMAIL,
    V1_DB_SMOKE_IDENTITY_USER_ID: SMOKE_USER_ID,
    ...overrides,
  };
}

function gateBRecord(): Record<string, unknown> {
  return {
    gate: 'B',
    scope: 'data_media_retirement',
    recordId: 'signin-gate-b-record-0001',
    approvedAt: '2026-12-23T01:00:00.000Z',
    direction: {
      sourceProjectRef: SOURCE_REF,
      destinationProjectRef: DEST_REF,
      sourceMedia: { ...SOURCE_MEDIA },
      destinationMedia: { ...DEST_MEDIA },
    },
    targetState: {
      state: 'exact_current',
      journalRevision: '0020',
      pendingMigrations: 0,
    },
    evidence: {
      previewResults: ['evidence/signin-preview-db', 'evidence/signin-preview-media'],
      backups: ['evidence/signin-backup-source', 'evidence/signin-backup-target'],
    },
    dispositions: {
      smokeIdentity: 'evidence/signin-smoke-identity-disposition',
      demoAccess: 'evidence/signin-demo-access-disposition',
    },
    media: {
      preview: { referencedKeyCount: 0, danglingReferenceCount: 0 },
      danglingRuling: null,
    },
    operationalDependentsDisposition: {
      appointments: 0,
      appointment_addon_services: 0,
    },
    retirementConfirmation: {
      userIds: [DEMO_USER_ID],
      credentialIds: [DEMO_CREDENTIAL_ID],
      sessionIds: [DEMO_SESSION_ID],
      operationalDependents: 0,
    },
  };
}

async function seedTargetFixture(client: PgClient): Promise<void> {
  await client`
    insert into "user" (id, name, email, email_verified, role, banned)
    values
      (${DEMO_USER_ID}, 'Signin Demo User', ${DEMO_EMAIL}, true, 'staff', false),
      (${SMOKE_USER_ID}, 'Signin Smoke Staff', ${SMOKE_EMAIL}, true, 'staff', false)
  `;
  await client`
    insert into account (id, account_id, provider_id, user_id, password, created_at, updated_at)
    values
      (${DEMO_CREDENTIAL_ID}, 'signin-demo-provider-0001', 'credential', ${DEMO_USER_ID}, 'demo-synthetic-hash', now(), now()),
      (${SMOKE_CREDENTIAL_ID}, 'signin-smoke-provider-0001', 'credential', ${SMOKE_USER_ID}, 'smoke-synthetic-hash', now(), now())
  `;
  await client`
    insert into session (id, expires_at, token, user_id, updated_at)
    values
      (${DEMO_SESSION_ID}, now() + interval '1 day', 'signin-demo-token-0001', ${DEMO_USER_ID}, now()),
      (${SMOKE_SESSION_ID}, now() + interval '1 day', 'signin-smoke-token-0001', ${SMOKE_USER_ID}, now())
  `;
}

// Mirrors the admin auth issuer's plugin set (bearer + admin) so the
// sign-in response carries the user's role field, exactly as the admin
// surface observes it; the same synthetic secret as testEnv verifies it.
function createSignInAuth(databaseUrl: string) {
  return betterAuth({
    database: drizzleAdapter(createDbClient(databaseUrl), { provider: 'pg' }),
    secret: TEST_AUTH_SECRET,
    emailAndPassword: { enabled: true },
    plugins: [bearer(), admin()],
    rateLimit: { enabled: false },
  });
}

async function signIn(
  databaseUrl: string,
  email: string,
  password: string
): Promise<{ status: number; token: string | null; body: unknown }> {
  const auth = createSignInAuth(databaseUrl);
  const res = await auth.handler(
    new Request('http://localhost:8787/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
  );
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, token: res.headers.get('set-auth-token'), body };
}

const scratch = new Hono<ApiEnv>()
  .use('*', acquireDb)
  .get('/protected', requireSession, (c) => c.json({ userId: c.get('session')?.user.id ?? null }));

describeSignIn('v1 db carry sign-in against disposable fixture target', () => {
  beforeAll(async () => {
    gateDir = await mkdtemp(path.join(tmpdir(), 'sevendays-v1-signin-gates-'));
  });

  afterAll(async () => {
    if (gateDir) await rm(gateDir, { recursive: true, force: true });
  });

  afterEach(async () => {
    const pending = openedDatabases.splice(0);
    for (const db of pending) {
      await dropEphemeralDb(db);
    }
  });

  it('negative sign-in before carry, synthetic staff sign-in after carry+retirement returns the same user id and preserved role, and zero sessions are copied', {
    timeout: 30_000,
  }, async () => {
    if (!SOURCE_BASE_URL || !TARGET_BASE_URL) throw new Error('fixture env missing');
    const source = await createEphemeralDb(SOURCE_BASE_URL);
    const target = await createEphemeralDb(TARGET_BASE_URL);
    const sourceClient = await openPlain(source.url);
    const targetClient = await openPlain(target.url);
    try {
      await seedTargetFixture(targetClient);

      // Synthetic source staff row via BetterAuth's own sign-up path (known
      // synthetic password, never a real account), then role update. Leave
      // the sign-up session on the source: the carry must not copy it.
      const signedUp = await signUpSession(source.url, SYNTHETIC_EMAIL);
      const sourceUserId = signedUp.userId;
      await sourceClient`
          update "user" set role = 'admin', name = ${SYNTHETIC_NAME}
          where id = ${sourceUserId}
        `;
      const sourceSessionsBefore = await sourceClient.unsafe(
        'select count(*)::int as n from session where user_id = $1',
        [sourceUserId]
      );
      expect(sourceSessionsBefore[0]?.n).toBeGreaterThan(0);
      const sourceSessionIds = await sourceClient.unsafe(
        'select id from session where user_id = $1 order by id',
        [sourceUserId]
      );
      const sourceSessionIdValues = sourceSessionIds.map((row: { id: string }) => row.id);
      expect(sourceSessionIdValues.length).toBeGreaterThan(0);

      const targetSessionsBefore = await targetClient.unsafe(
        'select count(*)::int as n from session'
      );
      expect(targetSessionsBefore[0]?.n).toBe(2);

      const negative = await signIn(target.url, SYNTHETIC_EMAIL, SYNTHETIC_PASSWORD);
      expect(negative.status).toBe(401);

      const gateFile = path.join(gateDir, `signin-gate-b-${randomBytes(4).toString('hex')}.json`);
      await writeFile(gateFile, JSON.stringify(gateBRecord()), 'utf8');

      const applyRun = await runCarry(
        'apply',
        scriptEnv(source.url, target.url, { V1_DB_GATE_B_RECORD_FILE: gateFile })
      );
      expect(applyRun.code).toBe(0);
      expect(applyRun.stdout).toContain('"mode": "apply"');
      expect(applyRun.stdout).not.toContain(SYNTHETIC_EMAIL);
      expect(applyRun.stdout).not.toContain(SYNTHETIC_PASSWORD);
      expect(applyRun.stdout).not.toContain('postgres://');

      const targetSessionsAfterApply = await targetClient.unsafe(
        'select count(*)::int as n from session'
      );
      expect(targetSessionsAfterApply[0]?.n).toBe(2);
      const copiedSourceSessions = await targetClient.unsafe(
        'select count(*)::int as n from session where id = any($1::text[])',
        [sourceSessionIdValues]
      );
      expect(copiedSourceSessions[0]?.n).toBe(0);

      const retireRun = await runCarry(
        'retire-demo-access',
        scriptEnv(source.url, target.url, { V1_DB_GATE_B_RECORD_FILE: gateFile })
      );
      expect(retireRun.code).toBe(0);
      const targetSessionsAfterRetire = await targetClient.unsafe(
        'select count(*)::int as n from session'
      );
      expect(targetSessionsAfterRetire[0]?.n).toBe(1);
      const smokeSession = await targetClient.unsafe(
        'select count(*)::int as n from session where id = $1 and user_id = $2',
        [SMOKE_SESSION_ID, SMOKE_USER_ID]
      );
      expect(smokeSession[0]?.n).toBe(1);
      const smokeUser = await targetClient.unsafe(
        'select count(*)::int as n from "user" where id = $1',
        [SMOKE_USER_ID]
      );
      expect(smokeUser[0]?.n).toBe(1);
      const transferredAfterRetire = await targetClient.unsafe(
        'select role, banned from "user" where id = $1',
        [sourceUserId]
      );
      expect(transferredAfterRetire).toEqual([{ role: 'admin', banned: false }]);

      const positive = await signIn(target.url, SYNTHETIC_EMAIL, SYNTHETIC_PASSWORD);
      expect(positive.status).toBe(200);
      expect(positive.token).toBeTruthy();
      const signInBody = positive.body as { user?: { id?: string; role?: string } } | null;
      expect(signInBody?.user?.id).toBe(sourceUserId);
      expect(signInBody?.user?.role).toBe('admin');

      const protectedRes = await scratch.request(
        '/protected',
        { headers: { authorization: `Bearer ${positive.token}` } },
        testEnv(target.url)
      );
      expect(protectedRes.status).toBe(200);
      expect(await protectedRes.json()).toEqual({ userId: sourceUserId });

      const targetSessionsAfterSignIn = await targetClient.unsafe(
        'select user_id, count(*)::int as n from session group by user_id order by user_id'
      );
      expect(targetSessionsAfterSignIn).toEqual(
        expect.arrayContaining([
          { user_id: SMOKE_USER_ID, n: 1 },
          { user_id: sourceUserId, n: 1 },
        ])
      );
      expect(targetSessionsAfterSignIn).toHaveLength(2);
      const sourceAfter = await sourceClient.unsafe(
        'select count(*)::int as n from session where user_id = $1',
        [sourceUserId]
      );
      expect(sourceAfter[0]?.n).toBe(sourceSessionsBefore[0]?.n);
    } finally {
      await sourceClient.end({ timeout: 5 });
      await targetClient.end({ timeout: 5 });
    }
  });
});
