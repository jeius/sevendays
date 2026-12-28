import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveTarget } from './target.mjs';

// Synthetic fixtures only: these identifiers are test doubles, never inventory values.
const NONPROD_ACCOUNT = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER_ACCOUNT = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const DEV_SHA = '1111111111111111111111111111111111111111';
const OTHER_SHA = '2222222222222222222222222222222222222222';
const STAGING_SHA = '3333333333333333333333333333333333333333';
const DEV_PROJECT_REF = 'devprojectref0000001';
const STAGING_PROJECT_REF = 'stagingproj000000001';
const CREDENTIAL_PROBES = [
  'postgres://user:pass@example.invalid/db?token=probe-db-credential',
  'https://r2.example.invalid/object?X-Amz-Signature=probe-signed-credential',
];
const SENTRY_DSN_PROBE = 'https://probe-key:probe-pass@o0.ingest.sentry.io/0';

const DEVELOPMENT_INPUT = {
  event: 'push',
  ref: 'refs/heads/main',
  environment: 'development',
  sha: DEV_SHA,
  runAttempt: 1,
  checks: { status: 'success' },
  approval: null,
  inventory: {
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
    rateLimitNamespaces: { development: '2001', 'v1-staging': '2002' },
  },
  build: {
    environment: 'development',
    sha: DEV_SHA,
    accountId: NONPROD_ACCOUNT,
    workers: {
      landing: 'sevendays-dev-landing',
      admin: 'sevendays-dev-admin',
      api: 'sevendays-dev-api',
    },
    apiBindings: {
      landing: 'sevendays-dev-api',
      admin: 'sevendays-dev-api',
    },
    bucket: 'sevendays-dev-media',
    projectRef: DEV_PROJECT_REF,
    origins: {
      landing: 'https://sevendays-dev-landing.sevendays-nonprod.workers.dev',
      admin: 'https://sevendays-dev-admin.sevendays-nonprod.workers.dev',
      api: 'https://sevendays-dev-api.sevendays-nonprod.workers.dev',
    },
    sentryProject: 'sevendays-dev',
    rateLimitNamespace: '2001',
  },
};

const STAGING_INPUT = {
  event: 'workflow_dispatch',
  ref: 'refs/heads/main',
  environment: 'v1-staging',
  sha: STAGING_SHA,
  runAttempt: 1,
  checks: { status: 'success' },
  approval: {
    status: 'approved',
    identity: 'jeius',
    environment: 'v1-staging',
    sha: STAGING_SHA,
  },
  inventory: {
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
    rateLimitNamespaces: { development: '2001', 'v1-staging': '2002' },
  },
  build: {
    environment: 'v1-staging',
    sha: STAGING_SHA,
    accountId: NONPROD_ACCOUNT,
    workers: {
      landing: 'sevendays-v1-staging-landing',
      admin: 'sevendays-v1-staging-admin',
      api: 'sevendays-v1-staging-api',
    },
    apiBindings: {
      landing: 'sevendays-v1-staging-api',
      admin: 'sevendays-v1-staging-api',
    },
    bucket: 'sevendays-v1-staging-media',
    projectRef: STAGING_PROJECT_REF,
    origins: {
      landing: 'https://sevendays-v1-staging-landing.sevendays-nonprod.workers.dev',
      admin: 'https://sevendays-v1-staging-admin.sevendays-nonprod.workers.dev',
      api: 'https://sevendays-v1-staging-api.sevendays-nonprod.workers.dev',
    },
    sentryProject: 'sevendays-v1-staging',
    rateLimitNamespace: '2002',
  },
};

const DEVELOPMENT_TARGET = {
  environment: 'development',
  sha: DEV_SHA,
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
};

const STAGING_TARGET = {
  environment: 'v1-staging',
  sha: STAGING_SHA,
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
};

function developmentInput() {
  return structuredClone(DEVELOPMENT_INPUT);
}

function stagingInput() {
  return structuredClone(STAGING_INPUT);
}

function createMutatingAdapter() {
  const calls = [];
  return {
    calls,
    mutate(target) {
      calls.push(structuredClone(target));
    },
  };
}

