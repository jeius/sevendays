// Non-production transfer policy (Task 5 media reconciliation; Task 6 extends
// it for the Staging content carry) plus the typed system-catalog census used
// by the guarded transfer CLI. Policy inputs are structured snapshots and
// outputs contain blockers only (never keys, project refs, account IDs,
// buckets, credentials or other operational values).
import { createHash } from 'node:crypto';
import { and, count, eq, inArray } from 'drizzle-orm';
import { char, integer, pgSchema, text } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { V1DbMigrationTable } from './v1-db-migration-plan.js';
import {
  type DatabaseIdentityPin,
  type MediaIdentity,
  type MigrationDirectionBinding,
  type ObservedDatabaseIdentities,
  type ObservedMediaIdentities,
  parsePoolerProjectRef,
  V1_DB_MIGRATION_TABLES,
  type V1DbMigrationBlockerCode,
  validateDatabaseIdentityPin,
  validateMediaIdentityPin,
} from './v1-db-migration-plan.js';

export const NON_PRODUCTION_GATE_KIND = 'non_production_transfer' as const;
export const NON_PRODUCTION_MEDIA_ACTION = 'media-reconcile' as const;
export const NON_PRODUCTION_DATABASE_SCHEMA_ACTION = 'database-schema-upgrade' as const;
export const NON_PRODUCTION_DATABASE_CONTENT_ACTION = 'database-content-import' as const;
export const NON_PRODUCTION_ENVIRONMENTS = ['development', 'v1-staging'] as const;
export const NON_PRODUCTION_DATABASE_ACTIONS = [
  NON_PRODUCTION_DATABASE_SCHEMA_ACTION,
  NON_PRODUCTION_DATABASE_CONTENT_ACTION,
] as const;
export const NON_PRODUCTION_TRANSFER_ACTIONS = [
  NON_PRODUCTION_MEDIA_ACTION,
  ...NON_PRODUCTION_DATABASE_ACTIONS,
] as const;

export type NonProductionEnvironment = (typeof NON_PRODUCTION_ENVIRONMENTS)[number];
export type NonProductionTransferAction = (typeof NON_PRODUCTION_TRANSFER_ACTIONS)[number];

export type NonProductionBlockerCode =
  | V1DbMigrationBlockerCode
  | 'gate_not_approved'
  | 'gate_approval_invalid'
  | 'gate_action_mismatch'
  | 'gate_environment_mismatch'
  | 'gate_inventory_mismatch'
  | 'gate_expired'
  | 'approval_expired'
  | 'gate_deadline_invalid'
  | 'gate_approval_in_future'
  | 'development_database_action_rejected'
  | 'development_database_destination_rejected'
  | 'development_schema_apply_rejected'
  | 'unsupported_action'
  | 'project_identity_incomplete'
  | 'database_identity_missing'
  | 'schema_action_mismatch'
  | 'target_inventory_unreadable'
  | 'target_schema_without_journal'
  | 'target_schema_not_initialized'
  | 'journal_target_unexpected_prefix'
  | 'table_content_mismatch'
  | 'unknown_destination_data'
  | 'prior_handoff_detected'
  | 'imported_private_rows'
  | 'inventory_identity_missing'
  | 'inventory_identity_invalid'
  | 'inventory_environment_mismatch'
  | 'inventory_bucket_not_allowed'
  | 'destination_bucket_not_allowed'
  | 'inventory_destination_account_mismatch'
  | 'inventory_destination_bucket_mismatch'
  | 'inventory_destination_project_mismatch';

export type NonProductionBlocker = {
  readonly code: NonProductionBlockerCode;
  readonly count?: number;
  readonly table?: string;
};

export type NonProductionValidationResult = {
  readonly valid: boolean;
  readonly blockers: readonly NonProductionBlocker[];
};

export const NON_PRODUCTION_MEDIA_BUCKET_ALLOWLIST = {
  development: 'sevendays-dev-media',
  'v1-staging': 'sevendays-v1-staging-media',
} as const;

