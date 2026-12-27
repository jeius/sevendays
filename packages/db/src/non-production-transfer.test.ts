import { describe, expect, it } from 'vitest';
import {
  compareContentSnapshots,
  computeContentSnapshotDigest,
  computeMediaInventoryDigest,
  NON_PRODUCTION_DATABASE_CONTENT_ACTION,
  NON_PRODUCTION_DATABASE_SCHEMA_ACTION,
  NON_PRODUCTION_GATE_KIND,
  NON_PRODUCTION_MEDIA_ACTION,
  NON_PRODUCTION_TRANSFER_ACTIONS,
  type NonProductionContentSnapshot,
  type NonProductionDirectionInput,
  type NonProductionEnvironment,
  type NonProductionMediaInventoryEntry,
  validateNonProductionDirection,
  validateNonProductionGateRecord,
} from './non-production-transfer.js';
import type { MigrationDirectionBinding } from './v1-db-migration-plan.js';

const SOURCE_PROJECT = 'teaserprojectref0001';
const DESTINATION_PROJECT = 'stagingprojectref001';
const SECOND_DESTINATION_PROJECT = 'thirdprojectref00001';
const SOURCE_MEDIA = {
  accountId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  bucket: 'sevendays-media-teaser',
};
const DEV_DESTINATION_MEDIA = {
  accountId: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  bucket: 'sevendays-dev-media',
};
const STAGING_DESTINATION_MEDIA = {
  accountId: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  bucket: 'sevendays-v1-staging-media',
};
const NOW = '2026-12-27T10:30:00.000Z';

function destinationMediaFor(environment: NonProductionEnvironment) {
  return environment === 'development' ? DEV_DESTINATION_MEDIA : STAGING_DESTINATION_MEDIA;
}

function inventoryIdentityFor(environment: NonProductionEnvironment) {
  if (environment === 'development') {
    return {
      id: 'synthetic-inventory-development-001',
      environment: 'development',
      accountId: DEV_DESTINATION_MEDIA.accountId,
      bucket: DEV_DESTINATION_MEDIA.bucket,
      projectRef: SOURCE_PROJECT,
    };
  }
  return {
    id: 'synthetic-inventory-v1-staging-001',
    environment: 'v1-staging',
    accountId: STAGING_DESTINATION_MEDIA.accountId,
    bucket: STAGING_DESTINATION_MEDIA.bucket,
    projectRef: DESTINATION_PROJECT,
  };
}

function developmentDirection(): MigrationDirectionBinding {
  return {
    sourceProjectRef: SOURCE_PROJECT,
    destinationProjectRef: SOURCE_PROJECT,
    sourceMedia: { ...SOURCE_MEDIA },
    destinationMedia: { ...DEV_DESTINATION_MEDIA },
  };
}

function stagingDirection(): MigrationDirectionBinding {
  return {
    sourceProjectRef: SOURCE_PROJECT,
    destinationProjectRef: DESTINATION_PROJECT,
    sourceMedia: { ...SOURCE_MEDIA },
    destinationMedia: { ...STAGING_DESTINATION_MEDIA },
  };
}

function observedMedia(environment: NonProductionEnvironment = 'development') {
  return {
    source: { ...SOURCE_MEDIA },
    destination: { ...destinationMediaFor(environment) },
  };
}

function observedDevelopmentDatabase() {
  return {
    source: { poolerUsername: `postgres.${SOURCE_PROJECT}`, providerProjectRef: SOURCE_PROJECT },
    destination: {
      poolerUsername: `postgres.${SOURCE_PROJECT}`,
      providerProjectRef: SOURCE_PROJECT,
    },
  };
}

function observedStagingDatabase() {
  return {
    source: { poolerUsername: `postgres.${SOURCE_PROJECT}`, providerProjectRef: SOURCE_PROJECT },
    destination: {
      poolerUsername: `postgres.${DESTINATION_PROJECT}`,
      providerProjectRef: DESTINATION_PROJECT,
    },
  };
}

function observedDatabase(environment: NonProductionEnvironment) {
  return environment === 'development' ? observedDevelopmentDatabase() : observedStagingDatabase();
}

type DirectionInputWithInventory = NonProductionDirectionInput & {
  readonly inventory?: unknown;
};