function resolveAndMaybeMutate(input, adapter) {
  try {
    const target = resolveTarget(input);
    adapter.mutate(target);
    return null;
  } catch (error) {
    return error;
  }
}

test('main push resolves Development only and calls the mutating adapter once', () => {
  const adapter = createMutatingAdapter();
  const target = resolveTarget(developmentInput());
  adapter.mutate(target);

  assert.deepEqual(target, DEVELOPMENT_TARGET);
  assert.deepEqual(adapter.calls, [DEVELOPMENT_TARGET]);
});

test('manual approved v1 dispatch resolves V1 Staging only and calls the mutating adapter once', () => {
  const adapter = createMutatingAdapter();
  const target = resolveTarget(stagingInput());
  adapter.mutate(target);

  assert.deepEqual(target, STAGING_TARGET);
  assert.deepEqual(adapter.calls, [STAGING_TARGET]);
});

const REJECTION_ROWS = [
  {
    name: 'blank requested environment',
    mutate: (input) => {
      input.environment = '';
    },
    error: /environment/i,
  },
  {
    name: 'missing requested environment',
    mutate: (input) => {
      delete input.environment;
    },
    error: /environment/i,
  },
  {
    name: 'legacy Teaser environment name',
    mutate: (input) => {
      input.environment = 'teaser';
    },
    error: /environment/i,
  },
  {
    name: 'Production environment name v1',
    mutate: (input) => {
      input.environment = 'v1';
    },
    error: /environment|production/i,
  },
  {
    name: 'V1 Production environment name',
    mutate: (input) => {
      input.environment = 'v1-production';
    },
    error: /environment|production/i,
  },
  {
    name: 'blank source SHA',
    mutate: (input) => {
      input.sha = '';
    },
    error: /sha/i,
  },
  {
    name: 'short source SHA',
    mutate: (input) => {
      input.sha = '1234';
    },
    error: /sha/i,
  },
  {
    name: 'blank inventory identity',
    mutate: (input) => {
      input.inventory.id = '';
    },
    error: /inventory|identity/i,
  },
  {
    name: 'missing inventory',
    mutate: (input) => {
      input.inventory = null;
    },
    error: /inventory/i,
  },
  {
    name: 'swapped project',
    mutate: (input) => {
      input.build.projectRef = STAGING_PROJECT_REF;
    },
    error: /project/i,
  },
  {
    name: 'wrong account',
    mutate: (input) => {
      input.build.accountId = OTHER_ACCOUNT;
    },
    error: /account/i,
  },
  {
    name: 'right account, wrong bucket',
    mutate: (input) => {
      input.build.bucket = 'sevendays-v1-staging-media';
    },
    error: /bucket/i,
  },
  {
    name: 'foreign API binding',
    mutate: (input) => {
      input.build.apiBindings.landing = 'sevendays-v1-staging-api';
    },
    error: /binding/i,
  },
  {
    name: 'old sevendays-v1-api worker',
    mutate: (input) => {
      input.build.workers.api = 'sevendays-v1-api';
    },
    error: /worker/i,
  },
  {
    name: 'old sevendays-v1-api binding',
    mutate: (input) => {
      input.build.apiBindings.admin = 'sevendays-v1-api';
    },
    error: /binding/i,
  },
  {
    name: 'unexpected hostname suffix lookalike',
    mutate: (input) => {
      input.build.origins.landing =
        'https://attacker.sevendays-dev-landing.sevendays-nonprod.workers.dev';
    },
    error: /origin/i,
  },
  {
    name: 'different build SHA',
    mutate: (input) => {
      input.build.sha = OTHER_SHA;
    },
    error: /sha/i,
  },
  {
    name: 'build environment mismatch',
    mutate: (input) => {
      input.build.environment = 'v1-staging';
    },
    error: /environment/i,
  },
  {
    name: 'inventory environment mismatch',
    mutate: (input) => {
      input.inventory.environment = 'v1-staging';
    },
    error: /environment/i,
  },
  {
    name: 'failed check',
    mutate: (input) => {
      input.checks.status = 'failure';
    },
    error: /check/i,
  },
  {
    name: 'missing checks',
    mutate: (input) => {
      input.checks = null;
    },
    error: /check/i,
  },
  {
    name: 'schedule event',
    mutate: (input) => {
      input.event = 'schedule';
    },
    error: /schedule/i,
  },
  {
    name: 'old rerun',
    mutate: (input) => {
      input.runAttempt = 2;
    },
    error: /rerun|attempt/i,
  },
  {
    name: 'missing run attempt',
    mutate: (input) => {
      delete input.runAttempt;
    },
    error: /rerun|attempt/i,
  },
  {
    name: 'pull request event',
    mutate: (input) => {
      input.event = 'pull_request';
    },
    error: /pull request/i,
  },
  {
    name: 'manual dispatch cannot target Development',
    mutate: (input) => {
      input.event = 'workflow_dispatch';
    },
    error: /event|dispatch/i,
  },
  {
    name: 'main push cannot target V1 Staging',
    base: 'v1-staging',
    mutate: (input) => {
      input.event = 'push';
    },
    error: /event|push/i,
  },
  {
    name: 'staging dispatch from v1 ref',
    base: 'v1-staging',
    mutate: (input) => {
      input.ref = 'refs/heads/v1';
    },
    error: /ref/i,
  },
  {
    name: 'staging missing approval',
    base: 'v1-staging',
    mutate: (input) => {
      input.approval = null;
    },
    error: /approval/i,
  },
  {
    name: 'staging pending approval',
    base: 'v1-staging',
    mutate: (input) => {
      input.approval.status = 'pending';
    },
    error: /approval/i,
  },
  {
    name: 'staging approval by someone else',
    base: 'v1-staging',
    mutate: (input) => {
      input.approval.identity = 'someone-else';
    },
    error: /approval|identity/i,
  },
  {
    name: 'staging approval with blank identity',
    base: 'v1-staging',
    mutate: (input) => {
      input.approval.identity = '';
    },
    error: /approval|identity/i,
  },
  {
    name: 'staging approval for Development',
    base: 'v1-staging',
    mutate: (input) => {
      input.approval.environment = 'development';
    },
    error: /approval/i,
  },
  {
    name: 'staging approval for different SHA',
    base: 'v1-staging',
    mutate: (input) => {
      input.approval.sha = OTHER_SHA;
    },
    error: /approval.*sha|sha.*approval/i,
  },
  {
    name: 'inventory blank account',
    mutate: (input) => {
      input.inventory.accountId = '';
    },
    error: /account/i,
  },
  {
    name: 'inventory old production worker',
    mutate: (input) => {
      input.inventory.workers.landing = 'sevendays-v1-landing';
    },
    error: /worker/i,
  },
  {
    name: 'inventory wrong bucket',
    mutate: (input) => {
      input.inventory.bucket = 'sevendays-media';
    },
    error: /bucket/i,
  },
  {
    name: 'inventory old production binding',
    mutate: (input) => {
      input.inventory.apiBinding = 'sevendays-v1-api';
    },
    error: /binding/i,
  },
  {
    name: 'inventory blank project',
    mutate: (input) => {
      input.inventory.projectRef = '';
    },
    error: /project/i,
  },
  {
    name: 'inventory blank origin',
    mutate: (input) => {
      input.inventory.origins.landing = '';
    },
    error: /origin/i,
  },
  {
    name: 'inventory blank sentry project',
    mutate: (input) => {
      input.inventory.sentryProject = '';
    },
    error: /sentry/i,
  },
  {
    name: 'build mismatched sentry project',
    mutate: (input) => {
      input.build.sentryProject = 'sevendays-v1-staging';
    },
    error: /sentry/i,
  },
  {
    name: 'build mismatched worker',
    mutate: (input) => {
      input.build.workers.landing = 'sevendays-v1-landing';
    },
    error: /worker/i,
  },
];

