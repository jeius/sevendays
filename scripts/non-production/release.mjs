/**
 * Build-time target rendering, artifact sealing and fail-closed release
 * verification for the two private non-production environments (#445).
 *
 * The verifier is deliberately pure with respect to remote systems: it reads
 * a non-secret manifest, an independently pinned inventory, trusted run
 * evidence and the sealed upload directory, and exits zero only on a complete
 * match. It never deploys, syncs secrets or creates resources, and the CLI
 * `--verify` mode accepts no mutating flags.
 *
 * Synthetic fixtures only in tests: no real inventory, credentials or
 * deployment values are embedded in this file.
 */

import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { resolveTarget, validateInventoryForEnvironment } from './target.mjs';

const PREFIX = 'non-production release refused: ';
const ENVIRONMENTS = Object.freeze(['development', 'v1-staging']);
const ROLES = Object.freeze(['landing', 'admin', 'api']);
const FRONTEND_ROLES = Object.freeze(['landing', 'admin']);
const SHA_PATTERN = /^[0-9a-f]{40}$/;
const RUN_ID_PATTERN = /^[1-9][0-9]*$/;
const ACCOUNT_ID_PATTERN = /^[0-9a-f]{32}$/;
const PROJECT_REF_PATTERN = /^[a-z0-9]{20}$/;
const SENTRY_ORG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const SENTRY_PROJECT_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{0,62}[a-z0-9])?$/;
const SENTRY_PROJECT_ID_PATTERN = /^[1-9][0-9]*$/;
const SENTRY_DSN_PATTERN =
  /^https:\/\/[A-Za-z0-9_-]+@o[0-9]+\.ingest(?:\.[a-z]{2})?\.sentry\.io\/([1-9][0-9]*)$/;
const ARTIFACT_DIGEST_PATTERN = /^[0-9a-f]{64}$/;
const MANIFEST_KEYS = Object.freeze([
  'schemaVersion',
  'environment',
  'sourceSha',
  'workflowSha',
  'workflowRef',
  'runId',
  'runAttempt',
  'event',
  'artifactDigest',
  'artifactFiles',
  'accountId',
  'workers',
  'apiBinding',
  'bucket',
  'projectRef',
  'origins',
  'sentry',
  'build',
  'evidence',
]);
const BUILD_KEYS = Object.freeze([
  'environment',
  'sha',
  'accountId',
  'workers',
  'apiBindings',
  'bucket',
  'projectRef',
  'origins',
  'sentryProject',
  'rateLimitNamespace',
  'sentryOrg',
  'sentryProjectId',
  'sentryRelease',
  'sentryDsnSha256',
]);
const EVIDENCE_KEYS = Object.freeze(['checks', 'editionLocks', 'exportAudit']);
const SECRET_KEY_PATTERN =
  /^(?:DATABASE_URL|DATABASE_MIGRATE_URL|BETTER_AUTH_SECRET|RESEND_API_KEY|SENTRY_DSN|CLOUDFLARE_API_TOKEN|CF_ANALYTICS_READ_TOKEN|R2_S3_ACCESS_KEY_ID|R2_S3_SECRET_ACCESS_KEY|INTERNAL_SEND_TOKEN|POSTHOG_.*|VITE_POSTHOG_.*)$/i;
const SECRET_KEY_SUFFIX_PATTERN =
  /(?:^|_)(?:SECRET|PASSWORD|API_KEY|ACCESS_KEY)$|^(?:token|secret|password|apiKey|apiToken|accessToken|clientSecret|privateKey)$/i;
const SECRET_VALUE_PATTERNS = [
  /postgres:\/\//i,
  /mysql:\/\//i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /X-Amz-Signature=/i,
  /https:\/\/[A-Za-z0-9_-]+@o[0-9]+\.ingest(?:\.[a-z]{2})?\.sentry\.io\//,
];
const FORBIDDEN_ARTIFACT_NAMES = new Set(['.dev.vars', '.env', '.env.local']);
const ALLOWED_HIDDEN_ARTIFACT_PATH =
  /^(?:landing|admin)\/(?:client\/\.assetsignore|(?:client|server)\/\.vite\/manifest\.json)$/;
const CONFIG_NOISE_KEYS = Object.freeze([
  'configPath',
  'userConfigPath',
  'definedEnvironments',
  'topLevelName',
  'jsx_factory',
  'jsx_fragment',
  'dev',
]);
const CONFIG_COMPATIBILITY = Object.freeze({
  api: Object.freeze({
    compatibility_date: '2025-01-01',
    compatibility_flags: Object.freeze(['nodejs_compat']),
  }),
  landing: Object.freeze({
    compatibility_date: '2025-09-02',
    compatibility_flags: Object.freeze(['nodejs_compat', 'nodejs_compat_populate_process_env']),
  }),
  admin: Object.freeze({
    compatibility_date: '2025-09-02',
    compatibility_flags: Object.freeze(['nodejs_compat', 'nodejs_compat_populate_process_env']),
  }),
});
const FRONTEND_INERT_CONFIG = Object.freeze({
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
});
const FRONTEND_COMMON_ALLOWED_KEYS = Object.freeze([
  'name',
  'account_id',
  'main',
  'no_bundle',
  'compatibility_date',
  'compatibility_flags',
  'services',
  'vars',
  'assets',
  'rules',
  ...Object.keys(FRONTEND_INERT_CONFIG),
]);
const ALLOWED_CONFIG_KEYS = Object.freeze({
  api: new Set([
    'name',
    'account_id',
    'main',
    'no_bundle',
    'compatibility_date',
    'compatibility_flags',
    'placement',
    'r2_buckets',
    'images',
    'ratelimits',
    'observability',
    'vars',
  ]),
  landing: new Set(FRONTEND_COMMON_ALLOWED_KEYS),
  admin: new Set([...FRONTEND_COMMON_ALLOWED_KEYS, 'observability']),
});
const FRONTEND_RULES = Object.freeze([
  Object.freeze({ type: 'ESModule', globs: Object.freeze(['**/*.js', '**/*.mjs']) }),
]);

function refuse(message) {
  throw new Error(`${PREFIX}${message}`);
}

function stripTargetPrefix(message) {
  return String(message).replace(/^non-production target refused:\s*/, '');
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex');
}

function expectExactKeys(record, field, required, optional = []) {
  if (!isRecord(record)) refuse(`${field} must be an object`);
  const allowed = new Set([...required, ...optional]);
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) refuse(`${field} contains an unexpected field`);
  }
  for (const key of required) {
    if (!(key in record)) refuse(`${field} is missing ${key}`);
  }
}

function expectSha(value, field) {
  if (typeof value !== 'string' || !SHA_PATTERN.test(value)) {
    refuse(`${field} must be a full 40-character lowercase commit SHA`);
  }
}

function expectEnvironment(environment) {
  if (!ENVIRONMENTS.includes(environment)) {
    refuse('environment must be exactly development or v1-staging');
  }
}

function expectRunId(value, field) {
  if (typeof value !== 'string' || !RUN_ID_PATTERN.test(value)) {
    refuse(`${field} must be a nonempty numeric run identifier`);
  }
}

