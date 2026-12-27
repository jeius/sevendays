// Non-production media reconciliation tooling (Task 5, #445). Owner tooling,
// never CI. Every input is an explicit exported environment value or a path
// to a protected mount: no .env file is read and there is no fallback to the
// predecessor V1 gate file names or project pins.
//
// Modes:
//   --target development|v1-staging --dry-run   read-only inventory/preflight
//   --target development|v1-staging --apply     fresh-gate create-only copy
//
// Development is media-only single-project mode: the retained Teaser project
// is the sole read-only reference source; a database destination, schema/apply
// request or any action other than media reconciliation is rejected. Staging
// requires distinct source and destination project identities.
//
// Env contract (explicit exports only, values never logged):
//   NON_PROD_SOURCE_DATABASE_URL, NON_PROD_SOURCE_DATABASE_CA_FILE
//   NON_PROD_SOURCE_PROJECT_REF
//   NON_PROD_DESTINATION_PROJECT_REF (Staging required; Development must be
//     absent or equal to the single retained project)
//   NON_PROD_SOURCE_MEDIA_ACCOUNT_ID, NON_PROD_SOURCE_MEDIA_BUCKET
//   NON_PROD_DESTINATION_MEDIA_ACCOUNT_ID, NON_PROD_DESTINATION_MEDIA_BUCKET
//   NON_PROD_SOURCE_MEDIA_ENDPOINT_URL, NON_PROD_DESTINATION_MEDIA_ENDPOINT_URL
//   NON_PROD_SOURCE_R2_ACCESS_KEY_ID, NON_PROD_SOURCE_R2_SECRET_ACCESS_KEY
//   NON_PROD_DESTINATION_R2_ACCESS_KEY_ID, NON_PROD_DESTINATION_R2_SECRET_ACCESS_KEY
//   NON_PROD_GATE_FILE (--apply only; protected JSON mount)
//
// Output is redacted counts only ({referenced, identical, missing, conflicting,
// copied, verified}) plus opaque blocker/error codes: never object keys,
// bucket names, account IDs, endpoints, project refs, credentials, file paths
// or row data. The source store exposes GET only (frozen); the destination
// store exposes GET plus If-None-Match: * conditional PUT and never delete.
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { readV1CarriedMediaRows } from '@sevendays/db/v1-db-media-source';
import { buildDirectionBinding, parsePoolerProjectRef } from '@sevendays/db/v1-db-migration-plan';
import { createReadOnlySourceClient } from '../../../packages/db/scripts/v1-db-carry.mjs';
import {
  computeMediaInventoryDigest,
  NON_PRODUCTION_MEDIA_ACTION,
  validateNonProductionDirection,
  validateNonProductionGateRecord,
} from '../../../packages/db/src/non-production-transfer.ts';
import {
  buildMediaInventoryFromRows,
  createDestinationStore,
  createReadOnlySourceStore,
  parseMediaEndpointIdentity,
} from './v1-db-media-copy.mjs';

export { computeMediaInventoryDigest };

const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const DEFAULT_CONTENT_TYPE = 'image/jpeg';
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0:0:0:0:0:0:0:1']);

const ENV = {
  sourceDatabaseUrl: 'NON_PROD_SOURCE_DATABASE_URL',
  sourceDatabaseCaFile: 'NON_PROD_SOURCE_DATABASE_CA_FILE',
  sourceProjectRef: 'NON_PROD_SOURCE_PROJECT_REF',
  destinationProjectRef: 'NON_PROD_DESTINATION_PROJECT_REF',
  sourceMediaAccount: 'NON_PROD_SOURCE_MEDIA_ACCOUNT_ID',
  sourceMediaBucket: 'NON_PROD_SOURCE_MEDIA_BUCKET',
  destinationMediaAccount: 'NON_PROD_DESTINATION_MEDIA_ACCOUNT_ID',
  destinationMediaBucket: 'NON_PROD_DESTINATION_MEDIA_BUCKET',
  sourceMediaEndpointUrl: 'NON_PROD_SOURCE_MEDIA_ENDPOINT_URL',
  destinationMediaEndpointUrl: 'NON_PROD_DESTINATION_MEDIA_ENDPOINT_URL',
  sourceR2AccessKeyId: 'NON_PROD_SOURCE_R2_ACCESS_KEY_ID',
  sourceR2SecretAccessKey: 'NON_PROD_SOURCE_R2_SECRET_ACCESS_KEY',
  destinationR2AccessKeyId: 'NON_PROD_DESTINATION_R2_ACCESS_KEY_ID',
  destinationR2SecretAccessKey: 'NON_PROD_DESTINATION_R2_SECRET_ACCESS_KEY',
  gateFile: 'NON_PROD_GATE_FILE',
};

