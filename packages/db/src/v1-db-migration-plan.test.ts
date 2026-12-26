import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  acceptJournalMatrix,
  buildDirectionBinding,
  type CarriedMediaReferencesInput,
  classifyStaffCollisions,
  classifyStaffSelection,
  compareMigrationSchemas,
  countDanglingMediaReferences,
  type DestinationAccessInventory,
  type GateBRecord,
  type GateURecord,
  type JournalEntrySnapshot,
  parsePoolerProjectRef,
  planV1DbMigration,
  type SchemaColumn,
  type SchemaSnapshot,
  type StaffCredentialCandidate,
  type StaffUserCandidate,
  shapeCatalogSnapshot,
  shapeReferencedMediaKeys,
  staffCredentialIdentifiers,
  V1_CATALOG_COLUMNS_SQL,
  V1_DB_MIGRATION_DELETE_ORDER,
  V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0008,
  V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0020,
  V1_DB_MIGRATION_JOURNAL,
  V1_DB_MIGRATION_TABLES,
  type V1DbMigrationPlan,
  type V1DbMigrationPlanInput,
  validateDatabaseIdentityPin,
  validateGateBRecord,
  validateGateURecord,
  validateMediaIdentityPin,
} from './v1-db-migration-plan.js';

const SOURCE_REF = 'teaserref0000000001';
const DEST_REF = 'destref00000000002';
const SOURCE_MEDIA = { accountId: 'acct-teaser-0001', bucket: 'sevendays-media-teaser' };
const DEST_MEDIA = { accountId: 'acct-dest-0002', bucket: 'sevendays-media-dest' };

const STAFF_USER: StaffUserCandidate = {
  id: 'staff-user-0001',
  email: 'synthetic.staff@example.test',
  name: 'Synthetic Staff',
  role: 'admin',
  banned: false,
};
const STAFF_CREDENTIAL: StaffCredentialCandidate = {
  id: 'cred-row-0001',
  userId: STAFF_USER.id,
  providerId: 'credential',
  accountId: 'provider-account-0001',
  password: 'synthetic-password-hash-not-a-real-credential',
};
const DEMO_USER_ID = 'demo-user-0001';
const DEMO_EMAIL = 'demo.user@example.test';
const DEMO_CREDENTIAL_ID = 'demo-cred-0001';
const MEDIA_KEYS = [
  'gallery/synthetic-photo-key.jpg',
  'covers/synthetic-package-key',
  'secret-media-key-xyz',
];

const FORBIDDEN_OUTPUT_VALUES = [
  SOURCE_REF,
  DEST_REF,
  SOURCE_MEDIA.accountId,
  SOURCE_MEDIA.bucket,
  DEST_MEDIA.accountId,
  DEST_MEDIA.bucket,
  STAFF_USER.id,
  STAFF_USER.email,
  STAFF_USER.name as string,
  STAFF_CREDENTIAL.id,
  STAFF_CREDENTIAL.accountId as string,
  STAFF_CREDENTIAL.password as string,
  DEMO_USER_ID,
  DEMO_EMAIL,
  DEMO_CREDENTIAL_ID,
  ...MEDIA_KEYS,
];

function currentJournal(): JournalEntrySnapshot[] {
  return V1_DB_MIGRATION_JOURNAL.map((entry) => ({
    hash: entry.hash,
    createdAt: String(entry.when),
  }));
}

function prefixJournal(): JournalEntrySnapshot[] {
  return currentJournal().slice(0, 9);
}

function snapshotFromExpected(
  expected: Readonly<Record<string, readonly SchemaColumn[]>>
): SchemaSnapshot {
  const tables: Record<string, { columns: SchemaColumn[] } | null> = {};
  for (const table of V1_DB_MIGRATION_TABLES) {
    const columns = expected[table];
    tables[table] = columns ? { columns: columns.map((column) => ({ ...column })) } : null;
  }
  return { tables };
}

function sourceTableCounts(): Record<string, number> {
  return Object.fromEntries(V1_DB_MIGRATION_TABLES.map((table, index) => [table, index + 1]));
}

function baseInput(target: 'prefix' | 'current' = 'prefix'): V1DbMigrationPlanInput {
  return {
    identities: {
      database: {
        pin: { sourceProjectRef: SOURCE_REF, destinationProjectRef: DEST_REF },
        observed: {
          source: {
            poolerUsername: `postgres.${SOURCE_REF}`,
            providerProjectRef: SOURCE_REF,
          },
          destination: {
            poolerUsername: `postgres.${DEST_REF}`,
            providerProjectRef: DEST_REF,
          },
        },
      },
      media: {
        pin: {
          source: { ...SOURCE_MEDIA },
          destination: { ...DEST_MEDIA },
        },
        observed: {
          source: { ...SOURCE_MEDIA },
          destination: { ...DEST_MEDIA },
        },
      },
    },
    journal: {
      source: currentJournal(),
      target: target === 'prefix' ? prefixJournal() : currentJournal(),
    },
    schema: {
      source: snapshotFromExpected(V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0020),
      target:
        target === 'prefix'
          ? snapshotFromExpected(V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0008)
          : snapshotFromExpected(V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0020),
    },
    tableCounts: sourceTableCounts(),
    outOfScopeDependencies: { appointments: 0, appointment_addon_services: 0 },
    demoInventory: {
      users: 2,
      credentials: 2,
      sessions: 3,
      smokeIdentityDependents: 1,
      operationalDependents: 0,
    },
    staff: {
      matchedUsers: [{ ...STAFF_USER }],
      credentialsByUserId: { [STAFF_USER.id]: [{ ...STAFF_CREDENTIAL }] },
      destinationAccess: {
        userIds: [DEMO_USER_ID],
        accountEmails: [DEMO_EMAIL],
        credentialIdentifiers: [DEMO_CREDENTIAL_ID],
      },
    },
    media: {
      referencedKeys: [...MEDIA_KEYS],
      danglingReferenceCount: 0,
    },
  };
}

function blockerCodes(result: { blockers: readonly { code: string }[] }): string[] {
  return result.blockers.map((blocker) => blocker.code);
}

function collectObjectKeys(value: unknown, acc: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectObjectKeys(item, acc);
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      acc.push(key);
      collectObjectKeys(child, acc);
    }
  }
  return acc;
}

function expectNoLeakedValues(value: unknown): void {
  const serialized = JSON.stringify(value);
  for (const forbidden of FORBIDDEN_OUTPUT_VALUES) {
    expect(serialized).not.toContain(forbidden);
  }
}

function expectNoResetOrPromoteFields(value: unknown): void {
  const keys = collectObjectKeys(value);
  for (const key of keys) {
    expect(key.toLowerCase()).not.toContain('reset');
    expect(key.toLowerCase()).not.toContain('promote');
  }
}

const DIRECTION = buildDirectionBinding({
  databasePin: { sourceProjectRef: SOURCE_REF, destinationProjectRef: DEST_REF },
  mediaPin: {
    source: { ...SOURCE_MEDIA },
    destination: { ...DEST_MEDIA },
  },
});

function validGateURecord(): GateURecord {
  return {
    gate: 'U',
    scope: 'schema_only',
    recordId: 'gate-u-record-0001',
    approvedAt: '2026-12-23T00:00:00.000Z',
    direction: structuredClone(DIRECTION),
    targetPreUpgrade: {
      state: 'pinned_prefix',
      journalRevision: '0008',
      pendingMigrations: 12,
    },
    targetPostUpgrade: {
      state: 'exact_current',
      journalRevision: '0020',
      pendingMigrations: 0,
    },
    evidence: {
      previewResults: ['evidence/preview-db-0001'],
      backups: ['evidence/backup-source-0001', 'evidence/backup-target-0001'],
    },
  };
}