function secretKeyMessage(key, field) {
  if (/posthog/i.test(key)) return 'PostHog configuration is forbidden';
  if (SECRET_KEY_PATTERN.test(key) || SECRET_KEY_SUFFIX_PATTERN.test(key)) {
    return `${field} contains a forbidden or secret configuration key`;
  }
  return null;
}

function walkValue(value, field, visit) {
  if (typeof value === 'string') {
    visit(value, field, 'value');
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      walkValue(item, `${field}[${index}]`, visit);
    });
    return;
  }
  if (isRecord(value)) {
    for (const [key, item] of Object.entries(value)) {
      visit(item, key, 'key');
      const secretMessage = secretKeyMessage(key, field);
      if (secretMessage) refuse(secretMessage);
      walkValue(item, `${field}.${key}`, visit);
    }
  }
}

function scanNoSecretsOrPosthog(value, field) {
  walkValue(value, field, (item, name, kind) => {
    if (kind === 'key') return;
    if (/posthog/i.test(name)) return;
    for (const pattern of SECRET_VALUE_PATTERNS) {
      if (pattern.test(item)) {
        refuse(`${field} must not contain credentials or ingestion configuration`);
      }
    }
  });
}

function validateSentryInventory(inventory) {
  if (!isRecord(inventory)) refuse('independently pinned inventory is required');
  if (typeof inventory.sentryOrg !== 'string' || !SENTRY_ORG_PATTERN.test(inventory.sentryOrg)) {
    refuse('inventory sentry organization is missing or malformed');
  }
  if (
    typeof inventory.sentryProject !== 'string' ||
    !SENTRY_PROJECT_PATTERN.test(inventory.sentryProject)
  ) {
    refuse('inventory sentry project slug is missing or malformed');
  }
  if (
    typeof inventory.sentryProjectId !== 'string' ||
    !SENTRY_PROJECT_ID_PATTERN.test(inventory.sentryProjectId)
  ) {
    refuse('inventory sentry project identity must be an exact decimal string');
  }
  if (typeof inventory.sentryDsn !== 'string') {
    refuse('inventory sentry ingestion destination is missing or malformed');
  }
  const match = inventory.sentryDsn.match(SENTRY_DSN_PATTERN);
  if (!match || match[1] !== inventory.sentryProjectId) {
    refuse('inventory sentry ingestion destination is missing or malformed');
  }
}

function validateEnvironmentInventory(inventory, environment) {
  validateSentryInventory(inventory);
  try {
    validateInventoryForEnvironment(inventory, environment);
  } catch (error) {
    refuse(stripTargetPrefix(error instanceof Error ? error.message : String(error)));
  }
}

function validateSentryTargetFields(environment, inventory, sourceSha) {
  validateEnvironmentInventory(inventory, environment);
  expectSha(sourceSha, 'source commit sha');
  return {
    org: inventory.sentryOrg,
    project: inventory.sentryProject,
    projectId: inventory.sentryProjectId,
    release: sourceSha,
    dsnSha256: sha256Hex(inventory.sentryDsn),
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

/**
 * Render target-specific Wrangler inputs without touching the committed
 * local/Production defaults. The caller writes these objects to an isolated
 * build temp directory and points the Cloudflare Vite plugin at them with
 * CLOUDFLARE_VITE_WRANGLER_CONFIG_PATH.
 */
export function renderTargetConfigs({ environment, inventory, sourceSha, repoRoot }) {
  expectEnvironment(environment);
  validateSentryTargetFields(environment, inventory, sourceSha);
  if (typeof repoRoot !== 'string' || repoRoot.trim() === '') {
    refuse('repository root is required to render the API Worker entry');
  }
  const apiMain = resolve(repoRoot, 'apps/api/src/worker.ts');
  return {
    api: {
      name: inventory.workers.api,
      account_id: inventory.accountId,
      main: apiMain,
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
    },
    landing: {
      name: inventory.workers.landing,
      account_id: inventory.accountId,
      compatibility_date: '2025-09-02',
      compatibility_flags: ['nodejs_compat', 'nodejs_compat_populate_process_env'],
      main: '@tanstack/react-start/server-entry',
      services: [{ binding: 'API', service: inventory.apiBinding }],
      vars: expectedLandingVars(environment, inventory),
    },
    admin: {
      name: inventory.workers.admin,
      account_id: inventory.accountId,
      compatibility_date: '2025-09-02',
      compatibility_flags: ['nodejs_compat', 'nodejs_compat_populate_process_env'],
      main: '@tanstack/react-start/server-entry',
      services: [{ binding: 'API', service: inventory.apiBinding }],
      observability: { enabled: true },
      vars: expectedAdminVars(environment, inventory),
    },
  };
}

/**
 * Whitelisted VITE_* build values for the two private frontends. Never
 * inherits PostHog or arbitrary process environment values.
 */
export function buildFrontendEnv({ environment, inventory, sourceSha }) {
  expectEnvironment(environment);
  const sentry = validateSentryTargetFields(environment, inventory, sourceSha);
  const common = {
    VITE_SENTRY_DSN: inventory.sentryDsn,
    VITE_SENTRY_ENVIRONMENT: environment,
    VITE_SENTRY_PROJECT: sentry.project,
    VITE_SENTRY_RELEASE: sentry.release,
  };
  return {
    landing: { ...common },
    admin: { ...common, VITE_SENTRY_ORG: sentry.org },
  };
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function assertSafeRelativePath(path, field, { allowParent = false } = {}) {
  if (
    typeof path !== 'string' ||
    path === '' ||
    path.startsWith('/') ||
    path.includes('\\') ||
    path.split('/').some((part) => part === '' || part === '.' || (part === '..' && !allowParent))
  ) {
    refuse(`${field} must be a safe relative path`);
  }
}

function listArtifactEntries(artifactDir) {
  let rootStat;
  try {
    rootStat = lstatSync(artifactDir);
  } catch {
    refuse('sealed artifact directory is missing');
  }
  if (!rootStat.isDirectory()) refuse('sealed artifact path is not a directory');
  const entries = [];
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    )) {
      const full = join(dir, entry.name);
      if (entry.isSymbolicLink()) refuse('sealed artifact must not contain symbolic links');
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        if (FORBIDDEN_ARTIFACT_NAMES.has(entry.name) || entry.name.startsWith('.env.')) {
          refuse('sealed artifact must not contain environment or secret files');
        }
        const rel = relative(artifactDir, full).split(sep).join('/');
        assertSafeRelativePath(rel, 'artifact file path');
        if (
          rel.split('/').some((part) => part.startsWith('.')) &&
          !ALLOWED_HIDDEN_ARTIFACT_PATH.test(rel)
        ) {
          refuse('sealed artifact contains an unvetted hidden file');
        }
        entries.push({
          path: rel,
          size: statSync(full).size,
          sha256: sha256Hex(readFileSync(full)),
        });
      } else {
        refuse('sealed artifact must contain only regular files and directories');
      }
    }
  }
  walk(artifactDir);
  entries.sort((a, b) => a.path.localeCompare(b.path));
  if (entries.length === 0) refuse('sealed artifact is empty');
  return entries;
}

function canonicalArtifactDigest(entries) {
  return sha256Hex(JSON.stringify(entries.map((entry) => [entry.path, entry.sha256, entry.size])));
}