test('rejects each single-value mutation and never calls the mutating adapter', () => {
  for (const row of REJECTION_ROWS) {
    const adapter = createMutatingAdapter();
    const input = row.base === 'v1-staging' ? stagingInput() : developmentInput();
    row.mutate(input);

    assert.throws(
      () => {
        const target = resolveTarget(input);
        adapter.mutate(target);
      },
      row.error,
      row.name
    );
    assert.equal(adapter.calls.length, 0, `${row.name}: mutating adapter must not be called`);
  }
});

test('rejects origins that are not exact same-subdomain workers.dev HTTPS origins', () => {
  const badOrigins = [
    ['http origin', 'http://sevendays-dev-landing.sevendays-nonprod.workers.dev', /origin/i],
    ['trailing slash', 'https://sevendays-dev-landing.sevendays-nonprod.workers.dev/', /origin/i],
    ['path', 'https://sevendays-dev-landing.sevendays-nonprod.workers.dev/media', /origin/i],
    [
      'credentials',
      'https://user:pass@sevendays-dev-landing.sevendays-nonprod.workers.dev',
      /origin/i,
    ],
    ['port', 'https://sevendays-dev-landing.sevendays-nonprod.workers.dev:8443', /origin/i],
    [
      'lookalike suffix host',
      'https://attacker.sevendays-dev-landing.sevendays-nonprod.workers.dev',
      /origin/i,
    ],
    [
      'extra suffix host',
      'https://sevendays-dev-landing.sevendays-nonprod.workers.dev.attacker.example',
      /origin/i,
    ],
    [
      'old v1 production hostname',
      'https://sevendays-v1-landing.sevendays-nonprod.workers.dev',
      /origin/i,
    ],
    ['missing subdomain', 'https://sevendays-dev-landing.workers.dev', /origin/i],
  ];

  for (const [name, origin, error] of badOrigins) {
    const input = developmentInput();
    input.inventory.origins.landing = origin;
    input.build.origins.landing = origin;
    const adapter = createMutatingAdapter();

    assert.throws(
      () => {
        const target = resolveTarget(input);
        adapter.mutate(target);
      },
      error,
      name
    );
    assert.equal(adapter.calls.length, 0, `${name}: mutating adapter must not be called`);
  }

  const mixedSubdomain = developmentInput();
  const adminOrigin = 'https://sevendays-dev-admin.other-sub.workers.dev';
  mixedSubdomain.inventory.origins.admin = adminOrigin;
  mixedSubdomain.build.origins.admin = adminOrigin;
  const adapter = createMutatingAdapter();
  assert.throws(
    () => {
      const target = resolveTarget(mixedSubdomain);
      adapter.mutate(target);
    },
    /subdomain|origin/i,
    'mixed account subdomains'
  );
  assert.equal(adapter.calls.length, 0);
});