function directionInput(
  environment: NonProductionEnvironment,
  overrides: Partial<DirectionInputWithInventory> = {}
): DirectionInputWithInventory {
  return {
    environment,
    action: NON_PRODUCTION_MEDIA_ACTION,
    direction: environment === 'development' ? developmentDirection() : stagingDirection(),
    observedMedia: observedMedia(environment),
    observedDatabase: observedDatabase(environment),
    inventory: inventoryIdentityFor(environment),
    ...overrides,
  };
}

function sampleMediaEntries(): NonProductionMediaInventoryEntry[] {
  return [
    {
      key: 'gallery/key-a.jpg',
      size: 12,
      sha256: '1'.repeat(64),
      contentType: 'image/jpeg',
      cacheControl: 'public, max-age=31536000, immutable',
    },
    {
      key: 'brand/key-b.png',
      size: 34,
      sha256: '2'.repeat(64),
      contentType: 'image/png',
      cacheControl: 'public, max-age=31536000, immutable',
    },
  ];
}

function sampleMediaDigest() {
  return computeMediaInventoryDigest(sampleMediaEntries());
}

function gateRecord(
  environment: NonProductionEnvironment = 'development',
  overrides: Record<string, unknown> = {}
) {
  const direction = environment === 'development' ? developmentDirection() : stagingDirection();
  return {
    gate: NON_PRODUCTION_GATE_KIND,
    action: NON_PRODUCTION_MEDIA_ACTION,
    environment,
    recordId: 'nonprod-transfer-record-0001',
    deadline: '2026-12-27T12:00:00.000Z',
    inventoryDigest: sampleMediaDigest(),
    direction,
    approval: {
      status: 'approved',
      approver: 'jeius',
      approvedAt: '2026-12-27T09:30:00.000Z',
      expiresAt: '2026-12-27T11:30:00.000Z',
    },
    backupEvidence: {
      source: ['evidence/backup-source'],
      destination: ['evidence/backup-destination'],
    },
    ...overrides,
  };
}

function gateContext(
  environment: NonProductionEnvironment = 'development',
  overrides: Record<string, unknown> = {}
) {
  return {
    action: NON_PRODUCTION_MEDIA_ACTION,
    environment,
    direction: environment === 'development' ? developmentDirection() : stagingDirection(),
    inventoryDigest: sampleMediaDigest(),
    now: NOW,
    ...overrides,
  };
}

function codes(result: { blockers: readonly { code: string }[] }): string[] {
  return result.blockers.map((blocker) => blocker.code);
}