function readArtifactJson(artifactDir, relPath) {
  const full = join(artifactDir, relPath);
  if (!existsSync(full)) refuse(`sealed artifact is missing configuration ${relPath}`);
  try {
    return JSON.parse(readFileSync(full, 'utf8'));
  } catch {
    refuse(`sealed artifact configuration ${relPath} is not valid JSON`);
  }
}

function validateConfigVars(role, config, expected) {
  if (!isRecord(config.vars)) refuse(`${role} configuration vars are missing`);
  for (const key of Object.keys(config.vars)) {
    const secretMessage = secretKeyMessage(key, `${role} configuration`);
    if (secretMessage) refuse(secretMessage);
    if (!(key in expected)) {
      refuse(`${role} configuration contains a forbidden configuration variable`);
    }
  }
  for (const [key, value] of Object.entries(expected)) {
    if (!(key in config.vars)) {
      refuse(`${role} configuration is missing configuration variable ${key}`);
    }
    if (config.vars[key] !== value) {
      refuse(`${role} configuration variable ${key} does not match the pinned target`);
    }
  }
}

function validatePrebundledConfig(role, config, inventory, dir, { assets = false } = {}) {
  if (!isRecord(config)) refuse(`${role} configuration must be an object`);
  if ('build' in config) refuse(`${role} configuration must not contain a custom build command`);
  for (const key of ['configPath', 'userConfigPath', 'definedEnvironments']) {
    if (key in config) refuse(`${role} configuration is not sanitized`);
  }
  const allowedKeys = ALLOWED_CONFIG_KEYS[role];
  for (const key of Object.keys(config)) {
    if (!allowedKeys.has(key)) {
      refuse(`${role} configuration contains a forbidden configuration key`);
    }
  }
  scanNoSecretsOrPosthog(config, `${role} configuration`);
  const compatibility = CONFIG_COMPATIBILITY[role];
  if (
    config.compatibility_date !== compatibility.compatibility_date ||
    !isDeepStrictEqual(config.compatibility_flags, compatibility.compatibility_flags)
  ) {
    refuse(`${role} configuration compatibility settings do not match the pinned target`);
  }
  if (config.name !== inventory.workers[role]) {
    refuse(`${role} worker name does not match pinned inventory`);
  }
  if (config.account_id !== inventory.accountId) {
    refuse(`${role} account does not match pinned inventory`);
  }
  if (config.no_bundle !== true) {
    refuse(`${role} configuration must be prebundled with no_bundle enabled`);
  }
  if (typeof config.main !== 'string') refuse(`${role} configuration is missing main entry`);
  assertSafeRelativePath(config.main, `${role} main entry`);
  if (!existsSync(join(dir, config.main)))
    refuse(`${role} main entry is missing from the artifact`);
  if (assets) {
    if (
      !isRecord(config.assets) ||
      !isDeepStrictEqual(Object.keys(config.assets), ['directory']) ||
      config.assets.directory !== '../client'
    ) {
      refuse(`${role} configuration assets directory does not match the pinned target`);
    }
    const assetsPath = resolve(dir, config.assets.directory);
    const roleRoot = resolve(dir, '..');
    if (assetsPath !== roleRoot && !assetsPath.startsWith(`${roleRoot}${sep}`)) {
      refuse(`${role} assets directory escapes the sealed artifact`);
    }
    if (!existsSync(assetsPath) || !statSync(assetsPath).isDirectory()) {
      refuse(`${role} assets directory is missing from the artifact`);
    }
  }
}

function validateInertFrontendKeys(role, config) {
  for (const [key, expected] of Object.entries(FRONTEND_INERT_CONFIG)) {
    if (!(key in config)) continue;
    if (isDeepStrictEqual(config[key], expected)) continue;
    if (key === 'kv_namespaces') {
      refuse(`${role} configuration carries a forbidden kv namespace binding`);
    }
    if (key === 'durable_objects' || key === 'migrations') {
      refuse(`${role} configuration carries forbidden durable object or migration settings`);
    }
    if (key === 'triggers') {
      refuse(`${role} configuration carries forbidden trigger settings`);
    }
    if (key === 'r2_buckets') {
      refuse(`${role} frontend carries an unexpected R2 binding`);
    }
    if (key === 'ratelimits') {
      refuse(`${role} configuration carries a forbidden rate-limit binding`);
    }
    refuse(`${role} configuration contains a forbidden binding key ${key}`);
  }
}

function validateApiConfig(config, environment, inventory, sourceSha, artifactDir) {
  validatePrebundledConfig('api', config, inventory, join(artifactDir, 'api'));
  if (!isDeepStrictEqual(config.placement, { region: 'aws:ap-southeast-1' })) {
    refuse('API configuration placement does not match the pinned target');
  }
  if (!isDeepStrictEqual(config.observability, { enabled: true })) {
    refuse('API configuration observability does not match the pinned target');
  }
  if (!Array.isArray(config.r2_buckets) || config.r2_buckets.length !== 1) {
    refuse('API configuration must bind exactly one R2 bucket');
  }
  if (
    !isDeepStrictEqual(config.r2_buckets[0], {
      binding: 'MEDIA_BUCKET',
      bucket_name: inventory.bucket,
    })
  ) {
    refuse('API configuration bucket does not match pinned inventory');
  }
  if (!isDeepStrictEqual(config.images, { binding: 'IMAGES' })) {
    refuse('API configuration Images binding does not match the pinned target');
  }
  if (!Array.isArray(config.ratelimits) || config.ratelimits.length !== 1) {
    refuse('API configuration must bind exactly one rate-limit namespace');
  }
  const expectedNamespace = inventory.rateLimitNamespaces[environment];
  if (
    expectedNamespace === '1001' ||
    !isDeepStrictEqual(config.ratelimits[0], {
      name: 'RATE_LIMITER',
      namespace_id: expectedNamespace,
      simple: { limit: 5, period: 60 },
    })
  ) {
    refuse('API configuration rate-limit namespace does not match pinned inventory');
  }
  validateConfigVars('API', config, expectedApiVars(environment, inventory, sourceSha));
}

function validateFrontendConfig(role, config, environment, inventory, artifactDir) {
  const serverDir = join(artifactDir, role, 'server');
  validatePrebundledConfig(role, config, inventory, serverDir, { assets: true });
  validateInertFrontendKeys(role, config);
  if (!isDeepStrictEqual(config.rules, FRONTEND_RULES)) {
    refuse(`${role} configuration rules do not match the pinned target`);
  }
  if (!Array.isArray(config.services) || config.services.length !== 1) {
    refuse(`${role} frontend API binding is missing or ambiguous`);
  }
  const service = config.services[0];
  if (
    !isRecord(service) ||
    !isDeepStrictEqual(Object.keys(service).sort(), ['binding', 'service']) ||
    service.binding !== 'API' ||
    service.service !== inventory.apiBinding
  ) {
    refuse(`${role} frontend API binding does not match pinned inventory`);
  }
  if (role === 'admin') {
    if (!isDeepStrictEqual(config.observability, { enabled: true })) {
      refuse('admin configuration observability does not match the pinned target');
    }
  }
  validateConfigVars(
    role,
    config,
    role === 'landing'
      ? expectedLandingVars(environment, inventory)
      : expectedAdminVars(environment, inventory)
  );
}