test('has no default target and returns only the documented credential-free fields', () => {
  const adapter = createMutatingAdapter();
  assert.throws(
    () => {
      const target = resolveTarget({});
      adapter.mutate(target);
    },
    /environment/i,
    'an empty input must not default to a target'
  );
  assert.equal(adapter.calls.length, 0);

  const input = developmentInput();
  input.inventory.apiToken = 'synthetic-secret-token';
  input.build.databaseUrl = 'postgres://user:pass@example.invalid/db';
  input.build.CLOUDFLARE_API_TOKEN = 'synthetic-secret-token';
  input.build.r2SecretAccessKey = 'synthetic-secret-token';

  const target = resolveTarget(input);
  assert.deepEqual(Object.keys(target).sort(), [
    'accountId',
    'apiBinding',
    'bucket',
    'environment',
    'origins',
    'projectRef',
    'sentryProject',
    'sha',
    'workers',
  ]);
  assert.deepEqual(target, DEVELOPMENT_TARGET);
  assert.equal(JSON.stringify(target).includes('synthetic-secret-token'), false);
  assert.equal(JSON.stringify(target).includes('postgres://'), false);
});

test('rejects matching malformed sentry project identifiers and never calls the mutating adapter', () => {
  const malformedSentryProjects = [
    SENTRY_DSN_PROBE,
    'sevendays.dev',
    'Sevendays-Dev',
    'sevendays dev',
    '-sevendays',
    'sevendays-',
    'a'.repeat(65),
  ];

  for (const [index, value] of malformedSentryProjects.entries()) {
    const input = developmentInput();
    input.inventory.sentryProject = value;
    input.build.sentryProject = value;
    const adapter = createMutatingAdapter();
    const error = resolveAndMaybeMutate(input, adapter);

    assert.equal(
      error instanceof Error,
      true,
      `malformed sentry project case ${index}: expected rejection`
    );
    assert.equal(
      adapter.calls.length,
      0,
      `malformed sentry project case ${index}: mutating adapter must not be called`
    );
    assert.equal(
      error instanceof Error && /sentry/i.test(error.message),
      true,
      `malformed sentry project case ${index}: refusal reason category`
    );
    assert.equal(
      error instanceof Error && error.message.includes(value),
      false,
      `malformed sentry project case ${index}: refusal must not echo the rejected value`
    );
  }
});