const DEVELOPMENT_FORBIDDEN_ENV = [
  'NON_PROD_DESTINATION_DATABASE_URL',
  'NON_PROD_DESTINATION_DATABASE_CA_FILE',
  'NON_PROD_SCHEMA_APPLY',
  'NON_PROD_DATABASE_APPLY',
];

class SafeError extends Error {
  constructor(code, detail) {
    super(detail ?? code);
    this.safeCode = code;
    this.safeDetail = detail ?? null;
  }
}

function asSafeError(error, fallbackCode) {
  if (error && typeof error === 'object' && typeof error.safeCode === 'string') {
    return new SafeError(
      error.safeCode,
      typeof error.safeDetail === 'string' ? error.safeDetail : undefined
    );
  }
  return new SafeError(fallbackCode);
}

function requiredEnv(env, name) {
  const value = env?.[name];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new SafeError('configuration_error', `${name} is not set`);
  }
  return value;
}

function optionalEnvTrimmed(env, name) {
  const value = env?.[name];
  return typeof value === 'string' ? value.trim() : '';
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function isLoopbackHost(hostname) {
  const rawHost = String(hostname ?? '');
  const host = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
  return LOOPBACK_HOSTS.has(host.toLowerCase());
}

function expectedHeaders(object) {
  return {
    contentType: object?.contentType || DEFAULT_CONTENT_TYPE,
    cacheControl: object?.cacheControl || IMMUTABLE_CACHE_CONTROL,
  };
}

function headersEqual(actual, expected) {
  return (
    actual?.contentType === expected?.contentType && actual?.cacheControl === expected?.cacheControl
  );
}

function matchesObject(actual, sourceBytes, sourceHash, expected) {
  if (!actual) return false;
  if (actual.bytes.byteLength !== sourceBytes.byteLength) return false;
  if (sha256(actual.bytes) !== sourceHash) return false;
  return headersEqual(
    { contentType: actual.contentType ?? null, cacheControl: actual.cacheControl ?? null },
    expected
  );
}

function zeroCounts(referenced = 0) {
  return {
    referenced: Number.isInteger(referenced) && referenced >= 0 ? referenced : 0,
    identical: 0,
    missing: 0,
    conflicting: 0,
    copied: 0,
    verified: 0,
  };
}

function shapeBlockers(blockers) {
  return (blockers ?? []).map((blocker) => {
    if (blocker && typeof blocker === 'object') {
      const shaped = { code: String(blocker.code) };
      if (typeof blocker.count === 'number') shaped.count = blocker.count;
      return shaped;
    }
    return { code: String(blocker) };
  });
}

function blockedResult(mode, environment, counts, blockers) {
  return {
    mode,
    environment: environment ?? null,
    status: 'blocked',
    counts,
    blockers: shapeBlockers(blockers),
  };
}

function errorResult(mode, environment, counts, error, fallbackCode) {
  const safeError = error instanceof SafeError ? error : asSafeError(error, fallbackCode);
  const result = {
    mode,
    environment: environment ?? null,
    status: 'error',
    errorCode: safeError.safeCode,
    counts,
  };
  if (safeError.safeDetail) result.detail = safeError.safeDetail;
  return result;
}

function nowValue(now) {
  if (typeof now === 'function') return now();
  if (now !== undefined) return now;
  return new Date();
}

function readGateSafely(readGateFile, filePath) {
  try {
    return readGateFile(filePath);
  } catch {
    return '__invalid_gate_record__';
  }
}

function readGateCallbackSafely(readGateRecord) {
  try {
    return readGateRecord();
  } catch {
    return '__invalid_gate_record__';
  }
}

function readGateRecordFile(filePath) {
  if (!filePath) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return '__invalid_gate_record__';
  }
}

