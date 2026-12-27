// Non-production transfer policy (Task 5 media reconciliation; Task 6 extends
// it for the Staging content carry). Pure policy: no database connections, no
// environment reads, no I/O. Every input is a structured snapshot supplied by
// the caller; every result contains blockers only (never keys, project refs,
// account IDs, buckets, credentials or other operational values).
import { createHash } from 'node:crypto';
import type {
  DatabaseIdentityPin,
  MediaIdentity,
  MigrationDirectionBinding,
  ObservedDatabaseIdentities,
  ObservedMediaIdentities,
  V1DbMigrationBlockerCode,
} from './v1-db-migration-plan.js';

// Node 24 runs this erasable TypeScript source directly; the built package
// keeps the normal .js relative specifier. Both resolve the same predecessor
// guard module without changing the repository tsconfig.
type PlanModule = typeof import('./v1-db-migration-plan.js');
async function loadPlanModule(): Promise<PlanModule> {
  const candidates = import.meta.url.endsWith('.ts')
    ? ['./v1-db-migration-plan.ts', './v1-db-migration-plan.js']
    : ['./v1-db-migration-plan.js', './v1-db-migration-plan.ts'];
  let lastError: unknown = null;
  for (const relative of candidates) {
    try {
      const url = new URL(relative, import.meta.url);
      return (await import(/* @vite-ignore */ url.href)) as PlanModule;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
const plan = await loadPlanModule();

export const NON_PRODUCTION_GATE_KIND = 'non_production_transfer' as const;
export const NON_PRODUCTION_MEDIA_ACTION = 'media-reconcile' as const;
export const NON_PRODUCTION_ENVIRONMENTS = ['development', 'v1-staging'] as const;

export type NonProductionEnvironment = (typeof NON_PRODUCTION_ENVIRONMENTS)[number];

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
  | 'project_identity_incomplete';

export type NonProductionBlocker = {
  readonly code: NonProductionBlockerCode;
  readonly count?: number;
  readonly table?: string;
};

export type NonProductionValidationResult = {
  readonly valid: boolean;
  readonly blockers: readonly NonProductionBlocker[];
};

export type NonProductionDirectionInput = {
  readonly environment: NonProductionEnvironment;
  readonly action: string;
  readonly direction: MigrationDirectionBinding;
  readonly observedMedia: ObservedMediaIdentities;
  readonly observedDatabase?: ObservedDatabaseIdentities;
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

export function computeMediaInventoryDigest(keys: readonly string[]): string {
  const canonical = [...new Set(keys)].sort();
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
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
      const sourcePooler = plan.parsePoolerProjectRef(
        typeof sourceObserved?.poolerUsername === 'string' ? sourceObserved.poolerUsername : ''
      );
      const destinationPooler = plan.parsePoolerProjectRef(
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
    if (action !== NON_PRODUCTION_MEDIA_ACTION) {
      blockers.push({ code: 'unsupported_action' });
    }
    if (input?.request?.databaseDestination || input?.request?.schemaApply) {
      blockers.push({ code: 'unsupported_action' });
    }
    // Keep the predecessor two-project guard for Staging: same-project and
    // reversed observations remain blocked by validateDatabaseIdentityPin.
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
    const databaseResult = plan.validateDatabaseIdentityPin({
      pin: databasePin as DatabaseIdentityPin,
      observed: observedDatabase,
    });
    blockers.push(...databaseResult.blockers);
  } else {
    blockers.push({ code: 'gate_environment_mismatch' });
  }

  const pinSource = direction.sourceMedia as MediaIdentity | undefined;
  const pinDestination = direction.destinationMedia as MediaIdentity | undefined;
  const mediaResult = plan.validateMediaIdentityPin({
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
  } else if (action !== context.action) {
    blockers.push({
      code:
        context.environment === 'development'
          ? 'development_database_action_rejected'
          : 'gate_action_mismatch',
    });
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
    if (
      !isNonEmptyString(direction.sourceProjectRef) ||
      !isNonEmptyString(direction.destinationProjectRef) ||
      !validMediaIdentity(direction.sourceMedia) ||
      !validMediaIdentity(direction.destinationMedia)
    ) {
      blockers.push({ code: 'gate_field_invalid' });
    } else if (!directionMatches(direction, context.direction)) {
      blockers.push({ code: 'gate_direction_mismatch' });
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
