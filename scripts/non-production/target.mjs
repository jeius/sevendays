/**
 * Release target policy for the two private non-production destinations.
 *
 * The allowlist below comes from the owner decision table (worker prefixes
 * `sevendays-dev-` / `sevendays-v1-staging-` and buckets
 * `sevendays-dev-media` / `sevendays-v1-staging-media`). Account, project,
 * origin and Sentry identities come only from independently verified inventory;
 * candidate build metadata is compared against that inventory and never defines
 * the allowlist itself. V1 Production and the historical Teaser name are not
 * release targets.
 *
 * @typedef {'development' | 'v1-staging'} TargetEnvironment
 * @typedef {'landing' | 'admin' | 'api'} WorkerRole
 *
 * @typedef {object} TargetInventory
 * @property {string} id - Opaque identity of the independently verified inventory record.
 * @property {TargetEnvironment} environment - Environment this inventory record describes.
 * @property {string} accountId - 32-character lowercase hex Cloudflare account ID.
 * @property {{landing: string, admin: string, api: string}} workers - Exact Worker names.
 * @property {string} apiBinding - Service-binding target the frontends must use.
 * @property {string} bucket - Exact private R2 bucket name.
 * @property {string} projectRef - 20-character Supabase project ref.
 * @property {{landing: string, admin: string, api: string}} origins - Exact HTTPS workers.dev origins.
 * @property {string} sentryProject - Approved Sentry project identifier (lowercase letters, digits, hyphens, underscores; 1-64 chars, starting and ending alphanumeric).
 * @property {{development: string, 'v1-staging': string}} rateLimitNamespaces - Independently pinned rate-limit namespace IDs for both environments; distinct from each other and from Production's 1001.
 *
 * @typedef {object} TargetApproval
 * @property {string} status - Must be `"approved"`.
 * @property {string} identity - Approver GitHub login; must be `"jeius"` for V1 Staging.
 * @property {TargetEnvironment} environment - Destination the approval covers.
 * @property {string} sha - Exact commit SHA the approval covers.
 *
 * @typedef {object} TargetChecks
 * @property {string} status - Must be `"success"`.
 *
 * @typedef {object} BuildMetadata
 * @property {TargetEnvironment} environment - Environment compiled into the candidate.
 * @property {string} sha - Full source commit SHA the candidate was built from.
 * @property {string} accountId - Observed Cloudflare account ID.
 * @property {{landing: string, admin: string, api: string}} workers - Observed Worker names.
 * @property {{landing: string, admin: string}} apiBindings - Observed frontend API binding targets.
 * @property {string} bucket - Observed R2 bucket name.
 * @property {string} projectRef - Observed Supabase project ref.
 * @property {{landing: string, admin: string, api: string}} origins - Observed origins.
 * @property {string} sentryProject - Observed Sentry project identifier in the approved format.
 * @property {string} rateLimitNamespace - Observed rate-limit namespace ID compiled into this build.
 *
 * @typedef {object} TargetInput
 * @property {string} event - GitHub event name; only `push` and `workflow_dispatch` can resolve.
 * @property {string} ref - GitHub workflow ref; must be the trusted `refs/heads/main`.
 * @property {TargetEnvironment} environment - Requested environment, exactly `development` or `v1-staging`.
 * @property {string} sha - Full 40-character lowercase hex source commit SHA.
 * @property {number} runAttempt - GitHub run attempt; must be `1` (reruns are rejected).
 * @property {TargetChecks} checks - Required check status; must be successful.
 * @property {TargetApproval | null} approval - Required for V1 Staging; ignored for Development.
 * @property {TargetInventory} inventory - Independently pinned, owner-verified inventory.
 * @property {BuildMetadata} build - Observed candidate build metadata.
 *
 * @typedef {object} ReleaseTarget
 * @property {TargetEnvironment} environment
 * @property {string} sha
 * @property {string} accountId
 * @property {{landing: string, admin: string, api: string}} workers
 * @property {string} apiBinding
 * @property {string} bucket
 * @property {string} projectRef
 * @property {{landing: string, admin: string, api: string}} origins
 * @property {string} sentryProject
 */