export const NON_PRODUCTION_MEDIA_DEFAULT_CONTENT_TYPE = 'image/jpeg';
export const NON_PRODUCTION_MEDIA_DEFAULT_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const systemCatalog = pgSchema('pg_catalog');
const systemNamespace = systemCatalog.table('pg_namespace', {
  oid: integer('oid').notNull(),
  nspname: text('nspname').notNull(),
});
const systemClass = systemCatalog.table('pg_class', {
  oid: integer('oid').notNull(),
  relnamespace: integer('relnamespace').notNull(),
});
const systemProc = systemCatalog.table('pg_proc', {
  oid: integer('oid').notNull(),
  pronamespace: integer('pronamespace').notNull(),
});
const systemType = systemCatalog.table('pg_type', {
  oid: integer('oid').notNull(),
  typnamespace: integer('typnamespace').notNull(),
  typtype: char('typtype').notNull(),
});
const systemCatalogDb = drizzle.mock();
const publicNamespaceFilter = eq(systemNamespace.nspname, 'public');

export type NonProductionCatalogQueryClient = {
  readonly unsafe: (query: string, params?: readonly unknown[]) => Promise<unknown[]>;
};

export type NonProductionTargetCatalogCounts = {
  readonly relationCount: number;
  readonly functionCount: number;
  readonly typeCount: number;
};

function rowCount(rows: readonly unknown[]): number {
  const first = rows[0];
  if (!first || typeof first !== 'object' || !('count' in first)) return 0;
  return Number(first.count);
}

// Typed Drizzle-built system-catalog query over the already-verified target
// client. No SQL is written here: the query builder emits the statement and
// the caller's read-only wrapper executes it.
export async function readNonProductionTargetCatalogCounts(
  client: NonProductionCatalogQueryClient
): Promise<NonProductionTargetCatalogCounts> {
  const relationQuery = systemCatalogDb
    .select({ count: count() })
    .from(systemClass)
    .innerJoin(systemNamespace, eq(systemClass.relnamespace, systemNamespace.oid))
    .where(publicNamespaceFilter)
    .toSQL();
  const functionQuery = systemCatalogDb
    .select({ count: count() })
    .from(systemProc)
    .innerJoin(systemNamespace, eq(systemProc.pronamespace, systemNamespace.oid))
    .where(publicNamespaceFilter)
    .toSQL();
  const typeQuery = systemCatalogDb
    .select({ count: count() })
    .from(systemType)
    .innerJoin(systemNamespace, eq(systemType.typnamespace, systemNamespace.oid))
    .where(and(publicNamespaceFilter, inArray(systemType.typtype, ['e', 'd', 'c', 'r', 'm'])))
    .toSQL();
  const relationRows = await client.unsafe(relationQuery.sql, relationQuery.params);
  const functionRows = await client.unsafe(functionQuery.sql, functionQuery.params);
  const typeRows = await client.unsafe(typeQuery.sql, typeQuery.params);
  return {
    relationCount: rowCount(relationRows),
    functionCount: rowCount(functionRows),
    typeCount: rowCount(typeRows),
  };
}

export type NonProductionInventoryIdentity = {
  readonly id: string;
  readonly environment: string;
  readonly accountId: string;
  readonly bucket: string;
  readonly projectRef: string;
};

export type NonProductionMediaInventoryEntry = {
  readonly key: string;
  readonly size: number;
  readonly sha256: string;
  readonly contentType?: string | null;
  readonly cacheControl?: string | null;
};

export type NonProductionDirectionInput = {
  readonly environment: NonProductionEnvironment;
  readonly action: string;
  readonly direction: MigrationDirectionBinding;
  readonly observedMedia: ObservedMediaIdentities;
  readonly observedDatabase?: ObservedDatabaseIdentities;
  readonly inventory?: NonProductionInventoryIdentity;
  readonly request?: {
    readonly databaseDestination?: boolean;
    readonly schemaApply?: boolean;
  };
};

export type NonProductionGateContext = {
  readonly action: string;
  readonly environment: NonProductionEnvironment;
  readonly direction: MigrationDirectionBinding;
  readonly inventoryDigest?: string;
  readonly now: Date | string | number;
};

export type NonProductionGateRecord = {
  readonly gate: typeof NON_PRODUCTION_GATE_KIND;
  readonly action: string;
  readonly environment: NonProductionEnvironment;
  readonly recordId: string;
  readonly deadline: string;
  readonly inventoryDigest: string;
  readonly direction: MigrationDirectionBinding;
  readonly approval: {
    readonly status: string;
    readonly approver: string;
    readonly approvedAt: string;
    readonly expiresAt: string;
  };
  readonly backupEvidence: {
    readonly source: readonly string[];
    readonly destination: readonly string[];
  };
};