test('refusal diagnostics are field and reason only and omit unverified values', () => {
  const rows = [
    {
      name: 'unrecognized event',
      mutate: (input, value) => {
        input.event = value;
      },
    },
    {
      name: 'untrusted ref',
      mutate: (input, value) => {
        input.ref = value;
      },
    },
    {
      name: 'rerun attempt',
      mutate: (input, value) => {
        input.runAttempt = value;
      },
    },
    {
      name: 'invalid source SHA',
      mutate: (input, value) => {
        input.sha = value;
      },
    },
    {
      name: 'failed checks status',
      mutate: (input, value) => {
        input.checks.status = value;
      },
    },
    {
      name: 'approval status',
      base: 'v1-staging',
      mutate: (input, value) => {
        input.approval.status = value;
      },
    },
    {
      name: 'approval identity',
      base: 'v1-staging',
      mutate: (input, value) => {
        input.approval.identity = value;
      },
    },
    {
      name: 'approval environment',
      base: 'v1-staging',
      mutate: (input, value) => {
        input.approval.environment = value;
      },
    },
    {
      name: 'approval SHA',
      base: 'v1-staging',
      mutate: (input, value) => {
        input.approval.sha = value;
      },
    },
    {
      name: 'inventory environment',
      mutate: (input, value) => {
        input.inventory.environment = value;
      },
    },
    {
      name: 'inventory worker',
      mutate: (input, value) => {
        input.inventory.workers.landing = value;
      },
    },
    {
      name: 'inventory API binding',
      mutate: (input, value) => {
        input.inventory.apiBinding = value;
      },
    },
    {
      name: 'inventory bucket',
      mutate: (input, value) => {
        input.inventory.bucket = value;
      },
    },
    {
      name: 'inventory origin',
      mutate: (input, value) => {
        input.inventory.origins.landing = value;
      },
    },
    {
      name: 'inventory sentry project',
      mutate: (input, value) => {
        input.inventory.sentryProject = value;
      },
    },
    {
      name: 'inventory account',
      mutate: (input, value) => {
        input.inventory.accountId = value;
      },
    },
    {
      name: 'inventory project',
      mutate: (input, value) => {
        input.inventory.projectRef = value;
      },
    },
    {
      name: 'build environment',
      mutate: (input, value) => {
        input.build.environment = value;
      },
    },
    {
      name: 'build SHA',
      mutate: (input, value) => {
        input.build.sha = value;
      },
    },
    {
      name: 'build account',
      mutate: (input, value) => {
        input.build.accountId = value;
      },
    },
    {
      name: 'build worker',
      mutate: (input, value) => {
        input.build.workers.landing = value;
      },
    },
    {
      name: 'build API binding',
      mutate: (input, value) => {
        input.build.apiBindings.landing = value;
      },
    },
    {
      name: 'build bucket',
      mutate: (input, value) => {
        input.build.bucket = value;
      },
    },
    {
      name: 'build project',
      mutate: (input, value) => {
        input.build.projectRef = value;
      },
    },
    {
      name: 'build origin',
      mutate: (input, value) => {
        input.build.origins.landing = value;
      },
    },
    {
      name: 'build sentry project',
      mutate: (input, value) => {
        input.build.sentryProject = value;
      },
    },
  ];

  for (const [index, value] of CREDENTIAL_PROBES.entries()) {
    for (const row of rows) {
      const input = row.base === 'v1-staging' ? stagingInput() : developmentInput();
      row.mutate(input, value);
      const adapter = createMutatingAdapter();
      const error = resolveAndMaybeMutate(input, adapter);

      assert.equal(error instanceof Error, true, `${row.name} case ${index}: expected rejection`);
      assert.equal(
        adapter.calls.length,
        0,
        `${row.name} case ${index}: mutating adapter must not be called`
      );
      assert.equal(
        error instanceof Error && /https?:\/\/|postgres:\/\//i.test(error.message),
        false,
        `${row.name} case ${index}: refusal must not echo a URL`
      );
      assert.equal(
        error instanceof Error && error.message.includes(value),
        false,
        `${row.name} case ${index}: refusal must not echo the rejected value`
      );
    }
  }
});