export function parseArguments(argv) {
  if (!Array.isArray(argv)) {
    throw new SafeError('usage_error', 'expected --target development|v1-staging and one mode');
  }
  let target = null;
  let mode = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--target') {
      if (target !== null) {
        throw new SafeError('usage_error', 'expected exactly one --target');
      }
      const value = argv[index + 1];
      if (value !== 'development' && value !== 'v1-staging') {
        throw new SafeError('usage_error', 'target must be development or v1-staging');
      }
      target = value;
      index += 1;
      continue;
    }
    if (arg === '--dry-run' || arg === '--apply') {
      if (mode !== null) {
        throw new SafeError('usage_error', 'expected exactly one mode: --dry-run or --apply');
      }
      mode = arg.slice(2);
      continue;
    }
    throw new SafeError(
      'usage_error',
      'expected --target development|v1-staging and exactly one mode: --dry-run or --apply'
    );
  }
  if (!target || !mode) {
    throw new SafeError(
      'usage_error',
      'expected --target development|v1-staging and exactly one mode: --dry-run or --apply'
    );
  }
  return { target, mode };
}

export function loadConfig(argv, env = process.env) {
  const { target, mode } = parseArguments(argv);
  if (target === 'development') {
    for (const name of DEVELOPMENT_FORBIDDEN_ENV) {
      if (optionalEnvTrimmed(env, name).length > 0) {
        throw new SafeError(
          'development_database_destination_rejected',
          'Development media-only mode does not accept a database destination or schema/DB apply request'
        );
      }
    }
  }

  const sourceProjectRef = requiredEnv(env, ENV.sourceProjectRef);
  const sourceDatabaseUrl = requiredEnv(env, ENV.sourceDatabaseUrl);
  let parsedSourceDatabase;
  try {
    parsedSourceDatabase = new URL(sourceDatabaseUrl);
  } catch {
    throw new SafeError('configuration_error', `${ENV.sourceDatabaseUrl} is invalid`);
  }
  if (
    parsedSourceDatabase.protocol !== 'postgres:' &&
    parsedSourceDatabase.protocol !== 'postgresql:'
  ) {
    throw new SafeError(
      'configuration_error',
      `${ENV.sourceDatabaseUrl} must use postgres:// or postgresql://`
    );
  }
  let sourceDatabaseUser = '';
  try {
    sourceDatabaseUser = decodeURIComponent(parsedSourceDatabase.username);
  } catch {
    throw new SafeError(
      'configuration_error',
      `${ENV.sourceDatabaseUrl} contains invalid encoding`
    );
  }
  const observedSourceProject = parsePoolerProjectRef(sourceDatabaseUser);
  if (observedSourceProject !== null && observedSourceProject !== sourceProjectRef) {
    throw new SafeError(
      'database_source_pin_mismatch',
      'source database connection does not match the pinned retained project'
    );
  }
  const explicitDestinationProjectRef = optionalEnvTrimmed(env, ENV.destinationProjectRef);
  if (
    target === 'development' &&
    explicitDestinationProjectRef.length > 0 &&
    explicitDestinationProjectRef !== sourceProjectRef
  ) {
    throw new SafeError(
      'development_database_destination_rejected',
      'Development media-only mode uses the retained project as the sole read-only reference source'
    );
  }
  const destinationProjectRef =
    target === 'development' ? sourceProjectRef : requiredEnv(env, ENV.destinationProjectRef);
  const observedSourcePoolerUsername =
    isLoopbackHost(parsedSourceDatabase.hostname) && observedSourceProject === null
      ? `postgres.${sourceProjectRef}`
      : sourceDatabaseUser;
  const observedDestinationPoolerUsername =
    target === 'development' ? observedSourcePoolerUsername : `postgres.${destinationProjectRef}`;

  const sourceMedia = {
    accountId: requiredEnv(env, ENV.sourceMediaAccount),
    bucket: requiredEnv(env, ENV.sourceMediaBucket),
  };
  const destinationMedia = {
    accountId: requiredEnv(env, ENV.destinationMediaAccount),
    bucket: requiredEnv(env, ENV.destinationMediaBucket),
  };
  const sourceEndpointUrl = requiredEnv(env, ENV.sourceMediaEndpointUrl);
  const destinationEndpointUrl = requiredEnv(env, ENV.destinationMediaEndpointUrl);
  const sourceEndpoint = parseMediaEndpointIdentity(sourceEndpointUrl);
  const destinationEndpoint = parseMediaEndpointIdentity(destinationEndpointUrl);

  return {
    target,
    environment: target,
    mode,
    action: NON_PRODUCTION_MEDIA_ACTION,
    direction: buildDirectionBinding({
      databasePin: { sourceProjectRef, destinationProjectRef },
      mediaPin: { source: sourceMedia, destination: destinationMedia },
    }),
    observedMedia: {
      source: { accountId: sourceEndpoint.accountId, bucket: sourceEndpoint.bucket },
      destination: {
        accountId: destinationEndpoint.accountId,
        bucket: destinationEndpoint.bucket,
      },
    },
    observedDatabase: {
      source: {
        poolerUsername: observedSourcePoolerUsername,
        providerProjectRef: sourceProjectRef,
      },
      destination: {
        poolerUsername: observedDestinationPoolerUsername,
        providerProjectRef: destinationProjectRef,
      },
    },
    sourceDb: {
      connectionString: sourceDatabaseUrl,
      caFile: requiredEnv(env, ENV.sourceDatabaseCaFile),
    },
    sourceEndpointUrl,
    destinationEndpointUrl,
    sourceR2: {
      accessKeyId: requiredEnv(env, ENV.sourceR2AccessKeyId),
      secretAccessKey: requiredEnv(env, ENV.sourceR2SecretAccessKey),
    },
    destinationR2: {
      accessKeyId: requiredEnv(env, ENV.destinationR2AccessKeyId),
      secretAccessKey: requiredEnv(env, ENV.destinationR2SecretAccessKey),
    },
    gateFile: mode === 'apply' ? requiredEnv(env, ENV.gateFile) : null,
  };
}