function collectFiles(dir) {
  const files = [];
  if (!existsSync(dir)) return files;
  function walk(current) {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    )) {
      const full = join(current, entry.name);
      if (entry.isSymbolicLink()) refuse('sealed artifact must not contain symbolic links');
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.push(full);
    }
  }
  walk(dir);
  return files;
}

function bundleContains(files, token) {
  return files.some((file) => readFileSync(file).includes(token));
}

function inspectArtifact({ artifactDir, environment, inventory, sourceSha }) {
  const apiConfig = readArtifactJson(artifactDir, 'api/wrangler.json');
  const landingConfig = readArtifactJson(artifactDir, 'landing/server/wrangler.json');
  const adminConfig = readArtifactJson(artifactDir, 'admin/server/wrangler.json');
  validateApiConfig(apiConfig, environment, inventory, sourceSha, artifactDir);
  validateFrontendConfig('landing', landingConfig, environment, inventory, artifactDir);
  validateFrontendConfig('admin', adminConfig, environment, inventory, artifactDir);

  const landingFiles = [...collectFiles(join(artifactDir, 'landing'))];
  const adminFiles = [...collectFiles(join(artifactDir, 'admin'))];
  const requiredBudgetTokens = [
    inventory.sentryDsn,
    inventory.sentryProject,
    sourceSha,
    environment,
  ];
  for (const token of requiredBudgetTokens) {
    if (!bundleContains(landingFiles, token) || !bundleContains(adminFiles, token)) {
      refuse('frontend build does not carry the pinned Sentry destination');
    }
  }
  if (!bundleContains(adminFiles, inventory.sentryOrg)) {
    refuse('admin build does not carry the pinned Sentry organization');
  }

  return {
    environment,
    sha: sourceSha,
    accountId: apiConfig.account_id,
    workers: {
      landing: landingConfig.name,
      admin: adminConfig.name,
      api: apiConfig.name,
    },
    apiBindings: {
      landing: landingConfig.services[0].service,
      admin: adminConfig.services[0].service,
    },
    bucket: apiConfig.r2_buckets[0].bucket_name,
    projectRef: inventory.projectRef,
    origins: {
      landing: apiConfig.vars.MEDIA_SITE_ORIGIN,
      admin: adminConfig.vars.BETTER_AUTH_URL,
      api: landingConfig.vars.API_URL,
    },
    sentryProject: inventory.sentryProject,
    rateLimitNamespace: apiConfig.ratelimits[0].namespace_id,
    sentryOrg: inventory.sentryOrg,
    sentryProjectId: inventory.sentryProjectId,
    sentryRelease: sourceSha,
    sentryDsnSha256: sha256Hex(inventory.sentryDsn),
  };
}

function validateManifestShape(manifest) {
  expectExactKeys(manifest, 'manifest', MANIFEST_KEYS);
  scanNoSecretsOrPosthog(manifest, 'manifest');
  if (manifest.schemaVersion !== 1) refuse('manifest schema version is not supported');
  expectEnvironment(manifest.environment);
  expectSha(manifest.sourceSha, 'source commit sha');
  expectSha(manifest.workflowSha, 'workflow commit sha');
  if (manifest.workflowRef !== 'refs/heads/main') {
    refuse('manifest workflow ref is not the trusted refs/heads/main');
  }
  expectRunId(manifest.runId, 'run identifier');
  if (manifest.runAttempt !== 1) refuse('run attempt must be 1; reruns are rejected');
  if (manifest.event !== 'push' && manifest.event !== 'workflow_dispatch') {
    refuse('manifest event has no release target');
  }
  if (
    typeof manifest.artifactDigest !== 'string' ||
    !ARTIFACT_DIGEST_PATTERN.test(manifest.artifactDigest)
  ) {
    refuse('artifact digest must be a full SHA-256 hex digest');
  }
  if (!Array.isArray(manifest.artifactFiles) || manifest.artifactFiles.length === 0) {
    refuse('manifest artifact file list is required');
  }
  const seenPaths = new Set();
  for (const file of manifest.artifactFiles) {
    expectExactKeys(file, 'artifact file entry', ['path', 'size', 'sha256']);
    assertSafeRelativePath(file.path, 'artifact file path');
    if (seenPaths.has(file.path)) refuse('manifest artifact files contain duplicate paths');
    seenPaths.add(file.path);
    if (!Number.isInteger(file.size) || file.size < 0) {
      refuse('manifest artifact file size is malformed');
    }
    if (typeof file.sha256 !== 'string' || !ARTIFACT_DIGEST_PATTERN.test(file.sha256)) {
      refuse('manifest artifact file digest is malformed');
    }
  }
  if (typeof manifest.accountId !== 'string' || !ACCOUNT_ID_PATTERN.test(manifest.accountId)) {
    refuse('manifest account does not match pinned inventory');
  }
  expectExactKeys(manifest.workers, 'manifest workers', ROLES);
  for (const role of ROLES) {
    if (typeof manifest.workers[role] !== 'string' || manifest.workers[role].trim() === '') {
      refuse(`manifest worker ${role} is missing`);
    }
  }
  if (typeof manifest.apiBinding !== 'string' || manifest.apiBinding.trim() === '') {
    refuse('manifest API binding is missing');
  }
  if (typeof manifest.bucket !== 'string' || manifest.bucket.trim() === '') {
    refuse('manifest bucket is missing');
  }
  if (typeof manifest.projectRef !== 'string' || !PROJECT_REF_PATTERN.test(manifest.projectRef)) {
    refuse('manifest projectRef is missing or malformed');
  }
  expectExactKeys(manifest.origins, 'manifest origins', ROLES);
  for (const role of ROLES) {
    if (typeof manifest.origins[role] !== 'string' || manifest.origins[role].trim() === '') {
      refuse(`manifest origin for ${role} is missing`);
    }
  }
  expectExactKeys(manifest.sentry, 'manifest sentry', ['org', 'project', 'projectId']);
  if (typeof manifest.sentry.org !== 'string' || !SENTRY_ORG_PATTERN.test(manifest.sentry.org)) {
    refuse('manifest sentry organization is malformed');
  }
  if (
    typeof manifest.sentry.project !== 'string' ||
    !SENTRY_PROJECT_PATTERN.test(manifest.sentry.project)
  ) {
    refuse('manifest sentry project is malformed');
  }
  if (
    typeof manifest.sentry.projectId !== 'string' ||
    !SENTRY_PROJECT_ID_PATTERN.test(manifest.sentry.projectId)
  ) {
    refuse('manifest sentry project identity is malformed');
  }
  expectExactKeys(manifest.build, 'manifest build', BUILD_KEYS);
  expectExactKeys(
    manifest.evidence,
    'manifest evidence',
    ['checks'],
    ['editionLocks', 'exportAudit']
  );
  for (const key of Object.keys(manifest.evidence)) {
    if (!EVIDENCE_KEYS.includes(key)) refuse('manifest evidence contains an unexpected field');
  }
}

