import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Synthetic fixtures only: these identifiers are test doubles, never inventory values.
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const NONPROD_ACCOUNT = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER_ACCOUNT = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const DEV_SHA = '1111111111111111111111111111111111111111';
const STAGING_SHA = '3333333333333333333333333333333333333333';
const MAIN_WORKFLOW_SHA = '4444444444444444444444444444444444444444';
const OTHER_SHA = '2222222222222222222222222222222222222222';
const DEV_PROJECT_REF = 'devprojectref0000001';
const STAGING_PROJECT_REF = 'stagingproj000000001';
const DEV_DSN = 'https://synthetic@o123.ingest.us.sentry.io/12345678901234567';
const STAGING_DSN = 'https://synthetic@o123.ingest.sentry.io/456';
const NOW = '2026-12-27T12:00:00.000Z';
const EXPIRES = '2026-12-27T13:00:00.000Z';

const DEV_INVENTORY = {
  id: 'synthetic-inventory-development-001',
  environment: 'development',
  accountId: NONPROD_ACCOUNT,
  workers: {
    landing: 'sevendays-dev-landing',
    admin: 'sevendays-dev-admin',
    api: 'sevendays-dev-api',
  },
  apiBinding: 'sevendays-dev-api',
  bucket: 'sevendays-dev-media',
  projectRef: DEV_PROJECT_REF,
  origins: {
    landing: 'https://sevendays-dev-landing.sevendays-nonprod.workers.dev',
    admin: 'https://sevendays-dev-admin.sevendays-nonprod.workers.dev',
    api: 'https://sevendays-dev-api.sevendays-nonprod.workers.dev',
  },
  sentryProject: 'sevendays-dev',
  sentryOrg: 'example-studio',
  sentryProjectId: '12345678901234567',
  sentryDsn: DEV_DSN,
  rateLimitNamespaces: { development: '2001', 'v1-staging': '2002' },
};

const STAGING_INVENTORY = {
  id: 'synthetic-inventory-v1-staging-001',
  environment: 'v1-staging',
  accountId: NONPROD_ACCOUNT,
  workers: {
    landing: 'sevendays-v1-staging-landing',
    admin: 'sevendays-v1-staging-admin',
    api: 'sevendays-v1-staging-api',
  },
  apiBinding: 'sevendays-v1-staging-api',
  bucket: 'sevendays-v1-staging-media',
  projectRef: STAGING_PROJECT_REF,
  origins: {
    landing: 'https://sevendays-v1-staging-landing.sevendays-nonprod.workers.dev',
    admin: 'https://sevendays-v1-staging-admin.sevendays-nonprod.workers.dev',
    api: 'https://sevendays-v1-staging-api.sevendays-nonprod.workers.dev',
  },
  sentryProject: 'sevendays-v1-staging',
  sentryOrg: 'example-studio',
  sentryProjectId: '456',
  sentryDsn: STAGING_DSN,
  rateLimitNamespaces: { development: '2001', 'v1-staging': '2002' },
};