const ROLES = Object.freeze(['landing', 'admin', 'api']);
const FRONTEND_ROLES = Object.freeze(['landing', 'admin']);
const SHA_PATTERN = /^[0-9a-f]{40}$/;
const ACCOUNT_ID_PATTERN = /^[0-9a-f]{32}$/;
const PROJECT_REF_PATTERN = /^[a-z0-9]{20}$/;
const SUBDOMAIN_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const SENTRY_PROJECT_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{0,62}[a-z0-9])?$/;
const NAMESPACE_PATTERN = /^[1-9][0-9]{0,8}$/;
const NAMESPACE_ENVIRONMENTS = Object.freeze(['development', 'v1-staging']);
const PRODUCTION_RATE_LIMIT_NAMESPACE = '1001';

const TARGET_POLICY = Object.freeze({
  development: Object.freeze({
    label: 'Development',
    workers: Object.freeze({
      landing: 'sevendays-dev-landing',
      admin: 'sevendays-dev-admin',
      api: 'sevendays-dev-api',
    }),
    bucket: 'sevendays-dev-media',
  }),
  'v1-staging': Object.freeze({
    label: 'V1 Staging',
    workers: Object.freeze({
      landing: 'sevendays-v1-staging-landing',
      admin: 'sevendays-v1-staging-admin',
      api: 'sevendays-v1-staging-api',
    }),
    bucket: 'sevendays-v1-staging-media',
  }),
});

function fail(message) {
  throw new Error(`non-production target refused: ${message}`);
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function expectNonBlankString(value, message) {
  if (typeof value !== 'string' || value.trim() === '' || value !== value.trim()) {
    fail(message);
  }
}

function assertExactRoleKeys(record, expectedRoles, field) {
  const keys = Object.keys(record);
  const unexpected = keys.some((key) => !expectedRoles.includes(key));
  if (keys.length !== expectedRoles.length || unexpected) {
    fail(`${field} must contain only the approved role keys`);
  }
}

function policyFor(environment) {
  if (environment !== 'development' && environment !== 'v1-staging') {
    fail(
      'requested environment must be exactly Development ("development") or V1 Staging ("v1-staging"); V1 Production is never a target'
    );
  }
  return TARGET_POLICY[environment];
}

function assertExactOrigin(origin, workerName, label, role) {
  if (typeof origin !== 'string' || origin === '' || origin !== origin.trim()) {
    fail(`${label} ${role} origin must be an exact HTTPS workers.dev origin`);
  }

  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    fail(`${label} ${role} origin must be an exact HTTPS workers.dev origin`);
  }

  if (
    parsed.protocol !== 'https:' ||
    parsed.port !== '' ||
    parsed.origin !== origin ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.search !== '' ||
    parsed.hash !== ''
  ) {
    fail(`${label} ${role} origin must be an exact HTTPS workers.dev origin`);
  }

  const labels = parsed.hostname.split('.');
  if (
    labels.length !== 4 ||
    labels[0] !== workerName ||
    labels[2] !== 'workers' ||
    labels[3] !== 'dev' ||
    !SUBDOMAIN_PATTERN.test(labels[1])
  ) {
    fail(`${label} ${role} origin hostname must match the named Worker on workers.dev`);
  }

  return labels[1];
}

