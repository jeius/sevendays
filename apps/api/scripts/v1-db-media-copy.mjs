// V1 database migration media copy tooling (Task 3, "missing-only media
// copy"). Owner tooling, never CI. Every input is an explicit exported env
// value or a path to a protected mount: no .env file is read and there is no
// config or localhost fallback.
//
// Modes:
//   --dry-run  read-only inventory + preflight counts (zero writes)
//   --apply    Gate-B-gated missing-only copy: preflight first, then
//              create-only PUTs with If-None-Match: *
//
// Env contract (explicit exports only, values never logged):
//   V1_DB_SOURCE_DATABASE_URL, V1_DB_SOURCE_CA_FILE
//   V1_DB_SOURCE_PROJECT_REF, V1_DB_DESTINATION_PROJECT_REF
//   V1_DB_SOURCE_MEDIA_ACCOUNT_ID, V1_DB_SOURCE_MEDIA_BUCKET
//   V1_DB_DESTINATION_MEDIA_ACCOUNT_ID, V1_DB_DESTINATION_MEDIA_BUCKET
//   V1_DB_SOURCE_MEDIA_ENDPOINT_URL, V1_DB_DESTINATION_MEDIA_ENDPOINT_URL
//     (actual S3 endpoint configuration; parsed to observe the real
//     (account ID, bucket) identity instead of echoing the pins)
//   V1_DB_SOURCE_R2_ACCESS_KEY_ID, V1_DB_SOURCE_R2_SECRET_ACCESS_KEY
//   V1_DB_DESTINATION_R2_ACCESS_KEY_ID, V1_DB_DESTINATION_R2_SECRET_ACCESS_KEY
//   V1_DB_GATE_B_RECORD_FILE (--apply only; protected JSON mount)
//
// Output is counts and opaque blocker codes only: never object keys, bucket
// names, account IDs, credentials, file names, or row data. The source
// bucket client exposes reads only (no write or delete call is reachable on
// it); no deletes exist anywhere in this tool.
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import {
  buildDirectionBinding,
  shapeReferencedMediaKeys,
  validateGateBRecord,
  validateMediaIdentityPin,
} from '@sevendays/db/v1-db-migration-plan';
import { readV1CarriedMediaRows } from '@sevendays/db/v1-db-media-source';
import { AwsClient } from 'aws4fetch';
import { createReadOnlySourceClient } from '../../../packages/db/scripts/v1-db-carry.mjs';

const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const DEFAULT_CONTENT_TYPE = 'image/jpeg';
const R2_ENDPOINT_SUFFIX = '.r2.cloudflarestorage.com';

const ENV = {
  sourceUrl: 'V1_DB_SOURCE_DATABASE_URL',
  sourceCaFile: 'V1_DB_SOURCE_CA_FILE',
  sourceProjectRef: 'V1_DB_SOURCE_PROJECT_REF',
  destinationProjectRef: 'V1_DB_DESTINATION_PROJECT_REF',
  sourceMediaAccount: 'V1_DB_SOURCE_MEDIA_ACCOUNT_ID',
  sourceMediaBucket: 'V1_DB_SOURCE_MEDIA_BUCKET',
  destinationMediaAccount: 'V1_DB_DESTINATION_MEDIA_ACCOUNT_ID',
  destinationMediaBucket: 'V1_DB_DESTINATION_MEDIA_BUCKET',
  sourceMediaEndpointUrl: 'V1_DB_SOURCE_MEDIA_ENDPOINT_URL',
  destinationMediaEndpointUrl: 'V1_DB_DESTINATION_MEDIA_ENDPOINT_URL',
  sourceR2AccessKeyId: 'V1_DB_SOURCE_R2_ACCESS_KEY_ID',
  sourceR2SecretAccessKey: 'V1_DB_SOURCE_R2_SECRET_ACCESS_KEY',
  destinationR2AccessKeyId: 'V1_DB_DESTINATION_R2_ACCESS_KEY_ID',
  destinationR2SecretAccessKey: 'V1_DB_DESTINATION_R2_SECRET_ACCESS_KEY',
  gateBFile: 'V1_DB_GATE_B_RECORD_FILE',
};