function clone(value) {
  return structuredClone(value);
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function sha256File(path) {
  return sha256(readFileSync(path));
}

function listArtifactFiles(artifactDir) {
  const files = [];
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    )) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.push(full);
      else throw new Error(`unexpected non-file artifact entry: ${entry.name}`);
    }
  }
  walk(artifactDir);
  return files
    .map((full) => ({
      path: relative(artifactDir, full).split(sep).join('/'),
      size: statSync(full).size,
      sha256: sha256File(full),
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

function artifactDigest(files) {
  return sha256(JSON.stringify(files.map((file) => [file.path, file.sha256, file.size])));
}

function buildObserved(environment, inventory, sourceSha) {
  const sha = environment === 'development' ? DEV_SHA : STAGING_SHA;
  return {
    environment,
    sha: sourceSha ?? sha,
    accountId: inventory.accountId,
    workers: clone(inventory.workers),
    apiBindings: {
      landing: inventory.apiBinding,
      admin: inventory.apiBinding,
    },
    bucket: inventory.bucket,
    projectRef: inventory.projectRef,
    origins: clone(inventory.origins),
    sentryProject: inventory.sentryProject,
    rateLimitNamespace: inventory.rateLimitNamespaces[environment],
    sentryOrg: inventory.sentryOrg,
    sentryProjectId: inventory.sentryProjectId,
    sentryRelease: sourceSha ?? sha,
    sentryDsnSha256: sha256(inventory.sentryDsn),
  };
}

function expectedApiVars(environment, inventory, sourceSha) {
  return {
    ENVIRONMENT: environment,
    APP_MAIL_ENABLED: 'false',
    MEDIA_BUCKET_NAME: inventory.bucket,
    MEDIA_SITE_ORIGIN: inventory.origins.landing,
    MEDIA_ADMIN_ORIGIN: inventory.origins.admin,
    CLOUDFLARE_ACCOUNT_ID: inventory.accountId,
    SENTRY_RELEASE: sourceSha,
  };
}

function expectedLandingVars(environment, inventory) {
  return {
    API_URL: inventory.origins.api,
    ENVIRONMENT: environment,
    APP_MAIL_ENABLED: 'false',
  };
}

function expectedAdminVars(environment, inventory) {
  return {
    API_URL: inventory.origins.api,
    BETTER_AUTH_URL: inventory.origins.admin,
    CLOUDFLARE_ACCOUNT_ID: inventory.accountId,
    ENVIRONMENT: environment,
    APP_MAIL_ENABLED: 'false',
    CF_ANALYTICS_SCRIPT_API: inventory.workers.api,
    CF_ANALYTICS_SCRIPT_LANDING: inventory.workers.landing,
    CF_ANALYTICS_SCRIPT_ADMIN: inventory.workers.admin,
    CF_ANALYTICS_BUCKET: inventory.bucket,
  };
}

function apiConfig(environment, inventory, sourceSha) {
  return {
    name: inventory.workers.api,
    account_id: inventory.accountId,
    main: 'index.js',
    no_bundle: true,
    compatibility_date: '2025-01-01',
    compatibility_flags: ['nodejs_compat'],
    placement: { region: 'aws:ap-southeast-1' },
    r2_buckets: [{ binding: 'MEDIA_BUCKET', bucket_name: inventory.bucket }],
    images: { binding: 'IMAGES' },
    ratelimits: [
      {
        name: 'RATE_LIMITER',
        namespace_id: inventory.rateLimitNamespaces[environment],
        simple: { limit: 5, period: 60 },
      },
    ],
    observability: { enabled: true },
    vars: expectedApiVars(environment, inventory, sourceSha),
  };
}

function frontendConfig(role, environment, inventory, sourceSha) {
  const base = {
    name: inventory.workers[role],
    account_id: inventory.accountId,
    main: 'index.js',
    no_bundle: true,
    compatibility_date: '2025-09-02',
    compatibility_flags: ['nodejs_compat', 'nodejs_compat_populate_process_env'],
    services: [{ binding: 'API', service: inventory.apiBinding }],
    vars:
      role === 'landing'
        ? expectedLandingVars(environment, inventory)
        : expectedAdminVars(environment, inventory),
    assets: { directory: '../client' },
    rules: [{ type: 'ESModule', globs: ['**/*.js', '**/*.mjs'] }],
  };
  if (role === 'admin') base.observability = { enabled: true };
  if (role === 'landing') {
    // keep fields identical to the rendered landing config fixture
  }
  return base;
}

const PLUGIN_INERT_CONFIG = {
  agent_memory: [],
  ai_search: [],
  ai_search_namespaces: [],
  analytics_engine_datasets: [],
  artifacts: [],
  cloudchamber: {},
  connect: [],
  d1_databases: [],
  dispatch_namespaces: [],
  durable_objects: { bindings: [] },
  exports: {},
  flagship: [],
  hyperdrive: [],
  kv_namespaces: [],
  logfwdr: { bindings: [] },
  migrations: [],
  mtls_certificates: [],
  pipelines: [],
  python_modules: { exclude: ['**/*.pyc'] },
  queues: { producers: [], consumers: [] },
  r2_buckets: [],
  ratelimits: [],
  secrets_store_secrets: [],
  send_email: [],
  triggers: {},
  unsafe_hello_world: [],
  vectorize: [],
  vpc_networks: [],
  vpc_services: [],
  worker_loaders: [],
  workflows: [],
};

function bundleTokens(role, environment, inventory, sourceSha) {
  const tokens = [inventory.sentryDsn, inventory.sentryProject, sourceSha, environment];
  if (role === 'admin') tokens.push(inventory.sentryOrg);
  return `globalThis.__syntheticBundle = ${JSON.stringify(tokens.join('|'))};\n`;
}

function writeArtifact(dir, { environment, inventory, sourceSha }) {
  mkdirSync(join(dir, 'api'), { recursive: true });
  mkdirSync(join(dir, 'landing', 'server'), { recursive: true });
  mkdirSync(join(dir, 'landing', 'client', 'assets'), { recursive: true });
  mkdirSync(join(dir, 'admin', 'server'), { recursive: true });
  mkdirSync(join(dir, 'admin', 'client', 'assets'), { recursive: true });
  writeFileSync(
    join(dir, 'api', 'wrangler.json'),
    `${JSON.stringify(apiConfig(environment, inventory, sourceSha), null, 2)}\n`
  );
  writeFileSync(
    join(dir, 'api', 'index.js'),
    'export default { fetch() { return new Response("ok"); } };\n'
  );
  for (const role of ['landing', 'admin']) {
    writeFileSync(
      join(dir, role, 'server', 'wrangler.json'),
      `${JSON.stringify(frontendConfig(role, environment, inventory, sourceSha), null, 2)}\n`
    );
    writeFileSync(
      join(dir, role, 'server', 'index.js'),
      bundleTokens(role, environment, inventory, sourceSha)
    );
    writeFileSync(
      join(dir, role, 'client', 'assets', 'app.js'),
      `/* synthetic ${role} asset for ${sourceSha} */\n`
    );
  }
}

function makeFixture(base = 'development', options = {}) {
  const environment = base === 'v1-staging' ? 'v1-staging' : 'development';
  const sourceSha = options.sourceSha ?? (base === 'v1-staging' ? STAGING_SHA : DEV_SHA);
  const inventory = clone(base === 'v1-staging' ? STAGING_INVENTORY : DEV_INVENTORY);
  const artifactDir = mkdtempSync(join(tmpdir(), '445-release-fixture-'));
  if (options.prepareArtifact)
    options.prepareArtifact({ artifactDir, inventory, sourceSha, environment });
  else writeArtifact(artifactDir, { environment, inventory, sourceSha });

  const files = listArtifactFiles(artifactDir);
  const digest = artifactDigest(files);
  const workflowSha =
    environment === 'development' ? sourceSha : (options.workflowSha ?? MAIN_WORKFLOW_SHA);
  const runId = environment === 'development' ? '9001' : '9002';
  const evidence = {
    checks: {
      status: 'success',
      sha: sourceSha,
      runId,
      runAttempt: 1,
      artifactDigest: digest,
    },
  };
  if (environment === 'v1-staging') {
    evidence.editionLocks = { status: 'passed', sha: sourceSha, digest };
    evidence.exportAudit = { status: 'clean', sha: sourceSha, digest, hits: 0 };
  }
  const manifest = {
    schemaVersion: 1,
    environment,
    sourceSha,
    workflowSha,
    workflowRef: 'refs/heads/main',
    runId,
    runAttempt: 1,
    event: environment === 'development' ? 'push' : 'workflow_dispatch',
    artifactDigest: digest,
    artifactFiles: files,
    accountId: inventory.accountId,
    workers: clone(inventory.workers),
    apiBinding: inventory.apiBinding,
    bucket: inventory.bucket,
    projectRef: inventory.projectRef,
    origins: clone(inventory.origins),
    sentry: {
      org: inventory.sentryOrg,
      project: inventory.sentryProject,
      projectId: inventory.sentryProjectId,
    },
    build: buildObserved(environment, inventory, sourceSha),
    evidence,
  };
  const trusted = {
    environment,
    now: NOW,
    run: {
      repository: 'jeius/sevendays',
      id: runId,
      attempt: 1,
      event: manifest.event,
      ref: 'refs/heads/main',
      workflowSha,
    },
    source: {
      sha: sourceSha,
      checkoutHead: sourceSha,
      ancestorOfV1: environment === 'v1-staging',
    },
    checks: clone(evidence.checks),
    ...(environment === 'v1-staging'
      ? {
          editionLocks: clone(evidence.editionLocks),
          exportAudit: clone(evidence.exportAudit),
        }
      : {}),
    approval:
      environment === 'v1-staging'
        ? {
            state: 'approved',
            reviewer: 'jeius',
            environment: 'v1-staging',
            sha: sourceSha,
            artifactDigest: digest,
            runId,
            runAttempt: 1,
            expiresAt: EXPIRES,
          }
        : null,
    environmentProtection:
      environment === 'v1-staging'
        ? {
            name: 'v1-staging',
            protected: true,
            requiredReviewers: ['jeius'],
            allowSelfReview: true,
          }
        : { name: 'development', protected: true },
  };

  function resync() {
    const nextFiles = listArtifactFiles(artifactDir);
    const nextDigest = artifactDigest(nextFiles);
    manifest.artifactFiles = nextFiles;
    manifest.artifactDigest = nextDigest;
    manifest.evidence.checks.artifactDigest = nextDigest;
    trusted.checks.artifactDigest = nextDigest;
    if (manifest.evidence.editionLocks) {
      manifest.evidence.editionLocks.digest = nextDigest;
      trusted.editionLocks.digest = nextDigest;
    }
    if (manifest.evidence.exportAudit) {
      manifest.evidence.exportAudit.digest = nextDigest;
      trusted.exportAudit.digest = nextDigest;
    }
    if (trusted.approval) trusted.approval.artifactDigest = nextDigest;
  }

  return {
    environment,
    sourceSha,
    inventory,
    artifactDir,
    manifest,
    trusted,
    resync,
    writeArtifactFile(relPath, content) {
      writeFileSync(join(artifactDir, relPath), content);
    },
    readArtifactJson(relPath) {
      return JSON.parse(readFileSync(join(artifactDir, relPath), 'utf8'));
    },
    mutateArtifactJson(relPath, mutate) {
      const value = JSON.parse(readFileSync(join(artifactDir, relPath), 'utf8'));
      mutate(value);
      writeFileSync(join(artifactDir, relPath), `${JSON.stringify(value, null, 2)}\n`);
    },
    cleanup() {
      rmSync(artifactDir, { recursive: true, force: true });
    },
  };
}

function createMutationRecorder() {
  const calls = { deploy: 0, secretSync: 0, createResource: 0 };
  const deployed = [];
  return {
    calls,
    deployed,
    adapters: {
      deploy(result) {
        calls.deploy += 1;
        deployed.push(result);
      },
      syncSecret() {
        calls.secretSync += 1;
      },
      createResource() {
        calls.createResource += 1;
      },
    },
  };
}

let releaseModulePromise;
function loadRelease() {
  releaseModulePromise ??= import('./release.mjs');
  return releaseModulePromise;
}

async function assertRefused(fixture, pattern, name) {
  const { executeRelease } = await loadRelease();
  const recorder = createMutationRecorder();
  assert.throws(
    () =>
      executeRelease({
        manifest: fixture.manifest,
        inventory: fixture.inventory,
        artifactDir: fixture.artifactDir,
        trusted: fixture.trusted,
        adapters: recorder.adapters,
      }),
    pattern,
    name
  );
  assert.deepEqual(
    recorder.calls,
    { deploy: 0, secretSync: 0, createResource: 0 },
    `${name}: no deploy, secret sync or resource creation`
  );
}

test('verifyRelease accepts a good Development push and never invokes mutating adapters from verify', async () => {
  const { verifyRelease, executeRelease } = await loadRelease();
  const fixture = makeFixture('development');
  try {
    const result = verifyRelease({
      manifest: fixture.manifest,
      inventory: fixture.inventory,
      artifactDir: fixture.artifactDir,
      trusted: fixture.trusted,
    });
    assert.equal(result.ok, true);
    assert.equal(result.environment, 'development');
    assert.equal(result.sourceSha, DEV_SHA);
    assert.equal(result.artifactDigest, fixture.manifest.artifactDigest);
    assert.deepEqual(result.target.workers, fixture.inventory.workers);
    assert.deepEqual(result.target.origins, fixture.inventory.origins);

    const recorder = createMutationRecorder();
    executeRelease({
      manifest: fixture.manifest,
      inventory: fixture.inventory,
      artifactDir: fixture.artifactDir,
      trusted: fixture.trusted,
      adapters: recorder.adapters,
    });
    assert.deepEqual(recorder.calls, { deploy: 1, secretSync: 0, createResource: 0 });
    assert.equal(recorder.deployed.length, 1);
    assert.equal(recorder.deployed[0].environment, 'development');
  } finally {
    fixture.cleanup();
  }
});

test('verifyRelease accepts a good approved V1 Staging dispatch', async () => {
  const { verifyRelease } = await loadRelease();
  const fixture = makeFixture('v1-staging');
  try {
    const result = verifyRelease({
      manifest: fixture.manifest,
      inventory: fixture.inventory,
      artifactDir: fixture.artifactDir,
      trusted: fixture.trusted,
    });
    assert.equal(result.ok, true);
    assert.equal(result.environment, 'v1-staging');
    assert.equal(result.sourceSha, STAGING_SHA);
    assert.equal(result.artifactDigest, fixture.manifest.artifactDigest);
    assert.deepEqual(result.target.workers, STAGING_INVENTORY.workers);
    assert.deepEqual(result.target.origins, STAGING_INVENTORY.origins);
  } finally {
    fixture.cleanup();
  }
});

test('rejects every manifest, trusted-run, artifact and environment mutation with zero mutations', async () => {
  const rows = [
    {
      name: 'wrong ref',
      base: 'v1-staging',
      mutate: (f) => {
        f.trusted.run.ref = 'refs/heads/v1';
      },
      error: /ref/i,
    },
    {
      name: 'wrong workflow ref in manifest',
      base: 'v1-staging',
      mutate: (f) => {
        f.manifest.workflowRef = 'refs/heads/v1';
      },
      error: /ref/i,
    },
    {
      name: 'short commit',
      base: 'v1-staging',
      mutate: (f) => {
        f.manifest.sourceSha = '3333';
        f.trusted.source.sha = '3333';
        f.trusted.source.checkoutHead = '3333';
      },
      error: /sha|commit/i,
    },
    {
      name: 'unrelated commit',
      base: 'v1-staging',
      mutate: (f) => {
        f.trusted.source.checkoutHead = OTHER_SHA;
      },
      error: /commit|provenance|head/i,
    },
    {
      name: 'SHA from main',
      base: 'v1-staging',
      mutate: (f) => {
        f.manifest.sourceSha = MAIN_WORKFLOW_SHA;
        f.manifest.workflowSha = MAIN_WORKFLOW_SHA;
        f.trusted.source.sha = MAIN_WORKFLOW_SHA;
        f.trusted.source.checkoutHead = MAIN_WORKFLOW_SHA;
        f.trusted.source.ancestorOfV1 = false;
        f.trusted.run.workflowSha = MAIN_WORKFLOW_SHA;
        f.manifest.build.sha = MAIN_WORKFLOW_SHA;
        f.manifest.build.sentryRelease = MAIN_WORKFLOW_SHA;
      },
      error: /ancestor|provenance|main/i,
    },
    {
      name: 'unaudited build',
      base: 'v1-staging',
      mutate: (f) => {
        delete f.manifest.evidence.exportAudit;
        delete f.trusted.exportAudit;
      },
      error: /audit/i,
    },
    {
      name: 'audit hits',
      base: 'v1-staging',
      mutate: (f) => {
        f.manifest.evidence.exportAudit.hits = 1;
        f.trusted.exportAudit.hits = 1;
      },
      error: /audit/i,
    },
    {
      name: 'stale artifact bytes',
      mutate: (f) => {
        f.writeArtifactFile('landing/server/index.js', 'changed after seal\n');
      },
      error: /artifact|digest|stale/i,
    },
    {
      name: 'stale artifact missing file',
      mutate: (f) => {
        rmSync(join(f.artifactDir, 'landing/client/assets/app.js'));
      },
      error: /artifact|file|missing/i,
    },
    {
      name: 'unvetted hidden artifact file',
      mutate: (f) => {
        f.writeArtifactFile('landing/client/.unvetted-secret', 'untrusted hidden file\n');
        f.resync();
      },
      error: /hidden|artifact|vetted/i,
    },
    {
      name: 'different digest on rerun',
      base: 'v1-staging',
      mutate: (f) => {
        f.trusted.run.attempt = 2;
        f.trusted.approval.runAttempt = 2;
      },
      error: /attempt|rerun/i,
    },
    {
      name: 'checks digest mismatches artifact',
      mutate: (f) => {
        f.trusted.checks.artifactDigest = 'f'.repeat(64);
      },
      error: /check|digest|artifact/i,
    },
    {
      name: 'failed checks',
      mutate: (f) => {
        f.manifest.evidence.checks.status = 'failure';
        f.trusted.checks.status = 'failure';
      },
      error: /check/i,
    },
    {
      name: 'missing checks evidence',
      mutate: (f) => {
        delete f.manifest.evidence.checks;
      },
      error: /check/i,
    },
    {
      name: 'stale checks sha',
      mutate: (f) => {
        f.trusted.checks.sha = OTHER_SHA;
      },
      error: /check|sha/i,
    },
    {
      name: 'missing destination inventory origin',
      mutate: (f) => {
        f.inventory.origins.landing = '';
      },
      error: /origin|destination/i,
    },
    {
      name: 'missing manifest destination',
      mutate: (f) => {
        delete f.manifest.origins.landing;
      },
      error: /origin|destination/i,
    },
    {
      name: 'missing inventory environment',
      mutate: (f) => {
        delete f.inventory.environment;
      },
      error: /environment|inventory/i,
    },
    {
      name: 'misbound frontend service target',
      mutate: (f) => {
        f.mutateArtifactJson('landing/server/wrangler.json', (config) => {
          config.services[0].service = 'sevendays-dev-admin';
        });
        f.resync();
      },
      error: /binding|service|frontend/i,
    },
    {
      name: 'misbound frontend API_URL',
      mutate: (f) => {
        f.mutateArtifactJson('admin/server/wrangler.json', (config) => {
          config.vars.API_URL = 'https://example.invalid';
        });
        f.resync();
      },
      error: /api|url|origin|frontend/i,
    },
    {
      name: 'old Production Worker name',
      mutate: (f) => {
        f.mutateArtifactJson('landing/server/wrangler.json', (config) => {
          config.name = 'sevendays-v1-landing';
        });
        f.resync();
      },
      error: /worker|name/i,
    },
    {
      name: 'old Production panel name in manifest',
      mutate: (f) => {
        f.manifest.workers.admin = 'sevendays-admin';
      },
      error: /worker|name|inventory/i,
    },
    {
      name: 'mixed secret in built config',
      mutate: (f) => {
        f.mutateArtifactJson('landing/server/wrangler.json', (config) => {
          config.vars.DATABASE_URL = 'postgres://user:pass@example.invalid/db';
        });
        f.resync();
      },
      error: /secret|var|forbidden/i,
    },
    {
      name: 'mixed secret in manifest',
      mutate: (f) => {
        f.manifest.apiToken = 'synthetic-secret-token';
      },
      error: /secret|unknown|manifest/i,
    },
    {
      name: 'PostHog config present',
      mutate: (f) => {
        f.mutateArtifactJson('landing/server/wrangler.json', (config) => {
          config.vars.POSTHOG_LANDING_HOSTS = 'sevendays-landing.example.workers.dev';
        });
        f.resync();
      },
      error: /posthog/i,
    },
    {
      name: 'routes binding in frontend config',
      mutate: (f) => {
        f.mutateArtifactJson('landing/server/wrangler.json', (config) => {
          config.routes = [{ pattern: 'example.com/*', custom_domain: true }];
        });
        f.resync();
      },
      error: /forbidden|key|route/i,
    },
    {
      name: 'kv namespace binding in frontend config',
      mutate: (f) => {
        f.mutateArtifactJson('landing/server/wrangler.json', (config) => {
          config.kv_namespaces = [{ binding: 'KV', id: 'synthetic-kv' }];
        });
        f.resync();
      },
      error: /kv|binding|forbidden|key/i,
    },
    {
      name: 'durable objects migrations in frontend config',
      mutate: (f) => {
        f.mutateArtifactJson('landing/server/wrangler.json', (config) => {
          config.durable_objects = {
            bindings: [],
            migrations: [{ tag: 'v1', new_classes: ['Synthetic'] }],
          };
          config.migrations = [{ tag: 'v1', new_classes: ['Synthetic'] }];
        });
        f.resync();
      },
      error: /durable|migration|forbidden|key/i,
    },
    {
      name: 'extra rules glob in frontend config',
      mutate: (f) => {
        f.mutateArtifactJson('landing/server/wrangler.json', (config) => {
          config.rules[0].globs.push('**/*.txt');
        });
        f.resync();
      },
      error: /rules|glob|forbidden/i,
    },
    {
      name: 'cron trigger in frontend config',
      mutate: (f) => {
        f.mutateArtifactJson('landing/server/wrangler.json', (config) => {
          config.triggers = { crons: ['0 0 * * *'] };
        });
        f.resync();
      },
      error: /trigger|cron|forbidden/i,
    },
    {
      name: 'extra compatibility flag',
      mutate: (f) => {
        f.mutateArtifactJson('landing/server/wrangler.json', (config) => {
          config.compatibility_flags.push('nodejs_compat_v2');
        });
        f.resync();
      },
      error: /compat|flag|forbidden/i,
    },
    {
      name: 'unsafe binding in frontend config',
      mutate: (f) => {
        f.mutateArtifactJson('landing/server/wrangler.json', (config) => {
          config.unsafe = { bindings: [{ name: 'X', type: 'x' }] };
        });
        f.resync();
      },
      error: /unsafe|forbidden|key/i,
    },
    {
      name: 'non-default assets directory',
      mutate: (f) => {
        f.mutateArtifactJson('landing/server/wrangler.json', (config) => {
          config.assets.directory = '../other';
        });
        f.resync();
      },
      error: /asset|directory|forbidden/i,
    },
    {
      name: 'unauthorized reviewer',
      base: 'v1-staging',
      mutate: (f) => {
        f.trusted.approval.reviewer = 'someone-else';
      },
      error: /approval|reviewer|identity/i,
    },
    {
      name: 'missing approval',
      base: 'v1-staging',
      mutate: (f) => {
        f.trusted.approval = null;
      },
      error: /approval/i,
    },
    {
      name: 'pending approval',
      base: 'v1-staging',
      mutate: (f) => {
        f.trusted.approval.state = 'pending';
      },
      error: /approval/i,
    },
    {
      name: 'expired approval',
      base: 'v1-staging',
      mutate: (f) => {
        f.trusted.approval.expiresAt = '2026-12-27T11:59:59.000Z';
      },
      error: /expire|approval/i,
    },
    {
      name: 'replayed approval from another run',
      base: 'v1-staging',
      mutate: (f) => {
        f.trusted.approval.runId = '7777';
      },
      error: /approval|run|replay/i,
    },
    {
      name: 'replayed approval for another digest',
      base: 'v1-staging',
      mutate: (f) => {
        f.trusted.approval.artifactDigest = 'e'.repeat(64);
      },
      error: /approval|digest/i,
    },
    {
      name: 'unready unprotected environment',
      base: 'v1-staging',
      mutate: (f) => {
        f.trusted.environmentProtection.protected = false;
      },
      error: /environment|protect|ready/i,
    },
    {
      name: 'unready wrong reviewer environment',
      base: 'v1-staging',
      mutate: (f) => {
        f.trusted.environmentProtection.requiredReviewers = ['jeius', 'someone-else'];
      },
      error: /reviewer|environment/i,
    },
    {
      name: 'unready self-review blocked',
      base: 'v1-staging',
      mutate: (f) => {
        f.trusted.environmentProtection.allowSelfReview = false;
      },
      error: /self|review|environment/i,
    },
    {
      name: 'wrong environment name',
      base: 'v1-staging',
      mutate: (f) => {
        f.trusted.environmentProtection.name = 'v1';
      },
      error: /environment/i,
    },
    {
      name: 'missing sentry project identity',
      mutate: (f) => {
        delete f.manifest.build.sentryProjectId;
      },
      error: /sentry/i,
    },
    {
      name: 'swapped sentry org',
      mutate: (f) => {
        f.manifest.build.sentryOrg = 'other-studio';
      },
      error: /sentry/i,
    },
    {
      name: 'swapped sentry DSN digest',
      mutate: (f) => {
        f.manifest.build.sentryDsnSha256 = 'd'.repeat(64);
      },
      error: /sentry/i,
    },
    {
      name: 'built frontend omits sentry destination',
      mutate: (f) => {
        f.writeArtifactFile('landing/server/index.js', 'export default {};\n');
        f.resync();
      },
      error: /sentry/i,
    },
    {
      name: 'API config production rate-limit namespace',
      mutate: (f) => {
        f.mutateArtifactJson('api/wrangler.json', (config) => {
          config.ratelimits[0].namespace_id = '1001';
        });
        f.resync();
      },
      error: /namespace|rate/i,
    },
    {
      name: 'API config wrong bucket',
      mutate: (f) => {
        f.mutateArtifactJson('api/wrangler.json', (config) => {
          config.r2_buckets[0].bucket_name = 'sevendays-media';
        });
        f.resync();
      },
      error: /bucket/i,
    },
    {
      name: 'API config wrong account',
      mutate: (f) => {
        f.mutateArtifactJson('api/wrangler.json', (config) => {
          config.account_id = OTHER_ACCOUNT;
        });
        f.resync();
      },
      error: /account/i,
    },
    {
      name: 'API config missing media origin',
      mutate: (f) => {
        f.mutateArtifactJson('api/wrangler.json', (config) => {
          delete config.vars.MEDIA_SITE_ORIGIN;
        });
        f.resync();
      },
      error: /origin|media|var/i,
    },
    {
      name: 'API config leaks legacy mail var',
      mutate: (f) => {
        f.mutateArtifactJson('api/wrangler.json', (config) => {
          config.vars.LANDING_ORIGIN = 'https://example.invalid';
        });
        f.resync();
      },
      error: /secret|var|forbidden/i,
    },
    {
      name: 'custom build command in config',
      mutate: (f) => {
        f.mutateArtifactJson('api/wrangler.json', (config) => {
          config.build = { command: 'echo synthetic-build-hook' };
        });
        f.resync();
      },
      error: /build/i,
    },
    {
      name: 'unsanitized configPath in artifact config',
      mutate: (f) => {
        f.mutateArtifactJson('landing/server/wrangler.json', (config) => {
          config.configPath = '/tmp/candidate/checkout/wrangler.json';
        });
        f.resync();
      },
      error: /config|sanitiz/i,
    },
    {
      name: 'missing worker artifact config',
      mutate: (f) => {
        rmSync(join(f.artifactDir, 'admin/server/wrangler.json'));
      },
      error: /artifact|config|missing/i,
    },
    {
      name: 'schedule event has no release target',
      mutate: (f) => {
        f.trusted.run.event = 'schedule';
      },
      error: /schedule|event/i,
    },
    {
      name: 'manifest artifact digest mismatch',
      mutate: (f) => {
        f.manifest.artifactDigest = '0'.repeat(64);
      },
      error: /digest|artifact/i,
    },
  ];

  for (const row of rows) {
    const fixture = makeFixture(row.base ?? 'development');
    try {
      row.mutate(fixture);
      await assertRefused(fixture, row.error, row.name);
    } finally {
      fixture.cleanup();
    }
  }
});

test('release.mjs --verify cannot deploy and refuses mutating flags', async () => {
  await loadRelease();
  const fixture = makeFixture('development');
  try {
    const work = mkdtempSync(join(tmpdir(), '445-release-cli-'));
    try {
      const manifestPath = join(work, 'manifest.json');
      const inventoryPath = join(work, 'inventory.json');
      const trustedPath = join(work, 'trusted.json');
      writeFileSync(manifestPath, `${JSON.stringify(fixture.manifest, null, 2)}\n`);
      writeFileSync(inventoryPath, `${JSON.stringify(fixture.inventory, null, 2)}\n`);
      writeFileSync(trustedPath, `${JSON.stringify(fixture.trusted, null, 2)}\n`);
      const fakeBin = join(work, 'bin');
      mkdirSync(fakeBin);
      const marker = join(work, 'wrangler-ran');
      const fakeWrangler = join(fakeBin, 'wrangler');
      writeFileSync(fakeWrangler, `#!/bin/sh\nprintf ran > ${JSON.stringify(marker)}\nexit 99\n`);
      chmodSync(fakeWrangler, 0o755);
      const env = {
        ...process.env,
        PATH: `${fakeBin}:${process.env.PATH ?? ''}`,
      };
      const releasePath = join(HERE, 'release.mjs');
      const args = [
        releasePath,
        '--verify',
        '--manifest',
        manifestPath,
        '--inventory',
        inventoryPath,
        '--trusted',
        trustedPath,
        '--artifact',
        fixture.artifactDir,
      ];
      const ok = spawnSync(process.execPath, args, { cwd: work, env, encoding: 'utf8' });
      assert.equal(ok.status, 0, ok.stderr);
      assert.equal(ok.stderr.includes('synthetic-secret-token'), false);
      assert.equal(ok.stdout.includes(DEV_SHA), true, 'verify shows the full candidate SHA');
      assert.equal(
        ok.stdout.includes(fixture.manifest.artifactDigest),
        true,
        'verify shows digest'
      );
      assert.equal(ok.stdout.includes('sevendays-dev-landing'), true, 'verify shows workers');
      assert.equal(
        ok.stdout.includes(DEV_DSN),
        false,
        'verify must not print ingestion configuration'
      );
      assert.equal(existsSync(marker), false, 'verifier must not execute wrangler');

      const deploy = spawnSync(process.execPath, [...args, '--deploy'], {
        cwd: work,
        env,
        encoding: 'utf8',
      });
      assert.notEqual(deploy.status, 0, '--verify must refuse --deploy');
      assert.equal(existsSync(marker), false, 'mutating flags must not execute wrangler');

      const refusedFixture = makeFixture('development');
      try {
        refusedFixture.manifest.workers.landing = 'sevendays-landing';
        writeFileSync(manifestPath, JSON.stringify(refusedFixture.manifest));
        const refused = spawnSync(process.execPath, args, { cwd: work, env, encoding: 'utf8' });
        assert.notEqual(refused.status, 0);
        assert.equal(existsSync(marker), false);
      } finally {
        refusedFixture.cleanup();
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  } finally {
    fixture.cleanup();
  }
});

test('renderTargetConfigs renders both targets in isolation without PostHog or secrets', async () => {
  const { renderTargetConfigs, buildFrontendEnv } = await loadRelease();
  const repoRoot = '/synthetic/checkout';
  const devConfigs = renderTargetConfigs({
    environment: 'development',
    inventory: clone(DEV_INVENTORY),
    sourceSha: DEV_SHA,
    repoRoot,
  });
  const expectedApiInput = apiConfig('development', DEV_INVENTORY, DEV_SHA);
  delete expectedApiInput.no_bundle;
  expectedApiInput.main = join(repoRoot, 'apps/api/src/worker.ts');
  assert.deepEqual(devConfigs.api, expectedApiInput);
  const expectedLandingInput = frontendConfig('landing', 'development', DEV_INVENTORY, DEV_SHA);
  delete expectedLandingInput.no_bundle;
  delete expectedLandingInput.assets;
  delete expectedLandingInput.rules;
  expectedLandingInput.main = '@tanstack/react-start/server-entry';
  assert.deepEqual(devConfigs.landing, expectedLandingInput);
  const expectedAdminInput = frontendConfig('admin', 'development', DEV_INVENTORY, DEV_SHA);
  delete expectedAdminInput.no_bundle;
  delete expectedAdminInput.assets;
  delete expectedAdminInput.rules;
  expectedAdminInput.main = '@tanstack/react-start/server-entry';
  assert.deepEqual(devConfigs.admin, expectedAdminInput);

  const stagingConfigs = renderTargetConfigs({
    environment: 'v1-staging',
    inventory: clone(STAGING_INVENTORY),
    sourceSha: STAGING_SHA,
    repoRoot,
  });
  assert.equal(stagingConfigs.api.ratelimits[0].namespace_id, '2002');
  assert.equal(stagingConfigs.api.r2_buckets[0].bucket_name, 'sevendays-v1-staging-media');
  assert.deepEqual(
    stagingConfigs.api.vars,
    expectedApiVars('v1-staging', STAGING_INVENTORY, STAGING_SHA)
  );
  assert.equal(stagingConfigs.landing.name, 'sevendays-v1-staging-landing');
  assert.equal(stagingConfigs.admin.vars.CF_ANALYTICS_SCRIPT_API, 'sevendays-v1-staging-api');
  assert.equal(stagingConfigs.admin.vars.BETTER_AUTH_URL, STAGING_INVENTORY.origins.admin);

  for (const configs of [devConfigs, stagingConfigs]) {
    const serialized = JSON.stringify(configs);
    assert.equal(/posthog/i.test(serialized), false);
    assert.equal(
      /DATABASE_URL|RESEND_API_KEY|LANDING_ORIGIN|SENTRY_DSN|API_TOKEN|SECRET/i.test(serialized),
      false
    );
    for (const config of Object.values(configs)) {
      assert.equal('build' in config, false);
    }
  }

  const devEnv = buildFrontendEnv({
    environment: 'development',
    inventory: clone(DEV_INVENTORY),
    sourceSha: DEV_SHA,
  });
  assert.deepEqual(Object.keys(devEnv.landing).sort(), [
    'VITE_SENTRY_DSN',
    'VITE_SENTRY_ENVIRONMENT',
    'VITE_SENTRY_PROJECT',
    'VITE_SENTRY_RELEASE',
  ]);
  assert.deepEqual(Object.keys(devEnv.admin).sort(), [
    'VITE_SENTRY_DSN',
    'VITE_SENTRY_ENVIRONMENT',
    'VITE_SENTRY_ORG',
    'VITE_SENTRY_PROJECT',
    'VITE_SENTRY_RELEASE',
  ]);
  assert.deepEqual(devEnv.landing, {
    VITE_SENTRY_DSN: DEV_DSN,
    VITE_SENTRY_ENVIRONMENT: 'development',
    VITE_SENTRY_PROJECT: 'sevendays-dev',
    VITE_SENTRY_RELEASE: DEV_SHA,
  });
  assert.deepEqual(devEnv.admin, {
    VITE_SENTRY_DSN: DEV_DSN,
    VITE_SENTRY_ENVIRONMENT: 'development',
    VITE_SENTRY_ORG: 'example-studio',
    VITE_SENTRY_PROJECT: 'sevendays-dev',
    VITE_SENTRY_RELEASE: DEV_SHA,
  });
  for (const env of [devEnv.landing, devEnv.admin]) {
    assert.equal(
      Object.keys(env).some((key) => /posthog/i.test(key)),
      false
    );
  }

  const stagingEnv = buildFrontendEnv({
    environment: 'v1-staging',
    inventory: clone(STAGING_INVENTORY),
    sourceSha: STAGING_SHA,
  });
  assert.equal(stagingEnv.landing.VITE_SENTRY_DSN, STAGING_DSN);
  assert.equal(stagingEnv.landing.VITE_SENTRY_ENVIRONMENT, 'v1-staging');
  assert.equal(stagingEnv.landing.VITE_SENTRY_PROJECT, 'sevendays-v1-staging');
  assert.equal(stagingEnv.landing.VITE_SENTRY_RELEASE, STAGING_SHA);
  assert.equal(stagingEnv.admin.VITE_SENTRY_ORG, 'example-studio');
  assert.equal(JSON.stringify(stagingEnv).includes('posthog'), false);
});

test('inventory extensions require a canonical Sentry DSN, org and numeric project identity', async () => {
  const { renderTargetConfigs, buildFrontendEnv } = await loadRelease();
  const rows = [
    ['missing sentryOrg', (inv) => delete inv.sentryOrg],
    [
      'malformed sentryOrg',
      (inv) => {
        inv.sentryOrg = 'Example_Studio';
      },
    ],
    ['missing sentryProjectId', (inv) => delete inv.sentryProjectId],
    [
      'numeric sentryProjectId instead of string',
      (inv) => {
        inv.sentryProjectId = 456;
      },
    ],
    ['missing sentryDsn', (inv) => delete inv.sentryDsn],
    [
      'DSN numeric id mismatch',
      (inv) => {
        inv.sentryDsn = 'https://synthetic@o123.ingest.sentry.io/999';
        inv.sentryProjectId = '456';
      },
    ],
    [
      'DSN foreign host',
      (inv) => {
        inv.sentryDsn = 'https://synthetic@o123.ingest.sentry.io.example/456';
        inv.sentryProjectId = '456';
      },
    ],
    [
      'DSN http',
      (inv) => {
        inv.sentryDsn = 'http://synthetic@o123.ingest.sentry.io/456';
        inv.sentryProjectId = '456';
      },
    ],
    [
      'DSN query',
      (inv) => {
        inv.sentryDsn = 'https://synthetic@o123.ingest.sentry.io/456?x=1';
        inv.sentryProjectId = '456';
      },
    ],
    [
      'DSN extra path',
      (inv) => {
        inv.sentryDsn = 'https://synthetic@o123.ingest.sentry.io/456/x';
        inv.sentryProjectId = '456';
      },
    ],
  ];
  for (const [name, mutate] of rows) {
    const inventory = clone(DEV_INVENTORY);
    mutate(inventory);
    assert.throws(
      () =>
        renderTargetConfigs({
          environment: 'development',
          inventory,
          sourceSha: DEV_SHA,
          repoRoot: '/synthetic',
        }),
      /sentry/i,
      name
    );
    assert.throws(
      () => buildFrontendEnv({ environment: 'development', inventory, sourceSha: DEV_SHA }),
      /sentry/i,
      name
    );
  }
});

test('sealRelease sanitizes configs, binds digest and passes verifyRelease', async () => {
  const { sealRelease, verifyRelease } = await loadRelease();
  const fixture = makeFixture('development', {
    prepareArtifact: ({ artifactDir, inventory, sourceSha, environment }) => {
      mkdirSync(join(artifactDir, 'api'), { recursive: true });
      mkdirSync(join(artifactDir, 'landing', 'server'), { recursive: true });
      mkdirSync(join(artifactDir, 'landing', 'client', 'assets'), { recursive: true });
      mkdirSync(join(artifactDir, 'admin', 'server'), { recursive: true });
      mkdirSync(join(artifactDir, 'admin', 'client', 'assets'), { recursive: true });
      const rawApi = {
        ...apiConfig(environment, inventory, sourceSha),
        main: '/synthetic/checkout/apps/api/src/worker.ts',
        no_bundle: false,
      };
      writeFileSync(join(artifactDir, 'api', 'wrangler.json'), JSON.stringify(rawApi));
      writeFileSync(join(artifactDir, 'api', 'index.js'), 'export default {};\n');
      for (const role of ['landing', 'admin']) {
        const raw = {
          ...PLUGIN_INERT_CONFIG,
          ...frontendConfig(role, environment, inventory, sourceSha),
          configPath: '/synthetic/checkout/wrangler.json',
          userConfigPath: '/synthetic/checkout/wrangler.json',
          definedEnvironments: [],
          topLevelName: inventory.workers[role],
          jsx_factory: 'React.createElement',
          jsx_fragment: 'React.Fragment',
          dev: { ip: 'localhost', local_protocol: 'http' },
        };
        writeFileSync(join(artifactDir, role, 'server', 'wrangler.json'), JSON.stringify(raw));
        writeFileSync(
          join(artifactDir, role, 'server', 'index.js'),
          bundleTokens(role, environment, inventory, sourceSha)
        );
        writeFileSync(join(artifactDir, role, 'client', 'assets', 'app.js'), '/* asset */\n');
      }
    },
  });
  try {
    const meta = {
      environment: 'development',
      sourceSha: DEV_SHA,
      workflowSha: DEV_SHA,
      workflowRef: 'refs/heads/main',
      runId: '9001',
      runAttempt: 1,
      event: 'push',
      evidence: {
        checks: {
          status: 'success',
          sha: DEV_SHA,
          runId: '9001',
          runAttempt: 1,
        },
      },
    };
    const manifest = sealRelease({
      artifactDir: fixture.artifactDir,
      inventory: clone(DEV_INVENTORY),
      meta,
      apiMain: 'index.js',
    });
    const api = JSON.parse(readFileSync(join(fixture.artifactDir, 'api', 'wrangler.json'), 'utf8'));
    assert.equal(api.main, 'index.js');
    assert.equal(api.no_bundle, true);
    for (const role of ['landing', 'admin']) {
      const config = JSON.parse(
        readFileSync(join(fixture.artifactDir, role, 'server', 'wrangler.json'), 'utf8')
      );
      assert.equal('configPath' in config, false);
      assert.equal('userConfigPath' in config, false);
      assert.equal('definedEnvironments' in config, false);
      assert.equal('topLevelName' in config, false);
      assert.equal('jsx_factory' in config, false);
      assert.equal('jsx_fragment' in config, false);
      assert.equal('dev' in config, false);
    }
    const independentFiles = listArtifactFiles(fixture.artifactDir);
    const independentDigest = artifactDigest(independentFiles);
    assert.equal(manifest.artifactDigest, independentDigest);
    assert.deepEqual(manifest.artifactFiles, independentFiles);
    assert.equal(manifest.evidence.checks.artifactDigest, independentDigest);
    assert.deepEqual(manifest.origins, DEV_INVENTORY.origins);
    assert.deepEqual(manifest.sentry, {
      org: 'example-studio',
      project: 'sevendays-dev',
      projectId: '12345678901234567',
    });

    const result = verifyRelease({
      manifest,
      inventory: clone(DEV_INVENTORY),
      artifactDir: fixture.artifactDir,
      trusted: {
        ...fixture.trusted,
        checks: { ...fixture.trusted.checks, artifactDigest: independentDigest },
      },
    });
    assert.equal(result.ok, true);
    assert.equal(result.artifactDigest, independentDigest);
  } finally {
    fixture.cleanup();
  }
});

test('sealRelease refuses custom build hooks, secrets and missing Sentry tokens', async () => {
  const { sealRelease } = await loadRelease();
  const rows = [
    {
      name: 'build hook',
      prepare: ({ artifactDir, inventory, sourceSha, environment }) => {
        const config = apiConfig(environment, inventory, sourceSha);
        config.build = { command: 'echo synthetic-build-hook' };
        writeFileSync(join(artifactDir, 'api', 'wrangler.json'), JSON.stringify(config));
      },
      error: /build/i,
    },
    {
      name: 'secret var',
      prepare: ({ artifactDir, inventory, sourceSha, environment }) => {
        const config = frontendConfig('landing', environment, inventory, sourceSha);
        config.vars.RESEND_API_KEY = 'synthetic-secret-token';
        writeFileSync(
          join(artifactDir, 'landing', 'server', 'wrangler.json'),
          JSON.stringify(config)
        );
      },
      error: /secret|var|forbidden/i,
    },
    {
      name: 'missing admin Sentry org token',
      prepare: ({ artifactDir, inventory, sourceSha, environment }) => {
        writeFileSync(
          join(artifactDir, 'admin', 'server', 'index.js'),
          JSON.stringify([inventory.sentryDsn])
        );
      },
      error: /sentry/i,
    },
    {
      name: 'routes binding in sealed frontend config',
      prepare: ({ artifactDir, inventory, sourceSha, environment }) => {
        const config = frontendConfig('landing', environment, inventory, sourceSha);
        config.routes = [{ pattern: 'example.com/*', custom_domain: true }];
        writeFileSync(
          join(artifactDir, 'landing', 'server', 'wrangler.json'),
          JSON.stringify(config)
        );
      },
      error: /forbidden|key|route/i,
    },
    {
      name: 'kv namespace binding in sealed frontend config',
      prepare: ({ artifactDir, inventory, sourceSha, environment }) => {
        const config = frontendConfig('landing', environment, inventory, sourceSha);
        config.kv_namespaces = [{ binding: 'KV', id: 'synthetic-kv' }];
        writeFileSync(
          join(artifactDir, 'landing', 'server', 'wrangler.json'),
          JSON.stringify(config)
        );
      },
      error: /kv|binding|forbidden|key/i,
    },
    {
      name: 'durable objects migrations in sealed frontend config',
      prepare: ({ artifactDir, inventory, sourceSha, environment }) => {
        const config = frontendConfig('landing', environment, inventory, sourceSha);
        config.durable_objects = {
          bindings: [],
          migrations: [{ tag: 'v1', new_classes: ['Synthetic'] }],
        };
        config.migrations = [{ tag: 'v1', new_classes: ['Synthetic'] }];
        writeFileSync(
          join(artifactDir, 'landing', 'server', 'wrangler.json'),
          JSON.stringify(config)
        );
      },
      error: /durable|migration|forbidden|key/i,
    },
    {
      name: 'extra rules glob in sealed frontend config',
      prepare: ({ artifactDir, inventory, sourceSha, environment }) => {
        const config = frontendConfig('landing', environment, inventory, sourceSha);
        config.rules[0].globs.push('**/*.txt');
        writeFileSync(
          join(artifactDir, 'landing', 'server', 'wrangler.json'),
          JSON.stringify(config)
        );
      },
      error: /rules|glob|forbidden/i,
    },
    {
      name: 'unvetted hidden artifact file in seal',
      prepare: ({ artifactDir }) => {
        writeFileSync(join(artifactDir, 'landing', 'client', '.unvetted-secret'), 'x\n');
      },
      error: /hidden|artifact|vetted/i,
    },
  ];
  for (const row of rows) {
    const fixture = makeFixture('development', {
      prepareArtifact: (args) => {
        writeArtifact(args.artifactDir, args);
        row.prepare(args);
      },
    });
    try {
      assert.throws(
        () =>
          sealRelease({
            artifactDir: fixture.artifactDir,
            inventory: clone(DEV_INVENTORY),
            meta: {
              environment: 'development',
              sourceSha: DEV_SHA,
              workflowSha: DEV_SHA,
              workflowRef: 'refs/heads/main',
              runId: '9001',
              runAttempt: 1,
              event: 'push',
              evidence: {
                checks: { status: 'success', sha: DEV_SHA, runId: '9001', runAttempt: 1 },
              },
            },
            apiMain: 'index.js',
          }),
        row.error,
        row.name
      );
    } finally {
      fixture.cleanup();
    }
  }
});

test('validateE2eTargets requires exact HTTPS inventory origins and both private editions only', async () => {
  const { validateE2eTargets } = await loadRelease();
  assert.equal(
    validateE2eTargets({
      environment: 'development',
      inventory: clone(DEV_INVENTORY),
      baseUrl: DEV_INVENTORY.origins.landing,
      apiUrl: DEV_INVENTORY.origins.api,
      adminUrl: DEV_INVENTORY.origins.admin,
    }).ok,
    true
  );
  assert.equal(
    validateE2eTargets({
      environment: 'v1-staging',
      inventory: clone(STAGING_INVENTORY),
      baseUrl: STAGING_INVENTORY.origins.landing,
      apiUrl: STAGING_INVENTORY.origins.api,
      adminUrl: STAGING_INVENTORY.origins.admin,
    }).ok,
    true
  );
  const rows = [
    [
      'http landing',
      { baseUrl: 'http://sevendays-dev-landing.sevendays-nonprod.workers.dev' },
      /https/i,
    ],
    ['path in landing', { baseUrl: `${DEV_INVENTORY.origins.landing}/x` }, /origin|url/i],
    ['swapped environment', { environment: 'v1-staging' }, /environment|origin/i],
    ['teaser environment', { environment: 'teaser' }, /environment/i],
    [
      'old production host',
      { baseUrl: 'https://sevendays-v1-landing.sevendays-nonprod.workers.dev' },
      /origin|url/i,
    ],
    ['missing admin url', { adminUrl: '' }, /admin|url/i],
    [
      'lookalike api URL',
      { apiUrl: 'https://sevendays-dev-api.sevendays-nonprod.workers.dev.attacker.example' },
      /origin|url/i,
    ],
  ];
  for (const [name, overrides, pattern] of rows) {
    assert.throws(
      () =>
        validateE2eTargets({
          environment: 'development',
          inventory: clone(DEV_INVENTORY),
          baseUrl: DEV_INVENTORY.origins.landing,
          apiUrl: DEV_INVENTORY.origins.api,
          adminUrl: DEV_INVENTORY.origins.admin,
          ...overrides,
        }),
      pattern,
      name
    );
  }
});

function loadYaml() {
  const pnpmDir = join(ROOT, 'node_modules', '.pnpm');
  const entry = readdirSync(pnpmDir).find((name) => name.startsWith('js-yaml@'));
  if (!entry) throw new Error('js-yaml not installed in node_modules/.pnpm');
  const require = createRequire(import.meta.url);
  return require(join(pnpmDir, entry, 'node_modules', 'js-yaml', 'index.js'));
}

function readWorkflow(name) {
  const yaml = loadYaml();
  const text = readFileSync(join(ROOT, '.github', 'workflows', name), 'utf8');
  return { text, doc: yaml.load(text) };
}

function jobRuns(doc, jobId) {
  const job = doc.jobs[jobId];
  return (job.steps ?? []).map((step) => step.run ?? '').join('\n');
}

test('ci.yml keeps checks for both branches and only a gated Development release path', () => {
  const { doc, text } = readWorkflow('ci.yml');
  assert.deepEqual(doc.on.push.branches, ['main', 'v1']);
  assert.deepEqual(doc.on.pull_request.branches, ['main', 'v1']);
  assert.equal(typeof doc.on.schedule, 'undefined');
  assert.equal(typeof doc.on.workflow_dispatch, 'undefined');

  assert.deepEqual(Object.keys(doc.jobs).sort(), ['build', 'check', 'deploy-development']);
  assert.match(jobRuns(doc, 'check'), /pnpm check/);
  assert.match(jobRuns(doc, 'check'), /pnpm build/);

  const allText = JSON.stringify(doc);
  assert.equal(/deploy-teaser|deploy-v1|Deploy teaser|Deploy v1 \(private\)/i.test(allText), false);
  assert.equal(/environment:\s*['"]?teaser\b/i.test(text), false);
  assert.equal(/environment:\s*['"]?v1\b/i.test(text), false);
  assert.equal(/--name\s+sevendays-(api|landing|admin|v1-)/.test(text), false);
  assert.equal(/wrangler secret put/.test(text), false);
  assert.equal(/r2 bucket create|workers.*create/i.test(text), false);

  const build = doc.jobs.build;
  assert.equal(build.environment, undefined, 'unprivileged Development build has no environment');
  assert.equal(/secrets\./.test(JSON.stringify(build)), false, 'build job gets no secrets');
  const buildIf = String(build.if ?? '');
  assert.match(buildIf, /github\.event_name == 'push'/);
  assert.match(buildIf, /github\.ref == 'refs\/heads\/main'/);
  assert.match(buildIf, /vars\.DEVELOPMENT_COMMISSIONED == 'true'/);
  const buildRuns = jobRuns(doc, 'build');
  assert.match(buildRuns, /pnpm install --frozen-lockfile/);
  assert.match(buildRuns, /pnpm build:packages/);
  assert.match(buildRuns, /pnpm --filter @sevendays\/api build/);
  assert.match(buildRuns, /release\.mjs render/);
  assert.match(buildRuns, /CLOUDFLARE_VITE_WRANGLER_CONFIG_PATH/);
  assert.match(buildRuns, /VITE_POSTHOG_KEY/);
  assert.match(buildRuns, /wrangler deploy --dry-run --no-bundle --no-x-provision --config/);
  assert.match(buildRuns, /release\.mjs seal/);
  assert.match(buildRuns, /GITHUB_STEP_SUMMARY/);
  assert.match(JSON.stringify(doc.jobs.build), /actions\/upload-artifact@v4/);
  assert.match(JSON.stringify(doc.jobs.build.outputs ?? {}), /steps\.seal\.outputs\.digest/);
  assert.equal(/wrangler deploy(?! --dry-run)/.test(buildRuns), false, 'build never deploys');

  const deploy = doc.jobs['deploy-development'];
  assert.match(String(deploy.if ?? ''), /github\.event_name == 'push'/);
  assert.match(String(deploy.if ?? ''), /github\.ref == 'refs\/heads\/main'/);
  assert.match(String(deploy.if ?? ''), /vars\.DEVELOPMENT_COMMISSIONED == 'true'/);
  assert.equal(
    typeof deploy.environment === 'string' ? deploy.environment : deploy.environment?.name,
    'development'
  );
  assert.match(String(deploy.concurrency?.group ?? ''), /development/);
  assert.equal(deploy.concurrency?.['cancel-in-progress'], false);
  const needs = Array.isArray(deploy.needs) ? deploy.needs : [deploy.needs];
  assert.equal(needs.includes('build'), true);
  assert.equal(needs.includes('check'), true);
  const deployText = JSON.stringify(deploy);
  assert.equal(
    /pnpm (check|test|build)/.test(deployText),
    false,
    'privileged job does not rebuild'
  );
  assert.equal(/v1_sha|inputs\.v1_sha/.test(deployText), false);
  const deployRuns = jobRuns(doc, 'deploy-development');
  assert.match(JSON.stringify(deploy), /needs\.build\.outputs\.artifact-digest/);
  assert.match(deployRuns, /release\.mjs (--verify|digest)/);
  assert.match(deployRuns, /--verify/);
  assert.match(deployRuns, /--no-bundle/);
  assert.match(deployRuns, /--no-x-provision/);
  assert.match(deployRuns, /--config/);
  assert.match(deployRuns, /--artifact/);
  assert.equal(/--var\b/.test(deployRuns), false);
  assert.equal(/wrangler secret put/.test(deployRuns), false);
  assert.equal(/--name\b/.test(deployRuns), false);
  assert.equal(
    /pnpm install/.test(deployRuns),
    false,
    'no candidate package scripts in privileged job'
  );
  assert.equal(/secrets\.CLOUDFLARE_API_TOKEN/.test(JSON.stringify(deploy.env ?? {})), false);
  const deploySteps = deploy.steps.filter((step) => /wrangler deploy/.test(step.run ?? ''));
  assert.equal(deploySteps.length > 0, true);
  for (const step of deploySteps) {
    assert.equal(/--no-bundle/.test(step.run), true);
    assert.equal(/--no-x-provision/.test(step.run), true);
    assert.equal(/--config/.test(step.run), true);
    assert.match(JSON.stringify(step.env ?? {}), /secrets\.CLOUDFLARE_API_TOKEN/);
  }
  assert.equal(
    (JSON.stringify(deploy).match(/secrets\.CLOUDFLARE_API_TOKEN/g) ?? []).length,
    deploySteps.length,
    'only deploy steps receive the Cloudflare token'
  );
});

test('v1-staging.yml is a main-only trusted dispatch with detached provenance, audit, sealed upload and approval job', () => {
  const { doc, text } = readWorkflow('v1-staging.yml');
  assert.deepEqual(Object.keys(doc.on), ['workflow_dispatch']);
  const input = doc.on.workflow_dispatch.inputs.v1_sha;
  assert.equal(input.required, true);
  assert.equal(input.type, 'string');
  assert.equal(/^40-hex|40-character|full 40/i.test(`${input.description} ${text}`), true);
  assert.equal(doc.permissions.contents, 'read');

  assert.deepEqual(Object.keys(doc.jobs).sort(), ['build', 'deploy']);
  for (const [id, job] of Object.entries(doc.jobs)) {
    assert.match(String(job.if ?? ''), /github\.ref == 'refs\/heads\/main'/, `${id} main-only`);
    assert.equal(/inputs\.v1_sha/.test(String(job.if ?? '')), false);
  }
  assert.equal(doc.jobs.build.environment, undefined, 'build happens before approval');
  assert.equal(/secrets\./.test(JSON.stringify(doc.jobs.build)), false, 'build has no secrets');

  const build = doc.jobs.build;
  const buildText = JSON.stringify(build);
  assert.match(buildText, /actions\/checkout@v4/);
  assert.match(buildText, /fetch-depth"\s*:\s*0/);
  assert.match(buildText, /persist-credentials"\s*:\s*false/);
  const buildRuns = jobRuns(doc, 'build');
  assert.match(buildRuns, /\^\[0-9a-f\]\{40\}\$/);
  assert.match(buildRuns, /git[^\n]*worktree add --detach/);
  assert.match(buildRuns, /rev-parse HEAD/);
  assert.match(buildRuns, /merge-base --is-ancestor/);
  assert.match(buildRuns, /origin\/v1/);
  assert.match(buildRuns, /pnpm install --frozen-lockfile/);
  assert.match(buildRuns, /pnpm build:packages/);
  assert.match(buildRuns, /pnpm --filter @sevendays\/api build/);
  assert.match(buildRuns, /pnpm check/);
  assert.match(buildRuns, /pnpm build/);
  assert.match(buildRuns, /audit-v1-absence\.mjs "\$V1_SHA" --repo "\$V1_CHECKOUT"/);
  assert.match(buildRuns, /release\.mjs render/);
  assert.match(buildRuns, /CLOUDFLARE_VITE_WRANGLER_CONFIG_PATH/);
  assert.match(buildRuns, /VITE_POSTHOG_KEY/);
  assert.match(buildRuns, /wrangler deploy --dry-run --no-bundle --no-x-provision --config/);
  assert.match(buildRuns, /release\.mjs seal/);
  assert.match(buildRuns, /GITHUB_STEP_SUMMARY/);
  assert.match(buildRuns, /digest|artifactDigest/i);
  assert.match(JSON.stringify(doc.jobs.build), /actions\/upload-artifact@v4/);
  assert.match(JSON.stringify(doc.jobs.build.outputs ?? {}), /steps\.seal\.outputs\.digest/);
  assert.equal(
    /wrangler deploy(?! --dry-run)/.test(buildRuns),
    false,
    'candidate job never deploys'
  );
  assert.equal(/secrets\./.test(buildRuns), false);

  const deploy = doc.jobs.deploy;
  assert.match(String(deploy.if ?? ''), /vars\.V1_STAGING_COMMISSIONED == 'true'/);
  assert.equal(
    typeof deploy.environment === 'string' ? deploy.environment : deploy.environment?.name,
    'v1-staging'
  );
  assert.match(String(deploy.concurrency?.group ?? ''), /v1-staging/);
  assert.equal(deploy.concurrency?.['cancel-in-progress'], false);
  const needs = Array.isArray(deploy.needs) ? deploy.needs : [deploy.needs];
  assert.equal(needs.includes('build'), true);
  const deployText = JSON.stringify(deploy);
  assert.equal(
    /inputs\.v1_sha/.test(JSON.stringify(deploy.steps?.map((s) => s.with ?? {}))),
    false,
    'no candidate checkout'
  );
  assert.equal(/ref:\s*\$\{\{\s*inputs\.v1_sha/.test(deployText), false);
  assert.equal(
    /pnpm (check|test|build)/.test(deployText),
    false,
    'privileged job does not run candidate builds'
  );
  const deployRuns = jobRuns(doc, 'deploy');
  assert.match(JSON.stringify(deploy), /needs\.build\.outputs\.artifact-digest/);
  assert.match(deployRuns, /release\.mjs --verify/);
  assert.match(deployRuns, /release\.mjs digest/);
  assert.match(deployRuns, /actions\/runs\/\$RUN_ID\/approvals|actions\/runs\/.*\/approvals/);
  assert.match(deployRuns, /environments\/v1-staging/);
  assert.match(deployRuns, /github\.run_id|RUN_ID/);
  assert.match(deployRuns, /github\.run_attempt|RUN_ATTEMPT/);
  assert.match(deployRuns, /v1_sha|V1_SHA/);
  assert.match(deployRuns, /--verify/);
  assert.match(deployRuns, /--manifest/);
  assert.match(deployRuns, /--inventory/);
  assert.match(deployRuns, /--trusted/);
  assert.match(deployRuns, /--artifact/);
  assert.match(deployRuns, /wrangler deploy --no-bundle --no-x-provision --config/);
  assert.equal(/--var\b/.test(deployRuns), false);
  assert.equal(/wrangler secret put/.test(deployRuns), false);
  assert.equal(/--name\b/.test(deployRuns), false);
  assert.equal(/pnpm install/.test(deployRuns), false);
  const deploySteps = deploy.steps.filter((step) => /wrangler deploy/.test(step.run ?? ''));
  assert.equal(deploySteps.length, 3, 'api, landing and admin deploys');
  for (const step of deploySteps) {
    assert.match(step.run, /--no-bundle/);
    assert.match(step.run, /--no-x-provision/);
    assert.match(step.run, /--config/);
    assert.match(JSON.stringify(step.env ?? {}), /secrets\.CLOUDFLARE_API_TOKEN/);
  }
  assert.equal(
    (JSON.stringify(deploy).match(/secrets\.CLOUDFLARE_API_TOKEN/g) ?? []).length,
    deploySteps.length,
    'only deploy steps receive scoped credentials'
  );
  assert.equal(/teaser|Deploy v1 \(private\)/.test(text), false);
});

test('e2e.yml exposes only Development/V1 Staging, protects targets, uses exact-host service tokens and no deploy capability', () => {
  const { doc } = readWorkflow('e2e.yml');
  const dispatch = doc.on.workflow_dispatch.inputs.environment;
  assert.equal(dispatch.type, 'choice');
  assert.deepEqual(dispatch.options, ['development', 'v1-staging']);
  assert.equal(dispatch.default, 'development');
  assert.equal(typeof doc.on.schedule, 'object');
  assert.equal(/teaser|options:\s*\[[^\]]*v1\s*\]/.test(JSON.stringify(doc.on)), false);

  const smoke = doc.jobs.smoke;
  assert.match(String(smoke.if ?? ''), /vars\.DEVELOPMENT_COMMISSIONED == 'true'/);
  const envExpr =
    typeof smoke.environment === 'string' ? smoke.environment : smoke.environment?.name;
  assert.match(envExpr, /inputs\.environment \|\| 'development'/);
  const env = smoke.env;
  assert.match(JSON.stringify(env.E2E_ENVIRONMENT ?? ''), /inputs\.environment \|\| 'development'/);
  assert.equal(env.E2E_BASE_URL, '${{ vars.E2E_BASE_URL }}');
  assert.equal(env.E2E_API_URL, '${{ vars.E2E_API_URL }}');
  assert.equal(env.E2E_ADMIN_URL, '${{ vars.E2E_ADMIN_URL }}');
  assert.equal(env.E2E_INVENTORY_JSON, '${{ vars.E2E_INVENTORY_JSON }}');
  assert.equal(env.E2E_ACCESS_CLIENT_ID, '${{ secrets.E2E_ACCESS_CLIENT_ID }}');
  assert.equal(env.E2E_ACCESS_CLIENT_SECRET, '${{ secrets.E2E_ACCESS_CLIENT_SECRET }}');
  assert.equal(env.E2E_SMOKE_STAFF_EMAIL, '${{ secrets.E2E_SMOKE_STAFF_EMAIL }}');
  assert.equal(env.E2E_SMOKE_STAFF_PASSWORD, '${{ secrets.E2E_SMOKE_STAFF_PASSWORD }}');
  assert.equal(
    Object.hasOwn(env, 'E2E_VISUAL_EVIDENCE'),
    false,
    'ordinary protected smoke must not opt into visual evidence'
  );
  assert.equal(
    Object.hasOwn(env, 'E2E_PRIVATE_SCENARIOS'),
    false,
    'ordinary protected smoke must not opt into private scenarios'
  );
  const runs = jobRuns(doc, 'smoke');
  assert.match(runs, /release\.mjs verify-e2e/);
  assert.match(runs, /--base-url/);
  assert.match(runs, /--api-url/);
  assert.match(runs, /--admin-url/);
  assert.match(runs, /pnpm test:e2e e2e\/smoke\/production\.spec\.ts/);
  assert.equal(
    /e2e\/visual|E2E_VISUAL_EVIDENCE|E2E_PRIVATE_SCENARIOS/.test(runs),
    false,
    'ordinary smoke workflow must stay separate from visual/private opt-ins'
  );
  assert.equal(
    /wrangler deploy|wrangler secret|r2 bucket create|workers.*create/i.test(runs),
    false
  );
  assert.equal(/CLOUDFLARE_API_TOKEN/.test(JSON.stringify(doc)), false);
  assert.equal(/actions\/upload-artifact/.test(JSON.stringify(smoke.steps)), true);
  const uploads = smoke.steps.filter((step) =>
    String(step.uses ?? '').startsWith('actions/upload-artifact')
  );
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].with.path, 'playwright-report/status.json');
  assert.equal(/test-results|playwright-report\/\s*$/m.test(String(uploads[0].with.path)), false);
  assert.equal(/trace|screenshot|video/i.test(JSON.stringify(uploads[0].with)), false);
  assert.equal(/raw|failure/i.test(String(uploads[0].name ?? '')), false);
});

test('playwright config requires explicit HTTPS origins and disables raw failure artifacts, output preservation and aria snapshot capture', () => {
  const configPath = join(ROOT, 'playwright.config.ts');
  const runConfig = (env) =>
    spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const m = await import(${JSON.stringify(configPath)}); console.log(JSON.stringify({use:m.default.use,reporter:m.default.reporter,preserveOutput:m.default.preserveOutput,noCopyPrompt:process.env.PLAYWRIGHT_NO_COPY_PROMPT}));`,
      ],
      {
        cwd: ROOT,
        env: { PATH: process.env.PATH ?? '', ...env },
        encoding: 'utf8',
      }
    );
  const missing = runConfig({});
  assert.notEqual(missing.status, 0);
  assert.match(`${missing.stdout}${missing.stderr}`, /E2E_BASE_URL/);

  const http = runConfig({
    E2E_BASE_URL: 'http://sevendays-dev-landing.sevendays-nonprod.workers.dev',
  });
  assert.notEqual(http.status, 0);
  assert.match(`${http.stdout}${http.stderr}`, /HTTPS|https/);

  const withPath = runConfig({
    E2E_BASE_URL: 'https://sevendays-dev-landing.sevendays-nonprod.workers.dev/path',
  });
  assert.notEqual(withPath.status, 0);

  const ok = runConfig({
    E2E_BASE_URL: 'https://sevendays-dev-landing.sevendays-nonprod.workers.dev',
  });
  assert.equal(ok.status, 0, ok.stderr);
  const parsed = JSON.parse(ok.stdout.trim().split('\n').at(-1));
  assert.equal(parsed.use.trace, 'off');
  assert.equal(parsed.use.screenshot, 'off');
  assert.equal(parsed.use.video, 'off');
  assert.equal(parsed.use.serviceWorkers, 'block');
  assert.equal(parsed.preserveOutput, 'never');
  assert.equal(parsed.noCopyPrompt, '1');
  assert.equal(/test-results/.test(JSON.stringify(parsed)), false);
  assert.equal(Array.isArray(parsed.reporter), true);
  assert.equal(parsed.reporter.length, 1, 'protected runs keep only the status reporter');
  assert.equal(JSON.stringify(parsed.reporter).includes('status.json'), true);
  assert.equal(JSON.stringify(parsed.reporter).includes('status-reporter.ts'), true);
  assert.equal(/'list'|"list"/.test(JSON.stringify(parsed.reporter)), false);
  assert.equal(JSON.stringify(parsed.reporter).includes('html'), false);

  const visualOptIn = runConfig({
    E2E_BASE_URL: 'https://sevendays-dev-landing.sevendays-nonprod.workers.dev',
    E2E_VISUAL_EVIDENCE: '1',
  });
  assert.equal(visualOptIn.status, 0, visualOptIn.stderr);
  const parsedVisualOptIn = JSON.parse(visualOptIn.stdout.trim().split('\n').at(-1));
  assert.equal(
    parsedVisualOptIn.preserveOutput,
    'never',
    'explicit visual evidence opt-in must not re-enable protected failure output retention'
  );
  assert.equal(parsedVisualOptIn.noCopyPrompt, '1');
});

test('e2e smoke helpers enforce explicit HTTPS origins, edition split and exact-host Access headers', async () => {
  const envModule = await import('../../e2e/smoke/env.ts');
  const accessModule = await import('../../e2e/smoke/access.ts');
  const editionModule = await import('../../e2e/smoke/edition.ts');

  assert.deepEqual(editionModule.bookingExpectation('development'), {
    edition: 'development',
    expectedStatus: 200,
    expectsBookingForm: true,
    expectsBookingControlsAbsent: false,
  });
  assert.deepEqual(editionModule.bookingExpectation('v1-staging'), {
    edition: 'v1-staging',
    expectedStatus: 404,
    expectsBookingForm: false,
    expectsBookingControlsAbsent: true,
  });
  assert.throws(() => editionModule.bookingExpectation('teaser'), /development|v1-staging/);

  assert.equal(
    envModule.isExactHttpsOrigin('https://sevendays-dev-landing.sevendays-nonprod.workers.dev'),
    true
  );
  assert.equal(
    envModule.isExactHttpsOrigin('http://sevendays-dev-landing.sevendays-nonprod.workers.dev'),
    false
  );
  assert.equal(
    envModule.isExactHttpsOrigin(
      'https://sevendays-dev-landing.sevendays-nonprod.workers.dev/path'
    ),
    false
  );
  assert.equal(
    envModule.isExactHttpsOrigin(
      'https://user:pass@sevendays-dev-landing.sevendays-nonprod.workers.dev'
    ),
    false
  );
  assert.equal(envModule.isExactHttpsOrigin(''), false);

  const allowedOrigins = [
    DEV_INVENTORY.origins.landing,
    DEV_INVENTORY.origins.api,
    DEV_INVENTORY.origins.admin,
  ];
  const config = {
    environment: 'development',
    allowedOrigins,
    accessClientId: 'synthetic-client-id',
    accessClientSecret: 'synthetic-client-secret',
  };
  assert.deepEqual(
    accessModule.accessHeadersForRequest(
      { url: `${DEV_INVENTORY.origins.landing}/`, method: 'GET', headers: {} },
      config
    ),
    {
      'CF-Access-Client-Id': 'synthetic-client-id',
      'CF-Access-Client-Secret': 'synthetic-client-secret',
    }
  );
  assert.equal(
    accessModule.accessHeadersForRequest(
      { url: 'https://example.invalid/', method: 'GET', headers: {} },
      config
    ),
    null
  );
  assert.equal(
    accessModule.accessHeadersForRequest(
      {
        url: 'https://sevendays-dev-landing.sevendays-nonprod.workers.dev.attacker.example/',
        method: 'GET',
        headers: {},
      },
      config
    ),
    null
  );
  assert.equal(
    accessModule.accessHeadersForRequest(
      { url: 'https://bucket.r2.cloudflarestorage.com/object', method: 'PUT', headers: {} },
      config
    ),
    null
  );
  const fetchCalls = [];
  const fakeFetch = async (url, init) => {
    fetchCalls.push({ url, init });
    return new Response(null, { status: 302 });
  };
  await accessModule.fetchWithAccess(
    `${DEV_INVENTORY.origins.api}/api/v1/gallery`,
    config,
    {},
    fakeFetch
  );
  assert.equal(
    fetchCalls[0].init.redirect,
    'manual',
    'visual/API fetch must not follow redirects with Access headers'
  );
  assert.equal(fetchCalls[0].init.headers['CF-Access-Client-Id'], 'synthetic-client-id');
  await accessModule.fetchWithAccess('https://example.invalid/asset', config, {}, fakeFetch);
  assert.equal(
    Object.hasOwn(fetchCalls[1].init.headers ?? {}, 'CF-Access-Client-Id'),
    false,
    'foreign fetch receives no Access headers'
  );
  assert.equal(
    accessModule.accessHeadersForRequest(
      {
        url: `${DEV_INVENTORY.origins.landing}/`,
        method: 'GET',
        headers: { 'CF-Access-Client-Id': 'leak' },
      },
      { ...config, accessClientId: '', accessClientSecret: '' }
    ),
    null
  );
  assert.equal(typeof accessModule.createCredentialFreeContext, 'function');
});

const PROTECTED_SMOKE_ENV_KEYS = [
  'E2E_ENVIRONMENT',
  'E2E_BASE_URL',
  'E2E_API_URL',
  'E2E_ADMIN_URL',
  'E2E_INVENTORY_JSON',
  'E2E_ACCESS_CLIENT_ID',
  'E2E_ACCESS_CLIENT_SECRET',
];

function protectedSmokeEnv(overrides = {}) {
  return {
    E2E_ENVIRONMENT: 'development',
    E2E_BASE_URL: DEV_INVENTORY.origins.landing,
    E2E_API_URL: DEV_INVENTORY.origins.api,
    E2E_ADMIN_URL: DEV_INVENTORY.origins.admin,
    E2E_INVENTORY_JSON: JSON.stringify(DEV_INVENTORY),
    E2E_ACCESS_CLIENT_ID: 'synthetic-client-id',
    E2E_ACCESS_CLIENT_SECRET: 'synthetic-client-secret',
    ...overrides,
  };
}

async function withProtectedSmokeEnv(overrides, run) {
  const saved = new Map();
  for (const key of PROTECTED_SMOKE_ENV_KEYS) {
    saved.set(key, process.env[key]);
    const value = Object.hasOwn(overrides, key) ? overrides[key] : undefined;
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await run();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function syntheticResponse(status, headers = {}) {
  return {
    status: () => status,
    headers: () => headers,
  };
}

function syntheticHeaderValue(headers, name) {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

function createSyntheticRoute() {
  const calls = { continue: [], fulfill: [], abort: [] };
  return {
    calls,
    route: {
      continue: async (options) => {
        calls.continue.push(options);
      },
      fulfill: async (options) => {
        calls.fulfill.push(options);
      },
      abort: async (code) => {
        calls.abort.push(code);
      },
    },
  };
}

function createSyntheticRequest(url, options = {}) {
  const method = options.method ?? 'GET';
  const headers = options.headers ?? {};
  const body = options.body ?? null;
  return {
    url: () => url,
    method: () => method,
    headers: () => headers,
    postDataBuffer: () => body,
    isNavigationRequest: () => options.isNavigationRequest === true,
  };
}

function createSyntheticRequestContext(handler) {
  const calls = [];
  return {
    calls,
    context: {
      fetch: async (url, options = {}) => {
        calls.push({ url, options });
        return handler(url, options, calls.length);
      },
    },
  };
}

test('protected smoke env requires validated pinned inventory and derives Sentry identity', async () => {
  const { readSmokeConfig } = await import('../../e2e/smoke/env.ts');

  const config = await withProtectedSmokeEnv(protectedSmokeEnv(), () => readSmokeConfig());
  assert.equal(config.environment, 'development');
  assert.deepEqual(config.inventory, {
    accountId: NONPROD_ACCOUNT,
    bucket: DEV_INVENTORY.bucket,
    projectRef: DEV_PROJECT_REF,
    sentry: {
      origin: 'https://o123.ingest.us.sentry.io',
      projectId: DEV_INVENTORY.sentryProjectId,
      publicKey: 'synthetic',
    },
  });

  await withProtectedSmokeEnv(protectedSmokeEnv({ E2E_INVENTORY_JSON: undefined }), async () => {
    await assert.rejects(async () => readSmokeConfig(), /E2E_INVENTORY_JSON/);
  });
  await withProtectedSmokeEnv(protectedSmokeEnv({ E2E_INVENTORY_JSON: '{invalid' }), async () => {
    await assert.rejects(async () => readSmokeConfig(), /E2E_INVENTORY_JSON/);
  });
  await withProtectedSmokeEnv(
    protectedSmokeEnv({ E2E_INVENTORY_JSON: JSON.stringify(STAGING_INVENTORY) }),
    async () => {
      await assert.rejects(async () => readSmokeConfig(), /E2E_INVENTORY_JSON/);
    }
  );
  await withProtectedSmokeEnv(
    protectedSmokeEnv({
      E2E_INVENTORY_JSON: JSON.stringify({
        ...DEV_INVENTORY,
        sentryDsn: 'https://synthetic@o123.ingest.us.sentry.io/999',
      }),
    }),
    async () => {
      await assert.rejects(async () => readSmokeConfig(), /E2E_INVENTORY_JSON/);
    }
  );
  await withProtectedSmokeEnv(
    protectedSmokeEnv({
      E2E_INVENTORY_JSON: JSON.stringify({
        ...DEV_INVENTORY,
        sentryDsn: 'https://synthetic@foreign.example/12345678901234567',
      }),
    }),
    async () => {
      await assert.rejects(async () => readSmokeConfig(), /E2E_INVENTORY_JSON/);
    }
  );
  await withProtectedSmokeEnv(
    protectedSmokeEnv({
      E2E_INVENTORY_JSON: JSON.stringify({
        ...DEV_INVENTORY,
        sentryDsn: 'https://synthetic@foreign.example/12345678901234567',
      }),
    }),
    async () => {
      let message = '';
      try {
        readSmokeConfig();
      } catch (error) {
        message = String(error);
      }
      assert.match(message, /E2E_INVENTORY_JSON/);
      assert.equal(
        message.includes(DEV_DSN),
        false,
        'inventory errors must not echo the Sentry DSN'
      );
      assert.equal(
        message.includes('synthetic-client-secret'),
        false,
        'inventory errors must not echo Access secrets'
      );
    }
  );
});

test('Access browser routing validates every hop, uses maxRedirects 0 and never calls route.continue with credentials', async () => {
  const accessModule = await import('../../e2e/smoke/access.ts');
  assert.equal(
    typeof accessModule.createAccessRouteHandler,
    'function',
    'safe Access browser route handler must be exported'
  );
  const config = {
    allowedOrigins: [
      DEV_INVENTORY.origins.landing,
      DEV_INVENTORY.origins.api,
      DEV_INVENTORY.origins.admin,
    ],
    accessClientId: 'synthetic-client-id',
    accessClientSecret: 'synthetic-client-secret',
  };
  const landing = DEV_INVENTORY.origins.landing;

  // Final 200 on an approved origin.
  {
    const { route, calls } = createSyntheticRoute();
    const finalResponse = syntheticResponse(200, {
      'content-type': 'text/html',
      'content-encoding': 'gzip',
      'content-length': '42',
    });
    const { context, calls: fetches } = createSyntheticRequestContext(() => finalResponse);
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(`${landing}/`, {
        headers: { 'accept-encoding': 'gzip, br' },
      })
    );
    assert.equal(fetches.length, 1);
    assert.equal(fetches[0].url, `${landing}/`);
    assert.equal(fetches[0].options.method, 'GET');
    assert.equal(fetches[0].options.maxRedirects, 0);
    assert.equal(
      syntheticHeaderValue(fetches[0].options.headers, 'cf-access-client-id'),
      'synthetic-client-id'
    );
    assert.equal(
      syntheticHeaderValue(fetches[0].options.headers, 'cf-access-client-secret'),
      'synthetic-client-secret'
    );
    assert.equal(
      syntheticHeaderValue(fetches[0].options.headers, 'accept-encoding'),
      undefined,
      'upstream fetch must request identity encoding for safe fulfilment'
    );
    assert.equal(calls.fulfill.length, 1);
    assert.equal(calls.fulfill[0].response, finalResponse);
    assert.equal(syntheticHeaderValue(calls.fulfill[0].headers, 'content-type'), 'text/html');
    assert.equal(syntheticHeaderValue(calls.fulfill[0].headers, 'content-encoding'), undefined);
    assert.equal(syntheticHeaderValue(calls.fulfill[0].headers, 'content-length'), undefined);
    assert.equal(calls.continue.length, 0);
    assert.equal(calls.abort.length, 0);
  }

  // Same-origin redirect is followed with credentials on each hop.
  {
    const { route, calls } = createSyntheticRoute();
    const redirectResponse = syntheticResponse(302, { location: `${landing}/next` });
    const finalResponse = syntheticResponse(200, { 'content-type': 'application/json' });
    const { context, calls: fetches } = createSyntheticRequestContext((url) =>
      url === `${landing}/start` ? redirectResponse : finalResponse
    );
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(`${landing}/start`, {
        headers: { authorization: 'Bearer synthetic-app-token' },
      })
    );
    assert.deepEqual(
      fetches.map((call) => call.url),
      [`${landing}/start`, `${landing}/next`]
    );
    for (const call of fetches) {
      assert.equal(call.options.maxRedirects, 0);
      assert.equal(
        syntheticHeaderValue(call.options.headers, 'cf-access-client-id'),
        'synthetic-client-id'
      );
      assert.equal(
        syntheticHeaderValue(call.options.headers, 'cf-access-client-secret'),
        'synthetic-client-secret'
      );
      assert.equal(
        syntheticHeaderValue(call.options.headers, 'authorization'),
        'Bearer synthetic-app-token'
      );
    }
    assert.equal(calls.fulfill.length, 1);
    assert.equal(calls.fulfill[0].response, finalResponse);
    assert.equal(calls.continue.length, 0);
    assert.equal(calls.abort.length, 0);
  }

  // POST redirect (302) switches the followed hop to GET without forwarding a body.
  {
    const { route, calls } = createSyntheticRoute();
    const body = Buffer.from('{"probe":true}');
    const redirectResponse = syntheticResponse(302, { location: `${landing}/next` });
    const finalResponse = syntheticResponse(200);
    const { context, calls: fetches } = createSyntheticRequestContext((url) =>
      url === `${landing}/submit` ? redirectResponse : finalResponse
    );
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(`${landing}/submit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      })
    );
    assert.equal(fetches.length, 2);
    assert.equal(fetches[0].options.method, 'POST');
    assert.equal(Buffer.from(fetches[0].options.data).toString('utf8'), '{"probe":true}');
    assert.equal(
      syntheticHeaderValue(fetches[0].options.headers, 'content-type'),
      'application/json'
    );
    assert.equal(fetches[1].options.method, 'GET');
    assert.equal(fetches[1].options.data, undefined);
    assert.equal(syntheticHeaderValue(fetches[1].options.headers, 'content-type'), undefined);
    for (const call of fetches) {
      assert.equal(call.options.maxRedirects, 0);
      assert.equal(
        syntheticHeaderValue(call.options.headers, 'cf-access-client-id'),
        'synthetic-client-id'
      );
    }
    assert.equal(calls.fulfill.length, 1);
    assert.equal(calls.abort.length, 0);
    assert.equal(calls.continue.length, 0);
  }
});

test('Access browser routing blocks foreign origins and untrusted redirects without leaking credentials', async () => {
  const accessModule = await import('../../e2e/smoke/access.ts');
  assert.equal(
    typeof accessModule.createAccessRouteHandler,
    'function',
    'safe Access browser route handler must be exported'
  );
  const landing = DEV_INVENTORY.origins.landing;
  const api = DEV_INVENTORY.origins.api;
  const foreign = 'https://foreign.invalid';
  const config = {
    allowedOrigins: [landing, api, DEV_INVENTORY.origins.admin],
    accessClientId: 'synthetic-client-id',
    accessClientSecret: 'synthetic-client-secret',
  };
  const tokenJsonFragment = 'synthetic-client';

  // Foreign request is passed through untouched and uncredentialed.
  {
    const { route, calls } = createSyntheticRoute();
    const { context, calls: fetches } = createSyntheticRequestContext(() => syntheticResponse(200));
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(`${foreign}/probe`)
    );
    assert.equal(fetches.length, 0);
    assert.equal(calls.continue.length, 1);
    assert.equal(JSON.stringify(calls.continue[0] ?? {}).includes(tokenJsonFragment), false);
    assert.equal(calls.fulfill.length, 0);
    assert.equal(calls.abort.length, 0);
  }

  // R2 PUT is passed through untouched even if its origin were allowed.
  {
    const r2Origin = `https://${'0'.repeat(32)}.r2.cloudflarestorage.com`;
    const r2Config = { ...config, allowedOrigins: [r2Origin] };
    const { route, calls } = createSyntheticRoute();
    const { context, calls: fetches } = createSyntheticRequestContext(() => syntheticResponse(200));
    await accessModule.createAccessRouteHandler(r2Config, context)(
      route,
      createSyntheticRequest(`${r2Origin}/bucket/tmp/probe.jpg`, { method: 'PUT' })
    );
    assert.equal(fetches.length, 0);
    assert.equal(calls.continue.length, 1);
    assert.equal(JSON.stringify(calls.continue[0] ?? {}).includes(tokenJsonFragment), false);
  }

  // Approved host redirect to a foreign origin: only the approved hop is fetched, then aborted.
  {
    const { route, calls } = createSyntheticRoute();
    const { context, calls: fetches } = createSyntheticRequestContext(() =>
      syntheticResponse(302, { location: `${foreign}/target` })
    );
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(`${landing}/start`)
    );
    assert.equal(fetches.length, 1);
    assert.equal(fetches[0].url, `${landing}/start`);
    assert.equal(fetches[0].options.maxRedirects, 0);
    assert.equal(
      syntheticHeaderValue(fetches[0].options.headers, 'cf-access-client-id'),
      'synthetic-client-id'
    );
    assert.equal(calls.abort.length, 1);
    assert.equal(calls.fulfill.length, 0);
    assert.equal(calls.continue.length, 0);
    assert.equal(
      fetches.some((call) => call.url.startsWith(foreign)),
      false,
      'foreign redirect target must never be fetched'
    );
    assert.equal(JSON.stringify(calls).includes(tokenJsonFragment), false);
  }

  // Same-origin -> foreign: validate every hop, stop before the foreign target.
  {
    const { route, calls } = createSyntheticRoute();
    const { context, calls: fetches } = createSyntheticRequestContext((url) =>
      url === `${landing}/start`
        ? syntheticResponse(302, { location: `${landing}/next` })
        : syntheticResponse(302, { location: `${foreign}/target` })
    );
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(`${landing}/start`)
    );
    assert.deepEqual(
      fetches.map((call) => call.url),
      [`${landing}/start`, `${landing}/next`]
    );
    for (const call of fetches) {
      assert.equal(call.options.maxRedirects, 0);
      assert.equal(
        syntheticHeaderValue(call.options.headers, 'cf-access-client-id'),
        'synthetic-client-id'
      );
      assert.equal(
        syntheticHeaderValue(call.options.headers, 'cf-access-client-secret'),
        'synthetic-client-secret'
      );
    }
    assert.equal(calls.abort.length, 1);
    assert.equal(calls.fulfill.length, 0);
    assert.equal(calls.continue.length, 0);
    assert.equal(
      fetches.some((call) => call.url.startsWith(foreign)),
      false
    );
    assert.equal(JSON.stringify(calls).includes(tokenJsonFragment), false);
  }

  // Untrusted redirect locations are never followed.
  const untrustedLocations = [
    `${landing.replace('https:', 'http:')}/insecure`,
    `https://user:pass@${new URL(landing).host}/credentials`,
    `//foreign.invalid/protocol-relative`,
    'https://[invalid-host',
    undefined,
  ];
  for (const location of untrustedLocations) {
    const { route, calls } = createSyntheticRoute();
    const { context, calls: fetches } = createSyntheticRequestContext(() =>
      syntheticResponse(302, location === undefined ? {} : { location })
    );
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(`${landing}/start`)
    );
    assert.equal(fetches.length, 1, `untrusted location must not be fetched: ${location}`);
    assert.equal(calls.abort.length, 1);
    assert.equal(calls.fulfill.length, 0);
    assert.equal(calls.continue.length, 0);
    assert.equal(JSON.stringify(calls).includes(tokenJsonFragment), false);
  }

  // Redirect loops and oversized chains fail closed.
  {
    const { route, calls } = createSyntheticRoute();
    const { context, calls: fetches } = createSyntheticRequestContext(() =>
      syntheticResponse(302, { location: `${landing}/loop` })
    );
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(`${landing}/loop`)
    );
    assert.equal(fetches.length >= 1 && fetches.length <= 2, true);
    assert.equal(calls.abort.length, 1);
    assert.equal(calls.fulfill.length, 0);
  }
  {
    const { route, calls } = createSyntheticRoute();
    const { context, calls: fetches } = createSyntheticRequestContext((url) => {
      const hop = Number(new URL(url).pathname.split('/').at(-1));
      return syntheticResponse(302, { location: `${landing}/hop/${hop + 1}` });
    });
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(`${landing}/hop/0`)
    );
    assert.equal(fetches.length >= 2 && fetches.length <= 11, true);
    assert.equal(
      fetches.every((call) => call.url.startsWith(landing)),
      true
    );
    assert.equal(calls.abort.length, 1);
    assert.equal(calls.fulfill.length, 0);
  }
});