function validateEvidenceEntry(entry, field, { status, sha, digest, hits }) {
  const keys =
    hits === undefined ? ['status', 'sha', 'digest'] : ['status', 'sha', 'digest', 'hits'];
  expectExactKeys(entry, field, keys);
  if (entry.status !== status) refuse(`${field} status is not ${status}`);
  if (entry.sha !== sha) refuse(`${field} sha does not match the source commit`);
  if (entry.digest !== digest) refuse(`${field} digest does not match the artifact`);
  if (hits !== undefined && entry.hits !== hits) refuse(`${field} does not record zero hits`);
}

function validateChecksEvidence(entry, field, manifest) {
  expectExactKeys(entry, field, ['status', 'sha', 'runId', 'runAttempt', 'artifactDigest']);
  if (entry.status !== 'success') refuse(`${field} status must be success`);
  if (entry.sha !== manifest.sourceSha) refuse(`${field} sha does not match the source commit`);
  if (entry.runId !== manifest.runId) refuse(`${field} run does not match this fresh run`);
  if (entry.runAttempt !== 1) refuse(`${field} attempt must be 1; reruns are rejected`);
  if (entry.artifactDigest !== manifest.artifactDigest) {
    refuse(`${field} digest does not match the sealed artifact`);
  }
}

function validateTrusted(trusted, manifest) {
  expectExactKeys(
    trusted,
    'trusted context',
    ['environment', 'now', 'run', 'source', 'checks', 'approval', 'environmentProtection'],
    ['editionLocks', 'exportAudit']
  );
  expectEnvironment(trusted.environment);
  if (trusted.environment !== manifest.environment) {
    refuse('requested environment does not match the manifest environment');
  }
  if (typeof trusted.now !== 'string' || !Number.isFinite(Date.parse(trusted.now))) {
    refuse('trusted verification time is malformed');
  }
  const nowMs = Date.parse(trusted.now);

  expectExactKeys(
    trusted.run,
    'trusted run',
    ['id', 'attempt', 'event', 'ref', 'workflowSha'],
    ['repository']
  );
  expectRunId(trusted.run.id, 'trusted run identifier');
  if (trusted.run.id !== manifest.runId) {
    refuse('manifest run does not match the trusted run');
  }
  if (trusted.run.attempt !== 1 || manifest.runAttempt !== 1) {
    refuse('run attempt must be 1; reruns are rejected');
  }
  if (trusted.run.ref !== 'refs/heads/main' || manifest.workflowRef !== 'refs/heads/main') {
    refuse('trusted run ref is not the trusted refs/heads/main');
  }
  expectSha(trusted.run.workflowSha, 'trusted workflow commit sha');
  if (trusted.run.workflowSha !== manifest.workflowSha) {
    refuse('manifest workflow sha does not match the trusted run');
  }
  if (trusted.run.event !== manifest.event) {
    refuse('manifest event does not match the trusted run event');
  }
  if (manifest.environment === 'development') {
    if (manifest.event !== 'push') {
      refuse('event cannot target Development; Development follows checked main pushes');
    }
    if (manifest.sourceSha !== manifest.workflowSha) {
      refuse('Development source commit must equal the trusted main push commit');
    }
  } else {
    if (manifest.event !== 'workflow_dispatch') {
      refuse('event cannot target V1 Staging; V1 Staging requires a manual approved dispatch');
    }
    if (manifest.sourceSha === manifest.workflowSha) {
      refuse('source commit must be an ancestor on origin/v1, not the main workflow commit');
    }
  }

  expectExactKeys(trusted.source, 'trusted source', ['sha', 'checkoutHead', 'ancestorOfV1']);
  expectSha(trusted.source.sha, 'trusted source commit sha');
  expectSha(trusted.source.checkoutHead, 'trusted candidate checkout HEAD');
  if (trusted.source.sha !== manifest.sourceSha) {
    refuse('manifest source commit does not match the validated source input');
  }
  if (trusted.source.checkoutHead !== manifest.sourceSha) {
    refuse('candidate checkout HEAD does not match the validated source commit');
  }
  if (manifest.environment === 'v1-staging' && trusted.source.ancestorOfV1 !== true) {
    refuse('source commit is not proven to be an ancestor of origin/v1');
  }

  validateChecksEvidence(manifest.evidence.checks, 'manifest checks evidence', manifest);
  validateChecksEvidence(trusted.checks, 'trusted checks evidence', manifest);

  if (manifest.environment === 'v1-staging') {
    if (!('editionLocks' in manifest.evidence) || !('exportAudit' in manifest.evidence)) {
      refuse('V1 Staging requires edition lock and export audit evidence');
    }
    if (!isRecord(trusted.editionLocks) || !isRecord(trusted.exportAudit)) {
      refuse('V1 Staging requires trusted edition lock and export audit evidence');
    }
    validateEvidenceEntry(manifest.evidence.editionLocks, 'manifest edition locks', {
      status: 'passed',
      sha: manifest.sourceSha,
      digest: manifest.artifactDigest,
    });
    validateEvidenceEntry(trusted.editionLocks, 'trusted edition locks', {
      status: 'passed',
      sha: manifest.sourceSha,
      digest: manifest.artifactDigest,
    });
    validateEvidenceEntry(manifest.evidence.exportAudit, 'manifest export audit', {
      status: 'clean',
      sha: manifest.sourceSha,
      digest: manifest.artifactDigest,
      hits: 0,
    });
    validateEvidenceEntry(trusted.exportAudit, 'trusted export audit', {
      status: 'clean',
      sha: manifest.sourceSha,
      digest: manifest.artifactDigest,
      hits: 0,
    });
  }

  expectExactKeys(
    trusted.environmentProtection,
    'environment protection',
    ['name', 'protected'],
    ['requiredReviewers', 'allowSelfReview']
  );
  if (trusted.environmentProtection.name !== manifest.environment) {
    refuse('GitHub environment protection name does not match the destination');
  }
  if (trusted.environmentProtection.protected !== true) {
    refuse('GitHub environment protection is not ready');
  }
  if (manifest.environment === 'v1-staging') {
    if (
      !Array.isArray(trusted.environmentProtection.requiredReviewers) ||
      trusted.environmentProtection.requiredReviewers.length !== 1 ||
      trusted.environmentProtection.requiredReviewers[0] !== 'jeius'
    ) {
      refuse('GitHub environment must require exactly jeius as reviewer');
    }
    if (trusted.environmentProtection.allowSelfReview !== true) {
      refuse('GitHub environment must allow self-review for the sole operator');
    }
    if (!isRecord(trusted.approval)) {
      refuse('V1 Staging requires trusted approval evidence');
    }
    expectExactKeys(trusted.approval, 'approval', [
      'state',
      'reviewer',
      'environment',
      'sha',
      'artifactDigest',
      'runId',
      'runAttempt',
      'expiresAt',
    ]);
    if (trusted.approval.state !== 'approved') {
      refuse('V1 Staging approval state must be approved');
    }
    if (trusted.approval.reviewer !== 'jeius') {
      refuse('V1 Staging approval reviewer is not authorized');
    }
    if (trusted.approval.environment !== 'v1-staging') {
      refuse('V1 Staging approval environment does not match the destination');
    }
    if (trusted.approval.sha !== manifest.sourceSha) {
      refuse('V1 Staging approval sha does not match the source commit');
    }
    if (trusted.approval.artifactDigest !== manifest.artifactDigest) {
      refuse('V1 Staging approval digest does not match the sealed artifact');
    }
    if (
      trusted.approval.runId !== manifest.runId ||
      trusted.approval.runAttempt !== 1 ||
      manifest.runAttempt !== 1
    ) {
      refuse('V1 Staging approval is not bound to this fresh run attempt');
    }
    if (
      typeof trusted.approval.expiresAt !== 'string' ||
      !Number.isFinite(Date.parse(trusted.approval.expiresAt))
    ) {
      refuse('V1 Staging approval expiry is missing or malformed');
    }
    if (Date.parse(trusted.approval.expiresAt) <= nowMs) {
      refuse('V1 Staging approval is expired');
    }
  } else if (trusted.approval !== null && trusted.approval !== undefined) {
    refuse('Development has no approval gate; approval evidence is unexpected');
  }
}