class SafeError extends Error {
  constructor(code, detail) {
    super(detail ?? code);
    this.safeCode = code;
    this.safeDetail = detail ?? null;
  }
}

function safeCauseCode(error) {
  const code = error && typeof error === 'object' ? error.code : null;
  if (typeof code === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(code)) return code;
  return null;
}

function requiredEnv(name) {
  const value = process.env[name];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new SafeError('configuration_error', `${name} is not set`);
  }
  return value;
}

function optionalEnvTrimmed(name) {
  const value = process.env[name];
  return typeof value === 'string' ? value.trim() : '';
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function encodeKey(key) {
  return key.split('/').map(encodeURIComponent).join('/');
}

function headerValue(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === 'function') return headers.get(name);
  const value = headers[name];
  return typeof value === 'string' ? value : null;
}

function responseBytes(response) {
  return response.arrayBuffer().then((buffer) => new Uint8Array(buffer));
}

export function parseMediaEndpointIdentity(endpointUrl) {
  if (typeof endpointUrl !== 'string' || endpointUrl.trim().length === 0) {
    throw new SafeError('configuration_error', 'media endpoint URL is not set');
  }
  let url;
  try {
    url = new URL(endpointUrl);
  } catch {
    throw new SafeError('configuration_error', 'media endpoint URL is invalid');
  }
  if (url.protocol !== 'https:') {
    throw new SafeError('configuration_error', 'media endpoint URL must use https');
  }
  if (url.username || url.password || url.search || url.hash || url.port) {
    throw new SafeError(
      'configuration_error',
      'media endpoint URL must contain only scheme, R2 account host, and bucket path'
    );
  }
  const host = url.hostname.toLowerCase();
  if (!host.endsWith(R2_ENDPOINT_SUFFIX)) {
    throw new SafeError('configuration_error', 'media endpoint URL host is not an R2 S3 endpoint');
  }
  const accountId = host.slice(0, -R2_ENDPOINT_SUFFIX.length);
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(accountId)) {
    throw new SafeError('configuration_error', 'media endpoint URL account is invalid');
  }
  const rawPath = url.pathname.replace(/^\/+/, '').replace(/\/+$/, '');
  if (!rawPath || rawPath.includes('/')) {
    throw new SafeError('configuration_error', 'media endpoint URL must name exactly one bucket');
  }
  let bucket;
  try {
    bucket = decodeURIComponent(rawPath);
  } catch {
    throw new SafeError('configuration_error', 'media endpoint URL bucket is invalid');
  }
  if (!bucket || bucket.includes('/')) {
    throw new SafeError('configuration_error', 'media endpoint URL bucket is invalid');
  }
  return {
    accountId,
    bucket,
    baseUrl: `${url.origin}/${encodeURIComponent(bucket)}`,
  };
}

function mediaEndpointIdentity(parsed) {
  return { accountId: parsed.accountId, bucket: parsed.bucket };
}