test('Access browser routing rejects cross-role redirects, 307/308 credential bodies and redirected login content', async () => {
  const accessModule = await import('../../e2e/smoke/access.ts');
  const roles = {
    landing: DEV_INVENTORY.origins.landing,
    api: DEV_INVENTORY.origins.api,
    admin: DEV_INVENTORY.origins.admin,
  };
  const roleNames = Object.keys(roles);
  const config = {
    allowedOrigins: roleNames.map((role) => roles[role]),
    accessClientId: 'synthetic-client-id',
    accessClientSecret: 'synthetic-client-secret',
  };
  const syntheticPassword = 'synthetic-staff-password';

  // Cross-role 307/308 redirects never issue a second request or replay credentials/body.
  for (const status of [307, 308]) {
    for (const sourceRole of roleNames) {
      for (const destinationRole of roleNames) {
        if (sourceRole === destinationRole) continue;
        const sourceUrl =
          sourceRole === 'admin'
            ? `${roles.admin}/api/auth/sign-in/email`
            : `${roles[sourceRole]}/credential-target`;
        const destinationUrl = `${roles[destinationRole]}/collect`;
        const body = JSON.stringify({
          email: 'synthetic-staff@example.invalid',
          password: syntheticPassword,
        });
        const { route, calls } = createSyntheticRoute();
        const { context, calls: fetches } = createSyntheticRequestContext((url) =>
          url === sourceUrl
            ? syntheticResponse(status, { location: destinationUrl })
            : syntheticResponse(200, { 'content-type': 'application/json' })
        );
        await accessModule.createAccessRouteHandler(config, context)(
          route,
          createSyntheticRequest(sourceUrl, {
            method: 'POST',
            headers: {
              authorization: 'Bearer synthetic-app-token',
              cookie: '__Secure-better-auth.session_token=synthetic-cookie',
              'content-type': 'application/json',
            },
            body: Buffer.from(body),
          })
        );
        assert.equal(fetches.length, 1, 'cross-role redirect must stop after the initial request');
        assert.equal(new URL(fetches[0].url).origin, roles[sourceRole]);
        assert.equal(fetches[0].options.method, 'POST');
        assert.equal(fetches[0].options.maxRedirects, 0);
        assert.equal(Buffer.from(fetches[0].options.data).toString('utf8'), body);
        assert.equal(
          syntheticHeaderValue(fetches[0].options.headers, 'cf-access-client-id'),
          'synthetic-client-id'
        );
        assert.equal(calls.abort.length, 1);
        assert.equal(calls.fulfill.length, 0);
        assert.equal(calls.continue.length, 0);
        assert.equal(
          fetches.some((call) => call.url.startsWith(roles[destinationRole])),
          false,
          'another approved application origin must never receive the redirected request'
        );
      }
    }
  }

  // Every redirect status is rejected across approved origins, including GETs.
  for (const status of [301, 302, 303, 307, 308]) {
    const sourceUrl = `${roles.landing}/redirect-source`;
    const destinationUrl = `${roles.api}/redirect-target`;
    const { route, calls } = createSyntheticRoute();
    const { context, calls: fetches } = createSyntheticRequestContext((url) =>
      url === sourceUrl
        ? syntheticResponse(status, { location: destinationUrl })
        : syntheticResponse(200, { 'content-type': 'text/html' })
    );
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(sourceUrl, {
        headers: { authorization: 'Bearer synthetic-app-token' },
      })
    );
    assert.equal(fetches.length, 1);
    assert.equal(calls.abort.length, 1);
    assert.equal(calls.fulfill.length, 0);
    assert.equal(calls.continue.length, 0);
    assert.equal(
      fetches.every((call) => new URL(call.url).origin === roles.landing),
      true
    );
  }

  // Plain GET cross-origin redirect is rejected so Access headers are not replayed either.
  {
    const sourceUrl = `${roles.landing}/plain-get`;
    const destinationUrl = `${roles.api}/target`;
    const { route, calls } = createSyntheticRoute();
    const { context, calls: fetches } = createSyntheticRequestContext((url) =>
      url === sourceUrl
        ? syntheticResponse(302, { location: destinationUrl })
        : syntheticResponse(200, { 'content-type': 'text/html' })
    );
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(sourceUrl)
    );
    assert.equal(fetches.length, 1);
    assert.equal(calls.abort.length, 1);
    assert.equal(calls.fulfill.length, 0);
    assert.equal(calls.continue.length, 0);
    assert.equal(
      fetches.some((call) => new URL(call.url).origin === roles.api),
      false
    );
  }

  // Indirect same-origin bounce followed by a cross-origin redirect stops at the cross-origin hop.
  {
    const sourceUrl = `${roles.admin}/bounce-start`;
    const bounceUrl = `${roles.admin}/bounce-same-origin`;
    const destinationUrl = `${roles.api}/collect`;
    const body = JSON.stringify({
      email: 'synthetic-staff@example.invalid',
      password: syntheticPassword,
    });
    const { route, calls } = createSyntheticRoute();
    const { context, calls: fetches } = createSyntheticRequestContext((url) =>
      url === sourceUrl
        ? syntheticResponse(307, { location: bounceUrl })
        : url === bounceUrl
          ? syntheticResponse(307, { location: destinationUrl })
          : syntheticResponse(200)
    );
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(sourceUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: Buffer.from(body),
      })
    );
    assert.equal(fetches.length, 2);
    assert.equal(
      fetches.every((call) => new URL(call.url).origin === roles.admin),
      true
    );
    assert.equal(
      fetches.every((call) => call.options.method === 'POST'),
      true
    );
    assert.equal(
      fetches.every((call) => Buffer.from(call.options.data).toString('utf8') === body),
      true
    );
    assert.equal(calls.abort.length, 1);
    assert.equal(calls.fulfill.length, 0);
    assert.equal(
      fetches.some((call) => new URL(call.url).origin === roles.api),
      false
    );
  }

  // Redirected Admin login content is rejected, never fulfilled behind the original browser URL.
  for (const destinationRole of ['landing', 'api']) {
    for (const status of [302, 307, 308]) {
      const adminLoginUrl = `${roles.admin}/login`;
      const destinationUrl = `${roles[destinationRole]}/login`;
      const { route, calls } = createSyntheticRoute();
      const { context, calls: fetches } = createSyntheticRequestContext((url) =>
        url === adminLoginUrl
          ? syntheticResponse(status, { location: destinationUrl })
          : syntheticResponse(200, { 'content-type': 'text/html' })
      );
      await accessModule.createAccessRouteHandler(config, context)(
        route,
        createSyntheticRequest(adminLoginUrl)
      );
      assert.equal(fetches.length, 1, 'redirected Admin login must not fetch another origin');
      assert.equal(calls.abort.length, 1);
      assert.equal(calls.fulfill.length, 0);
      assert.equal(calls.continue.length, 0);
      assert.equal(
        fetches.some((call) => call.url.startsWith(roles[destinationRole])),
        false
      );
    }
  }

  // Proven safe same-origin 307/308 redirects preserve method, body and credentials.
  for (const status of [307, 308]) {
    const sourceUrl = `${roles.landing}/same-origin-submit`;
    const nextUrl = `${roles.landing}/same-origin-next`;
    const body = '{"probe":true}';
    const finalResponse = syntheticResponse(200, { 'content-type': 'application/json' });
    const { route, calls } = createSyntheticRoute();
    const { context, calls: fetches } = createSyntheticRequestContext((url) =>
      url === sourceUrl ? syntheticResponse(status, { location: nextUrl }) : finalResponse
    );
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(sourceUrl, {
        method: 'POST',
        headers: {
          authorization: 'Bearer synthetic-app-token',
          'content-type': 'application/json',
        },
        body: Buffer.from(body),
      })
    );
    assert.equal(fetches.length, 2);
    assert.equal(
      fetches.every((call) => new URL(call.url).origin === roles.landing),
      true
    );
    assert.equal(
      fetches.every((call) => call.options.method === 'POST'),
      true
    );
    assert.equal(
      fetches.every((call) => Buffer.from(call.options.data).toString('utf8') === body),
      true
    );
    assert.equal(
      fetches.every(
        (call) =>
          syntheticHeaderValue(call.options.headers, 'authorization') ===
          'Bearer synthetic-app-token'
      ),
      true
    );
    assert.equal(calls.fulfill.length, 1);
    assert.equal(calls.abort.length, 0);
  }
});