function validateInventory(inventory, environment, policy) {
  if (!isRecord(inventory)) {
    fail('independently pinned inventory is required');
  }
  expectNonBlankString(
    inventory.id,
    'inventory identity "id" is required from independent verification'
  );
  if (inventory.environment !== environment) {
    fail('inventory environment does not match the requested environment');
  }
  if (typeof inventory.accountId !== 'string' || !ACCOUNT_ID_PATTERN.test(inventory.accountId)) {
    fail('inventory accountId must be a 32-character lowercase hex Cloudflare account ID');
  }
  if (!isRecord(inventory.workers)) {
    fail(`inventory workers must name landing, admin and api for ${policy.label}`);
  }
  assertExactRoleKeys(inventory.workers, ROLES, 'inventory.workers');
  for (const role of ROLES) {
    if (inventory.workers[role] !== policy.workers[role]) {
      fail(`inventory worker ${role} does not match the approved Worker name`);
    }
  }
  if (inventory.apiBinding !== policy.workers.api) {
    fail('inventory apiBinding does not match the approved API Worker');
  }
  if (inventory.bucket !== policy.bucket) {
    fail('inventory bucket does not match the approved bucket');
  }
  if (typeof inventory.projectRef !== 'string' || !PROJECT_REF_PATTERN.test(inventory.projectRef)) {
    fail('inventory projectRef must be a 20-character lowercase Supabase project ref');
  }
  if (!isRecord(inventory.origins)) {
    fail(`inventory origins must name landing, admin and api for ${policy.label}`);
  }
  assertExactRoleKeys(inventory.origins, ROLES, 'inventory.origins');
  const subdomains = new Set();
  for (const role of ROLES) {
    subdomains.add(
      assertExactOrigin(inventory.origins[role], policy.workers[role], policy.label, role)
    );
  }
  if (subdomains.size !== 1) {
    fail(`inventory origins must share one workers.dev account subdomain for ${policy.label}`);
  }
  if (
    typeof inventory.sentryProject !== 'string' ||
    !SENTRY_PROJECT_PATTERN.test(inventory.sentryProject)
  ) {
    fail('inventory sentryProject must be an approved Sentry project identifier');
  }
  validateRateLimitNamespaces(inventory.rateLimitNamespaces);
}

function validateRateLimitNamespaces(namespaces) {
  if (!isRecord(namespaces)) {
    fail('inventory rateLimitNamespaces must pin both environments');
  }
  assertExactRoleKeys(namespaces, NAMESPACE_ENVIRONMENTS, 'inventory.rateLimitNamespaces');
  for (const environment of NAMESPACE_ENVIRONMENTS) {
    const value = namespaces[environment];
    if (typeof value !== 'string' || !NAMESPACE_PATTERN.test(value)) {
      fail('inventory rateLimitNamespaces must be positive integer identifiers');
    }
    if (value === PRODUCTION_RATE_LIMIT_NAMESPACE) {
      fail('inventory rateLimitNamespaces must not reuse the Production namespace');
    }
  }
  if (namespaces.development === namespaces['v1-staging']) {
    fail('inventory rateLimitNamespaces must be distinct across environments');
  }
}

function validateApproval(approval, sha) {
  if (!isRecord(approval)) {
    fail('V1 Staging requires a recorded approval identity and status');
  }
  if (approval.status !== 'approved') {
    fail('V1 Staging approval status must be approved');
  }
  if (approval.identity !== 'jeius') {
    fail('V1 Staging approval identity is not authorized');
  }
  if (approval.environment !== 'v1-staging') {
    fail('V1 Staging approval environment does not match the destination');
  }
  if (approval.sha !== sha) {
    fail('V1 Staging approval sha does not match the source SHA');
  }
}