function validGateBRecord(): GateBRecord {
  return {
    gate: 'B',
    scope: 'data_media_retirement',
    recordId: 'gate-b-record-0001',
    approvedAt: '2026-12-23T01:00:00.000Z',
    direction: structuredClone(DIRECTION),
    targetState: {
      state: 'exact_current',
      journalRevision: '0020',
      pendingMigrations: 0,
    },
    evidence: {
      previewResults: ['evidence/preview-db-0002', 'evidence/preview-media-0002'],
      backups: ['evidence/backup-source-0002', 'evidence/backup-target-0002'],
    },
    dispositions: {
      smokeIdentity: 'evidence/smoke-identity-disposition-0001',
      demoAccess: 'evidence/demo-access-disposition-0001',
    },
    media: {
      preview: { referencedKeyCount: MEDIA_KEYS.length, danglingReferenceCount: 0 },
      danglingRuling: null,
    },
    operationalDependentsDisposition: {
      appointments: 0,
      appointment_addon_services: 0,
    },
    retirementConfirmation: {
      userIds: [DEMO_USER_ID],
      credentialIds: [DEMO_CREDENTIAL_ID],
      sessionIds: ['demo-session-0001'],
      operationalDependents: 0,
    },
  };
}

describe('pinned migration scope', () => {
  it('is exactly the 14 ship tables plus the four added tables, with reverse-FK delete order', () => {
    expect([...V1_DB_MIGRATION_TABLES]).toEqual([
      'branches',
      'print_sizes',
      'attires',
      'addon_services',
      'studio_services',
      'service_packages',
      'branch_studio_services',
      'studio_service_addon_services',
      'frames',
      'package_inclusions',
      'package_inclusion_attires',
      'gallery_categories',
      'gallery_photos',
      'testimonials',
      'site_settings',
      'home_reel_frames',
      'home_reel_settings',
      'images',
    ]);
    expect(V1_DB_MIGRATION_TABLES).toHaveLength(18);
    expect([...V1_DB_MIGRATION_DELETE_ORDER]).toEqual([...V1_DB_MIGRATION_TABLES].reverse());
    for (const excluded of [
      'user',
      'account',
      'session',
      'verification',
      'rate_limit',
      'audit_log',
      'appointments',
      'appointment_addon_services',
      'testimonial_submissions',
    ]) {
      expect(V1_DB_MIGRATION_TABLES).not.toContain(excluded);
    }
  });

  it('pins the expected journal to the checked-in generated migrations', () => {
    const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));
    const journal = JSON.parse(readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8')) as {
      entries: { idx: number; tag: string; when: number }[];
    };
    expect(V1_DB_MIGRATION_JOURNAL).toHaveLength(21);
    expect(journal.entries).toHaveLength(21);
    for (const [index, pinned] of V1_DB_MIGRATION_JOURNAL.entries()) {
      const entry = journal.entries[index];
      if (!entry) throw new Error(`missing journal entry ${index}`);
      const sql = readFileSync(`${migrationsFolder}/${entry.tag}.sql`);
      const hash = createHash('sha256').update(sql).digest('hex');
      expect(pinned).toEqual({
        idx: entry.idx,
        tag: entry.tag,
        when: entry.when,
        hash,
      });
    }
  });
});

describe('database identity pins', () => {
  it('parses only session-pooler postgres.<ref> usernames', () => {
    expect(parsePoolerProjectRef('postgres.teaserref0000000001')).toBe('teaserref0000000001');
    for (const invalid of [
      'postgres',
      'postgres.',
      'user.ref',
      'postgres.Ref!',
      'postgres.ref name',
    ]) {
      expect(parsePoolerProjectRef(invalid)).toBeNull();
    }
  });

  it('accepts the pinned, cross-checked direction and rejects reversed or same-project pins', () => {
    const pin = { sourceProjectRef: SOURCE_REF, destinationProjectRef: DEST_REF };
    const valid = validateDatabaseIdentityPin({
      pin,
      observed: {
        source: { poolerUsername: `postgres.${SOURCE_REF}`, providerProjectRef: SOURCE_REF },
        destination: { poolerUsername: `postgres.${DEST_REF}`, providerProjectRef: DEST_REF },
      },
    });
    expect(valid.valid).toBe(true);
    expect(valid.blockers).toEqual([]);

    const reversed = validateDatabaseIdentityPin({
      pin,
      observed: {
        source: { poolerUsername: `postgres.${DEST_REF}`, providerProjectRef: DEST_REF },
        destination: { poolerUsername: `postgres.${SOURCE_REF}`, providerProjectRef: SOURCE_REF },
      },
    });
    expect(reversed.valid).toBe(false);
    expect(blockerCodes(reversed)).toContain('database_direction_reversed');

    const same = validateDatabaseIdentityPin({
      pin: { sourceProjectRef: SOURCE_REF, destinationProjectRef: SOURCE_REF },
      observed: {
        source: { poolerUsername: `postgres.${SOURCE_REF}`, providerProjectRef: SOURCE_REF },
        destination: { poolerUsername: `postgres.${SOURCE_REF}`, providerProjectRef: SOURCE_REF },
      },
    });
    expect(same.valid).toBe(false);
    expect(blockerCodes(same)).toContain('database_same_project');

    const providerMismatch = validateDatabaseIdentityPin({
      pin,
      observed: {
        source: { poolerUsername: `postgres.${SOURCE_REF}`, providerProjectRef: DEST_REF },
        destination: { poolerUsername: `postgres.${DEST_REF}`, providerProjectRef: DEST_REF },
      },
    });
    expect(providerMismatch.valid).toBe(false);
    expect(blockerCodes(providerMismatch)).toContain('database_provider_record_mismatch');
  });

  it('fails the planner closed with zero writes on reversed or same-project database pins', () => {
    const reversed = baseInput();
    reversed.identities.database.observed = {
      source: { poolerUsername: `postgres.${DEST_REF}`, providerProjectRef: DEST_REF },
      destination: { poolerUsername: `postgres.${SOURCE_REF}`, providerProjectRef: SOURCE_REF },
    };
    const reversedPlan = planV1DbMigration(reversed);
    expect(reversedPlan.decisions.directionValid).toBe(false);
    expect(reversedPlan.decisions.applyAllowed).toBe(false);
    expect(reversedPlan.decisions.writesPlanned).toBe(0);
    expect(reversedPlan.counts.tablesToReplace).toBe(0);
    expect(blockerCodes(reversedPlan)).toContain('database_direction_reversed');
    expectNoLeakedValues(reversedPlan);

    const same = baseInput();
    same.identities.database = {
      pin: { sourceProjectRef: SOURCE_REF, destinationProjectRef: SOURCE_REF },
      observed: {
        source: { poolerUsername: `postgres.${SOURCE_REF}`, providerProjectRef: SOURCE_REF },
        destination: { poolerUsername: `postgres.${SOURCE_REF}`, providerProjectRef: SOURCE_REF },
      },
    };
    const samePlan = planV1DbMigration(same);
    expect(samePlan.decisions.applyAllowed).toBe(false);
    expect(samePlan.decisions.writesPlanned).toBe(0);
    expect(blockerCodes(samePlan)).toContain('database_same_project');
  });
});