test('Access browser routing requires direct unredirected required document navigations', async () => {
  const accessModule = await import('../../e2e/smoke/access.ts');
  const admin = DEV_INVENTORY.origins.admin;
  const landing = DEV_INVENTORY.origins.landing;
  const config = {
    allowedOrigins: [landing, DEV_INVENTORY.origins.api, admin],
    accessClientId: 'synthetic-client-id',
    accessClientSecret: 'synthetic-client-secret',
    directDocumentUrls: [`${admin}/login`],
  };
  const loginUrl = `${admin}/login`;

  // Same-origin redirects away from the required direct Admin login document abort at the actual hop.
  for (const status of [301, 302, 303, 307, 308]) {
    for (const targetPath of ['/login-other', '/login?other=1', '/']) {
      const destinationUrl = `${admin}${targetPath}`;
      const { route, calls } = createSyntheticRoute();
      const { context, calls: fetches } = createSyntheticRequestContext((url) =>
        url === loginUrl
          ? syntheticResponse(status, { location: destinationUrl })
          : syntheticResponse(200, { 'content-type': 'text/html' })
      );
      await accessModule.createAccessRouteHandler(config, context)(
        route,
        createSyntheticRequest(loginUrl, { isNavigationRequest: true })
      );
      assert.equal(fetches.length, 1);
      assert.equal(fetches[0].url, loginUrl);
      assert.equal(fetches[0].options.maxRedirects, 0);
      assert.equal(calls.abort.length, 1);
      assert.equal(calls.fulfill.length, 0);
      assert.equal(calls.continue.length, 0);
      assert.equal(
        fetches.some((call) => call.url === destinationUrl),
        false
      );
    }
  }

  // A direct 200 required document still fulfills normally.
  {
    const finalResponse = syntheticResponse(200, { 'content-type': 'text/html' });
    const { route, calls } = createSyntheticRoute();
    const { context, calls: fetches } = createSyntheticRequestContext(() => finalResponse);
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(loginUrl, { isNavigationRequest: true })
    );
    assert.equal(fetches.length, 1);
    assert.equal(fetches[0].url, loginUrl);
    assert.equal(calls.fulfill.length, 1);
    assert.equal(calls.fulfill[0].response, finalResponse);
    assert.equal(calls.abort.length, 0);
  }

  // Ordinary same-origin document navigations outside the required direct URL still follow safely.
  {
    const sourceUrl = `${admin}/`;
    const nextUrl = `${admin}/login?redirect=%2F`;
    const finalResponse = syntheticResponse(200, { 'content-type': 'text/html' });
    const { route, calls } = createSyntheticRoute();
    const { context, calls: fetches } = createSyntheticRequestContext((url) =>
      url === sourceUrl ? syntheticResponse(302, { location: nextUrl }) : finalResponse
    );
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(sourceUrl, { isNavigationRequest: true })
    );
    assert.deepEqual(
      fetches.map((call) => call.url),
      [sourceUrl, nextUrl]
    );
    assert.equal(calls.fulfill.length, 1);
    assert.equal(calls.abort.length, 0);
  }

  // Same-origin Admin auth POST redirect behavior remains intact.
  {
    const authUrl = `${admin}/api/auth/sign-in/email`;
    const nextUrl = `${admin}/auth-next`;
    const body = '{"email":"synthetic@example.invalid","password":"synthetic-password"}';
    const finalResponse = syntheticResponse(200, { 'content-type': 'application/json' });
    const { route, calls } = createSyntheticRoute();
    const { context, calls: fetches } = createSyntheticRequestContext((url) =>
      url === authUrl ? syntheticResponse(307, { location: nextUrl }) : finalResponse
    );
    await accessModule.createAccessRouteHandler(config, context)(
      route,
      createSyntheticRequest(authUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: Buffer.from(body),
      })
    );
    assert.deepEqual(
      fetches.map((call) => call.url),
      [authUrl, nextUrl]
    );
    assert.equal(
      fetches.every((call) => call.options.method === 'POST'),
      true
    );
    assert.equal(
      fetches.every((call) => Buffer.from(call.options.data).toString('utf8') === body),
      true
    );
    assert.equal(calls.fulfill.length, 1);
    assert.equal(calls.abort.length, 0);
  }
});