describe('non-production direction policy', () => {
  it('accepts Development media-only single-project mode with distinct storage identities', () => {
    const result = validateNonProductionDirection(directionInput('development'));
    expect(result.valid).toBe(true);
    expect(result.blockers).toEqual([]);
  });

  it('accepts Staging with distinct project and storage identities', () => {
    const result = validateNonProductionDirection(directionInput('v1-staging'));
    expect(result.valid).toBe(true);
    expect(result.blockers).toEqual([]);
  });

  it('rejects a missing, malformed, or cross-environment pinned inventory identity', () => {
    const missing = directionInput('development', { inventory: undefined });
    expect(codes(validateNonProductionDirection(missing))).toContain('inventory_identity_missing');

    const malformed = directionInput('development', {
      inventory: {
        id: '',
        environment: 'development',
        accountId: 'acct-short',
        bucket: DEV_DESTINATION_MEDIA.bucket,
        projectRef: 'short',
      },
    });
    expect(codes(validateNonProductionDirection(malformed))).toContain(
      'inventory_identity_invalid'
    );

    const wrongEnvironment = directionInput('development', {
      inventory: inventoryIdentityFor('v1-staging'),
    });
    expect(codes(validateNonProductionDirection(wrongEnvironment))).toContain(
      'inventory_environment_mismatch'
    );
  });

  it('enforces the environment bucket allowlist and inventory destination pins', () => {
    const stagingWrongBucket = directionInput('v1-staging', {
      direction: {
        ...stagingDirection(),
        destinationMedia: { ...DEV_DESTINATION_MEDIA },
      },
      observedMedia: {
        source: { ...SOURCE_MEDIA },
        destination: { ...DEV_DESTINATION_MEDIA },
      },
      inventory: inventoryIdentityFor('v1-staging'),
    });
    expect(codes(validateNonProductionDirection(stagingWrongBucket))).toEqual(
      expect.arrayContaining([
        'destination_bucket_not_allowed',
        'inventory_destination_bucket_mismatch',
      ])
    );

    const developmentWrongBucket = directionInput('development', {
      direction: {
        ...developmentDirection(),
        destinationMedia: { ...STAGING_DESTINATION_MEDIA },
      },
      observedMedia: {
        source: { ...SOURCE_MEDIA },
        destination: { ...STAGING_DESTINATION_MEDIA },
      },
      inventory: inventoryIdentityFor('development'),
    });
    expect(codes(validateNonProductionDirection(developmentWrongBucket))).toEqual(
      expect.arrayContaining([
        'destination_bucket_not_allowed',
        'inventory_destination_bucket_mismatch',
      ])
    );

    const inventoryWrongBucket = directionInput('development', {
      inventory: {
        ...inventoryIdentityFor('development'),
        bucket: STAGING_DESTINATION_MEDIA.bucket,
      },
    });
    expect(codes(validateNonProductionDirection(inventoryWrongBucket))).toContain(
      'inventory_bucket_not_allowed'
    );

    const driftedDestinationMedia = {
      accountId: 'cccccccccccccccccccccccccccccccc',
      bucket: STAGING_DESTINATION_MEDIA.bucket,
    };
    const accountDrift = directionInput('v1-staging', {
      direction: { ...stagingDirection(), destinationMedia: driftedDestinationMedia },
      observedMedia: {
        source: { ...SOURCE_MEDIA },
        destination: { ...driftedDestinationMedia },
      },
    });
    expect(codes(validateNonProductionDirection(accountDrift))).toContain(
      'inventory_destination_account_mismatch'
    );

    const projectDrift = directionInput('v1-staging', {
      direction: { ...stagingDirection(), destinationProjectRef: SECOND_DESTINATION_PROJECT },
      observedDatabase: {
        source: observedDatabase('v1-staging').source,
        destination: {
          poolerUsername: `postgres.${SECOND_DESTINATION_PROJECT}`,
          providerProjectRef: SECOND_DESTINATION_PROJECT,
        },
      },
    });
    expect(codes(validateNonProductionDirection(projectDrift))).toContain(
      'inventory_destination_project_mismatch'
    );

    const developmentProjectDrift = directionInput('development', {
      inventory: {
        ...inventoryIdentityFor('development'),
        projectRef: DESTINATION_PROJECT,
      },
    });
    expect(codes(validateNonProductionDirection(developmentProjectDrift))).toContain(
      'inventory_destination_project_mismatch'
    );
  });

  it('rejects a non-pooler Development observed database username', () => {
    const input = directionInput('development', {
      observedDatabase: {
        source: { poolerUsername: 'postgres', providerProjectRef: SOURCE_PROJECT },
        destination: { poolerUsername: 'postgres', providerProjectRef: SOURCE_PROJECT },
      },
    });
    expect(codes(validateNonProductionDirection(input))).toContain(
      'database_pooler_username_invalid'
    );
  });

  it('rejects a Development database destination or schema/DB request', () => {
    const distinctProject = directionInput('development', {
      direction: { ...developmentDirection(), destinationProjectRef: DESTINATION_PROJECT },
    });
    expect(codes(validateNonProductionDirection(distinctProject))).toContain(
      'development_database_destination_rejected'
    );

    for (const action of ['db-carry', 'db-apply', 'schema-upgrade']) {
      const dbAction = directionInput('development', { action });
      expect(codes(validateNonProductionDirection(dbAction))).toContain(
        'development_database_action_rejected'
      );
    }

    const schemaRequest = directionInput('development', {
      request: { schemaApply: true },
    });
    expect(codes(validateNonProductionDirection(schemaRequest))).toContain(
      'development_schema_apply_rejected'
    );

    const databaseDestinationRequest = directionInput('development', {
      request: { databaseDestination: true },
    });
    expect(codes(validateNonProductionDirection(databaseDestinationRequest))).toContain(
      'development_database_destination_rejected'
    );
  });

  it('keeps the predecessor same-project rejection for Staging', () => {
    const sameProject = directionInput('v1-staging', {
      direction: { ...stagingDirection(), destinationProjectRef: SOURCE_PROJECT },
    });
    expect(codes(validateNonProductionDirection(sameProject))).toContain('database_same_project');

    const reversedObserved = directionInput('v1-staging', {
      observedDatabase: {
        source: {
          poolerUsername: `postgres.${DESTINATION_PROJECT}`,
          providerProjectRef: DESTINATION_PROJECT,
        },
        destination: {
          poolerUsername: `postgres.${SOURCE_PROJECT}`,
          providerProjectRef: SOURCE_PROJECT,
        },
      },
    });
    expect(codes(validateNonProductionDirection(reversedObserved))).toContain(
      'database_direction_reversed'
    );
  });

  it('rejects same storage, swapped endpoints, and cross-bucket pin mismatches', () => {
    const sameStorage = directionInput('development', {
      direction: { ...developmentDirection(), destinationMedia: { ...SOURCE_MEDIA } },
    });
    expect(codes(validateNonProductionDirection(sameStorage))).toContain('media_same_identity');

    const swapped = directionInput('development', {
      observedMedia: {
        source: { ...DEV_DESTINATION_MEDIA },
        destination: { ...SOURCE_MEDIA },
      },
    });
    expect(codes(validateNonProductionDirection(swapped))).toContain('media_direction_reversed');

    const crossBucketSource = directionInput('development', {
      observedMedia: {
        source: { ...SOURCE_MEDIA, bucket: 'sevendays-wrong-source' },
        destination: { ...DEV_DESTINATION_MEDIA },
      },
    });
    expect(codes(validateNonProductionDirection(crossBucketSource))).toContain(
      'media_source_pin_mismatch'
    );

    const crossBucketDestination = directionInput('v1-staging', {
      observedMedia: {
        source: { ...SOURCE_MEDIA },
        destination: { ...STAGING_DESTINATION_MEDIA, bucket: 'sevendays-wrong-target' },
      },
    });
    expect(codes(validateNonProductionDirection(crossBucketDestination))).toContain(
      'media_destination_pin_mismatch'
    );

    const incomplete = directionInput('development', {
      observedMedia: {
        source: { accountId: '', bucket: '' },
        destination: { ...DEV_DESTINATION_MEDIA },
      },
    });
    expect(codes(validateNonProductionDirection(incomplete))).toContain(
      'media_identity_incomplete'
    );
  });
});