export function buildMediaInventoryFromRows(rows) {
  const galleryPhotos = Array.isArray(rows?.galleryPhotos) ? rows.galleryPhotos : [];
  const homeReelFrames = Array.isArray(rows?.homeReelFrames) ? rows.homeReelFrames : [];
  const siteSettings = Array.isArray(rows?.siteSettings) ? rows.siteSettings : [];
  const branches = Array.isArray(rows?.branches) ? rows.branches : [];
  const studioServices = Array.isArray(rows?.studioServices) ? rows.studioServices : [];
  const servicePackages = Array.isArray(rows?.servicePackages) ? rows.servicePackages : [];
  const images = Array.isArray(rows?.images) ? rows.images : [];

  const galleryPhotoKeys = [];
  const galleryKeyById = new Map();
  for (const photo of galleryPhotos) {
    if (!photo || typeof photo.id !== 'string') continue;
    if (typeof photo.r2Key === 'string' && photo.r2Key.length > 0) {
      galleryPhotoKeys.push(photo.r2Key);
      galleryKeyById.set(photo.id, photo.r2Key);
    }
  }

  const homeReelPhotoKeys = [];
  for (const frame of homeReelFrames) {
    if (!frame) continue;
    if (typeof frame.reelPhotoKey === 'string' && frame.reelPhotoKey.length > 0) {
      homeReelPhotoKeys.push(frame.reelPhotoKey);
    }
    if (typeof frame.galleryPhotoId === 'string' && frame.galleryPhotoId.length > 0) {
      const photoKey = galleryKeyById.get(frame.galleryPhotoId);
      if (typeof photoKey === 'string' && photoKey.length > 0) {
        homeReelPhotoKeys.push(photoKey);
      }
    }
  }

  return shapeReferencedMediaKeys({
    galleryPhotoKeys,
    siteLogoKeys: siteSettings.map((row) => row?.logoImageKey),
    homeReelPhotoKeys,
    branchCoverKeys: branches.map((row) => row?.coverImageKey),
    studioServiceCoverKeys: studioServices.map((row) => row?.coverImageKey),
    packageCoverKeys: servicePackages.map((row) => row?.coverImageKey),
    images: images.map((row) => ({
      imageKey: row?.imageKey,
      purpose: row?.purpose,
      status: row?.status,
      originalKey: row?.originalKey ?? null,
      renditions: row?.renditions,
    })),
  });
}

function makeClient({ accessKeyId, secretAccessKey, client }) {
  if (client) return client;
  if (typeof accessKeyId !== 'string' || accessKeyId.length === 0) {
    throw new SafeError('configuration_error', 'R2 access key id is not set');
  }
  if (typeof secretAccessKey !== 'string' || secretAccessKey.length === 0) {
    throw new SafeError('configuration_error', 'R2 secret access key is not set');
  }
  return new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: 's3',
    region: 'auto',
  });
}

export function createReadOnlySourceStore({ endpointUrl, accessKeyId, secretAccessKey, client }) {
  const endpoint = parseMediaEndpointIdentity(endpointUrl);
  const s3 = makeClient({ accessKeyId, secretAccessKey, client });
  const store = {
    async get(key) {
      if (typeof key !== 'string' || key.length === 0) {
        throw new SafeError('media_key_invalid');
      }
      const response = await s3.fetch(`${endpoint.baseUrl}/${encodeKey(key)}`, {
        method: 'GET',
      });
      if (response.status === 404) return null;
      if (!response.ok) {
        throw new SafeError('source_object_read_failed');
      }
      const bytes = await responseBytes(response);
      return {
        bytes,
        contentType: headerValue(response.headers, 'content-type'),
        cacheControl: headerValue(response.headers, 'cache-control'),
      };
    },
  };
  return Object.freeze(store);
}

export function createDestinationStore({ endpointUrl, accessKeyId, secretAccessKey, client }) {
  const endpoint = parseMediaEndpointIdentity(endpointUrl);
  const s3 = makeClient({ accessKeyId, secretAccessKey, client });
  const store = {
    async get(key) {
      if (typeof key !== 'string' || key.length === 0) {
        throw new SafeError('media_key_invalid');
      }
      const response = await s3.fetch(`${endpoint.baseUrl}/${encodeKey(key)}`, {
        method: 'GET',
      });
      if (response.status === 404) return null;
      if (!response.ok) {
        throw new SafeError('destination_object_read_failed');
      }
      const bytes = await responseBytes(response);
      return {
        bytes,
        contentType: headerValue(response.headers, 'content-type'),
        cacheControl: headerValue(response.headers, 'cache-control'),
      };
    },
    async putIfAbsent(key, bytes, metadata) {
      if (typeof key !== 'string' || key.length === 0) {
        throw new SafeError('media_key_invalid');
      }
      const response = await s3.fetch(`${endpoint.baseUrl}/${encodeKey(key)}`, {
        method: 'PUT',
        headers: {
          'content-type': metadata?.contentType || DEFAULT_CONTENT_TYPE,
          'cache-control': metadata?.cacheControl || IMMUTABLE_CACHE_CONTROL,
          'if-none-match': '*',
        },
        body: bytes,
      });
      if (response.status === 412) return 'precondition_failed';
      if (!response.ok) {
        throw new SafeError('destination_put_failed');
      }
      return 'created';
    },
  };
  return Object.freeze(store);
}