function assertManifestMatchesTarget(manifest, target, inventory) {
  if (manifest.accountId !== target.accountId) {
    refuse('manifest account does not match pinned inventory');
  }
  for (const role of ROLES) {
    if (manifest.workers[role] !== target.workers[role]) {
      refuse(`manifest worker ${role} does not match pinned inventory`);
    }
    if (manifest.origins[role] !== target.origins[role]) {
      refuse(`manifest origin for ${role} does not match pinned inventory`);
    }
  }
  if (manifest.apiBinding !== target.apiBinding) {
    refuse('manifest API binding does not match pinned inventory');
  }
  if (manifest.bucket !== target.bucket) {
    refuse('manifest bucket does not match pinned inventory');
  }
  if (manifest.projectRef !== target.projectRef) {
    refuse('manifest projectRef does not match pinned inventory');
  }
  if (
    manifest.sentry.org !== inventory.sentryOrg ||
    manifest.sentry.project !== inventory.sentryProject ||
    manifest.sentry.projectId !== inventory.sentryProjectId
  ) {
    refuse('manifest sentry destination does not match pinned inventory');
  }
  if (manifest.build.sentryOrg !== inventory.sentryOrg) {
    refuse('build sentry organization does not match pinned inventory');
  }
  if (manifest.build.sentryProjectId !== inventory.sentryProjectId) {
    refuse('build sentry project identity does not match pinned inventory');
  }
  if (manifest.build.sentryProject !== inventory.sentryProject) {
    refuse('build sentry project slug does not match pinned inventory');
  }
  if (manifest.build.sentryRelease !== manifest.sourceSha) {
    refuse('build sentry release does not match the source commit');
  }
  if (manifest.build.sentryDsnSha256 !== sha256Hex(inventory.sentryDsn)) {
    refuse('build sentry ingestion destination does not match pinned inventory');
  }
}

function assertObservedBuildMatches(manifest, observed, inventory) {
  for (const field of [
    'environment',
    'sha',
    'accountId',
    'bucket',
    'origins',
    'sentryProject',
    'rateLimitNamespace',
    'sentryOrg',
    'sentryProjectId',
    'sentryRelease',
    'sentryDsnSha256',
  ]) {
    if (JSON.stringify(manifest.build[field]) !== JSON.stringify(observed[field])) {
      refuse(`built configuration ${field} does not match the manifest`);
    }
  }
  for (const role of ROLES) {
    if (manifest.build.workers[role] !== observed.workers[role]) {
      refuse('built configuration worker name does not match the manifest');
    }
  }
  for (const role of FRONTEND_ROLES) {
    if (manifest.build.apiBindings[role] !== observed.apiBindings[role]) {
      refuse('built configuration frontend API binding does not match the manifest');
    }
  }
  if (manifest.build.projectRef !== inventory.projectRef) {
    refuse('manifest projectRef does not match pinned inventory');
  }
}

/**
 * Fail-closed release verification. Throws before any mutation unless the
 * manifest, trusted run evidence, independently pinned inventory and sealed
 * upload bytes all match.
 */
export function verifyRelease({ manifest, inventory, artifactDir, trusted }) {
  if (!isRecord(inventory)) refuse('independently pinned inventory is required');
  validateManifestShape(manifest);
  validateTrusted(trusted, manifest);
  validateEnvironmentInventory(inventory, manifest.environment);

  let resolved;
  try {
    resolved = resolveTarget({
      event: trusted.run.event,
      ref: trusted.run.ref,
      environment: manifest.environment,
      sha: manifest.sourceSha,
      runAttempt: trusted.run.attempt,
      checks: { status: trusted.checks.status },
      approval:
        manifest.environment === 'v1-staging'
          ? {
              status: trusted.approval.state,
              identity: trusted.approval.reviewer,
              environment: trusted.approval.environment,
              sha: trusted.approval.sha,
            }
          : null,
      inventory,
      build: manifest.build,
    });
  } catch (error) {
    refuse(stripTargetPrefix(error instanceof Error ? error.message : String(error)));
  }

  assertManifestMatchesTarget(manifest, resolved, inventory);

  const actualFiles = listArtifactEntries(artifactDir);
  if (actualFiles.length !== manifest.artifactFiles.length) {
    refuse('artifact file set does not match the sealed manifest');
  }
  for (let index = 0; index < actualFiles.length; index += 1) {
    const actual = actualFiles[index];
    const expected = manifest.artifactFiles[index];
    if (
      actual.path !== expected.path ||
      actual.size !== expected.size ||
      actual.sha256 !== expected.sha256
    ) {
      refuse('artifact digest or file content does not match the sealed manifest');
    }
  }
  const digest = canonicalArtifactDigest(actualFiles);
  if (digest !== manifest.artifactDigest) {
    refuse('artifact digest does not match the sealed manifest');
  }

  const observed = inspectArtifact({
    artifactDir,
    environment: manifest.environment,
    inventory,
    sourceSha: manifest.sourceSha,
  });
  assertObservedBuildMatches(manifest, observed, inventory);

  return {
    ok: true,
    environment: manifest.environment,
    sourceSha: manifest.sourceSha,
    workflowSha: manifest.workflowSha,
    workflowRef: manifest.workflowRef,
    runId: manifest.runId,
    runAttempt: manifest.runAttempt,
    artifactDigest: manifest.artifactDigest,
    target: {
      ...resolved,
      sentryOrg: inventory.sentryOrg,
      sentryProjectId: inventory.sentryProjectId,
    },
  };
}

/**
 * Execute the only permitted mutation (deploy) after verification passes.
 * Secret syncing and resource creation are deliberately not reachable here:
 * those are separate Task 4 operations, never release side effects.
 */
export function executeRelease({ manifest, inventory, artifactDir, trusted, adapters }) {
  const result = verifyRelease({ manifest, inventory, artifactDir, trusted });
  if (!isRecord(adapters) || typeof adapters.deploy !== 'function') {
    refuse('deployment adapter is required after verification');
  }
  adapters.deploy(result);
  return result;
}

/**
 * Seal an already arranged prebundled artifact directory and produce the
 * non-secret manifest. Sanitizes effective Wrangler configs before hashing.
 */