export function createMediaStores(config, clients = {}) {
  return {
    source: createReadOnlySourceStore({
      endpointUrl: config.sourceEndpointUrl,
      ...(config.sourceR2 ?? {}),
      ...(clients.source ? { client: clients.source } : {}),
    }),
    destination: createDestinationStore({
      endpointUrl: config.destinationEndpointUrl,
      ...(config.destinationR2 ?? {}),
      ...(clients.destination ? { client: clients.destination } : {}),
    }),
  };
}

async function preflightMedia({ keys, source, destination, counts }) {
  const items = [];
  for (const key of keys) {
    let sourceObject;
    try {
      sourceObject = await source.get(key);
    } catch (error) {
      throw asSafeError(error, 'source_object_read_failed');
    }
    if (!sourceObject) {
      counts.missing += 1;
      items.push({ key, status: 'missing_source' });
      continue;
    }
    const sourceBytes = sourceObject.bytes;
    const sourceHash = sha256(sourceBytes);
    const expected = expectedHeaders(sourceObject);
    let destinationObject;
    try {
      destinationObject = await destination.get(key);
    } catch (error) {
      throw asSafeError(error, 'destination_object_read_failed');
    }
    if (!destinationObject) {
      items.push({
        key,
        status: 'create',
        size: sourceBytes.byteLength,
        sha256: sourceHash,
        headers: expected,
      });
      continue;
    }
    if (matchesObject(destinationObject, sourceBytes, sourceHash, expected)) {
      counts.identical += 1;
      counts.verified += 1;
      items.push({ key, status: 'identical' });
      continue;
    }
    counts.conflicting += 1;
    items.push({ key, status: 'conflict' });
  }
  return items;
}

function preflightBlockers(counts) {
  const blockers = [];
  if (counts.missing > 0) {
    blockers.push({ code: 'missing_source', count: counts.missing });
  }
  if (counts.conflicting > 0) {
    blockers.push({ code: 'destination_conflict', count: counts.conflicting });
  }
  return blockers;
}

export async function reconcileMediaDryRun(input) {
  const mode = 'dry-run';
  const environment = input?.environment ?? null;
  const keys = Array.isArray(input?.inventory?.keys) ? input.inventory.keys : [];
  const counts = zeroCounts(keys.length);
  try {
    const action = input?.action ?? NON_PRODUCTION_MEDIA_ACTION;
    const identity = validateNonProductionDirection({
      environment,
      action,
      direction: input?.direction,
      observedMedia: input?.observedMedia,
      observedDatabase: input?.observedDatabase,
    });
    if (!identity.valid) {
      return blockedResult(mode, environment, counts, identity.blockers);
    }
    await preflightMedia({
      keys,
      source: input.source,
      destination: input.destination,
      counts,
    });
    const blockers = preflightBlockers(counts);
    if (blockers.length > 0) {
      return blockedResult(mode, environment, counts, blockers);
    }
    return { mode, environment, status: 'ok', counts };
  } catch (error) {
    return errorResult(mode, environment, counts, error, 'reconciliation_failed');
  }
}