function blockedResult(mode, blockers, extra) {
  return {
    mode,
    status: 'blocked',
    blockers: blockers.map((blocker) => {
      if (blocker && typeof blocker === 'object') {
        const shaped = { code: blocker.code };
        if (typeof blocker.count === 'number') shaped.count = blocker.count;
        if (typeof blocker.table === 'string') shaped.table = blocker.table;
        return shaped;
      }
      return { code: String(blocker) };
    }),
    ...(extra ?? {}),
  };
}

function errorResult(mode, error) {
  if (error instanceof SafeError) {
    return {
      mode,
      status: 'error',
      errorCode: error.safeCode,
      ...(error.safeDetail ? { detail: error.safeDetail } : {}),
    };
  }
  return {
    mode,
    status: 'error',
    errorCode: 'unexpected_error',
    ...(safeCauseCode(error) ? { causeCode: safeCauseCode(error) } : {}),
  };
}

function identityBlockers({ direction, observedMedia }) {
  if (!direction || typeof direction !== 'object') {
    return [{ code: 'media_identity_incomplete' }];
  }
  const pin = {
    source: direction.sourceMedia,
    destination: direction.destinationMedia,
  };
  return validateMediaIdentityPin({ pin, observed: observedMedia }).blockers;
}

async function safelyReadSource(source, key) {
  try {
    return await source.get(key);
  } catch (error) {
    if (error instanceof SafeError) throw error;
    throw new SafeError('source_object_read_failed');
  }
}

async function safelyReadDestination(destination, key) {
  try {
    return await destination.get(key);
  } catch (error) {
    if (error instanceof SafeError) throw error;
    throw new SafeError('destination_object_read_failed');
  }
}

async function preflightMediaCopy({ inventory, source, destination, danglingRuling }) {
  const counts = {
    referenced: inventory.keys.length,
    sourcePresent: 0,
    missingSource: 0,
    destinationAbsent: 0,
    destinationIdentical: 0,
    destinationConflict: 0,
  };
  const items = [];
  for (const key of inventory.keys) {
    const sourceObject = await safelyReadSource(source, key);
    if (!sourceObject) {
      counts.missingSource += 1;
      items.push({ key, status: 'missing_source' });
      continue;
    }
    const sourceBytes = sourceObject.bytes;
    const sourceHash = sha256(sourceBytes);
    counts.sourcePresent += 1;
    const destinationObject = await safelyReadDestination(destination, key);
    if (!destinationObject) {
      counts.destinationAbsent += 1;
      items.push({
        key,
        status: 'create',
        size: sourceBytes.byteLength,
        sha256: sourceHash,
        contentType: sourceObject.contentType || DEFAULT_CONTENT_TYPE,
        cacheControl: sourceObject.cacheControl || IMMUTABLE_CACHE_CONTROL,
      });
      continue;
    }
    const destinationBytes = destinationObject.bytes;
    if (
      destinationBytes.byteLength === sourceBytes.byteLength &&
      sha256(destinationBytes) === sourceHash
    ) {
      counts.destinationIdentical += 1;
      items.push({ key, status: 'identical' });
    } else {
      counts.destinationConflict += 1;
      items.push({ key, status: 'conflict' });
    }
  }
  const blockers = [];
  if (counts.missingSource > 0) {
    const ruled =
      danglingRuling !== null &&
      typeof danglingRuling === 'object' &&
      danglingRuling.approved === true &&
      danglingRuling.count === counts.missingSource;
    if (!ruled) {
      blockers.push({ code: 'dangling_media_references', count: counts.missingSource });
    }
  }
  if (counts.destinationConflict > 0) {
    blockers.push({ code: 'destination_conflict', count: counts.destinationConflict });
  }
  return { counts, items, blockers };
}