describe('media inventory digest', () => {
  it('is deterministic over entries and binds identity, size, checksum, and normalized headers', () => {
    const base = sampleMediaEntries();
    const reordered = [...base].reverse().concat(base[0] ? [base[0]] : []);
    const first = computeMediaInventoryDigest(reordered);
    const second = computeMediaInventoryDigest(base);
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);

    const firstEntry = base[0];
    expect(firstEntry).toBeDefined();
    if (!firstEntry) return;
    const variants = [
      { ...firstEntry, key: 'gallery/key-changed.jpg' },
      { ...firstEntry, size: firstEntry.size + 1 },
      { ...firstEntry, sha256: '3'.repeat(64) },
      { ...firstEntry, contentType: 'image/webp' },
      { ...firstEntry, cacheControl: 'public, max-age=60' },
    ];
    for (const variant of variants) {
      expect(
        computeMediaInventoryDigest([variant, base[1] as NonProductionMediaInventoryEntry])
      ).not.toBe(second);
    }
  });

  it('normalizes missing or padded headers before hashing', () => {
    const defaults = computeMediaInventoryDigest([
      {
        key: 'gallery/key-a.jpg',
        size: 7,
        sha256: '4'.repeat(64),
        contentType: null,
        cacheControl: null,
      },
    ]);
    const explicit = computeMediaInventoryDigest([
      {
        key: 'gallery/key-a.jpg',
        size: 7,
        sha256: '4'.repeat(64),
        contentType: 'image/jpeg',
        cacheControl: 'public, max-age=31536000, immutable',
      },
    ]);
    const padded = computeMediaInventoryDigest([
      {
        key: 'gallery/key-a.jpg',
        size: 7,
        sha256: '4'.repeat(64),
        contentType: ' image/jpeg ',
        cacheControl: ' public, max-age=31536000, immutable ',
      },
    ]);
    expect(defaults).toBe(explicit);
    expect(padded).toBe(explicit);
    expect(
      computeMediaInventoryDigest([
        {
          key: 'gallery/key-a.jpg',
          size: 7,
          sha256: '4'.repeat(64),
          contentType: 'image/jpeg',
          cacheControl: 'public, max-age=60',
        },
      ])
    ).not.toBe(explicit);
  });

  it('rejects a key-only legacy digest input', () => {
    expect(() =>
      computeMediaInventoryDigest([
        'gallery/a.jpg',
      ] as unknown as NonProductionMediaInventoryEntry[])
    ).toThrow(/media inventory/i);
  });
});