describe('media identity pins', () => {
  it('treats the (account ID, bucket) pair as identity', () => {
    const pin = {
      source: { ...SOURCE_MEDIA },
      destination: { ...DEST_MEDIA },
    };
    const valid = validateMediaIdentityPin({
      pin,
      observed: { source: { ...SOURCE_MEDIA }, destination: { ...DEST_MEDIA } },
    });
    expect(valid.valid).toBe(true);

    const sameBucketDifferentAccounts = validateMediaIdentityPin({
      pin: {
        source: { accountId: 'acct-teaser-0001', bucket: 'same-bucket' },
        destination: { accountId: 'acct-dest-0002', bucket: 'same-bucket' },
      },
      observed: {
        source: { accountId: 'acct-teaser-0001', bucket: 'same-bucket' },
        destination: { accountId: 'acct-dest-0002', bucket: 'same-bucket' },
      },
    });
    expect(sameBucketDifferentAccounts.valid).toBe(true);

    const samePair = validateMediaIdentityPin({
      pin: {
        source: { accountId: 'acct-teaser-0001', bucket: 'same-bucket' },
        destination: { accountId: 'acct-teaser-0001', bucket: 'same-bucket' },
      },
      observed: {
        source: { accountId: 'acct-teaser-0001', bucket: 'same-bucket' },
        destination: { accountId: 'acct-teaser-0001', bucket: 'same-bucket' },
      },
    });
    expect(samePair.valid).toBe(false);
    expect(blockerCodes(samePair)).toContain('media_same_identity');

    const reversed = validateMediaIdentityPin({
      pin,
      observed: { source: { ...DEST_MEDIA }, destination: { ...SOURCE_MEDIA } },
    });
    expect(reversed.valid).toBe(false);
    expect(blockerCodes(reversed)).toContain('media_direction_reversed');
  });

  it('fails the planner closed with zero writes on same-pair or reversed media pins', () => {
    const same = baseInput();
    same.identities.media = {
      pin: { source: { ...SOURCE_MEDIA }, destination: { ...SOURCE_MEDIA } },
      observed: { source: { ...SOURCE_MEDIA }, destination: { ...SOURCE_MEDIA } },
    };
    const samePlan = planV1DbMigration(same);
    expect(samePlan.decisions.mediaIdentityValid).toBe(false);
    expect(samePlan.decisions.applyAllowed).toBe(false);
    expect(samePlan.decisions.writesPlanned).toBe(0);
    expect(blockerCodes(samePlan)).toContain('media_same_identity');

    const reversed = baseInput();
    reversed.identities.media.observed = {
      source: { ...DEST_MEDIA },
      destination: { ...SOURCE_MEDIA },
    };
    const reversedPlan = planV1DbMigration(reversed);
    expect(reversedPlan.decisions.applyAllowed).toBe(false);
    expect(reversedPlan.decisions.writesPlanned).toBe(0);
    expect(blockerCodes(reversedPlan)).toContain('media_direction_reversed');
  });
});

describe('journal acceptance matrix', () => {
  it('accepts source exact current with target pinned 0000-0008 prefix (12 pending)', () => {
    const result = acceptJournalMatrix({
      source: currentJournal(),
      target: prefixJournal(),
    });
    expect(result.accepted).toBe(true);
    expect(result.sourceState).toBe('exact_current');
    expect(result.targetState).toBe('pinned_prefix_pending_12');
    expect(result.pendingMigrations).toBe(12);
    expect(result.blockers).toEqual([]);
  });

  it('accepts source exact current with target exact 0020 (+0)', () => {
    const result = acceptJournalMatrix({
      source: currentJournal(),
      target: currentJournal(),
    });
    expect(result.accepted).toBe(true);
    expect(result.sourceState).toBe('exact_current');
    expect(result.targetState).toBe('exact_current_plus_0');
    expect(result.pendingMigrations).toBe(0);
    expect(result.blockers).toEqual([]);
  });

  it('aborts source journal null, empty, truncated, re-hashed, or re-timestamped', () => {
    const cases: { name: string; source: JournalEntrySnapshot[] | null; code: string }[] = [
      { name: 'null', source: null, code: 'journal_source_missing' },
      { name: 'empty', source: [], code: 'journal_source_missing' },
      {
        name: 'truncated',
        source: currentJournal().slice(0, 20),
        code: 'journal_source_count_mismatch',
      },
      {
        name: 'wrong hash',
        source: currentJournal().map((entry, index) =>
          index === 4 ? { ...entry, hash: '0'.repeat(64) } : entry
        ),
        code: 'journal_source_hash_mismatch',
      },
      {
        name: 'wrong timestamp',
        source: currentJournal().map((entry, index) =>
          index === 9 ? { ...entry, createdAt: String(Number(entry.createdAt) - 1) } : entry
        ),
        code: 'journal_source_timestamp_mismatch',
      },
    ];
    for (const testCase of cases) {
      const result = acceptJournalMatrix({
        source: testCase.source,
        target: prefixJournal(),
      });
      expect(result.accepted, testCase.name).toBe(false);
      expect(blockerCodes(result), testCase.name).toContain(testCase.code);
    }
  });

  it('aborts target journal null, empty, partial, 0009-applied, wrong hash, or wrong timestamp', () => {
    const cases: { name: string; target: JournalEntrySnapshot[] | null; code: string }[] = [
      { name: 'null', target: null, code: 'journal_target_missing' },
      { name: 'empty', target: [], code: 'journal_target_missing' },
      {
        name: '0007 prefix',
        target: currentJournal().slice(0, 8),
        code: 'journal_target_count_mismatch',
      },
      {
        name: '0009 applied (10 entries)',
        target: currentJournal().slice(0, 10),
        code: 'journal_target_count_mismatch',
      },
      {
        name: 'prefix wrong hash',
        target: prefixJournal().map((entry, index) =>
          index === 8 ? { ...entry, hash: 'f'.repeat(64) } : entry
        ),
        code: 'journal_target_hash_mismatch',
      },
      {
        name: 'exact current wrong hash',
        target: currentJournal().map((entry, index) =>
          index === 15 ? { ...entry, hash: 'a'.repeat(64) } : entry
        ),
        code: 'journal_target_hash_mismatch',
      },
      {
        name: 'prefix wrong timestamp',
        target: prefixJournal().map((entry, index) =>
          index === 0 ? { ...entry, createdAt: String(Number(entry.createdAt) + 1) } : entry
        ),
        code: 'journal_target_timestamp_mismatch',
      },
      {
        name: 'exact current wrong timestamp',
        target: currentJournal().map((entry, index) =>
          index === 20 ? { ...entry, createdAt: String(Number(entry.createdAt) + 1) } : entry
        ),
        code: 'journal_target_timestamp_mismatch',
      },
    ];
    for (const testCase of cases) {
      const result = acceptJournalMatrix({
        source: currentJournal(),
        target: testCase.target,
      });
      expect(result.accepted, testCase.name).toBe(false);
      expect(blockerCodes(result), testCase.name).toContain(testCase.code);
    }
  });

  it('fails the planner closed with zero writes for every rejected journal state', () => {
    const input = baseInput();
    input.journal.source = currentJournal().slice(0, 20);
    const sourceBad = planV1DbMigration(input);
    expect(sourceBad.decisions.journalAccepted).toBe(false);
    expect(sourceBad.decisions.applyAllowed).toBe(false);
    expect(sourceBad.decisions.writesPlanned).toBe(0);
    expect(sourceBad.counts.tablesToReplace).toBe(0);
    expect(sourceBad.counts.journals.sourceEntries).toBe(20);

    const targetBad = baseInput();
    targetBad.journal.target = currentJournal().slice(0, 10);
    const targetBadPlan = planV1DbMigration(targetBad);
    expect(targetBadPlan.decisions.journalAccepted).toBe(false);
    expect(targetBadPlan.decisions.targetUpgrade).toBe('blocked');
    expect(targetBadPlan.decisions.applyAllowed).toBe(false);
    expect(targetBadPlan.decisions.writesPlanned).toBe(0);
    expect(targetBadPlan.counts.journals.targetEntries).toBe(10);
  });
});