function publicPreflightCounts(counts) {
  return {
    referencedCount: counts.referenced,
    sourcePresentCount: counts.sourcePresent,
    danglingReferenceCount: counts.missingSource,
    destinationAbsentCount: counts.destinationAbsent,
    destinationIdenticalCount: counts.destinationIdentical,
    destinationConflictCount: counts.destinationConflict,
  };
}

export async function dryRunMediaCopy({
  inventory,
  source,
  destination,
  direction,
  observedMedia,
}) {
  try {
    const idBlockers = identityBlockers({ direction, observedMedia });
    if (idBlockers.length > 0) {
      return blockedResult('dry-run', idBlockers, {
        inventory: inventory.counts,
        decisions: {
          identityValid: false,
          sourceComplete: false,
          destinationClear: false,
          dryRunClear: false,
          writesPlanned: 0,
        },
      });
    }
    const preflight = await preflightMediaCopy({
      inventory,
      source,
      destination,
      danglingRuling: null,
    });
    const blockers = [...preflight.blockers];
    return {
      mode: 'dry-run',
      status: blockers.length === 0 ? 'ok' : 'blocked',
      inventory: inventory.counts,
      preflight: publicPreflightCounts(preflight.counts),
      ...(blockers.length > 0 ? { blockers } : {}),
      decisions: {
        identityValid: true,
        sourceComplete: preflight.counts.missingSource === 0,
        destinationClear: preflight.counts.destinationConflict === 0,
        dryRunClear: blockers.length === 0,
        writesPlanned: 0,
      },
    };
  } catch (error) {
    return errorResult('dry-run', error);
  }
}

function previewReferenceBlockers(gateRecord, inventory) {
  const preview = gateRecord?.media?.preview;
  if (!preview || preview.referencedKeyCount !== inventory.counts.total) {
    return [{ code: 'media_preview_mismatch' }];
  }
  return [];
}

function previewBindingBlockers(gateRecord, inventory, preflightCounts) {
  const blockers = [];
  const preview = gateRecord?.media?.preview;
  if (
    !preview ||
    preview.referencedKeyCount !== inventory.counts.total ||
    preview.danglingReferenceCount !== preflightCounts.missingSource
  ) {
    blockers.push({ code: 'media_preview_mismatch' });
  }
  return blockers;
}

