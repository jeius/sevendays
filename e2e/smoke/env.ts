// @ts-expect-error -- the plain ESM policy module ships without a type declaration.
import { validateE2eTargets } from '../../scripts/non-production/release.mjs';

// The smoke environment contract for the two private targets: every run
// requires explicit HTTPS origins matching the selected environment's
// Worker hostnames and one shared workers.dev account subdomain, plus the
// independently pinned inventory matching those origins. Missing or guessed
// values fail loudly, never skip.
export function isExactHttpsOrigin(value: string | undefined): boolean {
  if (typeof value !== 'string' || value === '') return false;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  return (
    parsed.protocol === 'https:' &&
    parsed.origin === value &&
    parsed.username === '' &&
    parsed.password === '' &&
    parsed.search === '' &&
    parsed.hash === ''
  );
}

export function isExactHttpsUrlOnOrigin(value: string, origin: string, pathname?: string): boolean {
  if (typeof value !== 'string' || typeof origin !== 'string') return false;
  let parsed: URL;
  let expected: URL;
  try {
    parsed = new URL(value);
    expected = new URL(origin);
  } catch {
    return false;
  }
  if (
    parsed.protocol !== 'https:' ||
    expected.protocol !== 'https:' ||
    expected.origin !== origin ||
    expected.username !== '' ||
    expected.password !== '' ||
    parsed.origin !== expected.origin ||
    parsed.username !== '' ||
    parsed.password !== ''
  ) {
    return false;
  }
  if (pathname !== undefined && parsed.pathname !== pathname) return false;
  return true;
}

export function isExactHttpsMediaAssetUrl(value: string, origin: string): boolean {
  if (!isExactHttpsUrlOnOrigin(value, origin)) return false;
  return new URL(value).pathname.startsWith('/media/');
}

const VISUAL_EVIDENCE_OPT_IN_ENV = 'E2E_VISUAL_EVIDENCE';
const VISUAL_EVIDENCE_OPT_IN_VALUE = '1';

export function isVisualEvidenceOptInEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env[VISUAL_EVIDENCE_OPT_IN_ENV] === VISUAL_EVIDENCE_OPT_IN_VALUE;
}

export function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set. Locally: export it before pnpm test:e2e. In CI: it comes from the workflow's GitHub environment (development/v1-staging), see .github/workflows/e2e.yml.`
    );
  }
  return value;
}

export function requiredHttpsOrigin(name: string): string {
  const value = requiredEnv(name);
  if (!isExactHttpsOrigin(value)) {
    throw new Error(
      `${name} must be an explicit HTTPS origin with no credentials, path, query or fragment for a private environment.`
    );
  }
  return value;
}

export type SmokeEnvironment = 'development' | 'v1-staging';

export function requiredEnvironment(): SmokeEnvironment {
  const value = requiredEnv('E2E_ENVIRONMENT');
  if (value !== 'development' && value !== 'v1-staging') {
    throw new Error('E2E_ENVIRONMENT must be exactly development or v1-staging.');
  }
  return value;
}

const WORKERS_SUBDOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

function workerOrigin(role: string, value: string, environment: SmokeEnvironment): string {
  const prefix = environment === 'development' ? 'sevendays-dev-' : 'sevendays-v1-staging-';
  const parsed = new URL(value);
  const labels = parsed.hostname.split('.');
  if (
    labels.length !== 4 ||
    labels[0] !== `${prefix}${role}` ||
    labels[2] !== 'workers' ||
    labels[3] !== 'dev' ||
    !WORKERS_SUBDOMAIN.test(labels[1] ?? '')
  ) {
    throw new Error(`E2E target hostname does not match the ${environment} ${role} Worker origin.`);
  }
  return labels[1] ?? '';
}

export type SmokeInventory = {
  accountId: string;
  bucket: string;
  projectRef: string;
  sentry: {
    origin: string;
    projectId: string;
    publicKey: string;
  };
};

export type SmokeConfig = {
  environment: SmokeEnvironment;
  landingUrl: string;
  apiUrl: string;
  adminUrl: string;
  allowedOrigins: string[];
  inventory: SmokeInventory;
  accessClientId?: string;
  accessClientSecret?: string;
};