test('attachAccessServiceToken installs the safe handler only with credentials and credential-free contexts block service workers', async () => {
  const accessModule = await import('../../e2e/smoke/access.ts');
  let registered = null;
  const fakeContext = {
    route: async (pattern, handler) => {
      registered = { pattern, handler };
    },
    request: { fetch: async () => syntheticResponse(200) },
  };
  await accessModule.attachAccessServiceToken(fakeContext, {
    allowedOrigins: [DEV_INVENTORY.origins.landing],
    accessClientId: 'synthetic-client-id',
    accessClientSecret: 'synthetic-client-secret',
  });
  assert.ok(registered, 'route handler must be registered when credentials are configured');
  assert.equal(registered.pattern, '**/*');
  assert.equal(typeof registered.handler, 'function');

  let registeredWithoutCredentials = false;
  await accessModule.attachAccessServiceToken(
    {
      route: async () => {
        registeredWithoutCredentials = true;
      },
      request: {},
    },
    { allowedOrigins: [DEV_INVENTORY.origins.landing] }
  );
  assert.equal(registeredWithoutCredentials, false);

  let contextOptions = null;
  const fakeBrowser = {
    newContext: async (options) => {
      contextOptions = options;
      return { close: async () => {} };
    },
  };
  await accessModule.createCredentialFreeContext(fakeBrowser);
  assert.equal(contextOptions?.serviceWorkers, 'block');
});