function validateBuild(build, { environment, sha, inventory }) {
  if (!isRecord(build)) {
    fail('observed build metadata is required');
  }
  if (build.environment !== environment) {
    fail('build environment does not match the requested environment');
  }
  if (build.sha !== sha) {
    fail('build sha does not match the source SHA');
  }
  if (build.accountId !== inventory.accountId) {
    fail('build accountId does not match pinned inventory');
  }
  if (!isRecord(build.workers)) {
    fail('build workers must name landing, admin and api');
  }
  assertExactRoleKeys(build.workers, ROLES, 'build.workers');
  for (const role of ROLES) {
    if (build.workers[role] !== inventory.workers[role]) {
      fail(`build worker ${role} does not match pinned inventory`);
    }
  }
  if (!isRecord(build.apiBindings)) {
    fail('build apiBindings must record the landing and admin API service bindings');
  }
  assertExactRoleKeys(build.apiBindings, FRONTEND_ROLES, 'build.apiBindings');
  for (const role of FRONTEND_ROLES) {
    if (build.apiBindings[role] !== inventory.apiBinding) {
      fail(`build api binding for ${role} does not match pinned inventory`);
    }
  }
  if (build.bucket !== inventory.bucket) {
    fail('build bucket does not match pinned inventory');
  }
  if (build.projectRef !== inventory.projectRef) {
    fail('build projectRef does not match pinned inventory');
  }
  if (!isRecord(build.origins)) {
    fail('build origins must name landing, admin and api');
  }
  assertExactRoleKeys(build.origins, ROLES, 'build.origins');
  for (const role of ROLES) {
    if (build.origins[role] !== inventory.origins[role]) {
      fail(`build origin for ${role} must exactly equal the pinned inventory origin`);
    }
  }
  if (build.sentryProject !== inventory.sentryProject) {
    fail('build sentryProject does not match pinned inventory');
  }
  const namespace = build.rateLimitNamespace;
  if (typeof namespace !== 'string' || !NAMESPACE_PATTERN.test(namespace)) {
    fail('build rateLimitNamespace must be a positive integer identifier');
  }
  if (namespace === PRODUCTION_RATE_LIMIT_NAMESPACE) {
    fail('build rateLimitNamespace must not reuse the Production namespace');
  }
  if (namespace !== inventory.rateLimitNamespaces[environment]) {
    fail('build rateLimitNamespace does not match pinned inventory');
  }
}

/**
 * Validate an independently pinned inventory for one environment without
 * resolving an event or approval. Build-time renderers use this before the
 * approval gate; `resolveTarget` remains the release guard and adds event,
 * checks, approval and observed-build binding.
 *
 * @param {TargetInventory} inventory
 * @param {TargetEnvironment} environment
 */
export function validateInventoryForEnvironment(inventory, environment) {
  const policy = policyFor(environment);
  validateInventory(inventory, environment, policy);
}

/**
 * Resolve one verified private release destination, or throw before any mutation.
 *
 * @param {TargetInput} input
 * @returns {ReleaseTarget}
 */
export function resolveTarget(input) {
  if (!isRecord(input)) {
    fail('target input must be an object; no default target exists');
  }

  const { event, ref, environment, sha, runAttempt, checks, approval, inventory, build } = input;
  const policy = policyFor(environment);

  if (typeof event !== 'string' || event.trim() === '') {
    fail('event is required; no event defaults to a release target');
  }
  if (event === 'schedule') {
    fail('scheduled checks have no release target');
  }
  if (event === 'pull_request' || event === 'pull_request_target') {
    fail('pull request events have no release target');
  }
  if (event !== 'push' && event !== 'workflow_dispatch') {
    fail('event has no release target');
  }
  if (ref !== 'refs/heads/main') {
    fail('ref is not the trusted workflow ref refs/heads/main');
  }
  if (runAttempt !== 1) {
    fail('runAttempt must be 1; reruns are rejected');
  }
  if (environment === 'development' && event !== 'push') {
    fail('event cannot target Development; Development follows checked main pushes');
  }
  if (environment === 'v1-staging' && event !== 'workflow_dispatch') {
    fail('event cannot target V1 Staging; V1 Staging requires a manual approved release');
  }
  if (typeof sha !== 'string' || !SHA_PATTERN.test(sha)) {
    fail('source sha must be a full 40-character lowercase hex commit SHA');
  }
  if (!isRecord(checks) || checks.status !== 'success') {
    fail('checks status must be "success" before resolving a release target');
  }
  if (environment === 'v1-staging') {
    validateApproval(approval, sha);
  }

  validateInventory(inventory, environment, policy);
  validateBuild(build, { environment, sha, inventory });

  return {
    environment,
    sha,
    accountId: inventory.accountId,
    workers: {
      landing: inventory.workers.landing,
      admin: inventory.workers.admin,
      api: inventory.workers.api,
    },
    apiBinding: inventory.apiBinding,
    bucket: inventory.bucket,
    projectRef: inventory.projectRef,
    origins: {
      landing: inventory.origins.landing,
      admin: inventory.origins.admin,
      api: inventory.origins.api,
    },
    sentryProject: inventory.sentryProject,
  };
}