const GATE_KEYS = [
  'gate',
  'action',
  'environment',
  'recordId',
  'deadline',
  'inventoryDigest',
  'direction',
  'approval',
  'backupEvidence',
] as const;
const APPROVAL_KEYS = ['status', 'approver', 'approvedAt', 'expiresAt'] as const;
const DIRECTION_KEYS = [
  'sourceProjectRef',
  'destinationProjectRef',
  'sourceMedia',
  'destinationMedia',
] as const;
const MEDIA_KEYS = ['accountId', 'bucket'] as const;
const BACKUP_KEYS = ['source', 'destination'] as const;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const ACCOUNT_ID_PATTERN = /^[0-9a-f]{32}$/;
const PROJECT_REF_PATTERN = /^[a-z0-9]{20}$/;
const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isIsoTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    ISO_TIMESTAMP_PATTERN.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

function toEpochMs(value: Date | string | number): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  return Date.parse(value);
}

function exactKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  return (
    Object.keys(record).length === keys.length && keys.every((key) => Object.hasOwn(record, key))
  );
}

function sameMedia(actual: unknown, expected: unknown): boolean {
  return (
    isRecord(actual) &&
    isRecord(expected) &&
    actual.accountId === expected.accountId &&
    actual.bucket === expected.bucket
  );
}

function directionMatches(actual: unknown, expected: unknown): boolean {
  if (!isRecord(actual) || !isRecord(expected)) return false;
  return (
    actual.sourceProjectRef === expected.sourceProjectRef &&
    actual.destinationProjectRef === expected.destinationProjectRef &&
    sameMedia(actual.sourceMedia, expected.sourceMedia) &&
    sameMedia(actual.destinationMedia, expected.destinationMedia)
  );
}

function normalizedMediaHeader(value: unknown, fallback: string): string {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string') {
    throw new TypeError('media inventory header must be a string');
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

export function computeMediaInventoryDigest(
  entries: readonly NonProductionMediaInventoryEntry[]
): string {
  if (!Array.isArray(entries)) {
    throw new TypeError('media inventory entries must be an array');
  }
  const byKey = new Map<string, string>();
  const canonicalEntries: Array<[string, number, string, string, string]> = [];
  for (const entry of entries) {
    if (!isRecord(entry)) {
      throw new TypeError('media inventory entries must be objects with metadata');
    }
    const key = entry.key;
    if (!isNonEmptyString(key)) {
      throw new TypeError('media inventory entry key is invalid');
    }
    const size = entry.size;
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) {
      throw new TypeError('media inventory entry size is invalid');
    }
    const sha256 = entry.sha256;
    if (typeof sha256 !== 'string' || !SHA256_PATTERN.test(sha256)) {
      throw new TypeError('media inventory entry checksum is invalid');
    }
    const contentType = normalizedMediaHeader(
      entry.contentType,
      NON_PRODUCTION_MEDIA_DEFAULT_CONTENT_TYPE
    );
    const cacheControl = normalizedMediaHeader(
      entry.cacheControl,
      NON_PRODUCTION_MEDIA_DEFAULT_CACHE_CONTROL
    );
    const tuple: [string, number, string, string, string] = [
      key,
      size,
      sha256,
      contentType,
      cacheControl,
    ];
    const serialized = JSON.stringify(tuple);
    const existing = byKey.get(key);
    if (existing !== undefined) {
      if (existing !== serialized) {
        throw new TypeError('media inventory entries conflict for the same key');
      }
      continue;
    }
    byKey.set(key, serialized);
    canonicalEntries.push(tuple);
  }
  canonicalEntries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return createHash('sha256').update(JSON.stringify(canonicalEntries)).digest('hex');
}

export type NonProductionContentRow = Readonly<Record<string, string | null>>;
export type NonProductionContentSnapshot = Readonly<
  Partial<Record<V1DbMigrationTable, readonly NonProductionContentRow[]>>
>;

export type NonProductionContentComparison = {
  readonly ok: boolean;
  readonly sourceTableCounts: Readonly<Record<string, number>>;
  readonly targetTableCounts: Readonly<Record<string, number>>;
  readonly sourceTotalRows: number;
  readonly targetTotalRows: number;
  readonly sourceDigest: string;
  readonly targetDigest: string;
  readonly mismatchedTables: readonly V1DbMigrationTable[];
  readonly blockers: readonly NonProductionBlocker[];
};