export async function applyMediaCopy({
  inventory,
  source,
  destination,
  direction,
  observedMedia,
  readGateRecord,
}) {
  try {
    const idBlockers = identityBlockers({ direction, observedMedia });
    if (idBlockers.length > 0) {
      return blockedResult('apply', idBlockers, {
        inventory: inventory.counts,
        decisions: { identityValid: false, writesPlanned: 0 },
      });
    }
    let gateRecord;
    try {
      gateRecord = readGateRecord();
    } catch {
      gateRecord = '__invalid_gate_record__';
    }
    const gateValidation = validateGateBRecord(gateRecord, { direction });
    if (!gateValidation.valid) {
      return blockedResult('apply', gateValidation.blockers, {
        inventory: inventory.counts,
        decisions: { identityValid: true, gateValid: false, writesPlanned: 0 },
      });
    }
    const referenceBlockers = previewReferenceBlockers(gateRecord, inventory);
    if (referenceBlockers.length > 0) {
      return blockedResult('apply', referenceBlockers, {
        inventory: inventory.counts,
        decisions: { identityValid: true, gateValid: true, previewBound: false, writesPlanned: 0 },
      });
    }

    const preflight = await preflightMediaCopy({
      inventory,
      source,
      destination,
      danglingRuling: gateRecord.media.danglingRuling,
    });
    const blockers = [...preflight.blockers];
    blockers.push(...previewBindingBlockers(gateRecord, inventory, preflight.counts));
    if (blockers.length > 0) {
      return blockedResult('apply', blockers, {
        inventory: inventory.counts,
        preflight: publicPreflightCounts(preflight.counts),
        decisions: { identityValid: true, gateValid: true, previewBound: false, writesPlanned: 0 },
      });
    }

    // Revalidate the matching Gate B record immediately before the first
    // create; any drift or replacement aborts with zero further writes.
    let recheckRecord;
    try {
      recheckRecord = readGateRecord();
    } catch {
      recheckRecord = '__invalid_gate_record__';
    }
    const recheckValidation = validateGateBRecord(recheckRecord, { direction });
    const recheckBlockers = [];
    if (!recheckValidation.valid) recheckBlockers.push(...recheckValidation.blockers);
    recheckBlockers.push(...previewBindingBlockers(recheckRecord, inventory, preflight.counts));
    if (recheckBlockers.length > 0) {
      return blockedResult('apply', recheckBlockers, {
        inventory: inventory.counts,
        preflight: publicPreflightCounts(preflight.counts),
        decisions: { identityValid: true, gateValid: false, previewBound: false, writesPlanned: 0 },
      });
    }

    let created = 0;
    let skippedRaced = 0;
    let copiedBytes = 0;
    for (const item of preflight.items) {
      if (item.status !== 'create') continue;
      const sourceObject = await safelyReadSource(source, item.key);
      if (!sourceObject) {
        return {
          ...errorResult('apply', new SafeError('source_object_vanished')),
          created,
          skippedRaced,
        };
      }
      const sourceBytes = sourceObject.bytes;
      if (sourceBytes.byteLength !== item.size || sha256(sourceBytes) !== item.sha256) {
        return {
          ...errorResult('apply', new SafeError('source_object_changed')),
          created,
          skippedRaced,
        };
      }
      let putResult;
      try {
        putResult = await destination.putIfAbsent(item.key, sourceBytes, {
          contentType: item.contentType,
          cacheControl: item.cacheControl,
        });
      } catch (error) {
        if (error instanceof SafeError) throw error;
        throw new SafeError('destination_put_failed');
      }
      if (putResult === 'created') {
        created += 1;
        copiedBytes += sourceBytes.byteLength;
        continue;
      }
      if (putResult === 'precondition_failed') {
        const destinationObject = await safelyReadDestination(destination, item.key);
        if (!destinationObject) {
          return {
            ...errorResult('apply', new SafeError('destination_raced_missing')),
            created,
            skippedRaced,
          };
        }
        const destinationBytes = destinationObject.bytes;
        if (
          destinationBytes.byteLength !== sourceBytes.byteLength ||
          sha256(destinationBytes) !== item.sha256
        ) {
          return {
            ...errorResult('apply', new SafeError('destination_conflict')),
            created,
            skippedRaced,
          };
        }
        skippedRaced += 1;
        continue;
      }
      return {
        ...errorResult('apply', new SafeError('destination_put_failed')),
        created,
        skippedRaced,
      };
    }

    return {
      mode: 'apply',
      status: 'ok',
      inventory: inventory.counts,
      preflight: publicPreflightCounts(preflight.counts),
      created,
      copiedBytes,
      skippedIdentical: preflight.counts.destinationIdentical,
      skippedRaced,
      skippedDangling: preflight.counts.missingSource,
      verified: true,
    };
  } catch (error) {
    return errorResult('apply', error);
  }
}

function readCaFile(envName) {
  const path = requiredEnv(envName);
  let ca;
  try {
    ca = readFileSync(path, 'utf8');
  } catch {
    throw new SafeError('configuration_error', `${envName} is missing or unreadable`);
  }
  if (ca.trim().length === 0) {
    throw new SafeError('configuration_error', `${envName} is empty`);
  }
  return ca;
}