export function sealRelease({ artifactDir, inventory, meta, apiMain = 'index.js' }) {
  expectExactKeys(meta, 'seal metadata', [
    'environment',
    'sourceSha',
    'workflowSha',
    'workflowRef',
    'runId',
    'runAttempt',
    'event',
    'evidence',
  ]);
  expectEnvironment(meta.environment);
  expectSha(meta.sourceSha, 'source commit sha');
  expectSha(meta.workflowSha, 'workflow commit sha');
  if (meta.workflowRef !== 'refs/heads/main') {
    refuse('workflow ref is not the trusted refs/heads/main');
  }
  expectRunId(meta.runId, 'run identifier');
  if (meta.runAttempt !== 1) refuse('run attempt must be 1; reruns are rejected');
  if (meta.event !== 'push' && meta.event !== 'workflow_dispatch') {
    refuse('event has no release target');
  }
  if (meta.environment === 'development' && meta.event !== 'push') {
    refuse('event cannot target Development; Development follows checked main pushes');
  }
  if (meta.environment === 'v1-staging' && meta.event !== 'workflow_dispatch') {
    refuse('event cannot target V1 Staging; V1 Staging requires a manual approved dispatch');
  }
  validateEnvironmentInventory(inventory, meta.environment);
  if (meta.environment === 'development' && meta.sourceSha !== meta.workflowSha) {
    refuse('Development source commit must equal the trusted main push commit');
  }
  if (meta.environment === 'v1-staging' && meta.sourceSha === meta.workflowSha) {
    refuse('source commit must be an ancestor on origin/v1, not the main workflow commit');
  }
  expectExactKeys(meta.evidence, 'seal evidence', ['checks'], ['editionLocks', 'exportAudit']);
  if (!isRecord(meta.evidence.checks)) refuse('checks evidence is required');
  if (meta.evidence.checks.status !== 'success') refuse('checks status must be success');
  if (meta.evidence.checks.sha !== meta.sourceSha) {
    refuse('checks evidence sha does not match the source commit');
  }
  if (meta.evidence.checks.runId !== meta.runId) {
    refuse('checks evidence run does not match this fresh run');
  }
  if (meta.evidence.checks.runAttempt !== 1) {
    refuse('checks evidence attempt must be 1; reruns are rejected');
  }
  if (meta.environment === 'v1-staging') {
    if (!isRecord(meta.evidence.editionLocks) || !isRecord(meta.evidence.exportAudit)) {
      refuse('V1 Staging requires edition lock and export audit evidence');
    }
    if (
      meta.evidence.editionLocks.status !== 'passed' ||
      meta.evidence.editionLocks.sha !== meta.sourceSha
    ) {
      refuse('edition lock evidence is missing or failed');
    }
    if (
      meta.evidence.exportAudit.status !== 'clean' ||
      meta.evidence.exportAudit.sha !== meta.sourceSha ||
      meta.evidence.exportAudit.hits !== 0
    ) {
      refuse('export audit evidence is missing or failed');
    }
  }

  // Sanitize effective configs before sealing: strip build-local path
  // metadata, force prebundled no_bundle for the API, reject custom build
  // commands or secrets, and keep the exact pinned target fields.
  const configPaths = {
    api: 'api/wrangler.json',
    landing: 'landing/server/wrangler.json',
    admin: 'admin/server/wrangler.json',
  };
  assertSafeRelativePath(apiMain, 'API prebundled entry');
  if (!existsSync(join(artifactDir, 'api', apiMain))) {
    refuse('API prebundled entry is missing from the artifact');
  }
  for (const role of ROLES) {
    const rel = configPaths[role];
    const config = readArtifactJson(artifactDir, rel);
    if (!isRecord(config)) refuse(`${role} configuration must be an object`);
    if ('build' in config) refuse(`${role} configuration must not contain a custom build command`);
    for (const key of CONFIG_NOISE_KEYS) delete config[key];
    if (role === 'api') {
      config.main = apiMain;
      config.no_bundle = true;
    } else if (config.no_bundle !== true) {
      refuse(`${role} configuration must be prebundled with no_bundle enabled`);
    }
    writeFileSync(join(artifactDir, rel), `${JSON.stringify(config, null, 2)}\n`);
  }

  // Validate configs and bundle tokens with the exact verifier rules before
  // hashing, so a seal cannot mint a manifest for an unverifiable target.
  const observed = inspectArtifact({
    artifactDir,
    environment: meta.environment,
    inventory,
    sourceSha: meta.sourceSha,
  });
  const files = listArtifactEntries(artifactDir);
  const digest = canonicalArtifactDigest(files);

  const evidence = {
    checks: {
      status: 'success',
      sha: meta.sourceSha,
      runId: meta.runId,
      runAttempt: 1,
      artifactDigest: digest,
    },
  };
  if (meta.environment === 'v1-staging') {
    evidence.editionLocks = {
      status: 'passed',
      sha: meta.sourceSha,
      digest,
    };
    evidence.exportAudit = {
      status: 'clean',
      sha: meta.sourceSha,
      digest,
      hits: 0,
    };
  } else {
    if (meta.evidence.editionLocks !== undefined || meta.evidence.exportAudit !== undefined) {
      refuse('Development manifest carries unexpected audit or lock evidence');
    }
  }

  return {
    schemaVersion: 1,
    environment: meta.environment,
    sourceSha: meta.sourceSha,
    workflowSha: meta.workflowSha,
    workflowRef: meta.workflowRef,
    runId: meta.runId,
    runAttempt: meta.runAttempt,
    event: meta.event,
    artifactDigest: digest,
    artifactFiles: files,
    accountId: observed.accountId,
    workers: observed.workers,
    apiBinding: inventory.apiBinding,
    bucket: observed.bucket,
    projectRef: inventory.projectRef,
    origins: observed.origins,
    sentry: {
      org: inventory.sentryOrg,
      project: inventory.sentryProject,
      projectId: inventory.sentryProjectId,
    },
    build: {
      environment: observed.environment,
      sha: observed.sha,
      accountId: observed.accountId,
      workers: observed.workers,
      apiBindings: observed.apiBindings,
      bucket: observed.bucket,
      projectRef: inventory.projectRef,
      origins: observed.origins,
      sentryProject: observed.sentryProject,
      rateLimitNamespace: observed.rateLimitNamespace,
      sentryOrg: observed.sentryOrg,
      sentryProjectId: observed.sentryProjectId,
      sentryRelease: observed.sentryRelease,
      sentryDsnSha256: observed.sentryDsnSha256,
    },
    evidence,
  };
}

/**
 * Parse the sole required-reviewers protection rule from GitHub's environment
 * API response. Reject unexpected reviewer types, duplicate reviewer rules and
 * malformed entries instead of silently filtering them away.
 */
export function parseRequiredReviewers(protection) {
  if (!isRecord(protection)) refuse('GitHub environment protection response is missing');
  const rules = Array.isArray(protection.protection_rules) ? protection.protection_rules : [];
  const reviewerRules = rules.filter(
    (rule) => isRecord(rule) && rule.type === 'required_reviewers'
  );
  if (reviewerRules.length !== 1) {
    refuse('GitHub environment must have exactly one required reviewers protection rule');
  }
  const rule = reviewerRules[0];
  if (!Array.isArray(rule.reviewers) || rule.reviewers.length === 0) {
    refuse('GitHub environment required reviewers list is missing');
  }
  const logins = [];
  for (const item of rule.reviewers) {
    if (!isRecord(item) || item.type !== 'User' || !isRecord(item.reviewer)) {
      refuse('GitHub environment contains an unexpected reviewer type or malformed reviewer entry');
    }
    const login = item.reviewer.login;
    if (typeof login !== 'string' || login === '' || login !== login.trim()) {
      refuse('GitHub environment contains a malformed reviewer login');
    }
    logins.push(login);
  }
  return logins;
}