function canonicalContentRow(row: NonProductionContentRow | undefined): string {
  if (!isRecord(row)) return '[]';
  return JSON.stringify(
    Object.keys(row)
      .sort()
      .map((key) => [key, row[key] === undefined ? null : row[key]])
  );
}

function canonicalContentRows(rows: readonly NonProductionContentRow[] | undefined): string[] {
  return (Array.isArray(rows) ? rows : []).map(canonicalContentRow).sort();
}

export function computeContentSnapshotDigest(snapshot: NonProductionContentSnapshot): string {
  const canonical = V1_DB_MIGRATION_TABLES.map((table) => [
    table,
    canonicalContentRows(snapshot?.[table]),
  ]);
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export function compareContentSnapshots(input: {
  readonly source: NonProductionContentSnapshot;
  readonly target: NonProductionContentSnapshot;
}): NonProductionContentComparison {
  const sourceTableCounts: Record<string, number> = {};
  const targetTableCounts: Record<string, number> = {};
  const mismatchedTables: V1DbMigrationTable[] = [];
  const blockers: NonProductionBlocker[] = [];
  let sourceTotalRows = 0;
  let targetTotalRows = 0;
  for (const table of V1_DB_MIGRATION_TABLES) {
    const sourceRows = canonicalContentRows(input.source?.[table]);
    const targetRows = canonicalContentRows(input.target?.[table]);
    sourceTableCounts[table] = sourceRows.length;
    targetTableCounts[table] = targetRows.length;
    sourceTotalRows += sourceRows.length;
    targetTotalRows += targetRows.length;
    if (
      sourceRows.length !== targetRows.length ||
      sourceRows.some((row, index) => row !== targetRows[index])
    ) {
      mismatchedTables.push(table);
      blockers.push({ code: 'table_content_mismatch', table });
    }
  }
  return {
    ok: mismatchedTables.length === 0,
    sourceTableCounts,
    targetTableCounts,
    sourceTotalRows,
    targetTotalRows,
    sourceDigest: computeContentSnapshotDigest(input.source),
    targetDigest: computeContentSnapshotDigest(input.target),
    mismatchedTables,
    blockers,
  };
}

function validateInventoryAuthority(
  input: NonProductionDirectionInput,
  environment: unknown,
  direction: Record<string, unknown>,
  blockers: NonProductionBlocker[]
): void {
  const allowedBucket =
    environment === 'development' || environment === 'v1-staging'
      ? NON_PRODUCTION_MEDIA_BUCKET_ALLOWLIST[environment]
      : null;
  const destinationMedia = isRecord(direction.destinationMedia) ? direction.destinationMedia : null;
  if (
    allowedBucket &&
    destinationMedia &&
    typeof destinationMedia.bucket === 'string' &&
    destinationMedia.bucket !== allowedBucket
  ) {
    blockers.push({ code: 'destination_bucket_not_allowed' });
  }

  const inventory = input?.inventory;
  if (!isRecord(inventory)) {
    blockers.push({ code: 'inventory_identity_missing' });
    return;
  }
  const { id, environment: inventoryEnvironment, accountId, bucket, projectRef } = inventory;
  if (
    !isNonEmptyString(id) ||
    id !== id.trim() ||
    typeof inventoryEnvironment !== 'string' ||
    typeof accountId !== 'string' ||
    typeof bucket !== 'string' ||
    typeof projectRef !== 'string'
  ) {
    blockers.push({ code: 'inventory_identity_invalid' });
    return;
  }
  if (inventoryEnvironment !== environment) {
    blockers.push({ code: 'inventory_environment_mismatch' });
  }
  if (
    !ACCOUNT_ID_PATTERN.test(accountId) ||
    !PROJECT_REF_PATTERN.test(projectRef) ||
    bucket.trim().length === 0 ||
    bucket !== bucket.trim()
  ) {
    blockers.push({ code: 'inventory_identity_invalid' });
  }
  if (allowedBucket && bucket !== allowedBucket) {
    blockers.push({ code: 'inventory_bucket_not_allowed' });
  }
  if (destinationMedia) {
    if (destinationMedia.accountId !== accountId) {
      blockers.push({ code: 'inventory_destination_account_mismatch' });
    }
    if (destinationMedia.bucket !== bucket) {
      blockers.push({ code: 'inventory_destination_bucket_mismatch' });
    }
  }
  if (direction.destinationProjectRef !== projectRef) {
    blockers.push({ code: 'inventory_destination_project_mismatch' });
  }
}

export function validateNonProductionDirection(
  input: NonProductionDirectionInput
): NonProductionValidationResult {
  const blockers: NonProductionBlocker[] = [];
  const environment = input?.environment;
  const action = typeof input?.action === 'string' ? input.action : '';
  const direction: Record<string, unknown> = isRecord(input?.direction) ? input.direction : {};
  const sourceProjectRef =
    typeof direction.sourceProjectRef === 'string' ? direction.sourceProjectRef : '';
  const destinationProjectRef =
    typeof direction.destinationProjectRef === 'string' ? direction.destinationProjectRef : '';
  const hasObservedDatabase =
    isRecord(input?.observedDatabase) &&
    isRecord(input.observedDatabase.source) &&
    isRecord(input.observedDatabase.destination);

  if (environment === 'development') {
    if (action !== NON_PRODUCTION_MEDIA_ACTION) {
      blockers.push({ code: 'development_database_action_rejected' });
    }
    if (input?.request?.databaseDestination) {
      blockers.push({ code: 'development_database_destination_rejected' });
    }
    if (input?.request?.schemaApply) {
      blockers.push({ code: 'development_schema_apply_rejected' });
    }
    if (!isNonEmptyString(sourceProjectRef) || !isNonEmptyString(destinationProjectRef)) {
      blockers.push({ code: 'project_identity_incomplete' });
    } else if (destinationProjectRef !== sourceProjectRef) {
      // Development is single-project: the retained Teaser project is the
      // sole read-only reference source; no database destination is accepted.
      blockers.push({ code: 'development_database_destination_rejected' });
    }
    if (input?.observedDatabase) {
      const sourceObserved = input.observedDatabase.source;
      const destinationObserved = input.observedDatabase.destination;
      const sourcePooler = parsePoolerProjectRef(
        typeof sourceObserved?.poolerUsername === 'string' ? sourceObserved.poolerUsername : ''
      );
      const destinationPooler = parsePoolerProjectRef(
        typeof destinationObserved?.poolerUsername === 'string'
          ? destinationObserved.poolerUsername
          : ''
      );
      if (!sourcePooler || !destinationPooler) {
        blockers.push({ code: 'database_pooler_username_invalid' });
      }
      if (sourcePooler !== null && sourcePooler !== sourceProjectRef) {
        blockers.push({ code: 'database_source_pin_mismatch' });
      }
      if (destinationPooler !== null && destinationPooler !== sourceProjectRef) {
        blockers.push({ code: 'database_destination_pin_mismatch' });
      }
      let providerMismatches = 0;
      if (sourceObserved?.providerProjectRef !== sourceProjectRef) providerMismatches += 1;
      if (destinationObserved?.providerProjectRef !== sourceProjectRef) providerMismatches += 1;
      if (providerMismatches > 0) {
        blockers.push({ code: 'database_provider_record_mismatch', count: providerMismatches });
      }
    }
  } else if (environment === 'v1-staging') {
    if (action === NON_PRODUCTION_MEDIA_ACTION) {
      if (input?.request?.databaseDestination || input?.request?.schemaApply) {
        blockers.push({ code: 'unsupported_action' });
      }
    } else if (action === NON_PRODUCTION_DATABASE_SCHEMA_ACTION) {
      // Schema bootstrap may target the destination database; it never
      // authorizes content transfer (distinct gate action below).
    } else if (action === NON_PRODUCTION_DATABASE_CONTENT_ACTION) {
      if (input?.request?.schemaApply) {
        blockers.push({ code: 'schema_action_mismatch' });
      }
    } else {
      blockers.push({ code: 'unsupported_action' });
    }
    // Keep the predecessor two-project guard for Staging: same-project and
    // reversed observations remain blocked by validateDatabaseIdentityPin.
    // Database transfer actions require observed database identities (never
    // synthesized) so a caller cannot pass the pin check without an observed
    // connection; the media-only path keeps the Task 5 compatibility default.
    const requiresObservedDatabase =
      action === NON_PRODUCTION_DATABASE_SCHEMA_ACTION ||
      action === NON_PRODUCTION_DATABASE_CONTENT_ACTION;
    if (requiresObservedDatabase && !hasObservedDatabase) {
      blockers.push({ code: 'database_identity_missing' });
    } else {
      const databasePin = { sourceProjectRef, destinationProjectRef };
      const observedDatabase = input?.observedDatabase ?? {
        source: {
          poolerUsername: `postgres.${sourceProjectRef}`,
          providerProjectRef: sourceProjectRef,
        },
        destination: {
          poolerUsername: `postgres.${destinationProjectRef}`,
          providerProjectRef: destinationProjectRef,
        },
      };
      const databaseResult = validateDatabaseIdentityPin({
        pin: databasePin as DatabaseIdentityPin,
        observed: observedDatabase,
      });
      blockers.push(...databaseResult.blockers);
    }
  } else {
    blockers.push({ code: 'gate_environment_mismatch' });
  }

  validateInventoryAuthority(input, environment, direction, blockers);

  const pinSource = direction.sourceMedia as MediaIdentity | undefined;
  const pinDestination = direction.destinationMedia as MediaIdentity | undefined;
  const mediaResult = validateMediaIdentityPin({
    pin: { source: pinSource as MediaIdentity, destination: pinDestination as MediaIdentity },
    observed: (input?.observedMedia ?? {}) as ObservedMediaIdentities,
  });
  blockers.push(...mediaResult.blockers);

  return { valid: blockers.length === 0, blockers };
}

export function validateNonProductionGateRecord(
  record: unknown,
  context: NonProductionGateContext
): NonProductionValidationResult {
  const blockers: NonProductionBlocker[] = [];
  if (record === null || record === undefined) {
    blockers.push({ code: 'gate_not_provided' });
    return { valid: false, blockers };
  }
  if (!isRecord(record)) {
    blockers.push({ code: 'gate_field_invalid' });
    return { valid: false, blockers };
  }

  const nowMs = toEpochMs(context.now);
  if (!exactKeys(record, GATE_KEYS)) {
    blockers.push({ code: 'gate_unexpected_field' });
  }

  if (record.gate === undefined || record.gate === null) {
    blockers.push({ code: 'gate_field_missing' });
  } else if (record.gate !== NON_PRODUCTION_GATE_KIND) {
    if (record.gate === 'U' || record.gate === 'B') {
      blockers.push({ code: 'gate_cross_reuse_rejected' });
    } else if (typeof record.gate === 'string') {
      blockers.push({ code: 'gate_kind_mismatch' });
    } else {
      blockers.push({ code: 'gate_field_invalid' });
    }
  }

  const action = record.action;
  if (action === undefined || action === null) {
    blockers.push({ code: 'gate_field_missing' });
  } else if (!isNonEmptyString(action)) {
    blockers.push({ code: 'gate_field_invalid' });
  } else if (context.environment === 'development' && action !== NON_PRODUCTION_MEDIA_ACTION) {
    blockers.push({ code: 'development_database_action_rejected' });
  } else if (
    context.environment === 'development' &&
    context.action !== NON_PRODUCTION_MEDIA_ACTION
  ) {
    blockers.push({ code: 'development_database_action_rejected' });
  } else if (action !== context.action) {
    blockers.push({
      code:
        context.environment === 'development'
          ? 'development_database_action_rejected'
          : 'gate_action_mismatch',
    });
  } else if (
    context.environment === 'v1-staging' &&
    !(NON_PRODUCTION_TRANSFER_ACTIONS as readonly string[]).includes(action)
  ) {
    blockers.push({ code: 'unsupported_action' });
  }

  if (record.environment === undefined || record.environment === null) {
    blockers.push({ code: 'gate_field_missing' });
  } else if (!isNonEmptyString(record.environment)) {
    blockers.push({ code: 'gate_field_invalid' });
  } else if (record.environment !== context.environment) {
    blockers.push({ code: 'gate_environment_mismatch' });
  }

  if (!isNonEmptyString(record.recordId)) {
    blockers.push({
      code:
        record.recordId === undefined || record.recordId === null
          ? 'gate_field_missing'
          : 'gate_field_invalid',
    });
  }

  if (record.inventoryDigest === undefined || record.inventoryDigest === null) {
    blockers.push({ code: 'gate_field_missing' });
  } else if (
    typeof record.inventoryDigest !== 'string' ||
    !SHA256_PATTERN.test(record.inventoryDigest)
  ) {
    blockers.push({ code: 'gate_field_invalid' });
  } else if (
    context.inventoryDigest !== undefined &&
    record.inventoryDigest !== context.inventoryDigest
  ) {
    blockers.push({ code: 'gate_inventory_mismatch' });
  }

  let approvedAtMs: number | null = null;
  const approval = record.approval;
  if (approval === undefined || approval === null) {
    blockers.push({ code: 'gate_field_missing' });
  } else if (!isRecord(approval)) {
    blockers.push({ code: 'gate_approval_invalid' });
  } else {
    if (!exactKeys(approval, APPROVAL_KEYS)) {
      blockers.push({ code: 'gate_unexpected_field' });
    }
    if (approval.status === undefined || approval.status === null) {
      blockers.push({ code: 'gate_field_missing' });
    } else if (approval.status !== 'approved') {
      blockers.push({ code: 'gate_not_approved' });
    }
    if (!isNonEmptyString(approval.approver)) {
      blockers.push({ code: 'gate_approval_invalid' });
    }
    if (!isIsoTimestamp(approval.approvedAt) || !isIsoTimestamp(approval.expiresAt)) {
      blockers.push({ code: 'gate_approval_invalid' });
    } else {
      approvedAtMs = Date.parse(approval.approvedAt);
      const expiresAtMs = Date.parse(approval.expiresAt);
      if (approvedAtMs > nowMs) {
        blockers.push({ code: 'gate_approval_in_future' });
      }
      if (expiresAtMs <= approvedAtMs) {
        blockers.push({ code: 'gate_approval_invalid' });
      } else if (nowMs >= expiresAtMs) {
        blockers.push({ code: 'approval_expired' });
      }
    }
  }

  if (record.deadline === undefined || record.deadline === null) {
    blockers.push({ code: 'gate_field_missing' });
  } else if (!isIsoTimestamp(record.deadline)) {
    blockers.push({ code: 'gate_field_invalid' });
  } else {
    const deadlineMs = Date.parse(record.deadline);
    if (approvedAtMs !== null && deadlineMs <= approvedAtMs) {
      blockers.push({ code: 'gate_deadline_invalid' });
    }
    if (nowMs >= deadlineMs) {
      blockers.push({ code: 'gate_expired' });
    }
  }

  const direction = record.direction;
  if (direction === undefined || direction === null) {
    blockers.push({ code: 'gate_field_missing' });
  } else if (!isRecord(direction) || !exactKeys(direction, DIRECTION_KEYS)) {
    blockers.push({ code: 'gate_field_invalid' });
  } else {
    const validMediaIdentity = (value: unknown): boolean =>
      isRecord(value) &&
      exactKeys(value, MEDIA_KEYS) &&
      isNonEmptyString(value.accountId) &&
      isNonEmptyString(value.bucket);
    const destinationMedia = isRecord(direction.destinationMedia)
      ? direction.destinationMedia
      : null;
    const gateDestinationBucket =
      destinationMedia && typeof destinationMedia.bucket === 'string'
        ? destinationMedia.bucket
        : null;
    const allowedBucket =
      context.environment === 'development' || context.environment === 'v1-staging'
        ? NON_PRODUCTION_MEDIA_BUCKET_ALLOWLIST[context.environment]
        : null;
    if (
      !isNonEmptyString(direction.sourceProjectRef) ||
      !isNonEmptyString(direction.destinationProjectRef) ||
      !validMediaIdentity(direction.sourceMedia) ||
      !validMediaIdentity(direction.destinationMedia)
    ) {
      blockers.push({ code: 'gate_field_invalid' });
    } else if (!directionMatches(direction, context.direction)) {
      blockers.push({ code: 'gate_direction_mismatch' });
      if (allowedBucket && gateDestinationBucket !== allowedBucket) {
        blockers.push({ code: 'destination_bucket_not_allowed' });
      }
    } else if (allowedBucket && gateDestinationBucket !== allowedBucket) {
      blockers.push({ code: 'destination_bucket_not_allowed' });
    }
  }

  const backupEvidence = record.backupEvidence;
  if (backupEvidence === undefined || backupEvidence === null) {
    blockers.push({ code: 'gate_field_missing' });
  } else if (
    !isRecord(backupEvidence) ||
    !exactKeys(backupEvidence, BACKUP_KEYS) ||
    !Array.isArray(backupEvidence.source) ||
    backupEvidence.source.length === 0 ||
    !backupEvidence.source.every(isNonEmptyString) ||
    !Array.isArray(backupEvidence.destination) ||
    !backupEvidence.destination.every(isNonEmptyString)
  ) {
    blockers.push({ code: 'gate_evidence_missing' });
  }

  return { valid: blockers.length === 0, blockers };
}