function loadConfig(mode) {
  const sourcePin = {
    accountId: requiredEnv(ENV.sourceMediaAccount),
    bucket: requiredEnv(ENV.sourceMediaBucket),
  };
  const destinationPin = {
    accountId: requiredEnv(ENV.destinationMediaAccount),
    bucket: requiredEnv(ENV.destinationMediaBucket),
  };
  const databasePin = {
    sourceProjectRef: requiredEnv(ENV.sourceProjectRef),
    destinationProjectRef: requiredEnv(ENV.destinationProjectRef),
  };
  const direction = buildDirectionBinding({
    databasePin,
    mediaPin: { source: sourcePin, destination: destinationPin },
  });
  const sourceEndpoint = parseMediaEndpointIdentity(requiredEnv(ENV.sourceMediaEndpointUrl));
  const destinationEndpoint = parseMediaEndpointIdentity(
    requiredEnv(ENV.destinationMediaEndpointUrl)
  );
  return {
    mode,
    sourceConn: {
      connectionString: requiredEnv(ENV.sourceUrl),
      ca: readCaFile(ENV.sourceCaFile),
    },
    direction,
    observedMedia: {
      source: mediaEndpointIdentity(sourceEndpoint),
      destination: mediaEndpointIdentity(destinationEndpoint),
    },
    sourceEndpointUrl: requiredEnv(ENV.sourceMediaEndpointUrl),
    destinationEndpointUrl: requiredEnv(ENV.destinationMediaEndpointUrl),
    sourceR2: {
      accessKeyId: requiredEnv(ENV.sourceR2AccessKeyId),
      secretAccessKey: requiredEnv(ENV.sourceR2SecretAccessKey),
    },
    destinationR2: {
      accessKeyId: requiredEnv(ENV.destinationR2AccessKeyId),
      secretAccessKey: requiredEnv(ENV.destinationR2SecretAccessKey),
    },
    gateBFile:
      mode === 'apply' ? requiredEnv(ENV.gateBFile) : optionalEnvTrimmed(ENV.gateBFile) || null,
  };
}

function readGateRecordFile(filePath) {
  if (!filePath) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return '__invalid_gate_record__';
  }
}

function parseMode(argv) {
  const modes = new Set(['--dry-run', '--apply']);
  const flags = argv.filter((arg) => modes.has(arg));
  if (flags.length !== 1 || argv.length !== 1) {
    throw new SafeError('usage_error', 'expected exactly one mode: --dry-run or --apply');
  }
  return flags[0].slice(2);
}

function emit(result) {
  console.log(JSON.stringify(result, null, 2));
}

export async function main(argv) {
  let mode = 'unknown';
  try {
    mode = parseMode(argv);
    const config = loadConfig(mode);
    const identityBlockersList = identityBlockers({
      direction: config.direction,
      observedMedia: config.observedMedia,
    });
    if (identityBlockersList.length > 0) {
      emit(blockedResult(mode, identityBlockersList));
      return 1;
    }
    let sourceDb = null;
    let rows;
    try {
      sourceDb = await createReadOnlySourceClient(config.sourceConn);
      rows = await readV1CarriedMediaRows(sourceDb);
    } catch (error) {
      if (error && typeof error === 'object' && typeof error.safeCode === 'string') {
        throw new SafeError(
          error.safeCode,
          typeof error.safeDetail === 'string' ? error.safeDetail : undefined
        );
      }
      throw new SafeError('source_database_read_failed');
    } finally {
      if (sourceDb) await sourceDb.end({ timeout: 5 }).catch(() => {});
    }
    const inventory = buildMediaInventoryFromRows(rows);
    const source = createReadOnlySourceStore({
      endpointUrl: config.sourceEndpointUrl,
      ...config.sourceR2,
    });
    const destination = createDestinationStore({
      endpointUrl: config.destinationEndpointUrl,
      ...config.destinationR2,
    });
    let result;
    if (mode === 'dry-run') {
      result = await dryRunMediaCopy({
        inventory,
        source,
        destination,
        direction: config.direction,
        observedMedia: config.observedMedia,
      });
    } else {
      result = await applyMediaCopy({
        inventory,
        source,
        destination,
        direction: config.direction,
        observedMedia: config.observedMedia,
        readGateRecord: () => readGateRecordFile(config.gateBFile),
      });
    }
    emit(result);
    return result.status === 'ok' ? 0 : 1;
  } catch (error) {
    emit(errorResult(mode, error));
    return 1;
  }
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
      emit({ mode: 'unknown', status: 'error', errorCode: 'unexpected_error' });
      process.exitCode = 1;
    });
}