test('rejects unexpected role keys in inventory and build maps and never calls the mutating adapter', () => {
  const rows = [
    {
      name: 'extra inventory worker role',
      mutate: (input) => {
        input.inventory.workers.backup = 'sevendays-v1-api';
      },
    },
    {
      name: 'extra inventory origin role',
      mutate: (input) => {
        input.inventory.origins.backup = 'sevendays-v1-api';
      },
    },
    {
      name: 'extra build worker role',
      mutate: (input) => {
        input.build.workers.backup = 'sevendays-v1-api';
      },
    },
    {
      name: 'extra build API binding role',
      mutate: (input) => {
        input.build.apiBindings.backup = 'sevendays-v1-api';
      },
    },
    {
      name: 'extra build origin role',
      mutate: (input) => {
        input.build.origins.backup = 'sevendays-v1-api';
      },
    },
  ];

  for (const row of rows) {
    const input = developmentInput();
    row.mutate(input);
    const adapter = createMutatingAdapter();
    const error = resolveAndMaybeMutate(input, adapter);

    assert.equal(error instanceof Error, true, `${row.name}: expected rejection`);
    assert.equal(adapter.calls.length, 0, `${row.name}: mutating adapter must not be called`);
    assert.equal(
      error instanceof Error && /role keys/i.test(error.message),
      true,
      `${row.name}: refusal reason category`
    );
  }
});

test('rejects reused or Production rate-limit namespaces and requires the verified pair', () => {
  const BASE_INVENTORY = {
    development: '2001',
    'v1-staging': '2002',
  };
  const withNamespaces = (base, overrides = {}) => {
    const input = base === 'v1-staging' ? stagingInput() : developmentInput();
    input.inventory.rateLimitNamespaces = { ...BASE_INVENTORY };
    input.build.rateLimitNamespace = base === 'v1-staging' ? '2002' : '2001';
    Object.assign(input.inventory.rateLimitNamespaces, overrides.inventory ?? {});
    if (overrides.build !== undefined) input.build.rateLimitNamespace = overrides.build;
    if (overrides.deleteInventory !== undefined) delete input.inventory[overrides.deleteInventory];
    if (overrides.deleteBuild) delete input.build.rateLimitNamespace;
    return input;
  };

  const goodDev = resolveAndMaybeMutate(withNamespaces('development'), createMutatingAdapter());
  assert.equal(goodDev, null);
  const goodStaging = resolveAndMaybeMutate(withNamespaces('v1-staging'), createMutatingAdapter());
  assert.equal(goodStaging, null);

  const rows = [
    {
      name: 'reused namespace in inventory',
      input: withNamespaces('development', { inventory: { 'v1-staging': '2001' } }),
    },
    {
      name: 'staging build reuses development namespace',
      input: withNamespaces('v1-staging', { build: '2001' }),
    },
    {
      name: 'development build reuses staging namespace',
      input: withNamespaces('development', { build: '2002' }),
    },
    {
      name: 'production namespace reused',
      input: withNamespaces('development', { inventory: { development: '1001' }, build: '1001' }),
    },
    {
      name: 'missing inventory namespaces',
      input: withNamespaces('development', { deleteInventory: 'rateLimitNamespaces' }),
    },
    {
      name: 'missing build namespace',
      input: withNamespaces('development', { deleteBuild: true }),
    },
    {
      name: 'malformed namespace',
      input: withNamespaces('development', {
        inventory: { development: 'ratelimit' },
        build: 'ratelimit',
      }),
    },
  ];

  for (const row of rows) {
    const adapter = createMutatingAdapter();
    const error = resolveAndMaybeMutate(row.input, adapter);
    assert.equal(error instanceof Error, true, `${row.name}: expected rejection`);
    assert.equal(adapter.calls.length, 0, `${row.name}: mutating adapter must not be called`);
    assert.match(error.message, /namespace|rate/i, row.name);
  }
});