export async function reconcileMediaApply(input) {
  const mode = 'apply';
  const environment = input?.environment ?? null;
  const keys = Array.isArray(input?.inventory?.keys) ? input.inventory.keys : [];
  const counts = zeroCounts(keys.length);
  try {
    const action = input?.action ?? NON_PRODUCTION_MEDIA_ACTION;
    const identity = validateNonProductionDirection({
      environment,
      action,
      direction: input?.direction,
      observedMedia: input?.observedMedia,
      observedDatabase: input?.observedDatabase,
    });
    if (!identity.valid) {
      return blockedResult(mode, environment, counts, identity.blockers);
    }
    const inventoryDigest = computeMediaInventoryDigest(keys);
    const gateRecord = input?.gateRecord;
    const gateContext = {
      action,
      environment,
      direction: input?.direction,
      inventoryDigest,
      now: nowValue(input?.now),
    };
    const initialGate = validateNonProductionGateRecord(gateRecord, gateContext);
    if (!initialGate.valid) {
      return blockedResult(mode, environment, counts, initialGate.blockers);
    }

    const items = await preflightMedia({
      keys,
      source: input.source,
      destination: input.destination,
      counts,
    });
    const blockers = preflightBlockers(counts);
    if (blockers.length > 0) {
      return blockedResult(mode, environment, counts, blockers);
    }

    for (const item of items) {
      if (item.status !== 'create') continue;
      let activeGate = gateRecord;
      if (typeof input?.readGateRecord === 'function') {
        activeGate = readGateCallbackSafely(input.readGateRecord);
      }
      const writeGate = validateNonProductionGateRecord(activeGate, {
        ...gateContext,
        now: nowValue(input?.now),
      });
      if (!writeGate.valid) {
        return blockedResult(mode, environment, counts, writeGate.blockers);
      }

      let sourceObject;
      try {
        sourceObject = await input.source.get(item.key);
      } catch (error) {
        return errorResult(
          mode,
          environment,
          counts,
          asSafeError(error, 'source_object_read_failed'),
          'source_object_read_failed'
        );
      }
      if (!sourceObject) {
        return errorResult(
          mode,
          environment,
          counts,
          new SafeError('source_object_vanished'),
          'source_object_vanished'
        );
      }
      const sourceBytes = sourceObject.bytes;
      const sourceHash = sha256(sourceBytes);
      const expected = expectedHeaders(sourceObject);
      if (
        sourceBytes.byteLength !== item.size ||
        sourceHash !== item.sha256 ||
        !headersEqual(expected, item.headers)
      ) {
        return errorResult(
          mode,
          environment,
          counts,
          new SafeError('source_object_changed'),
          'source_object_changed'
        );
      }

      let putResult;
      try {
        putResult = await input.destination.putIfAbsent(item.key, sourceBytes, expected);
      } catch (error) {
        return errorResult(
          mode,
          environment,
          counts,
          asSafeError(error, 'destination_put_failed'),
          'destination_put_failed'
        );
      }
      if (putResult === 'precondition_failed') {
        let destinationObject;
        try {
          destinationObject = await input.destination.get(item.key);
        } catch (error) {
          return errorResult(
            mode,
            environment,
            counts,
            asSafeError(error, 'destination_object_read_failed'),
            'destination_object_read_failed'
          );
        }
        if (!destinationObject) {
          return errorResult(
            mode,
            environment,
            counts,
            new SafeError('destination_raced_missing'),
            'destination_raced_missing'
          );
        }
        if (matchesObject(destinationObject, sourceBytes, sourceHash, expected)) {
          counts.identical += 1;
          counts.verified += 1;
          continue;
        }
        counts.conflicting += 1;
        return blockedResult(mode, environment, counts, [
          { code: 'destination_conflict', count: counts.conflicting },
        ]);
      }
      if (putResult !== 'created') {
        return errorResult(
          mode,
          environment,
          counts,
          new SafeError('destination_put_failed'),
          'destination_put_failed'
        );
      }

      let createdObject;
      try {
        createdObject = await input.destination.get(item.key);
      } catch (error) {
        return errorResult(
          mode,
          environment,
          counts,
          asSafeError(error, 'destination_object_read_failed'),
          'destination_object_read_failed'
        );
      }
      if (!createdObject || !matchesObject(createdObject, sourceBytes, sourceHash, expected)) {
        return errorResult(
          mode,
          environment,
          counts,
          new SafeError('destination_verification_failed'),
          'destination_verification_failed'
        );
      }
      counts.copied += 1;
      counts.verified += 1;
    }

    return { mode, environment, status: 'ok', counts };
  } catch (error) {
    return errorResult(mode, environment, counts, error, 'reconciliation_failed');
  }
}