describe('non-production gate record', () => {
  it('accepts a fresh Development or Staging record bound to the exact transfer', () => {
    expect(
      validateNonProductionGateRecord(gateRecord('development'), gateContext('development'))
    ).toEqual({ valid: true, blockers: [] });
    expect(
      validateNonProductionGateRecord(gateRecord('v1-staging'), gateContext('v1-staging'))
    ).toEqual({ valid: true, blockers: [] });
  });

  it('rejects the other environment bucket even when gate record and context agree', () => {
    const wrongDirection = {
      ...stagingDirection(),
      destinationMedia: { ...DEV_DESTINATION_MEDIA },
    };
    const record = gateRecord('v1-staging', { direction: wrongDirection });
    const context = gateContext('v1-staging', { direction: wrongDirection });
    expect(codes(validateNonProductionGateRecord(record, context))).toContain(
      'destination_bucket_not_allowed'
    );
  });

  it('accepts an empty destination backup list when source backup evidence exists', () => {
    const record = gateRecord('development', {
      backupEvidence: { source: ['evidence/backup-source'], destination: [] },
    });
    expect(validateNonProductionGateRecord(record, gateContext('development')).valid).toBe(true);
  });

  it('rejects missing, malformed, reused, and cross-kind gate records', () => {
    const context = gateContext('development');
    expect(codes(validateNonProductionGateRecord(null, context))).toContain('gate_not_provided');
    expect(codes(validateNonProductionGateRecord('nope', context))).toContain('gate_field_invalid');

    const oldGateB = gateRecord('development', { gate: 'B' });
    expect(codes(validateNonProductionGateRecord(oldGateB, context))).toContain(
      'gate_cross_reuse_rejected'
    );

    const unknownKind = gateRecord('development', { gate: 'other_control' });
    expect(codes(validateNonProductionGateRecord(unknownKind, context))).toContain(
      'gate_kind_mismatch'
    );

    const unexpectedField = gateRecord('development', { databaseDestination: 'dest' });
    expect(codes(validateNonProductionGateRecord(unexpectedField, context))).toContain(
      'gate_unexpected_field'
    );
  });

  it('rejects a gate record reused for another action, environment, or old gate file', () => {
    const context = gateContext('development');
    expect(
      codes(validateNonProductionGateRecord(gateRecord('development', { gate: 'B' }), context))
    ).toContain('gate_cross_reuse_rejected');
    expect(codes(validateNonProductionGateRecord(gateRecord('v1-staging'), context))).toContain(
      'gate_environment_mismatch'
    );
    expect(
      codes(
        validateNonProductionGateRecord(gateRecord('development', { action: 'db-apply' }), context)
      )
    ).toContain('development_database_action_rejected');
  });

  it('rejects action, environment, direction, and inventory digest mismatches', () => {
    const devContext = gateContext('development');

    const dbAction = gateRecord('development', { action: 'db-carry' });
    expect(codes(validateNonProductionGateRecord(dbAction, devContext))).toContain(
      'development_database_action_rejected'
    );

    const stagingContext = gateContext('v1-staging');
    const wrongAction = gateRecord('v1-staging', { action: 'database-import' });
    expect(codes(validateNonProductionGateRecord(wrongAction, stagingContext))).toContain(
      'gate_action_mismatch'
    );

    const wrongEnvironment = gateRecord('v1-staging');
    expect(codes(validateNonProductionGateRecord(wrongEnvironment, devContext))).toContain(
      'gate_environment_mismatch'
    );

    const wrongDirection = gateRecord('development', {
      direction: {
        ...developmentDirection(),
        destinationMedia: { ...DEV_DESTINATION_MEDIA, bucket: 'sevendays-other-media' },
      },
    });
    expect(codes(validateNonProductionGateRecord(wrongDirection, devContext))).toContain(
      'gate_direction_mismatch'
    );

    const staleInventory = gateRecord('development', {
      inventoryDigest: computeMediaInventoryDigest([
        {
          key: 'gallery/changed.jpg',
          size: 1,
          sha256: '5'.repeat(64),
          contentType: 'image/jpeg',
          cacheControl: 'public, max-age=31536000, immutable',
        },
      ]),
    });
    expect(codes(validateNonProductionGateRecord(staleInventory, devContext))).toContain(
      'gate_inventory_mismatch'
    );
  });

  it('rejects expired, future, and malformed approval or deadline timestamps', () => {
    const context = gateContext('development');

    const expiredDeadline = gateRecord('development', {
      deadline: '2026-12-27T10:00:00.000Z',
    });
    expect(codes(validateNonProductionGateRecord(expiredDeadline, context))).toContain(
      'gate_expired'
    );

    const expiredApproval = gateRecord('development', {
      approval: {
        status: 'approved',
        approver: 'jeius',
        approvedAt: '2026-12-27T08:00:00.000Z',
        expiresAt: '2026-12-27T10:15:00.000Z',
      },
    });
    expect(codes(validateNonProductionGateRecord(expiredApproval, context))).toContain(
      'approval_expired'
    );

    const futureApproval = gateRecord('development', {
      approval: {
        status: 'approved',
        approver: 'jeius',
        approvedAt: '2026-12-27T11:00:00.000Z',
        expiresAt: '2026-12-27T11:30:00.000Z',
      },
      deadline: '2026-12-27T12:00:00.000Z',
    });
    expect(codes(validateNonProductionGateRecord(futureApproval, context))).toContain(
      'gate_approval_in_future'
    );

    const invertedDeadline = gateRecord('development', {
      deadline: '2026-12-27T09:00:00.000Z',
    });
    expect(codes(validateNonProductionGateRecord(invertedDeadline, context))).toContain(
      'gate_deadline_invalid'
    );

    const malformedApproval = gateRecord('development', {
      approval: {
        status: 'approved',
        approver: 'jeius',
        approvedAt: 'not-a-date',
        expiresAt: 'also-not-a-date',
      },
    });
    expect(codes(validateNonProductionGateRecord(malformedApproval, context))).toContain(
      'gate_approval_invalid'
    );
  });

  it('rejects missing or pending approval and missing backup evidence', () => {
    const context = gateContext('development');

    const missingApproval = gateRecord('development');
    delete (missingApproval as Record<string, unknown>).approval;
    expect(codes(validateNonProductionGateRecord(missingApproval, context))).toContain(
      'gate_field_missing'
    );

    const pending = gateRecord('development', {
      approval: {
        status: 'pending',
        approver: 'jeius',
        approvedAt: '2026-12-27T09:30:00.000Z',
        expiresAt: '2026-12-27T11:30:00.000Z',
      },
    });
    expect(codes(validateNonProductionGateRecord(pending, context))).toContain('gate_not_approved');

    const noApprover = gateRecord('development', {
      approval: {
        status: 'approved',
        approver: '',
        approvedAt: '2026-12-27T09:30:00.000Z',
        expiresAt: '2026-12-27T11:30:00.000Z',
      },
    });
    expect(codes(validateNonProductionGateRecord(noApprover, context))).toContain(
      'gate_approval_invalid'
    );

    const noSourceEvidence = gateRecord('development', {
      backupEvidence: { source: [], destination: ['evidence/backup-destination'] },
    });
    expect(codes(validateNonProductionGateRecord(noSourceEvidence, context))).toContain(
      'gate_evidence_missing'
    );

    const blankEvidence = gateRecord('development', {
      backupEvidence: { source: [''], destination: ['evidence/backup-destination'] },
    });
    expect(codes(validateNonProductionGateRecord(blankEvidence, context))).toContain(
      'gate_evidence_missing'
    );
  });

  it('can defer the inventory digest equality check before inventory enumeration', () => {
    const staleInventory = gateRecord('development', {
      inventoryDigest: computeMediaInventoryDigest([
        {
          key: 'gallery/changed.jpg',
          size: 1,
          sha256: '6'.repeat(64),
          contentType: 'image/jpeg',
          cacheControl: 'public, max-age=31536000, immutable',
        },
      ]),
    });
    const result = validateNonProductionGateRecord(staleInventory, {
      ...gateContext('development'),
      inventoryDigest: undefined,
    });
    expect(result.valid).toBe(true);
  });
});