test('approved navigation guard validates every hop and rejects foreign or looping redirects before navigation', async () => {
  const accessModule = await import('../../e2e/smoke/access.ts');
  assert.equal(
    typeof accessModule.guardApprovedNavigation,
    'function',
    'shared navigation guard must be exported'
  );
  const landing = DEV_INVENTORY.origins.landing;
  const api = DEV_INVENTORY.origins.api;
  const foreign = 'https://foreign.invalid';
  const config = {
    allowedOrigins: [landing, api, DEV_INVENTORY.origins.admin],
    accessClientId: 'synthetic-client-id',
    accessClientSecret: 'synthetic-client-secret',
  };
  const makeGuardRequest = (responses) => {
    const calls = [];
    return {
      calls,
      request: {
        fetch: async (url, options = {}) => {
          calls.push({ url, options });
          const next = responses[calls.length - 1];
          assert.ok(next, `unexpected request ${calls.length}`);
          return syntheticResponse(next.status, next.headers ?? {});
        },
      },
    };
  };

  // Same-origin -> foreign rejects and never requests the foreign target.
  {
    const { request, calls } = makeGuardRequest([
      { status: 302, headers: { location: `${landing}/next` } },
      { status: 302, headers: { location: `${foreign}/target` } },
    ]);
    await assert.rejects(
      () =>
        accessModule.guardApprovedNavigation(
          request,
          config,
          `${landing}/start`,
          'synthetic guard'
        ),
      /untrusted redirect/
    );
    assert.deepEqual(
      calls.map((call) => call.url),
      [`${landing}/start`, `${landing}/next`]
    );
    for (const call of calls) {
      assert.equal(call.options.maxRedirects, 0);
      assert.equal(
        syntheticHeaderValue(call.options.headers, 'cf-access-client-id'),
        'synthetic-client-id'
      );
      assert.equal(
        syntheticHeaderValue(call.options.headers, 'cf-access-client-secret'),
        'synthetic-client-secret'
      );
    }
  }

  // Same-origin redirect chain -> 200 returns the final approved URL after validating every hop.
  {
    const { request, calls } = makeGuardRequest([
      { status: 302, headers: { location: `${landing}/next` } },
      { status: 307, headers: { location: `${landing}/final?x=1` } },
      { status: 200 },
    ]);
    const finalUrl = await accessModule.guardApprovedNavigation(
      request,
      config,
      `${landing}/start`,
      'synthetic guard'
    );
    assert.equal(finalUrl, `${landing}/final?x=1`);
    assert.deepEqual(
      calls.map((call) => call.url),
      [`${landing}/start`, `${landing}/next`, `${landing}/final?x=1`]
    );
    for (const call of calls) {
      assert.equal(call.options.maxRedirects, 0);
      assert.equal(
        syntheticHeaderValue(call.options.headers, 'cf-access-client-id'),
        'synthetic-client-id'
      );
    }
  }

  // Cross-origin redirects to another approved origin are rejected before a second probe.
  for (const status of [302, 307, 308]) {
    const { request, calls } = makeGuardRequest([{ status, headers: { location: `${api}/next` } }]);
    await assert.rejects(
      () =>
        accessModule.guardApprovedNavigation(
          request,
          config,
          `${landing}/start`,
          'synthetic guard'
        ),
      /untrusted redirect/
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `${landing}/start`);
    assert.equal(calls[0].options.maxRedirects, 0);
  }

  // Self-loop rejects after one probe.
  {
    const { request, calls } = makeGuardRequest([
      { status: 302, headers: { location: `${landing}/loop` } },
    ]);
    await assert.rejects(
      () =>
        accessModule.guardApprovedNavigation(request, config, `${landing}/loop`, 'synthetic guard'),
      /redirect loop/
    );
    assert.equal(calls.length, 1);
  }

  // Oversized chain fails closed within the hop limit and never leaves approved origins.
  {
    const calls = [];
    const request = {
      fetch: async (url, options = {}) => {
        calls.push({ url, options });
        const hop = Number(new URL(url).pathname.split('/').at(-1));
        return syntheticResponse(302, { location: `${landing}/hop/${hop + 1}` });
      },
    };
    await assert.rejects(
      () =>
        accessModule.guardApprovedNavigation(
          request,
          config,
          `${landing}/hop/0`,
          'synthetic guard'
        ),
      /redirect hop limit|untrusted redirect/
    );
    assert.equal(calls.length >= 2 && calls.length <= 11, true);
    assert.equal(
      calls.every((call) => call.url.startsWith(landing)),
      true
    );
    for (const call of calls) {
      assert.equal(call.options.maxRedirects, 0);
    }
  }

  // First-hop untrusted redirect rejects without following.
  {
    const { request, calls } = makeGuardRequest([
      { status: 302, headers: { location: `${foreign}/login` } },
    ]);
    await assert.rejects(
      () =>
        accessModule.guardApprovedNavigation(
          request,
          config,
          `${landing}/start`,
          'synthetic guard'
        ),
      /untrusted redirect/
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `${landing}/start`);
  }
});

test('production smoke verifies the Admin origin before credentials and validates media asset origin', async () => {
  const envModule = await import('../../e2e/smoke/env.ts');
  assert.equal(
    typeof envModule.isExactHttpsUrlOnOrigin,
    'function',
    'origin verification helper must be exported'
  );
  assert.equal(
    typeof envModule.isExactHttpsMediaAssetUrl,
    'function',
    'media asset origin helper must be exported'
  );
  const admin = DEV_INVENTORY.origins.admin;
  const landing = DEV_INVENTORY.origins.landing;
  assert.equal(envModule.isExactHttpsUrlOnOrigin(`${admin}/login`, admin, '/login'), true);
  assert.equal(envModule.isExactHttpsUrlOnOrigin(`${admin}/login`, admin, '/other'), false);
  assert.equal(envModule.isExactHttpsUrlOnOrigin(`${landing}/login`, admin, '/login'), false);
  assert.equal(
    envModule.isExactHttpsUrlOnOrigin(
      `https://user:pass@${new URL(admin).host}/login`,
      admin,
      '/login'
    ),
    false
  );
  assert.equal(
    envModule.isExactHttpsUrlOnOrigin(`http://${new URL(admin).host}/login`, admin),
    false
  );
  assert.equal(
    envModule.isExactHttpsMediaAssetUrl(`${landing}/media/gallery-photo/id`, landing),
    true
  );
  assert.equal(
    envModule.isExactHttpsMediaAssetUrl(`${landing}/media/gallery-photo/id?width=1600`, landing),
    true
  );
  assert.equal(envModule.isExactHttpsMediaAssetUrl(`${landing}/api/v1/gallery`, landing), false);
  assert.equal(
    envModule.isExactHttpsMediaAssetUrl(`${DEV_INVENTORY.origins.api}/media/x`, landing),
    false
  );
  assert.equal(envModule.isExactHttpsMediaAssetUrl(`${landing}/media/x`, admin), false);
  assert.equal(
    envModule.isExactHttpsMediaAssetUrl(
      `https://user:pass@${new URL(landing).host}/media/x`,
      landing
    ),
    false
  );

  const source = readFileSync(join(ROOT, 'e2e/smoke/production.spec.ts'), 'utf8');
  const beforeEachIndex = source.indexOf('test.beforeEach');
  const directDocumentIndex = source.indexOf('directDocumentUrls');
  assert.equal(
    beforeEachIndex !== -1 &&
      directDocumentIndex !== -1 &&
      beforeEachIndex < directDocumentIndex &&
      directDocumentIndex < source.indexOf("test('api /health"),
    true,
    'production smoke must attach the required direct Admin login document policy in beforeEach'
  );
  assert.match(
    source,
    /directDocumentUrls\s*:\s*\[\s*`\$\{config\.adminUrl\}\/login`\s*\]/,
    'the exact Admin login URL must be registered as a required direct document navigation'
  );
  const signInStart = source.indexOf("test('a smoke-staff sign-in");
  assert.notEqual(signInStart, -1, 'sign-in smoke test must exist');
  const signInBlock = source.slice(signInStart);
  const gotoIndex = signInBlock.indexOf('await page.goto');
  const emailFillIndex = signInBlock.indexOf('#login-email');
  assert.equal(gotoIndex !== -1 && emailFillIndex !== -1 && gotoIndex < emailFillIndex, true);
  const betweenGotoAndCredentials = signInBlock.slice(gotoIndex, emailFillIndex);
  assert.match(
    betweenGotoAndCredentials,
    /isExactHttpsUrlOnOrigin\(\s*page\.url\(\),\s*config\.adminUrl,\s*'\/login'\s*\)/,
    'the Admin origin and login path must be verified before credentials are entered'
  );
  const preflightIndex = signInBlock.indexOf('requestWithAccess(request, config,');
  assert.equal(
    preflightIndex !== -1 && preflightIndex < gotoIndex,
    true,
    'the Admin login page must be probed with a no-follow API request before browser navigation'
  );
  const preflightBlock = signInBlock.slice(preflightIndex, gotoIndex);
  assert.match(
    preflightBlock,
    /config\.adminUrl[\s\S]*?\/login/,
    'the Admin login preflight must target the exact Admin login URL'
  );
  assert.match(
    preflightBlock,
    /\.status\(\)[\s\S]*?\.toBe\(200\)/,
    'the Admin login preflight must require a direct 200 without redirects'
  );
  assert.match(
    betweenGotoAndCredentials,
    /\.status\(\)[\s\S]*?\.toBe\(200\)/,
    'the Admin login browser navigation must require status 200'
  );
  assert.match(
    signInBlock,
    /isExactHttpsUrlOnOrigin\(\s*response\.url\(\),\s*config\.adminUrl,\s*'\/api\/auth\/sign-in\/email'\s*\)/,
    'sign-in response predicate must pin the exact Admin origin and path'
  );
  assert.match(signInBlock, /response\.request\(\)\.method\(\)\s*===\s*'POST'/);

  const assetStart = source.indexOf("test('a media asset loads");
  assert.notEqual(assetStart, -1, 'media asset smoke test must exist');
  const assetEnd = source.indexOf("test('the booking route", assetStart);
  const assetBlock = source.slice(assetStart, assetEnd === -1 ? undefined : assetEnd);
  const assetValidationIndex = assetBlock.indexOf('isExactHttpsMediaAssetUrl');
  const assetRequestIndex = assetBlock.indexOf('requestWithAccess(request, config, assetUrl)');
  assert.equal(
    assetValidationIndex !== -1 &&
      assetRequestIndex !== -1 &&
      assetValidationIndex < assetRequestIndex,
    true,
    'the live gallery asset URL must be validated before requesting or attaching credentials'
  );
  assert.match(assetBlock, /isExactHttpsMediaAssetUrl\(\s*assetUrl,\s*config\.landingUrl\s*\)/);
});