/**
 * Validate explicit smoke targets against the pinned inventory. Smoke runs
 * never deploy; this only proves the three HTTPS origins match one target.
 */
export function validateE2eTargets({ environment, inventory, baseUrl, apiUrl, adminUrl }) {
  expectEnvironment(environment);
  validateEnvironmentInventory(inventory, environment);
  const checks = [
    ['base URL', baseUrl, inventory.origins?.landing],
    ['API URL', apiUrl, inventory.origins?.api],
    ['admin URL', adminUrl, inventory.origins?.admin],
  ];
  for (const [label, value, expected] of checks) {
    if (typeof value !== 'string' || value === '' || value !== expected) {
      refuse(`${label} must be the exact HTTPS origin from the pinned inventory`);
    }
  }
  return {
    ok: true,
    environment,
    targets: { landing: baseUrl, api: apiUrl, admin: adminUrl },
  };
}

function writeRenderedTarget({ environment, inventory, sourceSha, repoRoot, outDir }) {
  expectEnvironment(environment);
  validateEnvironmentInventory(inventory, environment);
  const configs = renderTargetConfigs({ environment, inventory, sourceSha, repoRoot });
  const envs = buildFrontendEnv({ environment, inventory, sourceSha });
  const root = resolve(outDir);
  mkdirSync(join(root, 'api'), { recursive: true });
  mkdirSync(join(root, 'landing'), { recursive: true });
  mkdirSync(join(root, 'admin'), { recursive: true });
  for (const role of ROLES) {
    writeFileSync(join(root, role, 'wrangler.json'), `${JSON.stringify(configs[role], null, 2)}\n`);
  }
  for (const role of FRONTEND_ROLES) {
    const lines = [
      '# Generated #445 target build environment. Private build input; do not echo.',
      ...Object.entries(envs[role]).map(([key, value]) => `export ${key}=${shellQuote(value)}`),
      '',
    ];
    const envPath = join(root, `${role}.env`);
    writeFileSync(envPath, lines.join('\n'), { mode: 0o600 });
    chmodSync(envPath, 0o600);
  }
  return { configs, envs };
}

function parseFlags(args, allowed, optional = []) {
  const values = {};
  const allowList = [...allowed, ...optional];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith('--')) refuse(`unexpected positional argument`);
    const key = arg.slice(2);
    if (!allowList.includes(key)) refuse(`unsupported argument --${key}`);
    const value = args[index + 1];
    if (value === undefined || value.startsWith('--')) refuse(`missing value for --${key}`);
    values[key] = value;
    index += 1;
  }
  for (const key of allowed) {
    if (!(key in values)) refuse(`missing required argument --${key}`);
  }
  return values;
}

function readJsonFile(path, field) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    refuse(`${field} file is missing`);
  }
  try {
    return JSON.parse(text);
  } catch {
    refuse(`${field} is not valid JSON`);
  }
}

function formatVerifiedSummary(result) {
  return [
    `verified ${result.environment} release`,
    `source SHA: ${result.sourceSha}`,
    `workflow SHA: ${result.workflowSha}`,
    `artifact digest: ${result.artifactDigest}`,
    `workers: landing=${result.target.workers.landing} admin=${result.target.workers.admin} api=${result.target.workers.api}`,
    `origins: landing=${result.target.origins.landing} admin=${result.target.origins.admin} api=${result.target.origins.api}`,
    `checks: success`,
    `run: ${result.runId}/${result.runAttempt}`,
  ].join('\n');
}

function runVerify(args) {
  const flags = parseFlags(args, ['manifest', 'inventory', 'trusted', 'artifact']);
  const manifest = readJsonFile(flags.manifest, 'manifest');
  const inventory = readJsonFile(flags.inventory, 'inventory');
  const trusted = readJsonFile(flags.trusted, 'trusted context');
  const result = verifyRelease({
    manifest,
    inventory,
    artifactDir: flags.artifact,
    trusted,
  });
  process.stdout.write(`${formatVerifiedSummary(result)}\n`);
}

function runRender(args) {
  const flags = parseFlags(args, [
    'environment',
    'inventory',
    'source-sha',
    'repo-root',
    'out-dir',
  ]);
  const inventory = readJsonFile(flags.inventory, 'inventory');
  const result = writeRenderedTarget({
    environment: flags.environment,
    inventory,
    sourceSha: flags['source-sha'],
    repoRoot: flags['repo-root'],
    outDir: flags['out-dir'],
  });
  process.stdout.write(
    `rendered ${flags.environment} target inputs: api=${result.configs.api.name} landing=${result.configs.landing.name} admin=${result.configs.admin.name}\n`
  );
}

function runSeal(args) {
  const flags = parseFlags(args, ['meta', 'inventory', 'artifact', 'manifest-out'], ['api-main']);
  const meta = readJsonFile(flags.meta, 'seal metadata');
  const inventory = readJsonFile(flags.inventory, 'inventory');
  const manifest = sealRelease({
    artifactDir: flags.artifact,
    inventory,
    meta,
    apiMain: flags['api-main'] ?? 'index.js',
  });
  mkdirSync(dirname(resolve(flags['manifest-out'])), { recursive: true });
  writeFileSync(flags['manifest-out'], `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o644 });
  process.stdout.write(
    `sealed ${manifest.environment} artifact digest=${manifest.artifactDigest} source=${manifest.sourceSha} workers=landing:${manifest.workers.landing},admin:${manifest.workers.admin},api:${manifest.workers.api}\n`
  );
}

function runDigest(args) {
  const flags = parseFlags(args, ['artifact']);
  const files = listArtifactEntries(flags.artifact);
  process.stdout.write(`${canonicalArtifactDigest(files)}\n`);
}

function runVerifyE2e(args) {
  const flags = parseFlags(args, ['environment', 'inventory', 'base-url', 'api-url', 'admin-url']);
  const inventory = readJsonFile(flags.inventory, 'inventory');
  validateE2eTargets({
    environment: flags.environment,
    inventory,
    baseUrl: flags['base-url'],
    apiUrl: flags['api-url'],
    adminUrl: flags['admin-url'],
  });
  process.stdout.write(`verified smoke targets for ${flags.environment}\n`);
}

function runCli(argv) {
  if (argv[0] === '--verify') return runVerify(argv.slice(1));
  if (argv[0] === 'render') return runRender(argv.slice(1));
  if (argv[0] === 'seal') return runSeal(argv.slice(1));
  if (argv[0] === 'digest') return runDigest(argv.slice(1));
  if (argv[0] === 'verify-e2e') return runVerifyE2e(argv.slice(1));
  refuse('unsupported release command');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    runCli(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : 'non-production release refused'}\n`
    );
    process.exit(1);
  }
}