describe('missing-table-safe catalog metadata and schema comparison', () => {
  it('shapes absent tables as null without throwing or querying missing tables', () => {
    const rows = [
      {
        table_name: 'branches',
        column_name: 'id',
        data_type: 'uuid',
        not_null: true,
        default_expr: 'gen_random_uuid()',
        position: 1,
      },
      {
        table_name: 'branches',
        column_name: 'name',
        data_type: 'text',
        not_null: true,
        default_expr: null,
        position: 2,
      },
      {
        table_name: 'print_sizes',
        column_name: null,
        data_type: null,
        not_null: null,
        default_expr: null,
        position: null,
      },
    ];
    const snapshot = shapeCatalogSnapshot(rows, ['branches', 'print_sizes', 'images']);
    expect(snapshot.tables.branches?.columns).toEqual([
      { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
      { name: 'name', dataType: 'text', notNull: true, defaultValue: null },
    ]);
    expect(snapshot.tables.print_sizes).toBeNull();
    expect(snapshot.tables.images).toBeNull();
    expect(V1_CATALOG_COLUMNS_SQL).toContain('unnest');
    expect(V1_CATALOG_COLUMNS_SQL).toContain('left join');
    expect(V1_CATALOG_COLUMNS_SQL).toContain('pg_attribute');
  });

  it('reports absent source and target tables as blockers, while the expected 0008 absences are metadata', () => {
    const prefixSource = snapshotFromExpected(V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0020);
    const prefixTarget = snapshotFromExpected(V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0008);
    const ok = compareMigrationSchemas({
      source: prefixSource,
      target: prefixTarget,
      targetJournalState: 'pinned_prefix_pending_12',
    });
    expect(ok.ok).toBe(true);
    expect(ok.absentSourceTables).toEqual([]);
    expect([...ok.absentTargetTables].sort()).toEqual([
      'home_reel_frames',
      'home_reel_settings',
      'images',
      'site_settings',
    ]);
    expect(ok.blockers).toEqual([]);

    const missingSource = snapshotFromExpected(V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0020);
    missingSource.tables.branches = null;
    const missingSourceResult = compareMigrationSchemas({
      source: missingSource,
      target: prefixTarget,
      targetJournalState: 'pinned_prefix_pending_12',
    });
    expect(missingSourceResult.ok).toBe(false);
    expect(missingSourceResult.absentSourceTables).toContain('branches');
    expect(blockerCodes(missingSourceResult)).toContain('table_absent_source');

    const missingTarget = snapshotFromExpected(V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0020);
    missingTarget.tables.print_sizes = null;
    const missingTargetResult = compareMigrationSchemas({
      source: prefixSource,
      target: missingTarget,
      targetJournalState: 'exact_current_plus_0',
    });
    expect(missingTargetResult.ok).toBe(false);
    expect(missingTargetResult.absentTargetTables).toContain('print_sizes');
    expect(blockerCodes(missingTargetResult)).toContain('table_absent_target');

    const input = baseInput();
    input.schema.source.tables.branches = null;
    const plan = planV1DbMigration(input);
    expect(plan.decisions.schemaAccepted).toBe(false);
    expect(plan.decisions.applyAllowed).toBe(false);
    expect(plan.decisions.writesPlanned).toBe(0);
    expect(plan.counts.tablesToReplace).toBe(0);
    expect(plan.counts.schemas.absentSourceTables).toBe(1);
    expect(blockerCodes(plan)).toContain('table_absent_source');
  });

  it('fails closed with zero writes on any column or unexpected-table mismatch', () => {
    const source = snapshotFromExpected(V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0020);
    const target = snapshotFromExpected(V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0008);
    const branches = source.tables.branches;
    if (!branches) throw new Error('missing branches snapshot');
    source.tables.branches = {
      columns: branches.columns.map((column) =>
        column.name === 'phone' ? { ...column, dataType: 'varchar' } : column
      ),
    };
    const sourceMismatch = compareMigrationSchemas({
      source,
      target,
      targetJournalState: 'pinned_prefix_pending_12',
    });
    expect(sourceMismatch.ok).toBe(false);
    expect(sourceMismatch.mismatchedSourceTables).toContain('branches');
    expect(blockerCodes(sourceMismatch)).toContain('schema_column_mismatch');

    const input = baseInput();
    input.schema.source.tables.branches = source.tables.branches;
    const plan = planV1DbMigration(input);
    expect(plan.decisions.schemaAccepted).toBe(false);
    expect(plan.decisions.applyAllowed).toBe(false);
    expect(plan.decisions.writesPlanned).toBe(0);
    expect(plan.counts.tablesToReplace).toBe(0);
    expect(blockerCodes(plan)).toContain('schema_column_mismatch');

    const targetMismatchInput = baseInput();
    const targetSnapshot = snapshotFromExpected(V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0008);
    const targetBranches = targetSnapshot.tables.branches;
    if (!targetBranches) throw new Error('missing target branches snapshot');
    targetSnapshot.tables.branches = {
      columns: [
        ...targetBranches.columns,
        { name: 'cover_image_key', dataType: 'text', notNull: false, defaultValue: null },
      ],
    };
    targetMismatchInput.schema.target = targetSnapshot;
    const targetPlan = planV1DbMigration(targetMismatchInput);
    expect(targetPlan.decisions.schemaAccepted).toBe(false);
    expect(targetPlan.decisions.applyAllowed).toBe(false);
    expect(targetPlan.decisions.writesPlanned).toBe(0);
    expect(targetPlan.counts.tablesToReplace).toBe(0);
    expect(blockerCodes(targetPlan)).toContain('schema_column_mismatch');

    const unexpectedInput = baseInput();
    unexpectedInput.schema.target.tables.site_settings = {
      columns: [{ name: 'id', dataType: 'uuid', notNull: true, defaultValue: null }],
    };
    const unexpectedPlan = planV1DbMigration(unexpectedInput);
    expect(unexpectedPlan.decisions.schemaAccepted).toBe(false);
    expect(unexpectedPlan.decisions.applyAllowed).toBe(false);
    expect(unexpectedPlan.decisions.writesPlanned).toBe(0);
    expect(blockerCodes(unexpectedPlan)).toContain('schema_unexpected_table');
  });
});

describe('staff selection and collision classification', () => {
  it('selects exactly one active user with exactly one usable credential', () => {
    const result = classifyStaffSelection({
      matchedUsers: [STAFF_USER],
      credentialsByUserId: { [STAFF_USER.id]: [STAFF_CREDENTIAL] },
    });
    expect(result.outcome).toBe('selected');
    expect(result.selectedUserId).toBe(STAFF_USER.id);
    expect(result.credentialCount).toBe(1);
    expect(result.blockers).toEqual([]);
    expectNoResetOrPromoteFields(result);
    expect(JSON.stringify(result)).not.toContain(STAFF_USER.email);
    expect(JSON.stringify(result)).not.toContain(STAFF_USER.name as string);
    expect(JSON.stringify(result)).not.toContain(STAFF_CREDENTIAL.password as string);
  });

  it('stops on missing, ambiguous, inactive, credential-less, and multi-credential selection', () => {
    const cases: {
      name: string;
      input: Parameters<typeof classifyStaffSelection>[0];
      outcome: string;
      code: string;
    }[] = [
      {
        name: 'missing',
        input: { matchedUsers: [], credentialsByUserId: {} },
        outcome: 'missing',
        code: 'staff_selection_missing',
      },
      {
        name: 'ambiguous',
        input: {
          matchedUsers: [STAFF_USER, { ...STAFF_USER, id: 'staff-user-0002' }],
          credentialsByUserId: { [STAFF_USER.id]: [STAFF_CREDENTIAL] },
        },
        outcome: 'ambiguous',
        code: 'staff_selection_ambiguous',
      },
      {
        name: 'inactive',
        input: {
          matchedUsers: [{ ...STAFF_USER, banned: true }],
          credentialsByUserId: { [STAFF_USER.id]: [STAFF_CREDENTIAL] },
        },
        outcome: 'inactive',
        code: 'staff_selection_inactive',
      },
      {
        name: 'credential-less missing row',
        input: { matchedUsers: [STAFF_USER], credentialsByUserId: {} },
        outcome: 'credential_less',
        code: 'staff_selection_credential_less',
      },
      {
        name: 'credential-less no password',
        input: {
          matchedUsers: [STAFF_USER],
          credentialsByUserId: {
            [STAFF_USER.id]: [{ ...STAFF_CREDENTIAL, password: null }],
          },
        },
        outcome: 'credential_less',
        code: 'staff_selection_credential_less',
      },
      {
        name: 'multi-credential',
        input: {
          matchedUsers: [STAFF_USER],
          credentialsByUserId: {
            [STAFF_USER.id]: [
              STAFF_CREDENTIAL,
              { ...STAFF_CREDENTIAL, id: 'cred-row-0002', accountId: 'provider-account-0002' },
            ],
          },
        },
        outcome: 'multi_credential',
        code: 'staff_selection_multi_credential',
      },
    ];

    for (const testCase of cases) {
      const result = classifyStaffSelection(testCase.input);
      expect(result.outcome, testCase.name).toBe(testCase.outcome);
      expect(result.selectedUserId, testCase.name).toBeNull();
      expect(blockerCodes(result), testCase.name).toContain(testCase.code);
      expectNoResetOrPromoteFields(result);
      expect(JSON.stringify(result)).not.toContain(STAFF_CREDENTIAL.password as string);

      const input = baseInput();
      input.staff.matchedUsers = [...testCase.input.matchedUsers];
      input.staff.credentialsByUserId = testCase.input.credentialsByUserId;
      const plan = planV1DbMigration(input);
      expect(plan.decisions.staffSelection, testCase.name).toBe(testCase.outcome);
      expect(plan.decisions.applyAllowed, testCase.name).toBe(false);
      expect(plan.decisions.writesPlanned, testCase.name).toBe(0);
      expect(plan.counts.tablesToReplace, testCase.name).toBe(0);
      expect(blockerCodes(plan), testCase.name).toContain(testCase.code);
      expectNoResetOrPromoteFields(plan);
      expectNoLeakedValues(plan);
    }
  });

  it('derives credential identifiers from both the row id and provider account id', () => {
    expect(staffCredentialIdentifiers(STAFF_CREDENTIAL)).toEqual([
      STAFF_CREDENTIAL.id,
      STAFF_CREDENTIAL.accountId,
    ]);
    expect(staffCredentialIdentifiers({ ...STAFF_CREDENTIAL, accountId: null })).toEqual([
      STAFF_CREDENTIAL.id,
    ]);
  });

  it('detects collisions by user id, account email, and credential identifier', () => {
    const selectedUser = {
      id: STAFF_USER.id,
      email: STAFF_USER.email,
      credentialIdentifiers: staffCredentialIdentifiers(STAFF_CREDENTIAL),
    };
    const noCollision = classifyStaffCollisions({
      selectedUser,
      destination: {
        userIds: [DEMO_USER_ID],
        accountEmails: [DEMO_EMAIL],
        credentialIdentifiers: [DEMO_CREDENTIAL_ID],
      },
    });
    expect(noCollision.clear).toBe(true);
    expect(noCollision.counts).toEqual({
      userId: 0,
      accountEmail: 0,
      credentialIdentifier: 0,
      total: 0,
    });

    const byUserId = classifyStaffCollisions({
      selectedUser,
      destination: {
        userIds: [DEMO_USER_ID, STAFF_USER.id],
        accountEmails: [DEMO_EMAIL],
        credentialIdentifiers: [DEMO_CREDENTIAL_ID],
      },
    });
    expect(byUserId.clear).toBe(false);
    expect(byUserId.counts.userId).toBe(1);
    expect(blockerCodes(byUserId)).toContain('collision_user_id');

    const byEmail = classifyStaffCollisions({
      selectedUser,
      destination: {
        userIds: [DEMO_USER_ID],
        accountEmails: [`  ${STAFF_USER.email.toUpperCase()} `],
        credentialIdentifiers: [DEMO_CREDENTIAL_ID],
      },
    });
    expect(byEmail.clear).toBe(false);
    expect(byEmail.counts.accountEmail).toBe(1);
    expect(blockerCodes(byEmail)).toContain('collision_account_email');

    const byCredential = classifyStaffCollisions({
      selectedUser,
      destination: {
        userIds: [DEMO_USER_ID],
        accountEmails: [DEMO_EMAIL],
        credentialIdentifiers: [STAFF_CREDENTIAL.accountId as string],
      },
    });
    expect(byCredential.clear).toBe(false);
    expect(byCredential.counts.credentialIdentifier).toBe(1);
    expect(blockerCodes(byCredential)).toContain('collision_credential_identifier');

    expect(JSON.stringify(byUserId)).not.toContain(STAFF_USER.email);
    expect(JSON.stringify(byUserId)).not.toContain(STAFF_USER.id);

    const input = baseInput();
    const destination: DestinationAccessInventory = {
      userIds: [DEMO_USER_ID, STAFF_USER.id],
      accountEmails: [DEMO_EMAIL, ` ${STAFF_USER.email} `],
      credentialIdentifiers: [DEMO_CREDENTIAL_ID, STAFF_CREDENTIAL.accountId as string],
    };
    input.staff.destinationAccess = destination;
    const plan = planV1DbMigration(input);
    expect(plan.decisions.collisionsClear).toBe(false);
    expect(plan.counts.collisions.total).toBe(3);
    expect(plan.decisions.applyAllowed).toBe(false);
    expect(plan.decisions.writesPlanned).toBe(0);
    expect(plan.counts.tablesToReplace).toBe(0);
    expect(blockerCodes(plan)).toEqual(
      expect.arrayContaining([
        'collision_user_id',
        'collision_account_email',
        'collision_credential_identifier',
      ])
    );
    expectNoLeakedValues(plan);
  });
});

describe('per-table, dependency, and demo inventory counts', () => {
  it('pins the 0008 prefix as preview-clear but not apply-eligible, and 0020 as apply-eligible', () => {
    const prefix = planV1DbMigration(baseInput('prefix'));
    expect(prefix.blockers).toEqual([]);
    expect(prefix.decisions.targetUpgrade).toBe('apply_pending_12');
    expect(prefix.decisions.previewClear).toBe(true);
    expect(prefix.decisions.applyAllowed).toBe(false);
    expect(prefix.decisions.writesPlanned).toBe(0);
    expect(prefix.counts.tablesToReplace).toBe(0);
    expect(prefix.counts.scopeTableCount).toBe(18);
    expect(prefix.counts.tableRows).toEqual(sourceTableCounts());
    expect(prefix.counts.tableRowTotal).toBe(
      V1_DB_MIGRATION_TABLES.reduce((total, _table, index) => total + index + 1, 0)
    );
    expect(prefix.counts.journals).toEqual({
      sourceEntries: 21,
      targetEntries: 9,
      pendingMigrations: 12,
    });
    expect(prefix.counts.schemas.absentTargetTables).toBe(4);
    expect(prefix.counts.demoInventory).toEqual({
      users: 2,
      credentials: 2,
      sessions: 3,
      smokeIdentityDependents: 1,
      operationalDependents: 0,
    });

    const current = planV1DbMigration(baseInput('current'));
    expect(current.blockers).toEqual([]);
    expect(current.decisions.targetUpgrade).toBe('noop_plus_0');
    expect(current.decisions.previewClear).toBe(true);
    expect(current.decisions.applyAllowed).toBe(true);
    expect(current.decisions.writesPlanned).toBe(18);
    expect(current.counts.tablesToReplace).toBe(18);
    expect(current.counts.journals).toEqual({
      sourceEntries: 21,
      targetEntries: 21,
      pendingMigrations: 0,
    });
    expect(current.counts.schemas.absentTargetTables).toBe(0);
  });

  it('requires the exact 18-table count scope', () => {
    const missing = baseInput();
    delete missing.tableCounts.branches;
    const missingPlan = planV1DbMigration(missing);
    expect(missingPlan.decisions.tableScopeValid).toBe(false);
    expect(missingPlan.decisions.applyAllowed).toBe(false);
    expect(missingPlan.decisions.writesPlanned).toBe(0);
    expect(blockerCodes(missingPlan)).toContain('table_scope_mismatch');

    const extra = baseInput();
    extra.tableCounts.images = 4;
    extra.tableCounts.secret_extra_table = 1;
    const extraPlan = planV1DbMigration(extra);
    expect(extraPlan.decisions.tableScopeValid).toBe(false);
    expect(extraPlan.decisions.applyAllowed).toBe(false);
    expect(extraPlan.decisions.writesPlanned).toBe(0);
    expect(extraPlan.counts.tablesToReplace).toBe(0);
    expect(blockerCodes(extraPlan)).toContain('table_scope_mismatch');
    expectNoLeakedValues(extraPlan);

    const negative = baseInput();
    negative.tableCounts.print_sizes = -1;
    const negativePlan = planV1DbMigration(negative);
    expect(negativePlan.decisions.tableScopeValid).toBe(false);
    expect(negativePlan.decisions.applyAllowed).toBe(false);
    expect(blockerCodes(negativePlan)).toEqual(
      expect.arrayContaining(['table_scope_mismatch', 'table_count_invalid'])
    );
  });

  it('blocks omitted, partial, or nonzero out-of-scope dependency counts and clears on explicit zeros', () => {
    const missing = baseInput();
    delete missing.outOfScopeDependencies;
    const missingPlan = planV1DbMigration(missing);
    expect(missingPlan.decisions.dependenciesClear).toBe(false);
    expect(missingPlan.decisions.previewClear).toBe(false);
    expect(missingPlan.decisions.applyAllowed).toBe(false);
    expect(missingPlan.decisions.writesPlanned).toBe(0);
    expect(blockerCodes(missingPlan)).toContain('out_of_scope_dependencies_invalid');

    const empty = baseInput();
    empty.outOfScopeDependencies = {};
    const emptyPlan = planV1DbMigration(empty);
    expect(emptyPlan.decisions.dependenciesClear).toBe(false);
    expect(emptyPlan.decisions.applyAllowed).toBe(false);
    expect(blockerCodes(emptyPlan)).toContain('out_of_scope_dependencies_invalid');

    const partial = baseInput();
    partial.outOfScopeDependencies = { appointments: 0 };
    const partialPlan = planV1DbMigration(partial);
    expect(partialPlan.decisions.dependenciesClear).toBe(false);
    expect(partialPlan.decisions.applyAllowed).toBe(false);
    expect(blockerCodes(partialPlan)).toContain('out_of_scope_dependencies_invalid');

    const prefixZeros = baseInput('prefix');
    prefixZeros.outOfScopeDependencies = { appointments: 0, appointment_addon_services: 0 };
    const prefixZerosPlan = planV1DbMigration(prefixZeros);
    expect(prefixZerosPlan.blockers).toEqual([]);
    expect(prefixZerosPlan.decisions.dependenciesClear).toBe(true);
    expect(prefixZerosPlan.decisions.previewClear).toBe(true);
    expect(prefixZerosPlan.decisions.applyAllowed).toBe(false);

    const currentZeros = baseInput('current');
    currentZeros.outOfScopeDependencies = { appointments: 0, appointment_addon_services: 0 };
    const currentZerosPlan = planV1DbMigration(currentZeros);
    expect(currentZerosPlan.blockers).toEqual([]);
    expect(currentZerosPlan.decisions.dependenciesClear).toBe(true);
    expect(currentZerosPlan.decisions.applyAllowed).toBe(true);
    expect(currentZerosPlan.decisions.writesPlanned).toBe(18);

    const input = baseInput();
    input.outOfScopeDependencies = { appointments: 3, appointment_addon_services: 2 };
    const plan = planV1DbMigration(input);
    expect(plan.decisions.dependenciesClear).toBe(false);
    expect(plan.decisions.applyAllowed).toBe(false);
    expect(plan.decisions.writesPlanned).toBe(0);
    expect(plan.counts.outOfScopeDependencies.total).toBe(5);
    expect(plan.counts.outOfScopeDependencies.byTable).toEqual({
      appointments: 3,
      appointment_addon_services: 2,
    });
    expect(blockerCodes(plan)).toContain('out_of_scope_dependencies');
    const blockers = plan.blockers.filter(
      (blocker) => blocker.code === 'out_of_scope_dependencies'
    );
    expect(blockers[0]?.count).toBe(5);

    const invalid = baseInput();
    invalid.outOfScopeDependencies = { appointments: -1 };
    const invalidPlan = planV1DbMigration(invalid);
    expect(invalidPlan.decisions.applyAllowed).toBe(false);
    expect(blockerCodes(invalidPlan)).toContain('out_of_scope_dependencies_invalid');
  });

  it('blocks unexpected demo operational dependents and invalid inventory', () => {
    const input = baseInput();
    input.demoInventory = {
      users: 2,
      credentials: 2,
      sessions: 3,
      smokeIdentityDependents: 1,
      operationalDependents: 4,
    };
    const plan = planV1DbMigration(input);
    expect(plan.decisions.demoInventoryClear).toBe(false);
    expect(plan.decisions.applyAllowed).toBe(false);
    expect(plan.decisions.writesPlanned).toBe(0);
    expect(plan.counts.demoInventory.operationalDependents).toBe(4);
    expect(blockerCodes(plan)).toContain('demo_operational_dependents');

    const invalid = baseInput();
    invalid.demoInventory = {
      users: -1,
      credentials: 0,
      sessions: 0,
      smokeIdentityDependents: 0,
      operationalDependents: 0,
    };
    const invalidPlan = planV1DbMigration(invalid);
    expect(invalidPlan.decisions.applyAllowed).toBe(false);
    expect(blockerCodes(invalidPlan)).toContain('demo_inventory_invalid');
  });
});

describe('referenced media key inventory shaping', () => {
  it('resolves all referenced categories, image cover ownership, and exclusions', () => {
    const input: CarriedMediaReferencesInput = {
      galleryPhotoKeys: ['gallery/g1.jpg', 'tmp/gallery-staging.jpg', null],
      siteLogoKeys: ['site/logo.png'],
      homeReelPhotoKeys: ['home-reel/reel1.mp4'],
      branchCoverKeys: ['branches/b1.jpg'],
      studioServiceCoverKeys: ['studio/s1.jpg'],
      packageCoverKeys: ['img-handle-derived', 'legacy-cover-key', 'img-handle-underived'],
      images: [
        {
          imageKey: 'img-handle-derived',
          purpose: 'package-cover',
          status: 'derived',
          originalKey: 'images/orig.jpg',
          renditions: [{ key: 'images/r-400.webp' }, { key: 'images/r-800.webp' }, { nope: 1 }],
        },
        {
          imageKey: 'img-handle-underived',
          purpose: 'package-cover',
          status: 'underived',
          originalKey: null,
          renditions: [],
        },
        {
          imageKey: 'unreferenced-image-key',
          purpose: 'package-cover',
          status: 'derived',
          originalKey: 'images/unreferenced-orig.jpg',
          renditions: [],
        },
      ],
    };
    const inventory = shapeReferencedMediaKeys(input);
    expect(inventory.keys).toEqual(
      [
        'branches/b1.jpg',
        'gallery/g1.jpg',
        'home-reel/reel1.mp4',
        'images/orig.jpg',
        'images/r-400.webp',
        'images/r-800.webp',
        'images/unreferenced-orig.jpg',
        'img-handle-underived',
        'legacy-cover-key',
        'site/logo.png',
        'studio/s1.jpg',
      ].sort()
    );
    expect(inventory.keys).not.toContain('img-handle-derived');
    expect(inventory.keys).not.toContain('unreferenced-image-key');
    expect(inventory.keys).not.toContain('tmp/gallery-staging.jpg');
    expect(inventory.keys.some((key) => key.startsWith('tmp/'))).toBe(false);
    expect(inventory.counts.total).toBe(inventory.keys.length);
    expect(inventory.counts.tmpExcluded).toBe(1);
  });

  it('treats the handle as a fallback only for underived rows and never for derived rows or other rows', () => {
    const derivedNoOriginal = shapeReferencedMediaKeys({
      packageCoverKeys: ['img-handle-only'],
      images: [
        {
          imageKey: 'img-handle-only',
          purpose: 'package-cover',
          status: 'derived',
          originalKey: null,
          renditions: [{ key: 'images/r-400.webp' }],
        },
      ],
    });
    expect(derivedNoOriginal.keys).toEqual(['images/r-400.webp']);

    const underivedWithOriginal = shapeReferencedMediaKeys({
      packageCoverKeys: ['img-handle-with-orig'],
      images: [
        {
          imageKey: 'img-handle-with-orig',
          purpose: 'package-cover',
          status: 'underived',
          originalKey: 'images/underived-orig.jpg',
          renditions: [{ key: 'images/ignored-rendition.webp' }],
        },
      ],
    });
    expect(underivedWithOriginal.keys).toEqual([
      'images/ignored-rendition.webp',
      'images/underived-orig.jpg',
    ]);

    const legacy = shapeReferencedMediaKeys({ packageCoverKeys: ['legacy-cover-key'] });
    expect(legacy.keys).toEqual(['legacy-cover-key']);

    const underivedImageRow = shapeReferencedMediaKeys({
      images: [
        {
          imageKey: 'underived-image-handle',
          purpose: 'package-cover',
          status: 'underived',
          originalKey: null,
          renditions: [],
        },
      ],
    });
    expect(underivedImageRow.keys).toEqual(['underived-image-handle']);
  });

  it('counts dangling references without emitting keys', () => {
    const result = countDanglingMediaReferences({
      referencedKeys: ['gallery/present.jpg', 'gallery/missing.jpg', 'images/r.webp'],
      sourceObjectKeys: new Set(['gallery/present.jpg', 'images/r.webp']),
    });
    expect(result).toEqual({
      referencedCount: 3,
      presentCount: 2,
      danglingCount: 1,
    });
    expect(JSON.stringify(result)).not.toContain('gallery');
  });

  it('blocks nonzero dangling media references unless an exact ruling is recorded', () => {
    const input = baseInput();
    input.media.danglingReferenceCount = 2;
    const blocked = planV1DbMigration(input);
    expect(blocked.decisions.mediaClear).toBe(false);
    expect(blocked.decisions.applyAllowed).toBe(false);
    expect(blocked.decisions.writesPlanned).toBe(0);
    expect(blocked.counts.media.danglingReferences).toBe(2);
    expect(blockerCodes(blocked)).toContain('dangling_media_references');
    expectNoLeakedValues(blocked);

    const ruledInput = baseInput('current');
    ruledInput.media.danglingReferenceCount = 2;
    ruledInput.media.danglingRuling = { approved: true, count: 2 };
    const ruled = planV1DbMigration(ruledInput);
    expect(ruled.decisions.mediaClear).toBe(true);
    expect(ruled.decisions.applyAllowed).toBe(true);
    expect(ruled.counts.media.danglingReferences).toBe(2);

    const wrongRulingInput = baseInput('current');
    wrongRulingInput.media.danglingReferenceCount = 2;
    wrongRulingInput.media.danglingRuling = { approved: true, count: 1 };
    const wrongRuled = planV1DbMigration(wrongRulingInput);
    expect(wrongRuled.decisions.applyAllowed).toBe(false);
    expect(blockerCodes(wrongRuled)).toContain('dangling_media_references');
  });
});

describe('Gate U and Gate B record-shape validation', () => {
  const gateUContext = { direction: DIRECTION };
  const gateBContext = { direction: DIRECTION };

  it('accepts valid matching Gate U and Gate B records', () => {
    const gateU = validateGateURecord(validGateURecord(), gateUContext);
    expect(gateU.valid).toBe(true);
    expect(gateU.gate).toBe('U');
    expect(gateU.blockers).toEqual([]);

    const gateB = validateGateBRecord(validGateBRecord(), gateBContext);
    expect(gateB.valid).toBe(true);
    expect(gateB.gate).toBe('B');
    expect(gateB.blockers).toEqual([]);

    for (const result of [gateU, gateB]) {
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain(SOURCE_REF);
      expect(serialized).not.toContain(DEST_REF);
      expect(serialized).not.toContain(SOURCE_MEDIA.bucket);
      expect(serialized).not.toContain(DEST_MEDIA.accountId);
      expect(serialized).not.toContain('evidence/');
    }
  });

  it('rejects missing records and cross-gate reuse in either direction', () => {
    expect(blockerCodes(validateGateURecord(null, gateUContext))).toContain('gate_not_provided');
    expect(blockerCodes(validateGateBRecord(undefined, gateBContext))).toContain(
      'gate_not_provided'
    );

    const bAsU = validateGateURecord(validGateBRecord(), gateUContext);
    expect(bAsU.valid).toBe(false);
    expect(blockerCodes(bAsU)).toContain('gate_cross_reuse_rejected');

    const uAsB = validateGateBRecord(validGateURecord(), gateBContext);
    expect(uAsB.valid).toBe(false);
    expect(blockerCodes(uAsB)).toContain('gate_cross_reuse_rejected');

    const wrongScopeU = validateGateURecord(
      { ...validGateURecord(), scope: 'data_media_retirement' },
      gateUContext
    );
    expect(wrongScopeU.valid).toBe(false);
    expect(blockerCodes(wrongScopeU)).toContain('gate_scope_mismatch');

    const wrongScopeB = validateGateBRecord(
      { ...validGateBRecord(), scope: 'schema_only' },
      gateBContext
    );
    expect(wrongScopeB.valid).toBe(false);
    expect(blockerCodes(wrongScopeB)).toContain('gate_scope_mismatch');
  });

  it('rejects direction, state, journal revision, and pending-count mismatches', () => {
    const swappedDirection = buildDirectionBinding({
      databasePin: { sourceProjectRef: DEST_REF, destinationProjectRef: SOURCE_REF },
      mediaPin: {
        source: { ...DEST_MEDIA },
        destination: { ...SOURCE_MEDIA },
      },
    });
    const directionMismatch = validateGateURecord(
      { ...validGateURecord(), direction: swappedDirection },
      gateUContext
    );
    expect(directionMismatch.valid).toBe(false);
    expect(blockerCodes(directionMismatch)).toContain('gate_direction_mismatch');

    const gateURevision = validateGateURecord(
      {
        ...validGateURecord(),
        targetPreUpgrade: {
          state: 'pinned_prefix',
          journalRevision: '0009',
          pendingMigrations: 12,
        },
      },
      gateUContext
    );
    expect(gateURevision.valid).toBe(false);
    expect(blockerCodes(gateURevision)).toContain('gate_revision_mismatch');

    const gateUState = validateGateURecord(
      {
        ...validGateURecord(),
        targetPostUpgrade: {
          state: 'pinned_prefix',
          journalRevision: '0020',
          pendingMigrations: 0,
        },
      },
      gateUContext
    );
    expect(gateUState.valid).toBe(false);
    expect(blockerCodes(gateUState)).toContain('gate_state_mismatch');

    const gateUPending = validateGateURecord(
      {
        ...validGateURecord(),
        targetPreUpgrade: {
          state: 'pinned_prefix',
          journalRevision: '0008',
          pendingMigrations: 11,
        },
      },
      gateUContext
    );
    expect(gateUPending.valid).toBe(false);
    expect(blockerCodes(gateUPending)).toContain('gate_pending_mismatch');

    const gateBRevision = validateGateBRecord(
      {
        ...validGateBRecord(),
        targetState: {
          state: 'exact_current',
          journalRevision: '0008',
          pendingMigrations: 0,
        },
      },
      gateBContext
    );
    expect(gateBRevision.valid).toBe(false);
    expect(blockerCodes(gateBRevision)).toContain('gate_revision_mismatch');

    const gateBState = validateGateBRecord(
      {
        ...validGateBRecord(),
        targetState: {
          state: 'pinned_prefix',
          journalRevision: '0020',
          pendingMigrations: 0,
        },
      },
      gateBContext
    );
    expect(gateBState.valid).toBe(false);
    expect(blockerCodes(gateBState)).toContain('gate_state_mismatch');

    const gateBPending = validateGateBRecord(
      {
        ...validGateBRecord(),
        targetState: {
          state: 'exact_current',
          journalRevision: '0020',
          pendingMigrations: 12,
        },
      },
      gateBContext
    );
    expect(gateBPending.valid).toBe(false);
    expect(blockerCodes(gateBPending)).toContain('gate_pending_mismatch');

    const mediaDirectionMismatch = validateGateBRecord(
      {
        ...validGateBRecord(),
        direction: {
          ...structuredClone(DIRECTION),
          destinationMedia: { ...DEST_MEDIA, bucket: 'different-bucket' },
        },
      },
      gateBContext
    );
    expect(mediaDirectionMismatch.valid).toBe(false);
    expect(blockerCodes(mediaDirectionMismatch)).toContain('gate_direction_mismatch');
  });

  it('requires non-empty evidence references, dispositions, retirement arrays, and no cross-scope fields', () => {
    const emptyEvidence = validateGateURecord(
      { ...validGateURecord(), evidence: { previewResults: [], backups: ['evidence/b'] } },
      gateUContext
    );
    expect(emptyEvidence.valid).toBe(false);
    expect(blockerCodes(emptyEvidence)).toContain('gate_evidence_missing');

    const blankBackups = validateGateBRecord(
      { ...validGateBRecord(), evidence: { previewResults: ['evidence/p'], backups: ['   '] } },
      gateBContext
    );
    expect(blankBackups.valid).toBe(false);
    expect(blockerCodes(blankBackups)).toContain('gate_evidence_missing');

    const missingEvidence = validateGateURecord(
      {
        ...validGateURecord(),
        evidence: undefined,
      },
      gateUContext
    );
    expect(missingEvidence.valid).toBe(false);
    expect(blockerCodes(missingEvidence)).toContain('gate_field_missing');

    const missingDisposition = validateGateBRecord(
      {
        ...validGateBRecord(),
        dispositions: { smokeIdentity: '', demoAccess: 'evidence/demo' },
      },
      gateBContext
    );
    expect(missingDisposition.valid).toBe(false);
    expect(blockerCodes(missingDisposition)).toEqual(
      expect.arrayContaining(['gate_field_invalid'])
    );

    const badRetirement = validateGateBRecord(
      {
        ...validGateBRecord(),
        retirementConfirmation: {
          userIds: [DEMO_USER_ID],
          credentialIds: [42],
          sessionIds: [],
          operationalDependents: -1,
        },
      },
      gateBContext
    );
    expect(badRetirement.valid).toBe(false);
    expect(blockerCodes(badRetirement)).toContain('gate_retirement_invalid');

    const badRetirementCount = validateGateBRecord(
      {
        ...validGateBRecord(),
        retirementConfirmation: {
          userIds: [DEMO_USER_ID],
          credentialIds: [DEMO_CREDENTIAL_ID],
          sessionIds: [],
          operationalDependents: -1,
        },
      },
      gateBContext
    );
    expect(badRetirementCount.valid).toBe(false);
    expect(blockerCodes(badRetirementCount)).toContain('gate_retirement_invalid');

    const extraRetirementField = validateGateBRecord(
      {
        ...validGateBRecord(),
        retirementConfirmation: {
          userIds: [DEMO_USER_ID],
          credentialIds: [DEMO_CREDENTIAL_ID],
          sessionIds: [],
          operationalDependents: 0,
          unexpectedField: 1,
        },
      },
      gateBContext
    );
    expect(extraRetirementField.valid).toBe(false);
    expect(blockerCodes(extraRetirementField)).toContain('gate_retirement_invalid');

    const validDisposition = validateGateBRecord(
      {
        ...validGateBRecord(),
        operationalDependentsDisposition: {
          appointments: 2,
          appointment_addon_services: 1,
        },
      },
      gateBContext
    );
    expect(validDisposition.valid).toBe(true);
    expect(validDisposition.blockers).toEqual([]);

    const validMediaRuling = validateGateBRecord(
      {
        ...validGateBRecord(),
        media: {
          preview: { referencedKeyCount: 9, danglingReferenceCount: 2 },
          danglingRuling: { approved: true, count: 2, disposition: 'evidence/dangling-ruling' },
        },
      },
      gateBContext
    );
    expect(validMediaRuling.valid).toBe(true);
    expect(validMediaRuling.blockers).toEqual([]);

    const missingMedia = validateGateBRecord(
      { ...validGateBRecord(), media: undefined },
      gateBContext
    );
    expect(missingMedia.valid).toBe(false);
    expect(blockerCodes(missingMedia)).toContain('gate_field_missing');

    const badMediaShapes = [
      'not-a-record',
      { preview: { referencedKeyCount: 1, danglingReferenceCount: 0 } },
      { preview: { referencedKeyCount: -1, danglingReferenceCount: 0 }, danglingRuling: null },
      { preview: { referencedKeyCount: 1, danglingReferenceCount: 0.5 }, danglingRuling: null },
      {
        preview: { referencedKeyCount: 1, danglingReferenceCount: 0, extra: 1 },
        danglingRuling: null,
      },
      {
        preview: { referencedKeyCount: 1, danglingReferenceCount: 1 },
        danglingRuling: null,
      },
      {
        preview: { referencedKeyCount: 1, danglingReferenceCount: 1 },
        danglingRuling: { approved: false, count: 1, disposition: 'evidence/ruling' },
      },
      {
        preview: { referencedKeyCount: 1, danglingReferenceCount: 1 },
        danglingRuling: { approved: true, count: 2, disposition: 'evidence/ruling' },
      },
      {
        preview: { referencedKeyCount: 1, danglingReferenceCount: 1 },
        danglingRuling: { approved: true, count: 1, disposition: '   ' },
      },
      {
        preview: { referencedKeyCount: 1, danglingReferenceCount: 1 },
        danglingRuling: {
          approved: true,
          count: 1,
          disposition: 'evidence/ruling',
          extra: 1,
        },
      },
    ];
    for (const mediaShape of badMediaShapes) {
      const invalidMedia = validateGateBRecord(
        { ...validGateBRecord(), media: mediaShape },
        gateBContext
      );
      expect(invalidMedia.valid).toBe(false);
      expect(blockerCodes(invalidMedia)).toContain('gate_media_invalid');
    }

    const mediaMissingDanglingRuling = validateGateBRecord(
      {
        ...validGateBRecord(),
        media: { preview: { referencedKeyCount: 1, danglingReferenceCount: 1 } },
      },
      gateBContext
    );
    expect(mediaMissingDanglingRuling.valid).toBe(false);
    expect(blockerCodes(mediaMissingDanglingRuling)).toContain('gate_media_invalid');

    const missingDispositionCounts = validateGateBRecord(
      {
        ...validGateBRecord(),
        operationalDependentsDisposition: undefined,
      },
      gateBContext
    );
    expect(missingDispositionCounts.valid).toBe(false);
    expect(blockerCodes(missingDispositionCounts)).toContain('gate_field_missing');

    const badDispositionShapes = [
      'not-a-record',
      { appointments: 0 },
      { appointments: 0, appointment_addon_services: -1 },
      { appointments: 0, appointment_addon_services: 0, extra_table: 0 },
      { appointments: 1.5, appointment_addon_services: 0 },
    ];
    for (const dispositionShape of badDispositionShapes) {
      const invalidDisposition = validateGateBRecord(
        {
          ...validGateBRecord(),
          operationalDependentsDisposition: dispositionShape,
        },
        gateBContext
      );
      expect(invalidDisposition.valid).toBe(false);
      expect(blockerCodes(invalidDisposition)).toContain('gate_operational_dependents_invalid');
    }

    const crossScopeField = validateGateURecord(
      {
        ...validGateURecord(),
        dispositions: { smokeIdentity: 'evidence/s', demoAccess: 'evidence/d' },
      },
      gateUContext
    );
    expect(crossScopeField.valid).toBe(false);
    expect(blockerCodes(crossScopeField)).toContain('gate_unexpected_field');

    const gateBCrossScopeField = validateGateBRecord(
      {
        ...validGateBRecord(),
        targetPreUpgrade: {
          state: 'pinned_prefix',
          journalRevision: '0008',
          pendingMigrations: 12,
        },
      },
      gateBContext
    );
    expect(gateBCrossScopeField.valid).toBe(false);
    expect(blockerCodes(gateBCrossScopeField)).toContain('gate_unexpected_field');
  });
});

describe('plan output contract', () => {
  it('contains counts, decisions, and blockers only, with no secrets, PII, keys, reset, or promote fields', () => {
    const plan: V1DbMigrationPlan = planV1DbMigration(baseInput());
    expect(Object.keys(plan).sort()).toEqual(['blockers', 'counts', 'decisions']);
    expectNoLeakedValues(plan);
    expectNoResetOrPromoteFields(plan);

    const serialized = JSON.stringify(plan);
    expect(serialized).not.toContain('password');
    expect(serialized).not.toContain('referencedKeys');
    expect(serialized).not.toContain('selector');
  });
});
