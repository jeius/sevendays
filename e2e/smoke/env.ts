// The smoke environment contract for the two private targets: every run
// requires explicit HTTPS origins matching the selected environment's
// Worker hostnames and one shared workers.dev account subdomain. Missing or
// guessed values fail loudly, never skip. In CI the workflow supplies these
// values from the selected GitHub environment and validates them against the
// pinned inventory.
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

export type SmokeConfig = {
  environment: SmokeEnvironment;
  landingUrl: string;
  apiUrl: string;
  adminUrl: string;
  allowedOrigins: string[];
  accessClientId?: string;
  accessClientSecret?: string;
};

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
  return {
    environment,
    landingUrl,
    apiUrl,
    adminUrl,
    allowedOrigins: [landingUrl, apiUrl, adminUrl],
    accessClientId: process.env.E2E_ACCESS_CLIENT_ID,
    accessClientSecret: process.env.E2E_ACCESS_CLIENT_SECRET,
  };
}