test('protected e2e diagnostics are status-only, page content is removed and visual evidence is explicitly gated', async () => {
  const envModule = await import('../../e2e/smoke/env.ts');
  assert.equal(
    typeof envModule.isVisualEvidenceOptInEnabled,
    'function',
    'visual evidence opt-in gate must be exported'
  );
  assert.equal(envModule.isVisualEvidenceOptInEnabled({}), false);
  assert.equal(envModule.isVisualEvidenceOptInEnabled({ E2E_VISUAL_EVIDENCE: '0' }), false);
  assert.equal(envModule.isVisualEvidenceOptInEnabled({ E2E_VISUAL_EVIDENCE: 'true' }), false);
  assert.equal(envModule.isVisualEvidenceOptInEnabled({ E2E_VISUAL_EVIDENCE: '1 ' }), false);
  assert.equal(envModule.isVisualEvidenceOptInEnabled({ E2E_VISUAL_EVIDENCE: '1' }), true);

  const visualSource = readFileSync(join(ROOT, 'e2e/visual/redesign.spec.ts'), 'utf8');
  assert.equal(
    /bodyHead|body-head|bodyText|innerText|document\.title|cf1102/i.test(visualSource),
    false,
    'visual diagnostics must not include page-content or title dumps'
  );
  assert.equal(
    /decode gate: \$\{img\.currentSrc\}/.test(visualSource),
    false,
    'visual decode diagnostics must not echo media URLs'
  );
  assert.match(
    visualSource,
    /isVisualEvidenceOptInEnabled\(\)/,
    'visual evidence must require explicit opt-in'
  );
  const readIndex = visualSource.indexOf('readSmokeConfig()');
  const skipIndex = visualSource.indexOf('test.skip(');
  assert.equal(
    readIndex !== -1 && skipIndex !== -1 && readIndex < skipIndex,
    true,
    'inventory/target config must be validated before any visual skip gate'
  );

  const productionSource = readFileSync(join(ROOT, 'e2e/smoke/production.spec.ts'), 'utf8');
  const privateSource = readFileSync(join(ROOT, 'e2e/smoke/private-environments.spec.ts'), 'utf8');
  assert.equal(
    /toHaveScreenshot|screenshot\(/.test(productionSource + privateSource),
    false,
    'ordinary protected smoke must not capture screenshot evidence'
  );
  const privateDescribeStart = privateSource.indexOf(
    "test.describe('private environment proof (opt-in)'"
  );
  assert.notEqual(privateDescribeStart, -1, 'private scenario describe block must exist');
  const privateDescribeBlock = privateSource.slice(privateDescribeStart);
  const privateReadIndex = privateDescribeBlock.indexOf('readSmokeConfig()');
  const privateSkipIndex = privateDescribeBlock.indexOf('test.skip(');
  assert.equal(
    privateReadIndex !== -1 && privateSkipIndex !== -1 && privateReadIndex < privateSkipIndex,
    true,
    'private inventory/target config must be validated before the opt-in skip gate'
  );

  const reporterSource = readFileSync(join(ROOT, 'e2e/smoke/status-reporter.ts'), 'utf8');
  assert.equal(
    /console\.|process\.stdout|process\.stderr/.test(reporterSource),
    false,
    'status reporter must not emit raw diagnostics'
  );
  const configSource = readFileSync(join(ROOT, 'playwright.config.ts'), 'utf8');
  assert.equal(
    /\['list'\]|"list"|'list'/.test(configSource),
    false,
    'raw list reporter must not be configured for protected runs'
  );
});

function inspectErrorDetails(error) {
  const seen = new Set();
  const parts = [];
  const visit = (value, depth) => {
    if (value === null || value === undefined || depth > 5) return;
    if (typeof value === 'string') {
      parts.push(value);
      return;
    }
    if (typeof value !== 'object') return;
    if (seen.has(value)) return;
    seen.add(value);
    if (value instanceof Error) {
      parts.push(String(value.name), String(value.message), String(value.stack ?? ''));
      for (const key of Object.getOwnPropertyNames(value)) {
        if (key === 'name' || key === 'message' || key === 'stack') continue;
        visit(value[key], depth + 1);
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    for (const child of Object.values(value)) visit(child, depth + 1);
  };
  visit(error, 0);
  return parts.join('\n');
}

test('protected locator assertions reject missing heading status-only before cleanup with no matcher snapshot', async () => {
  const assertions = await import('../../e2e/smoke/assertions.ts');
  assert.equal(typeof assertions.expectLocatorVisible, 'function');
  assert.equal(typeof assertions.expectLocatorCount, 'function');
  assert.equal(typeof assertions.expectLocatorDisabled, 'function');
  const { expect: playwrightExpect } = await import('@playwright/test');
  const localRequire = createRequire(import.meta.url);
  const playwrightTestDir = dirname(localRequire.resolve('@playwright/test/package.json'));
  const playwrightDir = join(playwrightTestDir, '..', '..', 'playwright');
  const { serializeError } = localRequire(join(playwrightDir, 'lib/util.js'));
  const { buildErrorContext } = localRequire(join(playwrightDir, 'lib/errorContext.js'));

  const PAGE_SENTINEL = 'SYNTHETIC_PROTECTED_PAGE_BODY_SENTINEL_445';
  const SELECTOR_SENTINEL = 'synthetic-selector-sentinel-445';
  const URL_SENTINEL = 'https://synthetic-secret.invalid/protected?token=445';
  const COOKIE_SENTINEL = 'synthetic-cookie-sentinel-445';
  const UNSAFE_LABEL = `unsafe label ${URL_SENTINEL} ${SELECTOR_SENTINEL}`;
  const snapshot = `- heading "Protected dashboard"\n  - text: ${PAGE_SENTINEL}`;
  let expectCalls = 0;

  function fakeLocator({ count = 1, visible = false, disabled = false } = {}) {
    return {
      _apiName: 'Locator',
      _selector: `internal:role=heading[name="${SELECTOR_SENTINEL}"]`,
      toString() {
        return `getByRole('heading', { name: '${SELECTOR_SENTINEL}' })`;
      },
      async count() {
        return count;
      },
      async isVisible() {
        return visible;
      },
      async isDisabled() {
        return disabled;
      },
      async _expect() {
        expectCalls += 1;
        return {
          matches: false,
          received: { value: 'hidden', ariaSnapshot: snapshot },
          log: [`waiting at ${URL_SENTINEL} cookie=${COOKIE_SENTINEL}`],
        };
      },
    };
  }

  function serializeLikeWorker(error) {
    const result = serializeError(error);
    const matcherResult = error instanceof Error ? error.matcherResult : undefined;
    if (matcherResult?.ariaSnapshot !== undefined) {
      result.errorContext = matcherResult.ariaSnapshot;
    }
    return result;
  }

  function errorContextFor(error) {
    return buildErrorContext({
      titlePath: [
        'chromium',
        'production smoke',
        'a smoke-staff sign-in reaches the authenticated surface',
      ],
      location: { file: join(ROOT, 'e2e/smoke/production.spec.ts'), line: 137, column: 3 },
      errors: [serializeLikeWorker(error)],
    });
  }

  function assertNoSensitiveDetails(error) {
    assert.equal(error instanceof Error, true);
    assert.equal('matcherResult' in error, false);
    assert.equal(Object.hasOwn(error, 'ariaSnapshot'), false);
    assert.equal(error.cause, undefined);
    const surfaces = [
      inspectErrorDetails(error),
      JSON.stringify(error),
      JSON.stringify(serializeLikeWorker(error)),
      errorContextFor(error),
    ];
    for (const sentinel of [PAGE_SENTINEL, SELECTOR_SENTINEL, URL_SENTINEL, COOKIE_SENTINEL]) {
      for (const surface of surfaces) {
        assert.equal(
          surface.includes(sentinel),
          false,
          `status-only rejection leaked synthetic detail ${sentinel}`
        );
      }
    }
  }

  const missingHeading = fakeLocator({ count: 0, visible: false });
  // Reproduce the installed Playwright locator matcher path: the raw failure
  // carries received.ariaSnapshot, which the worker turns into errorContext
  // and error-context.md before cleanup.
  let rawMatcherError;
  try {
    await playwrightExpect(missingHeading).toBeVisible({ timeout: 20 });
    assert.fail('the synthetic risky locator matcher must fail');
  } catch (error) {
    rawMatcherError = error;
  }
  assert.equal(rawMatcherError.matcherResult?.ariaSnapshot?.includes(PAGE_SENTINEL), true);
  assert.equal(errorContextFor(rawMatcherError).includes(PAGE_SENTINEL), true);
  assert.equal(errorContextFor(rawMatcherError).includes(SELECTOR_SENTINEL), true);
  assert.equal(expectCalls, 1, 'the synthetic risky matcher must have invoked _expect once');

  // The real protected heading assertion boundary rejects status-only before
  // any cleanup: no matcher snapshot/selector/URL/cookie/page body attached.
  let rejection;
  try {
    await assertions.expectLocatorVisible(missingHeading, 'authenticated Admin heading', {
      timeout: 60,
    });
    assert.fail('a missing protected heading must fail closed');
  } catch (error) {
    rejection = error;
  }
  assertNoSensitiveDetails(rejection);
  assert.match(rejection.message, /authenticated Admin heading/);
  assert.equal(expectCalls, 1, 'status-only polling must not invoke the locator matcher path');

  // Dynamic labels cannot smuggle selectors, URLs or page content into
  // diagnostics either.
  let labelRejection;
  try {
    await assertions.expectLocatorVisible(missingHeading, UNSAFE_LABEL, { timeout: 20 });
    assert.fail('unsafe assertion labels must be rejected');
  } catch (error) {
    labelRejection = error;
  }
  assert.equal(labelRejection instanceof Error, true);
  assert.equal(inspectErrorDetails(labelRejection).includes(URL_SENTINEL), false);
  assert.equal(inspectErrorDetails(labelRejection).includes(SELECTOR_SENTINEL), false);
});

test('protected status-only assertions retry to success and fail closed with sanitized nested errors', async () => {
  const assertions = await import('../../e2e/smoke/assertions.ts');
  const localRequire = createRequire(import.meta.url);
  const playwrightTestDir = dirname(localRequire.resolve('@playwright/test/package.json'));
  const playwrightDir = join(playwrightTestDir, '..', '..', 'playwright');
  const { serializeError } = localRequire(join(playwrightDir, 'lib/util.js'));

  const PAGE_SENTINEL = 'SYNTHETIC_NESTED_PAGE_SENTINEL_445';
  const URL_SENTINEL = 'https://synthetic-nested.invalid/url?token=445';
  const COOKIE_SENTINEL = 'synthetic-nested-cookie-sentinel-445';
  let expectCalls = 0;
  let visibleCalls = 0;
  const retryVisibleLocator = {
    _apiName: 'Locator',
    _selector: 'internal:role=heading[name="Analytics"]',
    toString() {
      return "getByRole('heading', { name: 'Analytics' })";
    },
    async count() {
      return 1;
    },
    async isVisible() {
      visibleCalls += 1;
      return visibleCalls >= 2;
    },
    async _expect() {
      expectCalls += 1;
      throw new Error(PAGE_SENTINEL);
    },
  };
  await assertions.expectLocatorVisible(retryVisibleLocator, 'authenticated Admin heading', {
    timeout: 2_000,
  });
  assert.equal(visibleCalls >= 2, true);
  assert.equal(expectCalls, 0);

  let countValue = 1;
  const retryCountLocator = {
    async count() {
      countValue -= 1;
      return Math.max(countValue, 0);
    },
  };
  await assertions.expectLocatorCount(retryCountLocator, 0, 'booking links absent', {
    timeout: 2_000,
  });
  let countFailure;
  try {
    await assertions.expectLocatorCount(
      {
        async count() {
          return 3;
        },
      },
      0,
      'booking links absent',
      {
        timeout: 60,
      }
    );
    assert.fail('a non-matching count must fail closed');
  } catch (error) {
    countFailure = error;
  }
  assert.equal(countFailure instanceof Error, true);
  assert.equal(countFailure.message.includes('3'), false);
  assert.equal(countFailure.message, 'booking links absent: required status was not observed.');

  let disabledCalls = 0;
  const retryDisabledLocator = {
    async count() {
      return 1;
    },
    async isDisabled() {
      disabledCalls += 1;
      return disabledCalls >= 2;
    },
  };
  await assertions.expectLocatorDisabled(retryDisabledLocator, 'save changes disabled', {
    timeout: 2_000,
  });
  assert.equal(disabledCalls >= 2, true);
  let disabledFailure;
  try {
    await assertions.expectLocatorDisabled(
      {
        async count() {
          return 1;
        },
        async isDisabled() {
          return false;
        },
      },
      'save changes disabled',
      { timeout: 60 }
    );
    assert.fail('an enabled button must fail the disabled assertion');
  } catch (error) {
    disabledFailure = error;
  }
  assert.equal(disabledFailure instanceof Error, true);
  assert.equal(disabledFailure.message, 'save changes disabled: required status was not observed.');

  let throwingCalls = 0;
  const nestedCause = new Error(
    `cause ${PAGE_SENTINEL} at ${URL_SENTINEL} cookie=${COOKIE_SENTINEL}`
  );
  const nestedError = new Error(`selector ${URL_SENTINEL}`);
  nestedError.cause = nestedCause;
  nestedError.errors = [new Error(`nested ${PAGE_SENTINEL}`)];
  nestedError.matcherResult = { ariaSnapshot: `- text: ${PAGE_SENTINEL}` };
  const throwingLocator = {
    async count() {
      throwingCalls += 1;
      throw nestedError;
    },
  };
  let nestedRejection;
  try {
    await assertions.expectLocatorVisible(throwingLocator, 'authenticated Admin heading', {
      timeout: 60,
    });
    assert.fail('locator errors must not be swallowed as a pass');
  } catch (error) {
    nestedRejection = error;
  }
  assert.equal(throwingCalls >= 1, true);
  assert.equal(nestedRejection instanceof Error, true);
  assert.equal(nestedRejection.cause, undefined);
  assert.equal('matcherResult' in nestedRejection, false);
  const nestedSurfaces = [
    inspectErrorDetails(nestedRejection),
    JSON.stringify(nestedRejection),
    JSON.stringify(serializeError(nestedRejection)),
    String(serializeError(nestedRejection).message),
    String(serializeError(nestedRejection).cause ?? ''),
  ];
  for (const needle of [
    PAGE_SENTINEL,
    URL_SENTINEL,
    COOKIE_SENTINEL,
    'ariaSnapshot',
    'matcherResult',
  ]) {
    for (const surface of nestedSurfaces) {
      assert.equal(surface.includes(needle), false, `nested rejection leaked ${needle}`);
    }
  }
});

test('protected specs do not reintroduce snapshot-capable locator matchers', () => {
  const snapshotCapableMatchers =
    /\.(?:not\.)?(?:toBeAttached|toBeChecked|toBeDisabled|toBeEditable|toBeEmpty|toBeEnabled|toBeFocused|toBeHidden|toBeInViewport|toBeVisible|toContainText|toContainClass|toHaveAccessibleDescription|toHaveAccessibleErrorMessage|toHaveAccessibleName|toHaveAttribute|toHaveClass|toHaveCount|toHaveCSS|toHaveId|toHaveJSProperty|toHaveRole|toHaveText|toHaveTitle|toHaveURL|toHaveValue|toHaveValues|toMatchAriaSnapshot)\s*\(/;
  const protectedSpecs = [
    'e2e/smoke/production.spec.ts',
    'e2e/smoke/private-environments.spec.ts',
    'e2e/visual/redesign.spec.ts',
  ];
  for (const relativePath of protectedSpecs) {
    const source = readFileSync(join(ROOT, relativePath), 'utf8');
    const match = source.match(snapshotCapableMatchers);
    assert.equal(
      match,
      null,
      `${relativePath} must use status-only polling assertions instead of ${match?.[0] ?? 'locator matchers'}`
    );
  }
  const productionSource = readFileSync(join(ROOT, 'e2e/smoke/production.spec.ts'), 'utf8');
  const privateSource = readFileSync(join(ROOT, 'e2e/smoke/private-environments.spec.ts'), 'utf8');
  const visualSource = readFileSync(join(ROOT, 'e2e/visual/redesign.spec.ts'), 'utf8');
  assert.match(productionSource, /from '\.\/assertions'/);
  assert.match(privateSource, /from '\.\/assertions'/);
  assert.match(visualSource, /from '\.\.\/smoke\/assertions'/);
  assert.equal(/toHaveScreenshot/.test(productionSource + privateSource), false);
  assert.equal(visualSource.includes('toHaveScreenshot'), true);
});

test('smoke status reporter keeps only sanitized pass/fail statuses', async () => {
  const reporterModule = await import('../../e2e/smoke/status-reporter.ts');
  const dir = mkdtempSync(join(tmpdir(), '445-status-reporter-'));
  try {
    const out = join(dir, 'status.json');
    const Reporter = reporterModule.default;
    const reporter = new Reporter({ outputFile: out });
    await reporter.onTestEnd(
      {
        title: 'api /health answers 200',
        titlePath: () => ['chromium', 'production smoke', 'api /health answers 200'],
      },
      {
        status: 'passed',
        error: undefined,
        errors: [],
        attachments: [{ name: 'trace', path: '/secret/trace.zip' }],
      }
    );
    await reporter.onTestEnd(
      {
        title: 'the landing home renders',
        titlePath: () => ['chromium', 'production smoke', 'the landing home renders'],
      },
      {
        status: 'failed',
        error: { message: 'https://secret.example/token=abc' },
        errors: [{ message: 'https://secret.example/token=abc' }],
        attachments: [{ name: 'screenshot', path: '/secret/shot.png' }],
      }
    );
    await reporter.onEnd({ status: 'failed' });
    const json = JSON.parse(readFileSync(out, 'utf8'));
    assert.deepEqual(json, {
      status: 'failed',
      total: 2,
      passed: 1,
      failed: 1,
      skipped: 0,
      tests: [
        { title: 'api /health answers 200', status: 'passed' },
        { title: 'the landing home renders', status: 'failed' },
      ],
    });
    assert.equal(JSON.stringify(json).includes('secret'), false);
    assert.equal(JSON.stringify(json).includes('trace'), false);
    assert.equal(JSON.stringify(json).includes('screenshot'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('requestWithAccess does not follow redirects from an allowed host', async () => {
  const { requestWithAccess } = await import('../../e2e/smoke/access.ts');
  const { request: playwrightRequest } = await import('@playwright/test');
  const fs = await import('node:fs');
  const https = await import('node:https');
  const dir = mkdtempSync(join(tmpdir(), '445-redirect-'));
  let allowedServer;
  let foreignServer;
  try {
    const keyPath = join(dir, 'key.pem');
    const certPath = join(dir, 'cert.pem');
    const openssl = spawnSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        keyPath,
        '-out',
        certPath,
        '-days',
        '1',
        '-subj',
        '/CN=localhost',
      ],
      { encoding: 'utf8' }
    );
    assert.equal(openssl.status, 0, openssl.stderr);
    const foreignHits = [];
    let allowedHeaders = null;
    foreignServer = https.createServer(
      { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) },
      (request, response) => {
        foreignHits.push({ url: request.url, headers: request.headers });
        response.writeHead(200);
        response.end('foreign');
      }
    );
    await new Promise((resolve) => foreignServer.listen(0, '127.0.0.1', resolve));
    const foreignOrigin = `https://127.0.0.1:${foreignServer.address().port}`;
    allowedServer = https.createServer(
      { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) },
      (request, response) => {
        if (request.url === '/start') {
          allowedHeaders = request.headers;
          response.writeHead(302, { Location: `${foreignOrigin}/target` });
          response.end();
          return;
        }
        response.writeHead(500);
        response.end('unexpected');
      }
    );
    await new Promise((resolve) => allowedServer.listen(0, '127.0.0.1', resolve));
    const allowedOrigin = `https://127.0.0.1:${allowedServer.address().port}`;
    const config = {
      environment: 'development',
      allowedOrigins: [allowedOrigin],
      accessClientId: 'synthetic-client-id',
      accessClientSecret: 'synthetic-client-secret',
    };
    const apiRequest = await playwrightRequest.newContext({ ignoreHTTPSErrors: true });
    try {
      const response = await requestWithAccess(apiRequest, config, `${allowedOrigin}/start`);
      assert.equal(response.status(), 302);
      assert.equal(foreignHits.length, 0, 'foreign redirect target must not be requested');
      assert.equal(allowedHeaders['cf-access-client-id'], 'synthetic-client-id');
      assert.equal(allowedHeaders['cf-access-client-secret'], 'synthetic-client-secret');
    } finally {
      await apiRequest.dispose();
    }
  } finally {
    if (allowedServer) await new Promise((resolve) => allowedServer.close(resolve));
    if (foreignServer) await new Promise((resolve) => foreignServer.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});

function workflowExpressions(value, path, results) {
  if (typeof value === 'string') {
    const matches = [...value.matchAll(/\$\{\{([\s\S]*?)\}\}/g)];
    for (const match of matches) {
      results.push({ path, expression: match[1] });
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      workflowExpressions(item, [...path, index], results);
    });
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      workflowExpressions(item, [...path, key], results);
    }
  }
}

function allowedContextsForWorkflowPath(path) {
  const stepContexts = new Set([
    'github',
    'needs',
    'strategy',
    'matrix',
    'job',
    'runner',
    'env',
    'vars',
    'secrets',
    'steps',
    'inputs',
  ]);
  if (path[0] !== 'jobs' || typeof path[1] !== 'string') return stepContexts;
  const field = path[2];
  if (field === 'env') {
    return new Set(['github', 'needs', 'strategy', 'matrix', 'vars', 'secrets', 'inputs']);
  }
  if (field === 'if') {
    return new Set(['github', 'needs', 'vars', 'inputs']);
  }
  return stepContexts;
}

function runnerTempExpression(value, runnerTemp) {
  assert.equal(
    /\$\{\{\s*runner\.temp\s*\}\}/.test(String(value)),
    true,
    `expected runner.temp in ${value}`
  );
  const resolved = String(value).replace(/\$\{\{\s*runner\.temp\s*\}\}/g, runnerTemp);
  assert.equal(/\$\{\{/.test(resolved), false, `unexpected unresolved expression in ${resolved}`);
  return resolve(resolved);
}

function runnerTempFlagPath(runScript, flag, runnerTemp) {
  const line = String(runScript)
    .split('\n')
    .find((candidate) => candidate.includes(flag));
  assert.ok(line, `missing ${flag} line in verify step`);
  const match = line.match(/\$RUNNER_TEMP\/([^"\s]+)/);
  assert.ok(match, `missing RUNNER_TEMP path for ${flag} in ${line}`);
  return resolve(runnerTemp, match[1]);
}

function copyFileBytes(source, dest) {
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, readFileSync(source));
}

async function simulateArtifactTransport(doc, buildJobId, deployJobId, environment, verifyRelease) {
  const build = doc.jobs[buildJobId];
  const deploy = doc.jobs[deployJobId];
  const uploadStep = build.steps.find((step) => /^actions\/upload-artifact@/.test(step.uses ?? ''));
  const downloadStep = deploy.steps.find((step) =>
    /^actions\/download-artifact@/.test(step.uses ?? '')
  );
  assert.ok(uploadStep, `${buildJobId} uploads an artifact`);
  assert.ok(downloadStep, `${deployJobId} downloads an artifact`);
  assert.equal(uploadStep.with?.name, downloadStep.with?.name);
  const includeHidden =
    uploadStep.with?.['include-hidden-files'] === true ||
    uploadStep.with?.['include-hidden-files'] === 'true';
  const buildRunnerTemp = mkdtempSync(join(tmpdir(), '445-transport-build-'));
  const deployRunnerTemp = mkdtempSync(join(tmpdir(), '445-transport-deploy-'));
  const fixture = makeFixture(environment, {
    prepareArtifact: ({ artifactDir, inventory, sourceSha, environment: targetEnvironment }) => {
      writeArtifact(artifactDir, { environment: targetEnvironment, inventory, sourceSha });
      writeFileSync(join(artifactDir, 'landing', 'client', '.assetsignore'), 'wrangler.json\n');
      mkdirSync(join(artifactDir, 'landing', 'client', '.vite'), { recursive: true });
      writeFileSync(
        join(artifactDir, 'landing', 'client', '.vite', 'manifest.json'),
        '{"landing":{"file":"assets/app.js"}}\n'
      );
      mkdirSync(join(artifactDir, 'landing', 'server', '.vite'), { recursive: true });
      writeFileSync(
        join(artifactDir, 'landing', 'server', '.vite', 'manifest.json'),
        '{"server":{"file":"index.js"}}\n'
      );
      writeFileSync(join(artifactDir, 'admin', 'client', '.assetsignore'), 'wrangler.json\n');
      mkdirSync(join(artifactDir, 'admin', 'server', '.vite'), { recursive: true });
      writeFileSync(
        join(artifactDir, 'admin', 'server', '.vite', 'manifest.json'),
        '{"server":{"file":"index.js"}}\n'
      );
    },
  });
  try {
    const uploadRoot = runnerTempExpression(uploadStep.with.path, buildRunnerTemp);
    const downloadRoot = runnerTempExpression(downloadStep.with.path, deployRunnerTemp);
    mkdirSync(uploadRoot, { recursive: true });
    mkdirSync(join(uploadRoot, 'artifact'), { recursive: true });
    for (const file of fixture.manifest.artifactFiles) {
      copyFileBytes(join(fixture.artifactDir, file.path), join(uploadRoot, 'artifact', file.path));
    }
    writeFileSync(
      join(uploadRoot, 'manifest.json'),
      `${JSON.stringify(fixture.manifest, null, 2)}\n`
    );
    const uploadFiles = listArtifactFiles(uploadRoot).filter((file) => {
      if (includeHidden) return true;
      return !file.path.split('/').some((segment) => segment.startsWith('.'));
    });
    rmSync(downloadRoot, { recursive: true, force: true });
    mkdirSync(downloadRoot, { recursive: true });
    for (const file of uploadFiles) {
      copyFileBytes(join(uploadRoot, file.path), join(downloadRoot, file.path));
    }
    const verifyStep = deploy.steps.find((step) =>
      (step.run ?? '').includes('release.mjs --verify')
    );
    assert.ok(verifyStep, `${deployJobId} verifies a sealed manifest`);
    const manifestPath = runnerTempFlagPath(verifyStep.run, '--manifest', deployRunnerTemp);
    const artifactPath = runnerTempFlagPath(verifyStep.run, '--artifact', deployRunnerTemp);
    assert.equal(
      existsSync(manifestPath),
      true,
      'downloaded manifest must be at the verified path'
    );
    const downloadedManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    assert.deepEqual(downloadedManifest.artifactFiles, fixture.manifest.artifactFiles);
    assert.equal(downloadedManifest.artifactDigest, fixture.manifest.artifactDigest);
    const downloadedFiles = listArtifactFiles(artifactPath);
    assert.deepEqual(downloadedFiles, fixture.manifest.artifactFiles);
    assert.equal(artifactDigest(downloadedFiles), fixture.manifest.artifactDigest);
    assert.equal(
      downloadedFiles.some((file) => file.path.endsWith('/.assetsignore')),
      true,
      'vetted hidden .assetsignore files survive transport'
    );
    assert.equal(
      downloadedFiles.some((file) => file.path.endsWith('/.vite/manifest.json')),
      true,
      'vetted hidden .vite manifests survive transport'
    );
    return await verifyRelease({
      manifest: downloadedManifest,
      inventory: fixture.inventory,
      artifactDir: artifactPath,
      trusted: fixture.trusted,
    });
  } finally {
    fixture.cleanup();
    rmSync(buildRunnerTemp, { recursive: true, force: true });
    rmSync(deployRunnerTemp, { recursive: true, force: true });
  }
}

function extractNodeHeredoc(runScript) {
  const marker = "<<'NODE'\n";
  const start = runScript.indexOf(marker);
  assert.notEqual(start, -1, 'expected a node heredoc');
  const rest = runScript.slice(start + marker.length);
  const end = rest.indexOf('\nNODE');
  assert.notEqual(end, -1, 'expected heredoc terminator');
  return rest.slice(0, end);
}

function runStagingTrustedContextScript({ approvals, protection }) {
  const { doc } = readWorkflow('v1-staging.yml');
  const deploy = doc.jobs.deploy;
  const step = deploy.steps.find((candidate) =>
    /Assemble trusted run context/.test(candidate.name ?? '')
  );
  assert.ok(step, 'staging deploy assembles trusted run context');
  const script = extractNodeHeredoc(step.run);
  const runnerTemp = mkdtempSync(join(tmpdir(), '445-trusted-'));
  try {
    writeFileSync(join(runnerTemp, 'approvals.json'), JSON.stringify(approvals));
    writeFileSync(join(runnerTemp, 'environment.json'), JSON.stringify(protection));
    const digest = 'a'.repeat(64);
    const result = spawnSync(process.execPath, ['--input-type=module', '-'], {
      cwd: ROOT,
      input: script,
      encoding: 'utf8',
      env: {
        ...process.env,
        RUNNER_TEMP: runnerTemp,
        GITHUB_REPOSITORY: 'jeius/sevendays',
        RUN_ID: '9002',
        RUN_ATTEMPT: '1',
        EVENT_NAME: 'workflow_dispatch',
        WORKFLOW_REF: 'refs/heads/main',
        WORKFLOW_SHA: MAIN_WORKFLOW_SHA,
        V1_SHA: STAGING_SHA,
        DIGEST: digest,
        V1_STAGING_APPROVAL_EXPIRES_AT: EXPIRES,
        GH_TOKEN: 'synthetic-read-token',
      },
    });
    const trustedPath = join(runnerTemp, 'trusted.json');
    const trusted = existsSync(trustedPath) ? JSON.parse(readFileSync(trustedPath, 'utf8')) : null;
    return { ...result, trusted, digest, runnerTemp };
  } catch (error) {
    rmSync(runnerTemp, { recursive: true, force: true });
    throw error;
  }
}

function canonicalStagingProtection() {
  return {
    name: 'v1-staging',
    prevent_self_review: false,
    protection_rules: [
      {
        type: 'required_reviewers',
        prevent_self_review: false,
        reviewers: [{ type: 'User', reviewer: { login: 'jeius' } }],
      },
    ],
  };
}

test('ci.yml, v1-staging.yml and e2e.yml expression contexts are valid and v1-staging provides the CI database prerequisite', () => {
  for (const name of ['ci.yml', 'v1-staging.yml', 'e2e.yml']) {
    const { doc } = readWorkflow(name);
    const expressions = [];
    workflowExpressions(doc, [], expressions);
    assert.equal(expressions.length > 0, true, `${name} has expressions`);
    for (const { path, expression } of expressions) {
      const allowed = allowedContextsForWorkflowPath(path);
      const withoutStringLiterals = expression.replace(/'[^']*'/g, "''").replace(/"[^"]*"/g, '""');
      for (const match of withoutStringLiterals.matchAll(
        /(?<![A-Za-z0-9_.-])([A-Za-z_][A-Za-z0-9_-]*)\s*\./g
      )) {
        assert.equal(
          allowed.has(match[1]),
          true,
          `${name} ${path.join('.')} uses unavailable context ${match[1]} in expression ${expression}`
        );
      }
    }
  }
  const ci = readWorkflow('ci.yml').doc;
  const staging = readWorkflow('v1-staging.yml').doc;
  assert.deepEqual(staging.jobs.build.services, ci.jobs.check.services);
  assert.equal(staging.jobs.build.env.TEST_DATABASE_URL, ci.jobs.check.env.TEST_DATABASE_URL);
  assert.equal('V1_CHECKOUT' in staging.jobs.build.env, false);
  const envStepIndex = staging.jobs.build.steps.findIndex(
    (step) =>
      typeof step.run === 'string' &&
      step.run.includes('GITHUB_ENV') &&
      step.run.includes('V1_CHECKOUT=')
  );
  assert.notEqual(envStepIndex, -1, 'checkout path is established in a step');
  assert.match(
    staging.jobs.build.steps[envStepIndex].run,
    /V1_CHECKOUT=\$RUNNER_TEMP\/v1-checkout/
  );
  const detachIndex = staging.jobs.build.steps.findIndex((step) =>
    String(step.run ?? '').includes('worktree add --detach')
  );
  assert.equal(envStepIndex < detachIndex, true);
  for (const [index, step] of staging.jobs.build.steps.entries()) {
    if (step['working-directory'] !== undefined) {
      assert.match(String(step['working-directory']), /\$\{\{\s*env\.V1_CHECKOUT\s*\}\}/);
      assert.equal(index > envStepIndex, true);
    }
  }
});

test('release workflows preserve hidden sealed files and extract artifacts into the verified path', async () => {
  const { verifyRelease } = await loadRelease();
  for (const [name, buildJobId, deployJobId, environment] of [
    ['ci.yml', 'build', 'deploy-development', 'development'],
    ['v1-staging.yml', 'build', 'deploy', 'v1-staging'],
  ]) {
    const { doc } = readWorkflow(name);
    const result = await simulateArtifactTransport(
      doc,
      buildJobId,
      deployJobId,
      environment,
      verifyRelease
    );
    assert.equal(result.ok, true, `${name} transported artifact verifies`);
  }
});

test('parseRequiredReviewers rejects unexpected reviewer types and malformed entries', async () => {
  const { parseRequiredReviewers } = await loadRelease();
  assert.deepEqual(parseRequiredReviewers(canonicalStagingProtection()), ['jeius']);
  const rows = [
    [
      'team reviewer',
      {
        protection_rules: [
          {
            type: 'required_reviewers',
            reviewers: [{ type: 'Team', reviewer: { slug: 'synthetic' } }],
          },
        ],
      },
    ],
    [
      'missing reviewer type',
      {
        protection_rules: [
          { type: 'required_reviewers', reviewers: [{ reviewer: { login: 'jeius' } }] },
        ],
      },
    ],
    [
      'missing reviewer object',
      { protection_rules: [{ type: 'required_reviewers', reviewers: [{ type: 'User' }] }] },
    ],
    [
      'missing login',
      {
        protection_rules: [
          { type: 'required_reviewers', reviewers: [{ type: 'User', reviewer: {} }] },
        ],
      },
    ],
    [
      'blank login',
      {
        protection_rules: [
          { type: 'required_reviewers', reviewers: [{ type: 'User', reviewer: { login: ' ' } }] },
        ],
      },
    ],
    [
      'non-string login',
      {
        protection_rules: [
          { type: 'required_reviewers', reviewers: [{ type: 'User', reviewer: { login: 7 } }] },
        ],
      },
    ],
    [
      'untrimmed login',
      {
        protection_rules: [
          {
            type: 'required_reviewers',
            reviewers: [{ type: 'User', reviewer: { login: ' jeius ' } }],
          },
        ],
      },
    ],
    ['empty reviewers', { protection_rules: [{ type: 'required_reviewers', reviewers: [] }] }],
    ['missing reviewer rule', { protection_rules: [] }],
    [
      'duplicate reviewer rules',
      {
        protection_rules: [
          {
            type: 'required_reviewers',
            reviewers: [{ type: 'User', reviewer: { login: 'jeius' } }],
          },
          {
            type: 'required_reviewers',
            reviewers: [{ type: 'User', reviewer: { login: 'jeius' } }],
          },
        ],
      },
    ],
  ];
  for (const [name, protection] of rows) {
    assert.throws(() => parseRequiredReviewers(protection), /reviewer|protection/i, name);
  }
});

test('staging trusted context binds approval freshness and rejects malformed reviewer entries', () => {
  const approvals = {
    approvals: [
      {
        state: 'approved',
        user: { login: 'jeius' },
        environments: [{ name: 'v1-staging' }],
      },
    ],
  };
  const valid = runStagingTrustedContextScript({
    approvals,
    protection: canonicalStagingProtection(),
  });
  try {
    assert.equal(valid.status, 0, valid.stderr);
    assert.deepEqual(valid.trusted.environmentProtection, {
      name: 'v1-staging',
      protected: true,
      requiredReviewers: ['jeius'],
      allowSelfReview: true,
    });
    assert.deepEqual(valid.trusted.approval, {
      state: 'approved',
      reviewer: 'jeius',
      environment: 'v1-staging',
      sha: STAGING_SHA,
      artifactDigest: valid.digest,
      runId: '9002',
      runAttempt: 1,
      expiresAt: EXPIRES,
    });
    assert.equal(valid.trusted.checks.artifactDigest, valid.digest);
    assert.equal(valid.trusted.editionLocks.digest, valid.digest);
    assert.equal(valid.trusted.exportAudit.digest, valid.digest);
    assert.equal(valid.trusted.source.ancestorOfV1, true);
  } finally {
    rmSync(valid.runnerTemp, { recursive: true, force: true });
  }

  for (const [name, protection] of [
    [
      'team reviewer',
      {
        name: 'v1-staging',
        protection_rules: [
          {
            type: 'required_reviewers',
            reviewers: [
              { type: 'User', reviewer: { login: 'jeius' } },
              { type: 'Team', reviewer: { slug: 'synthetic-team' } },
            ],
          },
        ],
      },
    ],
    [
      'entry without login',
      {
        name: 'v1-staging',
        protection_rules: [
          {
            type: 'required_reviewers',
            reviewers: [{ type: 'User', reviewer: {} }],
          },
        ],
      },
    ],
  ]) {
    const rejected = runStagingTrustedContextScript({ approvals, protection });
    try {
      assert.notEqual(rejected.status, 0, name);
      assert.equal(rejected.trusted, null, `${name} must not write trusted context`);
    } finally {
      rmSync(rejected.runnerTemp, { recursive: true, force: true });
    }
  }
});

test('staging deploy pins trusted tooling checkout to the dispatch SHA', () => {
  const { doc } = readWorkflow('v1-staging.yml');
  const deploy = doc.jobs.deploy;
  const checkouts = deploy.steps.filter((step) => /^actions\/checkout@/.test(step.uses ?? ''));
  assert.equal(checkouts.length, 1);
  assert.equal(checkouts[0].with.ref, '${{ github.sha }}');
  assert.equal(deploy.env.WORKFLOW_SHA, '${{ github.sha }}');
  assert.equal(
    deploy.steps.some(
      (step) => /^actions\/checkout@/.test(step.uses ?? '') && step.with?.ref === 'refs/heads/main'
    ),
    false
  );
});

test('ci deploy-development rechecks current main immediately before mutation', () => {
  const { doc } = readWorkflow('ci.yml');
  const deploy = doc.jobs['deploy-development'];
  const steps = deploy.steps;
  const recheckIndex = steps.findIndex((step) => /current main/i.test(step.name ?? ''));
  assert.notEqual(recheckIndex, -1, 'recheck current main step exists');
  const verifyIndex = steps.findIndex((step) =>
    String(step.run ?? '').includes('release.mjs --verify')
  );
  const deployIndex = steps.findIndex((step) => /wrangler deploy/.test(step.run ?? ''));
  assert.equal(verifyIndex >= 0 && verifyIndex < recheckIndex, true);
  assert.equal(recheckIndex, deployIndex - 1, 'recheck is immediately before the first mutation');
  const recheckStep = steps[recheckIndex];
  assert.equal(/CLOUDFLARE_API_TOKEN/.test(JSON.stringify(recheckStep.env ?? {})), false);
  assert.match(JSON.stringify(recheckStep.env ?? {}), /github\.token/);

  const work = mkdtempSync(join(tmpdir(), '445-main-recheck-'));
  try {
    const bin = join(work, 'bin');
    mkdirSync(bin);
    const argsFile = join(work, 'gh-args');
    const gh = join(bin, 'gh');
    writeFileSync(
      gh,
      `#!/bin/sh\nprintf '%s\\n' "$*" >> ${JSON.stringify(argsFile)}\nprintf '%s\\n' "$FAKE_GH_SHA"\n`
    );
    chmodSync(gh, 0o755);
    const env = {
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      GITHUB_REPOSITORY: 'jeius/sevendays',
      SOURCE_SHA: DEV_SHA,
      FAKE_GH_SHA: DEV_SHA,
      GH_TOKEN: 'synthetic-read-token',
    };
    const ok = spawnSync('bash', ['-euo', 'pipefail', '-c', recheckStep.run], {
      cwd: ROOT,
      env,
      encoding: 'utf8',
    });
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(readFileSync(argsFile, 'utf8'), /repos\/jeius\/sevendays\/git\/ref\/heads\/main/);
    const stale = spawnSync('bash', ['-euo', 'pipefail', '-c', recheckStep.run], {
      cwd: ROOT,
      env: { ...env, FAKE_GH_SHA: OTHER_SHA },
      encoding: 'utf8',
    });
    assert.notEqual(stale.status, 0, 'stale main must refuse deployment');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('paths.txt keeps the Staging workflow, operator docs and migration tools out of the v1 export', () => {
  const raw = readFileSync(join(ROOT, 'scripts', 'seed-v1', 'paths.txt'), 'utf8');
  const lines = raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  for (const required of [
    '.github/workflows/v1-staging.yml',
    'docs/adr/0033-non-production-environments.md',
    'docs/non-production-runbook.md',
    'apps/api/scripts/non-production-media.mjs',
    'packages/db/scripts/non-production-transfer.mjs',
    'packages/db/src/non-production-transfer.ts',
    'scripts',
    'e2e',
    'playwright.config.ts',
    '.github/workflows/e2e.yml',
  ]) {
    assert.equal(lines.includes(required), true, `paths.txt must list ${required}`);
  }
});

test('workflow files and smoke config contain no deploy or secret-sync capability in test paths', () => {
  for (const name of ['ci.yml', 'e2e.yml', 'v1-staging.yml']) {
    const { text } = readWorkflow(name);
    assert.equal(/wrangler secret put/.test(text), false, `${name}: no secret sync`);
    assert.equal(
      /r2 bucket create|wrangler r2 bucket/i.test(text),
      false,
      `${name}: no resource creation`
    );
    for (const token of [
      'appointmentQueries',
      '/book',
      'RESEND_API_KEY',
      'LANDING_ORIGIN',
      'confirmation-email',
    ]) {
      if (name === 'ci.yml') {
        assert.equal(text.includes(token), false, `${name} is v1-exported and must avoid ${token}`);
      }
    }
  }
});