describe('non-production database transfer policy', () => {
  it('exposes distinct schema and content actions and rejects them for Development', () => {
    expect(NON_PRODUCTION_MEDIA_ACTION).toBe('media-reconcile');
    expect(NON_PRODUCTION_DATABASE_SCHEMA_ACTION).toBe('database-schema-upgrade');
    expect(NON_PRODUCTION_DATABASE_CONTENT_ACTION).toBe('database-content-import');
    expect(new Set(NON_PRODUCTION_TRANSFER_ACTIONS).size).toBe(3);

    for (const action of [
      NON_PRODUCTION_DATABASE_SCHEMA_ACTION,
      NON_PRODUCTION_DATABASE_CONTENT_ACTION,
    ]) {
      const dev = directionInput('development', { action });
      expect(codes(validateNonProductionDirection(dev))).toContain(
        'development_database_action_rejected'
      );
    }

    const contentInDev = directionInput('development', {
      action: NON_PRODUCTION_DATABASE_CONTENT_ACTION,
      request: { databaseDestination: true },
    });
    expect(codes(validateNonProductionDirection(contentInDev))).toContain(
      'development_database_destination_rejected'
    );
  });

  it('accepts Staging database actions with observed identities and rejects schema state mixing', () => {
    const schema = validateNonProductionDirection(
      directionInput('v1-staging', {
        action: NON_PRODUCTION_DATABASE_SCHEMA_ACTION,
        request: { databaseDestination: true, schemaApply: true },
      })
    );
    expect(schema).toEqual({ valid: true, blockers: [] });

    const content = validateNonProductionDirection(
      directionInput('v1-staging', {
        action: NON_PRODUCTION_DATABASE_CONTENT_ACTION,
        request: { databaseDestination: true },
      })
    );
    expect(content).toEqual({ valid: true, blockers: [] });

    const contentWithSchema = directionInput('v1-staging', {
      action: NON_PRODUCTION_DATABASE_CONTENT_ACTION,
      request: { schemaApply: true },
    });
    expect(codes(validateNonProductionDirection(contentWithSchema))).toContain(
      'schema_action_mismatch'
    );

    const mediaWithDatabase = directionInput('v1-staging', {
      request: { databaseDestination: true },
    });
    expect(codes(validateNonProductionDirection(mediaWithDatabase))).toContain(
      'unsupported_action'
    );

    const unknown = directionInput('v1-staging', { action: 'carry-content' });
    expect(codes(validateNonProductionDirection(unknown))).toContain('unsupported_action');
  });

  it('requires observed database identities for Staging and keeps same/reversed guards', () => {
    const missingObserved = {
      environment: 'v1-staging' as const,
      action: NON_PRODUCTION_DATABASE_CONTENT_ACTION,
      direction: stagingDirection(),
      observedMedia: observedMedia('v1-staging'),
      inventory: inventoryIdentityFor('v1-staging'),
      request: { databaseDestination: true },
    };
    expect(codes(validateNonProductionDirection(missingObserved))).toContain(
      'database_identity_missing'
    );

    const same = directionInput('v1-staging', {
      action: NON_PRODUCTION_DATABASE_CONTENT_ACTION,
      direction: { ...stagingDirection(), destinationProjectRef: SOURCE_PROJECT },
    });
    expect(codes(validateNonProductionDirection(same))).toContain('database_same_project');

    const reversed = directionInput('v1-staging', {
      action: NON_PRODUCTION_DATABASE_CONTENT_ACTION,
      observedDatabase: {
        source: {
          poolerUsername: `postgres.${DESTINATION_PROJECT}`,
          providerProjectRef: DESTINATION_PROJECT,
        },
        destination: {
          poolerUsername: `postgres.${SOURCE_PROJECT}`,
          providerProjectRef: SOURCE_PROJECT,
        },
      },
    });
    expect(codes(validateNonProductionDirection(reversed))).toContain(
      'database_direction_reversed'
    );
  });

  it('binds schema and content gates to their own actions', () => {
    const schemaGate = gateRecord('v1-staging', {
      action: NON_PRODUCTION_DATABASE_SCHEMA_ACTION,
    });
    const contentGate = gateRecord('v1-staging', {
      action: NON_PRODUCTION_DATABASE_CONTENT_ACTION,
    });
    const schemaContext = gateContext('v1-staging', {
      action: NON_PRODUCTION_DATABASE_SCHEMA_ACTION,
    });
    const contentContext = gateContext('v1-staging', {
      action: NON_PRODUCTION_DATABASE_CONTENT_ACTION,
    });

    expect(validateNonProductionGateRecord(schemaGate, schemaContext)).toEqual({
      valid: true,
      blockers: [],
    });
    expect(validateNonProductionGateRecord(contentGate, contentContext)).toEqual({
      valid: true,
      blockers: [],
    });
    expect(codes(validateNonProductionGateRecord(schemaGate, contentContext))).toContain(
      'gate_action_mismatch'
    );
    expect(codes(validateNonProductionGateRecord(contentGate, schemaContext))).toContain(
      'gate_action_mismatch'
    );
    expect(
      codes(
        validateNonProductionGateRecord(
          gateRecord('v1-staging', { action: 'unknown-mode' }),
          gateContext('v1-staging', { action: 'unknown-mode' })
        )
      )
    ).toContain('unsupported_action');
  });

  it('computes a deterministic content snapshot digest and reports exact row drift', () => {
    const snapshot: NonProductionContentSnapshot = {
      branches: [
        { id: 'branch-1', name: 'A', is_active: 'true', cover_image_key: 'covers/a.jpg' },
        { id: 'branch-2', name: 'B', is_active: 'false', cover_image_key: null },
      ],
      gallery_photos: [
        { id: 'photo-1', r2_key: 'gallery/a.jpg', category_id: null, is_active: 'true' },
      ],
    };
    const reordered: NonProductionContentSnapshot = {
      branches: [...(snapshot.branches ?? [])].reverse(),
      gallery_photos: [
        { is_active: 'true', category_id: null, r2_key: 'gallery/a.jpg', id: 'photo-1' },
      ],
    };
    const modified: NonProductionContentSnapshot = {
      ...snapshot,
      branches: [
        { id: 'branch-1', name: 'A-changed', is_active: 'true', cover_image_key: 'covers/a.jpg' },
        { id: 'branch-2', name: 'B', is_active: 'false', cover_image_key: null },
      ],
    };
    const extra: NonProductionContentSnapshot = {
      ...snapshot,
      gallery_photos: [
        ...(snapshot.gallery_photos ?? []),
        { id: 'photo-2', r2_key: 'gallery/extra.jpg', category_id: null, is_active: 'false' },
      ],
    };

    const digest = computeContentSnapshotDigest(snapshot);
    expect(digest).toBe(computeContentSnapshotDigest(reordered));
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(digest).not.toBe(computeContentSnapshotDigest(modified));
    expect(digest).not.toBe(computeContentSnapshotDigest(extra));

    expect(compareContentSnapshots({ source: snapshot, target: reordered })).toMatchObject({
      ok: true,
      sourceTotalRows: 3,
      targetTotalRows: 3,
      mismatchedTables: [],
      blockers: [],
    });

    const drift = compareContentSnapshots({ source: snapshot, target: modified });
    expect(drift.ok).toBe(false);
    expect(drift.mismatchedTables).toEqual(['branches']);
    expect(drift.blockers.map((blocker) => blocker.code)).toContain('table_content_mismatch');

    const unexpected = compareContentSnapshots({ source: snapshot, target: extra });
    expect(unexpected.ok).toBe(false);
    expect(unexpected.mismatchedTables).toEqual(['gallery_photos']);
    expect(unexpected.targetTotalRows).toBe(4);
  });
});