function readValidatedInventory(
  environment: SmokeEnvironment,
  landingUrl: string,
  apiUrl: string,
  adminUrl: string,
  allowedOrigins: readonly string[]
): SmokeInventory {
  const rawInventory = requiredEnv('E2E_INVENTORY_JSON');
  let inventoryValue: unknown;
  try {
    inventoryValue = JSON.parse(rawInventory);
  } catch {
    throw new Error(
      'E2E_INVENTORY_JSON must contain valid JSON from the independently pinned inventory.'
    );
  }
  if (
    typeof inventoryValue !== 'object' ||
    inventoryValue === null ||
    Array.isArray(inventoryValue)
  ) {
    throw new Error('E2E_INVENTORY_JSON must be a JSON object.');
  }
  try {
    validateE2eTargets({
      environment,
      inventory: inventoryValue,
      baseUrl: landingUrl,
      apiUrl,
      adminUrl,
    });
  } catch {
    throw new Error(
      'E2E_INVENTORY_JSON does not match the explicit private target origins or the pinned inventory contract.'
    );
  }
  const inventory = inventoryValue as Record<string, unknown>;
  const accountId = typeof inventory.accountId === 'string' ? inventory.accountId : '';
  const bucket = typeof inventory.bucket === 'string' ? inventory.bucket : '';
  const projectRef = typeof inventory.projectRef === 'string' ? inventory.projectRef : '';
  const sentryDsn = typeof inventory.sentryDsn === 'string' ? inventory.sentryDsn : '';
  const sentryProjectId =
    typeof inventory.sentryProjectId === 'string' ? inventory.sentryProjectId : '';
  let sentryUrl: URL | null = null;
  try {
    sentryUrl = new URL(sentryDsn);
  } catch {
    sentryUrl = null;
  }
  if (
    !/^[0-9a-f]{32}$/.test(accountId) ||
    bucket === '' ||
    !/^[a-z0-9]{20}$/.test(projectRef) ||
    sentryUrl === null ||
    sentryProjectId === '' ||
    sentryUrl.username === ''
  ) {
    throw new Error(
      'E2E_INVENTORY_JSON is missing the pinned account, bucket, project or Sentry identity.'
    );
  }
  if (!/^o[0-9]+\.ingest(?:\.[a-z]{2})?\.sentry\.io$/.test(sentryUrl.hostname)) {
    throw new Error('E2E_INVENTORY_JSON Sentry DSN is not on the pinned Sentry ingest host.');
  }
  if (allowedOrigins.includes(sentryUrl.origin)) {
    throw new Error('the pinned Sentry origin must be distinct from the approved app origins.');
  }
  return {
    accountId,
    bucket,
    projectRef,
    sentry: {
      origin: sentryUrl.origin,
      projectId: sentryProjectId,
      publicKey: sentryUrl.username,
    },
  };
}

export function readSmokeConfig(): SmokeConfig {
  const environment = requiredEnvironment();
  const landingUrl = requiredHttpsOrigin('E2E_BASE_URL');
  const apiUrl = requiredHttpsOrigin('E2E_API_URL');
  const adminUrl = requiredHttpsOrigin('E2E_ADMIN_URL');
  const subdomains = [
    workerOrigin('landing', landingUrl, environment),
    workerOrigin('api', apiUrl, environment),
    workerOrigin('admin', adminUrl, environment),
  ];
  if (new Set(subdomains).size !== 1) {
    throw new Error('E2E targets must share one workers.dev account subdomain.');
  }
  const allowedOrigins = [landingUrl, apiUrl, adminUrl];
  const inventory = readValidatedInventory(
    environment,
    landingUrl,
    apiUrl,
    adminUrl,
    allowedOrigins
  );
  return {
    environment,
    landingUrl,
    apiUrl,
    adminUrl,
    allowedOrigins,
    inventory,
    accessClientId: process.env.E2E_ACCESS_CLIENT_ID,
    accessClientSecret: process.env.E2E_ACCESS_CLIENT_SECRET,
  };
}