async function defaultReadRows(sourceDb) {
  let ca;
  try {
    ca = readFileSync(sourceDb.caFile, 'utf8');
  } catch {
    throw new SafeError(
      'configuration_error',
      `${ENV.sourceDatabaseCaFile} is missing or unreadable`
    );
  }
  if (ca.trim().length === 0) {
    throw new SafeError('configuration_error', `${ENV.sourceDatabaseCaFile} is empty`);
  }
  let client = null;
  try {
    client = await createReadOnlySourceClient({
      connectionString: sourceDb.connectionString,
      ca,
    });
    return await readV1CarriedMediaRows(client);
  } catch (error) {
    throw asSafeError(error, 'source_database_read_failed');
  } finally {
    if (client) await client.end({ timeout: 5 }).catch(() => {});
  }
}

export async function runCli(argv, options = {}) {
  const env = options.env ?? process.env;
  const now = options.now ?? (() => new Date());
  const readGateFile = options.readGateFile ?? readGateRecordFile;
  let mode = 'unknown';
  let environment = null;
  try {
    const args = parseArguments(argv);
    mode = args.mode;
    environment = args.target;
    const config = loadConfig(argv, env);
    const identity = validateNonProductionDirection({
      environment: config.environment,
      action: config.action,
      direction: config.direction,
      observedMedia: config.observedMedia,
      observedDatabase: config.observedDatabase,
    });
    if (!identity.valid) {
      return {
        exitCode: 1,
        result: blockedResult(mode, environment, zeroCounts(0), identity.blockers),
      };
    }

    let gateRecord;
    if (args.mode === 'apply') {
      gateRecord = readGateSafely(readGateFile, config.gateFile);
      const staticGate = validateNonProductionGateRecord(gateRecord, {
        action: config.action,
        environment: config.environment,
        direction: config.direction,
        now: nowValue(now),
      });
      if (!staticGate.valid) {
        return {
          exitCode: 1,
          result: blockedResult(mode, environment, zeroCounts(0), staticGate.blockers),
        };
      }
    }

    let rows;
    try {
      rows = await (options.readRows ?? defaultReadRows)(config.sourceDb);
    } catch (error) {
      throw asSafeError(error, 'source_database_read_failed');
    }
    const inventory = buildMediaInventoryFromRows(rows);
    const stores = (options.createStores ?? ((cfg) => createMediaStores(cfg)))(config);
    const shared = {
      environment: config.environment,
      action: config.action,
      direction: config.direction,
      observedMedia: config.observedMedia,
      observedDatabase: config.observedDatabase,
      inventory,
      source: stores.source,
      destination: stores.destination,
      now,
    };
    const result =
      args.mode === 'dry-run'
        ? await reconcileMediaDryRun(shared)
        : await reconcileMediaApply({
            ...shared,
            gateRecord,
            readGateRecord: () => readGateSafely(readGateFile, config.gateFile),
          });
    return { exitCode: result.status === 'ok' ? 0 : 1, result };
  } catch (error) {
    return {
      exitCode: 1,
      result: errorResult(mode, environment, zeroCounts(0), error, 'unexpected_error'),
    };
  }
}

export async function main(argv, options = {}) {
  const { exitCode, result } = await runCli(argv, options);
  const write = options.write ?? ((line) => console.log(line));
  write(JSON.stringify(result, null, 2));
  return exitCode;
}

let invokedDirectly = false;
if (process.argv[1]) {
  try {
    invokedDirectly = pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url;
  } catch {
    invokedDirectly = false;
  }
}
if (invokedDirectly) {
  main(process.argv.slice(2))
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch(() => {
      console.log(
        JSON.stringify({
          mode: 'unknown',
          environment: null,
          status: 'error',
          errorCode: 'unexpected_error',
          counts: zeroCounts(0),
        })
      );
      process.exitCode = 1;
    });
}
