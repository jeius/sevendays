// Pure v1 database migration planner and guards (Task 1): no DB connection,
// no environment reads, no script entry point. Every input is a structured
// snapshot supplied by the caller; every output contains counts, decisions,
// and blockers only (never selector values, credential material, media keys,
// or personal data).

export const V1_DB_MIGRATION_TABLES = [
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
] as const;

export type V1DbMigrationTable = (typeof V1_DB_MIGRATION_TABLES)[number];

export const V1_DB_MIGRATION_DELETE_ORDER: readonly V1DbMigrationTable[] = [
  ...V1_DB_MIGRATION_TABLES,
].reverse();

// Out-of-scope tables with FKs into the in-scope set: the dry run must report
// an explicit numeric count for every one (missing/partial data blocks).
export const V1_OUT_OF_SCOPE_DEPENDENCY_TABLES = [
  'appointments',
  'appointment_addon_services',
] as const;

export const V1_DB_MIGRATION_CURRENT_REVISION = '0020' as const;
export const V1_DB_MIGRATION_PINNED_PREFIX_REVISION = '0008' as const;
export const V1_DB_MIGRATION_PENDING_MIGRATION_COUNT = 12 as const;
export const V1_DB_MIGRATION_JOURNAL_TOTAL = 21 as const;

export type PinnedJournalEntry = {
  readonly idx: number;
  readonly tag: string;
  readonly when: number;
  readonly hash: string;
};

export const V1_DB_MIGRATION_JOURNAL: readonly PinnedJournalEntry[] = [
  {
    idx: 0,
    tag: '0000_known_professor_monster',
    when: 1788227652760,
    hash: '7ae6e2a312678700247f6bd3a0567e6da65cf617b02e0b0971241f62b2d06347',
  },
  {
    idx: 1,
    tag: '0001_nice_firebrand',
    when: 1788246732172,
    hash: '1b7fe8eadca5f7ecf46b7fadae1d481ff673fa7c4822cc11c313677612de9112',
  },
  {
    idx: 2,
    tag: '0002_icy_blazing_skull',
    when: 1788773625745,
    hash: '0b834ba077b52092c487759c1629f157fde93ac0f768d43b7974c704ecb72db0',
  },
  {
    idx: 3,
    tag: '0003_free_thaddeus_ross',
    when: 1788774681667,
    hash: 'a411d2bf05cb8358e767d36c29fe521408d1d17eabce81be348f2d358806bea4',
  },
  {
    idx: 4,
    tag: '0004_supreme_magdalene',
    when: 1788788805196,
    hash: '90462ed9264b920284cd1d63c1e8e7bbb213b633a752dcb5e38f07491974c8aa',
  },
  {
    idx: 5,
    tag: '0005_aspiring_firelord',
    when: 1790053387204,
    hash: '6dcef450f3075590987009c3a4436d20b18caf0514d702445d9274af7ca63b5f',
  },
  {
    idx: 6,
    tag: '0006_dry_kid_colt',
    when: 1790350055937,
    hash: 'd60359cef2d3d4483b10942f7e8440a93af4927c7fe34387aaecefd145b5a2ed',
  },
  {
    idx: 7,
    tag: '0007_illegal_epoch',
    when: 1790351697660,
    hash: '56a677a2e57edb194c3a49ed36397492e643a0e1e5ea6c8c79ddc8502ad4e1b9',
  },
  {
    idx: 8,
    tag: '0008_powerful_tyger_tiger',
    when: 1791266890321,
    hash: 'b2a00160ea3892d892552f97977f947f47e4df5fb25cbb8c8d366797775e8a79',
  },
  {
    idx: 9,
    tag: '0009_overrated_hellcat',
    when: 1791769706281,
    hash: '1ff45838b830415e3834f495a3656cdf4b5f573f947d0cd4f3aec6e8ff7cedf9',
  },
  {
    idx: 10,
    tag: '0010_steady_kingpin',
    when: 1791861086634,
    hash: 'd41eea53a2b6257b3a32c40e6e749d1501ddd165a389391c4b1b0e754758535a',
  },
  {
    idx: 11,
    tag: '0011_luxuriant_leech',
    when: 1791886226150,
    hash: 'c49c1f424960e86617c486dc02397df81cae16fd74766570a5a3e55ce487d55a',
  },
  {
    idx: 12,
    tag: '0012_easy_manta',
    when: 1791970523167,
    hash: 'f2fb02615bacb8c6d2d47499a90b78983910efba7adc7c66eefa1a86d537d1d7',
  },
  {
    idx: 13,
    tag: '0013_mean_misty_knight',
    when: 1794551228426,
    hash: 'a8b00531ba9e4c15ef4d1732daa9f5d29aa9cd91dd48119d1516429d4ba32697',
  },
  {
    idx: 14,
    tag: '0014_last_wendell_vaughn',
    when: 1794563239606,
    hash: '1b8203acf899afe537eed4df6da55d558f9cd0dde6240e88b47fd0d7f23f0ac2',
  },
  {
    idx: 15,
    tag: '0015_premium_baron_zemo',
    when: 1795224679761,
    hash: 'a150b0107b369093a8a216b0cf35d5de2cf811fd1fb1dd5f072365969373d5c6',
  },
  {
    idx: 16,
    tag: '0016_tranquil_rawhide_kid',
    when: 1797088951933,
    hash: '152506e6f6276016037f69707b7f278590b53798bac3a44485f9b8fc54c97e2c',
  },
  {
    idx: 17,
    tag: '0017_home_reel_rotation',
    when: 1797133258278,
    hash: '13eba2e26e10c9cad5c2501769397d60b1b6163f90713dfbe6a41d925576489b',
  },
  {
    idx: 18,
    tag: '0018_home_reel_upload',
    when: 1797150198174,
    hash: '535917ceff0024a59a40e9407a5360c8db6273cff790a75b41a247950642a280',
  },
  {
    idx: 19,
    tag: '0019_home_reel_framing',
    when: 1797234414398,
    hash: '69ada344be468df7ac5c83429da7653911cdacd6778cb95a09fe02a43567a201',
  },
  {
    idx: 20,
    tag: '0020_package_cover_images',
    when: 1798013514131,
    hash: '5da3bf88f2a611a2a8e64fd2e904c68ab85da72ae7abc74f4dd8f319def492f7',
  },
];

// Missing-table-safe catalog metadata query: every expected table is left
// joined against pg_class/pg_attribute, so an absent table yields a null
// column row (reported by shapeCatalogSnapshot) instead of a query error.
export const V1_CATALOG_COLUMNS_SQL = `
select
  wanted.name as table_name,
  a.attname as column_name,
  format_type(a.atttypid, a.atttypmod) as data_type,
  a.attnotnull as not_null,
  pg_get_expr(d.adbin, d.adrelid) as default_expr,
  a.attnum as position
from unnest($1::text[]) as wanted(name)
left join pg_class c
  on c.relname = wanted.name
  and c.relkind = 'r'
  and c.relnamespace = 'public'::regnamespace
left join pg_attribute a
  on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
left join pg_attrdef d
  on d.adrelid = a.attrelid and d.adnum = a.attnum
order by wanted.name, a.attnum
`;

export type V1DbMigrationBlockerCode =
  | 'database_pooler_username_invalid'
  | 'database_provider_record_mismatch'
  | 'database_source_pin_mismatch'
  | 'database_destination_pin_mismatch'
  | 'database_same_project'
  | 'database_direction_reversed'
  | 'media_identity_incomplete'
  | 'media_source_pin_mismatch'
  | 'media_destination_pin_mismatch'
  | 'media_same_identity'
  | 'media_direction_reversed'
  | 'journal_source_missing'
  | 'journal_source_count_mismatch'
  | 'journal_source_hash_mismatch'
  | 'journal_source_timestamp_mismatch'
  | 'journal_target_missing'
  | 'journal_target_count_mismatch'
  | 'journal_target_hash_mismatch'
  | 'journal_target_timestamp_mismatch'
  | 'table_absent_source'
  | 'table_absent_target'
  | 'schema_unexpected_table'
  | 'schema_column_mismatch'
  | 'table_scope_mismatch'
  | 'table_count_invalid'
  | 'out_of_scope_dependencies'
  | 'out_of_scope_dependencies_invalid'
  | 'demo_inventory_invalid'
  | 'demo_operational_dependents'
  | 'staff_selection_missing'
  | 'staff_selection_ambiguous'
  | 'staff_selection_inactive'
  | 'staff_selection_credential_less'
  | 'staff_selection_multi_credential'
  | 'destination_access_invalid'
  | 'collision_user_id'
  | 'collision_account_email'
  | 'collision_credential_identifier'
  | 'media_inventory_invalid'
  | 'dangling_media_references'
  | 'gate_not_provided'
  | 'gate_cross_reuse_rejected'
  | 'gate_kind_mismatch'
  | 'gate_scope_mismatch'
  | 'gate_field_missing'
  | 'gate_field_invalid'
  | 'gate_unexpected_field'
  | 'gate_direction_mismatch'
  | 'gate_state_mismatch'
  | 'gate_revision_mismatch'
  | 'gate_pending_mismatch'
  | 'gate_evidence_missing'
  | 'gate_operational_dependents_invalid'
  | 'gate_retirement_invalid'
  | 'gate_media_invalid';

export type V1DbMigrationBlocker = {
  readonly code: V1DbMigrationBlockerCode;
  readonly count?: number;
  readonly table?: string;
};

export type IdentityCheckResult = {
  readonly valid: boolean;
  readonly blockers: readonly V1DbMigrationBlocker[];
};

export type DatabaseIdentityPin = {
  sourceProjectRef: string;
  destinationProjectRef: string;
};

export type ObservedDatabaseIdentity = {
  poolerUsername: string;
  providerProjectRef: string;
};

export type ObservedDatabaseIdentities = {
  source: ObservedDatabaseIdentity;
  destination: ObservedDatabaseIdentity;
};

export type MediaIdentity = {
  accountId: string;
  bucket: string;
};

export type MediaIdentityPin = {
  source: MediaIdentity;
  destination: MediaIdentity;
};

export type ObservedMediaIdentities = {
  source: MediaIdentity;
  destination: MediaIdentity;
};

export type JournalEntrySnapshot = {
  hash: string;
  createdAt: number | string;
};

export type JournalMatrixResult = {
  readonly accepted: boolean;
  readonly sourceState: 'exact_current' | 'missing' | 'invalid';
  readonly targetState: 'pinned_prefix_pending_12' | 'exact_current_plus_0' | 'missing' | 'invalid';
  readonly pendingMigrations: number;
  readonly blockers: readonly V1DbMigrationBlocker[];
};

export type CatalogColumnRow = {
  readonly table_name: string;
  readonly column_name: string | null;
  readonly data_type: string | null;
  readonly not_null: boolean | null;
  readonly default_expr: string | null;
  readonly position?: number | null;
};

export type SchemaColumn = {
  name: string;
  dataType: string;
  notNull: boolean;
  defaultValue: string | null;
};

export type SchemaTableSnapshot = {
  columns: readonly SchemaColumn[];
};

export type SchemaSnapshot = {
  tables: Record<string, SchemaTableSnapshot | null>;
};

export type AcceptedTargetJournalState = 'pinned_prefix_pending_12' | 'exact_current_plus_0';

export type SchemaComparisonResult = {
  readonly ok: boolean;
  readonly absentSourceTables: readonly string[];
  readonly absentTargetTables: readonly string[];
  readonly mismatchedSourceTables: readonly string[];
  readonly mismatchedTargetTables: readonly string[];
  readonly unexpectedTargetTables: readonly string[];
  readonly blockers: readonly V1DbMigrationBlocker[];
};

export type StaffUserCandidate = {
  readonly id: string;
  readonly email: string;
  readonly name?: string;
  readonly role: string | null;
  readonly banned: boolean;
};

export type StaffCredentialCandidate = {
  readonly id: string;
  readonly userId: string;
  readonly providerId: string;
  readonly accountId?: string | null;
  readonly password: string | null;
};

export type StaffSelectionOutcome =
  | 'selected'
  | 'missing'
  | 'ambiguous'
  | 'inactive'
  | 'credential_less'
  | 'multi_credential';

export type StaffSelectionClassification = {
  readonly outcome: StaffSelectionOutcome;
  readonly selectedUserId: string | null;
  readonly credentialCount: number;
  readonly blockers: readonly V1DbMigrationBlocker[];
};

export type SelectedStaffReference = {
  readonly id: string;
  readonly email: string;
  readonly credentialIdentifiers: readonly string[];
};

export type DestinationAccessInventory = {
  readonly userIds: readonly string[];
  readonly accountEmails: readonly string[];
  readonly credentialIdentifiers: readonly string[];
};

export type StaffCollisionResult = {
  readonly clear: boolean;
  readonly counts: {
    readonly userId: number;
    readonly accountEmail: number;
    readonly credentialIdentifier: number;
    readonly total: number;
  };
  readonly blockers: readonly V1DbMigrationBlocker[];
};

export type ImageMediaRowInput = {
  readonly imageKey: string;
  readonly purpose: string;
  readonly status: string;
  readonly originalKey: string | null;
  readonly renditions: unknown;
};

export type CarriedMediaReferencesInput = {
  readonly galleryPhotoKeys?: readonly (string | null | undefined)[];
  readonly siteLogoKeys?: readonly (string | null | undefined)[];
  readonly homeReelPhotoKeys?: readonly (string | null | undefined)[];
  readonly branchCoverKeys?: readonly (string | null | undefined)[];
  readonly studioServiceCoverKeys?: readonly (string | null | undefined)[];
  readonly packageCoverKeys?: readonly (string | null | undefined)[];
  readonly images?: readonly ImageMediaRowInput[];
};

export type ReferencedMediaKeyInventory = {
  readonly keys: readonly string[];
  readonly counts: {
    readonly total: number;
    readonly tmpExcluded: number;
    readonly galleryPhotos: number;
    readonly siteLogos: number;
    readonly homeReelFrames: number;
    readonly branchCovers: number;
    readonly studioServiceCovers: number;
    readonly packageCovers: number;
    readonly images: number;
  };
};

export type MigrationDirectionBinding = {
  readonly sourceProjectRef: string;
  readonly destinationProjectRef: string;
  readonly sourceMedia: MediaIdentity;
  readonly destinationMedia: MediaIdentity;
};

export type GateUContext = {
  readonly direction: MigrationDirectionBinding;
};

export type GateBContext = {
  readonly direction: MigrationDirectionBinding;
};

export type GateURecord = {
  readonly gate: 'U';
  readonly scope: 'schema_only';
  readonly recordId: string;
  readonly approvedAt: string;
  readonly direction: MigrationDirectionBinding;
  readonly targetPreUpgrade: {
    readonly state: 'pinned_prefix';
    readonly journalRevision: '0008';
    readonly pendingMigrations: 12;
  };
  readonly targetPostUpgrade: {
    readonly state: 'exact_current';
    readonly journalRevision: '0020';
    readonly pendingMigrations: 0;
  };
  readonly evidence: {
    readonly previewResults: readonly string[];
    readonly backups: readonly string[];
  };
};

export type GateBDanglingRuling = {
  readonly approved: boolean;
  readonly count: number;
  readonly disposition: string;
};

export type GateBMediaRecord = {
  readonly preview: {
    readonly referencedKeyCount: number;
    readonly danglingReferenceCount: number;
  };
  readonly danglingRuling: GateBDanglingRuling | null;
};

export type GateBRecord = {
  readonly gate: 'B';
  readonly scope: 'data_media_retirement';
  readonly recordId: string;
  readonly approvedAt: string;
  readonly direction: MigrationDirectionBinding;
  readonly targetState: {
    readonly state: 'exact_current';
    readonly journalRevision: '0020';
    readonly pendingMigrations: 0;
  };
  readonly evidence: {
    readonly previewResults: readonly string[];
    readonly backups: readonly string[];
  };
  readonly dispositions: {
    readonly smokeIdentity: string;
    readonly demoAccess: string;
  };
  // Media dry-run preview binding (counts only) plus the owner ruling for
  // any dangling source references. A nonzero dangling preview requires an
  // approved ruling whose count matches the bound preview count.
  readonly media: GateBMediaRecord;
  // Out-of-scope operational dependent rows approved for disposal during
  // --apply, bound per table to the observed destination counts. Distinct
  // from retirementConfirmation's own id/count confirmation.
  readonly operationalDependentsDisposition: Readonly<
    Record<(typeof V1_OUT_OF_SCOPE_DEPENDENCY_TABLES)[number], number>
  >;
  readonly retirementConfirmation: {
    readonly userIds: readonly string[];
    readonly credentialIds: readonly string[];
    readonly sessionIds: readonly string[];
    // Retirement-specific count of operational dependents of the confirmed
    // demo accounts; never used as the out-of-scope disposal count.
    readonly operationalDependents: number;
  };
};

export type GateValidationResult = {
  readonly valid: boolean;
  readonly gate: 'U' | 'B';
  readonly blockers: readonly V1DbMigrationBlocker[];
};

export type DestinationDemoInventory = {
  users: number;
  credentials: number;
  sessions: number;
  smokeIdentityDependents: number;
  operationalDependents: number;
};

export type V1DbMigrationPlanInput = {
  identities: {
    database: {
      pin: DatabaseIdentityPin;
      observed: ObservedDatabaseIdentities;
    };
    media: {
      pin: MediaIdentityPin;
      observed: ObservedMediaIdentities;
    };
  };
  journal: {
    source: JournalEntrySnapshot[] | null;
    target: JournalEntrySnapshot[] | null;
  };
  schema: {
    source: SchemaSnapshot;
    target: SchemaSnapshot;
  };
  tableCounts: Record<string, number>;
  outOfScopeDependencies?: Record<string, number>;
  demoInventory: DestinationDemoInventory;
  staff: {
    matchedUsers: readonly StaffUserCandidate[];
    credentialsByUserId: Readonly<Record<string, readonly StaffCredentialCandidate[]>>;
    destinationAccess: DestinationAccessInventory;
  };
  media: {
    referencedKeys: string[];
    danglingReferenceCount: number;
    danglingRuling?: { approved: boolean; count: number } | null;
  };
};

export type TargetUpgradeDecision = 'apply_pending_12' | 'noop_plus_0' | 'blocked';

export type V1DbMigrationPlanCounts = {
  readonly tableRows: Readonly<Record<string, number>>;
  readonly tableRowTotal: number;
  readonly scopeTableCount: number;
  readonly outOfScopeDependencies: {
    readonly byTable: Readonly<Record<string, number>>;
    readonly total: number;
  };
  readonly demoInventory: DestinationDemoInventory;
  readonly collisions: {
    readonly userId: number;
    readonly accountEmail: number;
    readonly credentialIdentifier: number;
    readonly total: number;
  };
  readonly media: {
    readonly referencedKeyCount: number;
    readonly danglingReferences: number;
  };
  readonly journals: {
    readonly sourceEntries: number;
    readonly targetEntries: number;
    readonly pendingMigrations: number;
  };
  readonly schemas: {
    readonly absentSourceTables: number;
    readonly absentTargetTables: number;
    readonly mismatchedSourceTables: number;
    readonly mismatchedTargetTables: number;
    readonly unexpectedTargetTables: number;
  };
  readonly staff: {
    readonly outcome: StaffSelectionOutcome;
    readonly credentialCount: number;
  };
  readonly tablesToReplace: number;
};

export type V1DbMigrationPlanDecisions = {
  readonly databaseIdentityValid: boolean;
  readonly mediaIdentityValid: boolean;
  readonly directionValid: boolean;
  readonly journalAccepted: boolean;
  readonly targetUpgrade: TargetUpgradeDecision;
  readonly schemaAccepted: boolean;
  readonly tableScopeValid: boolean;
  readonly dependenciesClear: boolean;
  readonly demoInventoryClear: boolean;
  readonly staffSelection: StaffSelectionOutcome;
  readonly collisionsClear: boolean;
  readonly mediaClear: boolean;
  readonly previewClear: boolean;
  readonly applyAllowed: boolean;
  readonly writesPlanned: 0 | 18;
};

export type V1DbMigrationPlan = {
  readonly counts: V1DbMigrationPlanCounts;
  readonly decisions: V1DbMigrationPlanDecisions;
  readonly blockers: readonly V1DbMigrationBlocker[];
};

export const V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0008: Readonly<
  Record<string, readonly SchemaColumn[]>
> = {
  addon_services: [
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'description', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'name', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'price_cents', dataType: 'integer', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  attires: [
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'name', dataType: 'text', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  branch_studio_services: [
    { name: 'branch_id', dataType: 'uuid', notNull: true, defaultValue: null },
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'studio_service_id', dataType: 'uuid', notNull: true, defaultValue: null },
  ],
  branches: [
    { name: 'accepts_walk_ins', dataType: 'boolean', notNull: true, defaultValue: 'false' },
    { name: 'address', dataType: 'text', notNull: true, defaultValue: null },
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'name', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'phone', dataType: 'text', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  frames: [
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'frame_number', dataType: 'integer', notNull: true, defaultValue: null },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'service_package_id', dataType: 'uuid', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  gallery_categories: [
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'name', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'position', dataType: 'integer', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  gallery_photos: [
    { name: 'caption', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'category_id', dataType: 'uuid', notNull: false, defaultValue: null },
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'position', dataType: 'integer', notNull: true, defaultValue: null },
    { name: 'r2_key', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'title', dataType: 'text', notNull: false, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  package_inclusion_attires: [
    { name: 'attire_id', dataType: 'uuid', notNull: true, defaultValue: null },
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'inclusion_id', dataType: 'uuid', notNull: true, defaultValue: null },
    { name: 'position', dataType: 'integer', notNull: true, defaultValue: null },
  ],
  package_inclusions: [
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'description', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'frame_id', dataType: 'uuid', notNull: false, defaultValue: null },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'kind', dataType: 'package_inclusion_kind', notNull: true, defaultValue: null },
    { name: 'position', dataType: 'integer', notNull: true, defaultValue: null },
    { name: 'print_size_id', dataType: 'uuid', notNull: false, defaultValue: null },
    { name: 'quantity', dataType: 'integer', notNull: false, defaultValue: null },
    { name: 'service_package_id', dataType: 'uuid', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  print_sizes: [
    { name: 'code', dataType: 'text', notNull: true, defaultValue: null },
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'description', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  service_packages: [
    { name: 'cover_image_key', dataType: 'text', notNull: false, defaultValue: null },
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'description', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'duration_minutes', dataType: 'integer', notNull: false, defaultValue: null },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'is_featured', dataType: 'boolean', notNull: true, defaultValue: 'false' },
    { name: 'name', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'price_cents', dataType: 'integer', notNull: true, defaultValue: null },
    { name: 'slug', dataType: 'text', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  studio_service_addon_services: [
    { name: 'addon_service_id', dataType: 'uuid', notNull: true, defaultValue: null },
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'studio_service_id', dataType: 'uuid', notNull: true, defaultValue: null },
  ],
  studio_services: [
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'description', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'name', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'price_cents', dataType: 'integer', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  testimonials: [
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'person', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'position', dataType: 'integer', notNull: true, defaultValue: null },
    { name: 'quote', dataType: 'text', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
};

export const V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0020: Readonly<
  Record<string, readonly SchemaColumn[]>
> = {
  addon_services: [
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'description', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'name', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'price_cents', dataType: 'integer', notNull: false, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  attires: [
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'name', dataType: 'text', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  branch_studio_services: [
    { name: 'branch_id', dataType: 'uuid', notNull: true, defaultValue: null },
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'studio_service_id', dataType: 'uuid', notNull: true, defaultValue: null },
  ],
  branches: [
    { name: 'accepts_walk_ins', dataType: 'boolean', notNull: true, defaultValue: 'false' },
    { name: 'address', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'apple_maps_url', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'cover_image_key', dataType: 'text', notNull: false, defaultValue: null },
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'google_maps_url', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'latitude', dataType: 'double precision', notNull: false, defaultValue: null },
    { name: 'longitude', dataType: 'double precision', notNull: false, defaultValue: null },
    { name: 'name', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'phone', dataType: 'text', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  frames: [
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'frame_number', dataType: 'integer', notNull: true, defaultValue: null },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'service_package_id', dataType: 'uuid', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  gallery_categories: [
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'name', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'position', dataType: 'integer', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  gallery_photos: [
    { name: 'caption', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'category_id', dataType: 'uuid', notNull: false, defaultValue: null },
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'position', dataType: 'integer', notNull: true, defaultValue: null },
    { name: 'r2_key', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'title', dataType: 'text', notNull: false, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  home_reel_frames: [
    { name: 'focus_x', dataType: 'double precision', notNull: false, defaultValue: null },
    { name: 'focus_y', dataType: 'double precision', notNull: false, defaultValue: null },
    { name: 'gallery_photo_id', dataType: 'uuid', notNull: false, defaultValue: null },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'position', dataType: 'integer', notNull: true, defaultValue: null },
    { name: 'reel_photo_alt', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'reel_photo_key', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'zoom_ticks', dataType: 'integer', notNull: false, defaultValue: null },
  ],
  home_reel_settings: [
    { name: 'id', dataType: 'integer', notNull: true, defaultValue: null },
    { name: 'rotation_enabled', dataType: 'boolean', notNull: true, defaultValue: 'false' },
  ],
  images: [
    { name: 'height', dataType: 'integer', notNull: false, defaultValue: null },
    { name: 'image_key', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'original_key', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'purpose', dataType: 'image_purpose', notNull: true, defaultValue: null },
    { name: 'renditions', dataType: 'jsonb', notNull: true, defaultValue: null },
    { name: 'status', dataType: 'image_status', notNull: true, defaultValue: null },
    { name: 'width', dataType: 'integer', notNull: false, defaultValue: null },
  ],
  package_inclusion_attires: [
    { name: 'attire_id', dataType: 'uuid', notNull: true, defaultValue: null },
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'inclusion_id', dataType: 'uuid', notNull: true, defaultValue: null },
    { name: 'position', dataType: 'integer', notNull: true, defaultValue: null },
  ],
  package_inclusions: [
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'description', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'frame_id', dataType: 'uuid', notNull: false, defaultValue: null },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'kind', dataType: 'package_inclusion_kind', notNull: true, defaultValue: null },
    { name: 'position', dataType: 'integer', notNull: true, defaultValue: null },
    { name: 'print_size_id', dataType: 'uuid', notNull: false, defaultValue: null },
    { name: 'quantity', dataType: 'integer', notNull: false, defaultValue: null },
    { name: 'service_package_id', dataType: 'uuid', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  print_sizes: [
    { name: 'code', dataType: 'text', notNull: true, defaultValue: null },
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'description', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  service_packages: [
    { name: 'cover_image_key', dataType: 'text', notNull: false, defaultValue: null },
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'description', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'duration_minutes', dataType: 'integer', notNull: false, defaultValue: null },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'is_featured', dataType: 'boolean', notNull: true, defaultValue: 'false' },
    { name: 'name', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'price_cents', dataType: 'integer', notNull: false, defaultValue: null },
    { name: 'slug', dataType: 'text', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  site_settings: [
    { name: 'about_description', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'about_story', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'about_title', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'banner_body', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'banner_is_active', dataType: 'boolean', notNull: true, defaultValue: 'false' },
    { name: 'banner_title', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'branches_description', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'branches_title', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'brand_name', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'brand_tagline', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'contact_email', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'contact_phone', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'home_description', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'home_title', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'kicker_gallery', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'kicker_packages', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'kicker_services', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'kicker_testimonials', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'logo_image_key', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'packages_description', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'packages_title', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'services_description', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'services_title', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'social_facebook', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'social_instagram', dataType: 'text', notNull: false, defaultValue: null },
    { name: 'social_tiktok', dataType: 'text', notNull: false, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  studio_service_addon_services: [
    { name: 'addon_service_id', dataType: 'uuid', notNull: true, defaultValue: null },
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'studio_service_id', dataType: 'uuid', notNull: true, defaultValue: null },
  ],
  studio_services: [
    { name: 'cover_image_key', dataType: 'text', notNull: false, defaultValue: null },
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'description', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'name', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'price_cents', dataType: 'integer', notNull: false, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
  testimonials: [
    {
      name: 'created_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
    { name: 'id', dataType: 'uuid', notNull: true, defaultValue: 'gen_random_uuid()' },
    { name: 'is_active', dataType: 'boolean', notNull: true, defaultValue: 'true' },
    { name: 'person', dataType: 'text', notNull: true, defaultValue: null },
    { name: 'position', dataType: 'integer', notNull: true, defaultValue: null },
    { name: 'quote', dataType: 'text', notNull: true, defaultValue: null },
    {
      name: 'updated_at',
      dataType: 'timestamp with time zone',
      notNull: true,
      defaultValue: 'now()',
    },
  ],
};

function makeBlocker(
  code: V1DbMigrationBlockerCode,
  extra?: { readonly count?: number; readonly table?: string }
): V1DbMigrationBlocker {
  return extra ? { code, ...extra } : { code };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

const POOLER_USERNAME_PATTERN = /^postgres\.([a-z0-9][a-z0-9-]*)$/;

export function parsePoolerProjectRef(username: string): string | null {
  if (typeof username !== 'string') return null;
  const match = POOLER_USERNAME_PATTERN.exec(username);
  return match?.[1] ?? null;
}

export function validateDatabaseIdentityPin(input: {
  readonly pin: DatabaseIdentityPin;
  readonly observed: ObservedDatabaseIdentities;
}): IdentityCheckResult {
  const blockers: V1DbMigrationBlocker[] = [];
  const pinSource = input.pin?.sourceProjectRef;
  const pinDest = input.pin?.destinationProjectRef;
  const observedSource = input.observed?.source;
  const observedDest = input.observed?.destination;

  if (!isNonEmptyString(pinSource) || !isNonEmptyString(pinDest)) {
    blockers.push(makeBlocker('database_source_pin_mismatch'));
  }
  const sourceParsed = parsePoolerProjectRef(observedSource?.poolerUsername ?? '');
  const destParsed = parsePoolerProjectRef(observedDest?.poolerUsername ?? '');
  if (!sourceParsed || !destParsed) {
    blockers.push(makeBlocker('database_pooler_username_invalid'));
  }

  let providerMismatches = 0;
  if (sourceParsed !== null && observedSource?.providerProjectRef !== sourceParsed) {
    providerMismatches += 1;
  }
  if (destParsed !== null && observedDest?.providerProjectRef !== destParsed) {
    providerMismatches += 1;
  }
  if (providerMismatches > 0) {
    blockers.push(makeBlocker('database_provider_record_mismatch', { count: providerMismatches }));
  }

  const pinnedSame =
    isNonEmptyString(pinSource) && isNonEmptyString(pinDest) && pinSource === pinDest;
  const observedSame = sourceParsed !== null && destParsed !== null && sourceParsed === destParsed;
  if (pinnedSame || observedSame) {
    blockers.push(makeBlocker('database_same_project'));
  }

  const reversed =
    !pinnedSame &&
    sourceParsed !== null &&
    destParsed !== null &&
    sourceParsed === pinDest &&
    destParsed === pinSource;
  if (reversed) {
    blockers.push(makeBlocker('database_direction_reversed'));
  } else {
    if (sourceParsed !== null && sourceParsed !== pinSource) {
      blockers.push(makeBlocker('database_source_pin_mismatch'));
    }
    if (destParsed !== null && destParsed !== pinDest) {
      blockers.push(makeBlocker('database_destination_pin_mismatch'));
    }
  }

  return { valid: blockers.length === 0, blockers };
}

function sameMediaIdentity(a: MediaIdentity | undefined, b: MediaIdentity | undefined): boolean {
  return (
    isNonEmptyString(a?.accountId) &&
    isNonEmptyString(a?.bucket) &&
    a?.accountId === b?.accountId &&
    a?.bucket === b?.bucket
  );
}

export function validateMediaIdentityPin(input: {
  readonly pin: MediaIdentityPin;
  readonly observed: ObservedMediaIdentities;
}): IdentityCheckResult {
  const blockers: V1DbMigrationBlocker[] = [];
  const pinSource = input.pin?.source;
  const pinDest = input.pin?.destination;
  const observedSource = input.observed?.source;
  const observedDest = input.observed?.destination;
  const allIdentities = [pinSource, pinDest, observedSource, observedDest];
  if (
    allIdentities.some(
      (identity) => !isNonEmptyString(identity?.accountId) || !isNonEmptyString(identity?.bucket)
    )
  ) {
    blockers.push(makeBlocker('media_identity_incomplete'));
  }

  const pinnedSame = sameMediaIdentity(pinSource, pinDest);
  const observedSame = sameMediaIdentity(observedSource, observedDest);
  if (pinnedSame || observedSame) {
    blockers.push(makeBlocker('media_same_identity'));
  }

  const reversed =
    !pinnedSame &&
    sameMediaIdentity(observedSource, pinDest) &&
    sameMediaIdentity(observedDest, pinSource);
  if (reversed) {
    blockers.push(makeBlocker('media_direction_reversed'));
  } else {
    if (!sameMediaIdentity(observedSource, pinSource)) {
      blockers.push(makeBlocker('media_source_pin_mismatch'));
    }
    if (!sameMediaIdentity(observedDest, pinDest)) {
      blockers.push(makeBlocker('media_destination_pin_mismatch'));
    }
  }

  return { valid: blockers.length === 0, blockers };
}

function normalizeJournalWhen(value: number | string | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && Number.isInteger(value) ? value : null;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && Number.isInteger(parsed) ? parsed : null;
  }
  return null;
}

type JournalEntryMismatches = {
  hashMismatch: boolean;
  timestampMismatch: boolean;
};

function compareJournalEntries(
  entries: readonly JournalEntrySnapshot[],
  expectedCount: number
): JournalEntryMismatches {
  let hashMismatch = false;
  let timestampMismatch = false;
  const count = Math.min(entries.length, expectedCount, V1_DB_MIGRATION_JOURNAL.length);
  for (let index = 0; index < count; index += 1) {
    const actual = entries[index];
    const expected = V1_DB_MIGRATION_JOURNAL[index];
    if (!actual || !expected) {
      hashMismatch = true;
      timestampMismatch = true;
      continue;
    }
    if (typeof actual.hash !== 'string' || actual.hash !== expected.hash) {
      hashMismatch = true;
    }
    const when = normalizeJournalWhen(actual.createdAt);
    if (when === null || when !== expected.when) {
      timestampMismatch = true;
    }
  }
  return { hashMismatch, timestampMismatch };
}

export function acceptJournalMatrix(input: {
  readonly source: readonly JournalEntrySnapshot[] | null;
  readonly target: readonly JournalEntrySnapshot[] | null;
}): JournalMatrixResult {
  const blockers: V1DbMigrationBlocker[] = [];
  let sourceState: JournalMatrixResult['sourceState'] = 'exact_current';
  const source = input.source;

  if (!Array.isArray(source) || source.length === 0) {
    sourceState = 'missing';
    blockers.push(makeBlocker('journal_source_missing'));
  } else {
    const mismatches = compareJournalEntries(source, V1_DB_MIGRATION_JOURNAL_TOTAL);
    if (source.length !== V1_DB_MIGRATION_JOURNAL_TOTAL) {
      blockers.push(makeBlocker('journal_source_count_mismatch', { count: source.length }));
    }
    if (mismatches.hashMismatch) {
      blockers.push(makeBlocker('journal_source_hash_mismatch'));
    }
    if (mismatches.timestampMismatch) {
      blockers.push(makeBlocker('journal_source_timestamp_mismatch'));
    }
    if (blockers.length > 0) sourceState = 'invalid';
  }

  let targetState: JournalMatrixResult['targetState'] = 'invalid';
  let pendingMigrations = 0;
  let targetClear = false;
  const target = input.target;

  if (!Array.isArray(target) || target.length === 0) {
    targetState = 'missing';
    blockers.push(makeBlocker('journal_target_missing'));
  } else if (target.length === 9) {
    const mismatches = compareJournalEntries(target, 9);
    if (!mismatches.hashMismatch && !mismatches.timestampMismatch) {
      targetClear = true;
      targetState = 'pinned_prefix_pending_12';
      pendingMigrations = 12;
    } else {
      if (mismatches.hashMismatch) blockers.push(makeBlocker('journal_target_hash_mismatch'));
      if (mismatches.timestampMismatch) {
        blockers.push(makeBlocker('journal_target_timestamp_mismatch'));
      }
    }
  } else if (target.length === V1_DB_MIGRATION_JOURNAL_TOTAL) {
    const mismatches = compareJournalEntries(target, V1_DB_MIGRATION_JOURNAL_TOTAL);
    if (!mismatches.hashMismatch && !mismatches.timestampMismatch) {
      targetClear = true;
      targetState = 'exact_current_plus_0';
      pendingMigrations = 0;
    } else {
      if (mismatches.hashMismatch) blockers.push(makeBlocker('journal_target_hash_mismatch'));
      if (mismatches.timestampMismatch) {
        blockers.push(makeBlocker('journal_target_timestamp_mismatch'));
      }
    }
  } else {
    const mismatches = compareJournalEntries(
      target,
      Math.min(target.length, V1_DB_MIGRATION_JOURNAL_TOTAL)
    );
    blockers.push(makeBlocker('journal_target_count_mismatch', { count: target.length }));
    if (mismatches.hashMismatch) blockers.push(makeBlocker('journal_target_hash_mismatch'));
    if (mismatches.timestampMismatch) {
      blockers.push(makeBlocker('journal_target_timestamp_mismatch'));
    }
  }

  const accepted = sourceState === 'exact_current' && targetClear && blockers.length === 0;
  return {
    accepted,
    sourceState,
    targetState,
    pendingMigrations,
    blockers,
  };
}

export function shapeCatalogSnapshot(
  rows: readonly CatalogColumnRow[],
  expectedTables: readonly string[]
): SchemaSnapshot {
  const builders = new Map<string, SchemaColumn[]>();
  for (const table of expectedTables) {
    builders.set(table, []);
  }
  for (const row of rows ?? []) {
    if (!row || !isNonEmptyString(row.table_name)) continue;
    const columns = builders.get(row.table_name);
    if (!columns) continue;
    if (row.column_name === null || row.column_name === undefined) continue;
    if (typeof row.column_name !== 'string' || row.column_name.length === 0) continue;
    columns.push({
      name: row.column_name,
      dataType: typeof row.data_type === 'string' ? row.data_type : '',
      notNull: row.not_null === true,
      defaultValue: typeof row.default_expr === 'string' ? row.default_expr : null,
    });
  }
  const tables: Record<string, SchemaTableSnapshot | null> = {};
  for (const table of expectedTables) {
    const columns = builders.get(table) ?? [];
    tables[table] =
      columns.length === 0
        ? null
        : {
            columns: [...columns].sort((a, b) => a.name.localeCompare(b.name)),
          };
  }
  return { tables };
}

function normalizeSchemaColumns(columns: readonly SchemaColumn[]): SchemaColumn[] {
  return [...columns].sort((a, b) => a.name.localeCompare(b.name));
}

function schemaColumnsMatch(
  actual: readonly SchemaColumn[] | undefined,
  expected: readonly SchemaColumn[] | undefined
): boolean {
  if (!actual || !expected) return false;
  const actualSorted = normalizeSchemaColumns(actual);
  const expectedSorted = normalizeSchemaColumns(expected);
  if (actualSorted.length !== expectedSorted.length) return false;
  for (let index = 0; index < actualSorted.length; index += 1) {
    const a = actualSorted[index];
    const b = expectedSorted[index];
    if (!a || !b) return false;
    if (
      a.name !== b.name ||
      a.dataType !== b.dataType ||
      a.notNull !== b.notNull ||
      a.defaultValue !== b.defaultValue
    ) {
      return false;
    }
  }
  return true;
}

export function compareMigrationSchemas(input: {
  readonly source: SchemaSnapshot;
  readonly target: SchemaSnapshot;
  readonly targetJournalState: AcceptedTargetJournalState;
}): SchemaComparisonResult {
  const blockers: V1DbMigrationBlocker[] = [];
  const absentSourceTables: string[] = [];
  const absentTargetTables: string[] = [];
  const mismatchedSourceTables: string[] = [];
  const mismatchedTargetTables: string[] = [];
  const unexpectedTargetTables: string[] = [];
  const expectedSourceSchema = V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0020;
  const expectedTargetSchema =
    input.targetJournalState === 'pinned_prefix_pending_12'
      ? V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0008
      : V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0020;

  for (const table of V1_DB_MIGRATION_TABLES) {
    const sourceTable = input.source?.tables?.[table] ?? null;
    const expectedSourceColumns = expectedSourceSchema[table];
    if (sourceTable === null) {
      absentSourceTables.push(table);
      blockers.push(makeBlocker('table_absent_source', { table }));
    } else if (
      expectedSourceColumns &&
      !schemaColumnsMatch(sourceTable.columns, expectedSourceColumns)
    ) {
      mismatchedSourceTables.push(table);
      blockers.push(makeBlocker('schema_column_mismatch', { table }));
    }

    const targetTable = input.target?.tables?.[table] ?? null;
    const expectedTargetColumns = expectedTargetSchema[table];
    if (targetTable === null) {
      absentTargetTables.push(table);
      if (expectedTargetColumns) {
        blockers.push(makeBlocker('table_absent_target', { table }));
      }
    } else if (!expectedTargetColumns) {
      unexpectedTargetTables.push(table);
      blockers.push(makeBlocker('schema_unexpected_table', { table }));
    } else if (!schemaColumnsMatch(targetTable.columns, expectedTargetColumns)) {
      mismatchedTargetTables.push(table);
      blockers.push(makeBlocker('schema_column_mismatch', { table }));
    }
  }

  return {
    ok: blockers.length === 0,
    absentSourceTables,
    absentTargetTables,
    mismatchedSourceTables,
    mismatchedTargetTables,
    unexpectedTargetTables,
    blockers,
  };
}

export function classifyStaffSelection(input: {
  readonly matchedUsers: readonly StaffUserCandidate[];
  readonly credentialsByUserId: Readonly<Record<string, readonly StaffCredentialCandidate[]>>;
}): StaffSelectionClassification {
  const matchedUsers = Array.isArray(input.matchedUsers) ? input.matchedUsers : [];
  if (matchedUsers.length === 0) {
    return {
      outcome: 'missing',
      selectedUserId: null,
      credentialCount: 0,
      blockers: [makeBlocker('staff_selection_missing')],
    };
  }
  if (matchedUsers.length > 1) {
    return {
      outcome: 'ambiguous',
      selectedUserId: null,
      credentialCount: 0,
      blockers: [makeBlocker('staff_selection_ambiguous', { count: matchedUsers.length })],
    };
  }
  const user = matchedUsers[0];
  if (!user) {
    return {
      outcome: 'missing',
      selectedUserId: null,
      credentialCount: 0,
      blockers: [makeBlocker('staff_selection_missing')],
    };
  }
  const credentials = input.credentialsByUserId?.[user.id] ?? [];
  const credentialCount = Array.isArray(credentials) ? credentials.length : 0;

  if (user.banned === true) {
    return {
      outcome: 'inactive',
      selectedUserId: null,
      credentialCount,
      blockers: [makeBlocker('staff_selection_inactive')],
    };
  }
  if (credentialCount === 0) {
    return {
      outcome: 'credential_less',
      selectedUserId: null,
      credentialCount: 0,
      blockers: [makeBlocker('staff_selection_credential_less')],
    };
  }
  if (credentialCount > 1) {
    return {
      outcome: 'multi_credential',
      selectedUserId: null,
      credentialCount,
      blockers: [makeBlocker('staff_selection_multi_credential', { count: credentialCount })],
    };
  }
  const credential = credentials[0];
  if (!credential || !isNonEmptyString(credential.password)) {
    return {
      outcome: 'credential_less',
      selectedUserId: null,
      credentialCount: 1,
      blockers: [makeBlocker('staff_selection_credential_less')],
    };
  }
  return {
    outcome: 'selected',
    selectedUserId: user.id,
    credentialCount: 1,
    blockers: [],
  };
}

export function staffCredentialIdentifiers(
  credential: Pick<StaffCredentialCandidate, 'id' | 'accountId'>
): string[] {
  const identifiers = new Set<string>();
  if (isNonEmptyString(credential.id)) identifiers.add(credential.id);
  if (isNonEmptyString(credential.accountId)) identifiers.add(credential.accountId);
  return [...identifiers];
}

export function classifyStaffCollisions(input: {
  readonly selectedUser: SelectedStaffReference;
  readonly destination: DestinationAccessInventory;
}): StaffCollisionResult {
  const blockers: V1DbMigrationBlocker[] = [];
  const userIds = input.destination?.userIds;
  const accountEmails = input.destination?.accountEmails;
  const credentialIdentifiers = input.destination?.credentialIdentifiers;
  let invalid = false;
  if (
    !Array.isArray(userIds) ||
    !Array.isArray(accountEmails) ||
    !Array.isArray(credentialIdentifiers) ||
    !userIds.every((value) => typeof value === 'string') ||
    !accountEmails.every((value) => typeof value === 'string') ||
    !credentialIdentifiers.every((value) => typeof value === 'string')
  ) {
    invalid = true;
    blockers.push(makeBlocker('destination_access_invalid'));
  }
  const normalizedEmail = input.selectedUser.email.trim().toLowerCase();
  const matchingUserIds = Array.isArray(userIds)
    ? userIds.filter((id) => id === input.selectedUser.id).length
    : 0;
  const matchingEmails = Array.isArray(accountEmails)
    ? accountEmails.filter((email) => email.trim().toLowerCase() === normalizedEmail).length
    : 0;
  const sourceIdentifiers = new Set(
    (input.selectedUser.credentialIdentifiers ?? []).filter((value) => isNonEmptyString(value))
  );
  const matchingCredentials = Array.isArray(credentialIdentifiers)
    ? credentialIdentifiers.filter((identifier) => sourceIdentifiers.has(identifier)).length
    : 0;

  if (matchingUserIds > 0) {
    blockers.push(makeBlocker('collision_user_id', { count: matchingUserIds }));
  }
  if (matchingEmails > 0) {
    blockers.push(makeBlocker('collision_account_email', { count: matchingEmails }));
  }
  if (matchingCredentials > 0) {
    blockers.push(makeBlocker('collision_credential_identifier', { count: matchingCredentials }));
  }
  const total = matchingUserIds + matchingEmails + matchingCredentials;
  return {
    clear: total === 0 && !invalid,
    counts: {
      userId: matchingUserIds,
      accountEmail: matchingEmails,
      credentialIdentifier: matchingCredentials,
      total,
    },
    blockers,
  };
}

function extractionRenditionKeys(renditions: unknown): string[] {
  if (!Array.isArray(renditions)) return [];
  const keys: string[] = [];
  for (const item of renditions) {
    if (!isRecord(item)) continue;
    const key = item.key;
    if (typeof key === 'string' && key.length > 0) keys.push(key);
  }
  return keys;
}

export function shapeReferencedMediaKeys(
  input: CarriedMediaReferencesInput
): ReferencedMediaKeyInventory {
  const counts = {
    total: 0,
    tmpExcluded: 0,
    galleryPhotos: 0,
    siteLogos: 0,
    homeReelFrames: 0,
    branchCovers: 0,
    studioServiceCovers: 0,
    packageCovers: 0,
    images: 0,
  };
  const categorySets = {
    galleryPhotos: new Set<string>(),
    siteLogos: new Set<string>(),
    homeReelFrames: new Set<string>(),
    branchCovers: new Set<string>(),
    studioServiceCovers: new Set<string>(),
    packageCovers: new Set<string>(),
    images: new Set<string>(),
  };
  const allKeys = new Set<string>();
  type Category = keyof typeof categorySets;

  const add = (category: Category, value: string | null | undefined): void => {
    if (typeof value !== 'string' || value.length === 0) return;
    if (value.startsWith('tmp/')) {
      counts.tmpExcluded += 1;
      return;
    }
    const set = categorySets[category];
    if (!set.has(value)) {
      set.add(value);
      counts[category] += 1;
    }
    allKeys.add(value);
  };

  for (const key of input.galleryPhotoKeys ?? []) add('galleryPhotos', key);
  for (const key of input.siteLogoKeys ?? []) add('siteLogos', key);
  for (const key of input.homeReelPhotoKeys ?? []) add('homeReelFrames', key);
  for (const key of input.branchCoverKeys ?? []) add('branchCovers', key);
  for (const key of input.studioServiceCoverKeys ?? []) add('studioServiceCovers', key);

  const images = input.images ?? [];
  const imageByKey = new Map<string, ImageMediaRowInput>();
  for (const image of images) {
    if (!image || !isNonEmptyString(image.imageKey)) continue;
    imageByKey.set(image.imageKey, image);
    if (image.originalKey !== null && image.originalKey !== undefined) {
      add('images', image.originalKey);
    }
    for (const renditionKey of extractionRenditionKeys(image.renditions)) {
      add('images', renditionKey);
    }
    if (
      image.status === 'underived' &&
      (image.originalKey === null ||
        image.originalKey === undefined ||
        image.originalKey.length === 0)
    ) {
      add('images', image.imageKey);
    }
  }

  for (const coverKey of input.packageCoverKeys ?? []) {
    if (typeof coverKey !== 'string' || coverKey.length === 0) continue;
    const image = imageByKey.get(coverKey);
    if (image && image.purpose === 'package-cover') {
      if (image.originalKey !== null && image.originalKey !== undefined) {
        add('packageCovers', image.originalKey);
      }
      for (const renditionKey of extractionRenditionKeys(image.renditions)) {
        add('packageCovers', renditionKey);
      }
      if (image.status === 'underived') {
        add('packageCovers', image.originalKey ?? coverKey);
      }
    } else {
      add('packageCovers', coverKey);
    }
  }

  const keys = [...allKeys].sort();
  counts.total = keys.length;
  return { keys, counts };
}

export function countDanglingMediaReferences(input: {
  readonly referencedKeys: readonly string[];
  readonly sourceObjectKeys: ReadonlySet<string>;
}): {
  readonly referencedCount: number;
  readonly presentCount: number;
  readonly danglingCount: number;
} {
  const uniqueKeys = new Set(input.referencedKeys ?? []);
  let presentCount = 0;
  let danglingCount = 0;
  for (const key of uniqueKeys) {
    if (input.sourceObjectKeys.has(key)) presentCount += 1;
    else danglingCount += 1;
  }
  return { referencedCount: uniqueKeys.size, presentCount, danglingCount };
}

export function buildDirectionBinding(input: {
  readonly databasePin: DatabaseIdentityPin;
  readonly mediaPin: MediaIdentityPin;
}): MigrationDirectionBinding {
  return {
    sourceProjectRef: input.databasePin.sourceProjectRef,
    destinationProjectRef: input.databasePin.destinationProjectRef,
    sourceMedia: {
      accountId: input.mediaPin.source.accountId,
      bucket: input.mediaPin.source.bucket,
    },
    destinationMedia: {
      accountId: input.mediaPin.destination.accountId,
      bucket: input.mediaPin.destination.bucket,
    },
  };
}

function isMediaIdentity(value: unknown): value is MediaIdentity {
  return isRecord(value) && isNonEmptyString(value.accountId) && isNonEmptyString(value.bucket);
}

function isDirectionBinding(value: unknown): value is MigrationDirectionBinding {
  return (
    isRecord(value) &&
    isNonEmptyString(value.sourceProjectRef) &&
    isNonEmptyString(value.destinationProjectRef) &&
    isMediaIdentity(value.sourceMedia) &&
    isMediaIdentity(value.destinationMedia)
  );
}

function directionBindingsMatch(
  actual: MigrationDirectionBinding,
  expected: MigrationDirectionBinding
): boolean {
  return (
    actual.sourceProjectRef === expected.sourceProjectRef &&
    actual.destinationProjectRef === expected.destinationProjectRef &&
    actual.sourceMedia.accountId === expected.sourceMedia.accountId &&
    actual.sourceMedia.bucket === expected.sourceMedia.bucket &&
    actual.destinationMedia.accountId === expected.destinationMedia.accountId &&
    actual.destinationMedia.bucket === expected.destinationMedia.bucket
  );
}

function validateGateCommon(
  record: unknown,
  expectedGate: 'U' | 'B',
  expectedScope: 'schema_only' | 'data_media_retirement',
  direction: MigrationDirectionBinding,
  allowedKeys: readonly string[]
): { blockers: V1DbMigrationBlocker[]; typedRecord: Record<string, unknown> | null } {
  const blockers: V1DbMigrationBlocker[] = [];
  if (record === null || record === undefined) {
    blockers.push(makeBlocker('gate_not_provided'));
    return { blockers, typedRecord: null };
  }
  if (!isRecord(record)) {
    blockers.push(makeBlocker('gate_field_invalid'));
    return { blockers, typedRecord: null };
  }

  const actualGate = record.gate;
  if (actualGate === undefined || actualGate === null) {
    blockers.push(makeBlocker('gate_field_missing'));
  } else if (actualGate !== expectedGate) {
    if (actualGate === 'U' || actualGate === 'B') {
      blockers.push(makeBlocker('gate_cross_reuse_rejected'));
    } else {
      blockers.push(makeBlocker('gate_kind_mismatch'));
    }
  }

  if (!(record.scope === expectedScope)) {
    if (record.scope === undefined || record.scope === null) {
      blockers.push(makeBlocker('gate_field_missing'));
    } else {
      blockers.push(makeBlocker('gate_scope_mismatch'));
    }
  }

  const allowed = new Set(allowedKeys);
  let unexpectedField = false;
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      unexpectedField = true;
      break;
    }
  }
  if (unexpectedField) blockers.push(makeBlocker('gate_unexpected_field'));

  if (!isNonEmptyString(record.recordId) || !isNonEmptyString(record.approvedAt)) {
    if (record.recordId === undefined || record.approvedAt === undefined) {
      blockers.push(makeBlocker('gate_field_missing'));
    } else {
      blockers.push(makeBlocker('gate_field_invalid'));
    }
  }

  if (record.direction === undefined) {
    blockers.push(makeBlocker('gate_field_missing'));
  } else if (!isDirectionBinding(record.direction)) {
    blockers.push(makeBlocker('gate_field_invalid'));
  } else if (!directionBindingsMatch(record.direction, direction)) {
    blockers.push(makeBlocker('gate_direction_mismatch'));
  }

  if (record.evidence === undefined) {
    blockers.push(makeBlocker('gate_field_missing'));
  } else if (!isRecord(record.evidence)) {
    blockers.push(makeBlocker('gate_field_invalid'));
  } else {
    const previewResults = record.evidence.previewResults;
    const backups = record.evidence.backups;
    if (previewResults === undefined || backups === undefined) {
      blockers.push(makeBlocker('gate_field_missing'));
    } else if (
      !Array.isArray(previewResults) ||
      !Array.isArray(backups) ||
      previewResults.length === 0 ||
      backups.length === 0 ||
      !previewResults.every(isNonEmptyString) ||
      !backups.every(isNonEmptyString)
    ) {
      blockers.push(makeBlocker('gate_evidence_missing'));
    }
  }

  return { blockers, typedRecord: record };
}

function validateGateStateSection(
  section: unknown,
  expected: {
    readonly state: string;
    readonly journalRevision: string;
    readonly pendingMigrations: number;
  },
  blockers: V1DbMigrationBlocker[]
): void {
  if (section === undefined) {
    blockers.push(makeBlocker('gate_field_missing'));
    return;
  }
  if (!isRecord(section)) {
    blockers.push(makeBlocker('gate_field_invalid'));
    return;
  }
  if (!isNonEmptyString(section.state) || !isNonEmptyString(section.journalRevision)) {
    blockers.push(makeBlocker('gate_field_invalid'));
    return;
  }
  if (!isNonNegativeInteger(section.pendingMigrations)) {
    blockers.push(makeBlocker('gate_field_invalid'));
    return;
  }
  if (section.state !== expected.state) blockers.push(makeBlocker('gate_state_mismatch'));
  if (section.journalRevision !== expected.journalRevision) {
    blockers.push(makeBlocker('gate_revision_mismatch'));
  }
  if (section.pendingMigrations !== expected.pendingMigrations) {
    blockers.push(makeBlocker('gate_pending_mismatch'));
  }
}

const GATE_U_ALLOWED_KEYS = [
  'gate',
  'scope',
  'recordId',
  'approvedAt',
  'direction',
  'targetPreUpgrade',
  'targetPostUpgrade',
  'evidence',
];

export function validateGateURecord(record: unknown, context: GateUContext): GateValidationResult {
  const { blockers, typedRecord } = validateGateCommon(
    record,
    'U',
    'schema_only',
    context.direction,
    GATE_U_ALLOWED_KEYS
  );
  if (typedRecord) {
    validateGateStateSection(
      typedRecord.targetPreUpgrade,
      { state: 'pinned_prefix', journalRevision: '0008', pendingMigrations: 12 },
      blockers
    );
    validateGateStateSection(
      typedRecord.targetPostUpgrade,
      { state: 'exact_current', journalRevision: '0020', pendingMigrations: 0 },
      blockers
    );
  }
  return { valid: blockers.length === 0, gate: 'U', blockers };
}

const GATE_B_ALLOWED_KEYS = [
  'gate',
  'scope',
  'recordId',
  'approvedAt',
  'direction',
  'targetState',
  'evidence',
  'dispositions',
  'media',
  'operationalDependentsDisposition',
  'retirementConfirmation',
];

function validateGateBMediaRecord(media: unknown, blockers: V1DbMigrationBlocker[]): void {
  if (media === undefined) {
    blockers.push(makeBlocker('gate_field_missing'));
    return;
  }
  if (!isRecord(media)) {
    blockers.push(makeBlocker('gate_media_invalid'));
    return;
  }
  const expectedMediaKeys = ['preview', 'danglingRuling'];
  if (
    Object.keys(media).length !== expectedMediaKeys.length ||
    !expectedMediaKeys.every((key) => Object.hasOwn(media, key))
  ) {
    blockers.push(makeBlocker('gate_media_invalid'));
    return;
  }
  const preview = media.preview;
  if (!isRecord(preview)) {
    blockers.push(makeBlocker('gate_media_invalid'));
    return;
  }
  const expectedPreviewKeys = ['referencedKeyCount', 'danglingReferenceCount'];
  if (
    Object.keys(preview).length !== expectedPreviewKeys.length ||
    !expectedPreviewKeys.every((key) => Object.hasOwn(preview, key)) ||
    !isNonNegativeInteger(preview.referencedKeyCount) ||
    !isNonNegativeInteger(preview.danglingReferenceCount)
  ) {
    blockers.push(makeBlocker('gate_media_invalid'));
    return;
  }
  const danglingCount = preview.danglingReferenceCount as number;
  const ruling = media.danglingRuling;
  if (ruling === null) {
    if (danglingCount > 0) blockers.push(makeBlocker('gate_media_invalid'));
    return;
  }
  if (!isRecord(ruling)) {
    blockers.push(makeBlocker('gate_media_invalid'));
    return;
  }
  const expectedRulingKeys = ['approved', 'count', 'disposition'];
  if (
    Object.keys(ruling).length !== expectedRulingKeys.length ||
    !expectedRulingKeys.every((key) => Object.hasOwn(ruling, key)) ||
    typeof ruling.approved !== 'boolean' ||
    !isNonNegativeInteger(ruling.count) ||
    !isNonEmptyString(ruling.disposition) ||
    ruling.count !== danglingCount ||
    (danglingCount > 0 && ruling.approved !== true)
  ) {
    blockers.push(makeBlocker('gate_media_invalid'));
  }
}

export function validateGateBRecord(record: unknown, context: GateBContext): GateValidationResult {
  const { blockers, typedRecord } = validateGateCommon(
    record,
    'B',
    'data_media_retirement',
    context.direction,
    GATE_B_ALLOWED_KEYS
  );
  if (typedRecord) {
    validateGateStateSection(
      typedRecord.targetState,
      { state: 'exact_current', journalRevision: '0020', pendingMigrations: 0 },
      blockers
    );

    if (typedRecord.dispositions === undefined) {
      blockers.push(makeBlocker('gate_field_missing'));
    } else if (
      !isRecord(typedRecord.dispositions) ||
      !isNonEmptyString(typedRecord.dispositions.smokeIdentity) ||
      !isNonEmptyString(typedRecord.dispositions.demoAccess)
    ) {
      blockers.push(makeBlocker('gate_field_invalid'));
    }

    validateGateBMediaRecord(typedRecord.media, blockers);

    const disposition = typedRecord.operationalDependentsDisposition;
    if (disposition === undefined) {
      blockers.push(makeBlocker('gate_field_missing'));
    } else if (!isRecord(disposition)) {
      blockers.push(makeBlocker('gate_operational_dependents_invalid'));
    } else {
      const expectedTables = [...V1_OUT_OF_SCOPE_DEPENDENCY_TABLES];
      const keysExact =
        Object.keys(disposition).length === expectedTables.length &&
        expectedTables.every((table) => Object.hasOwn(disposition, table));
      const countsValid = expectedTables.every((table) => isNonNegativeInteger(disposition[table]));
      if (!keysExact || !countsValid) {
        blockers.push(makeBlocker('gate_operational_dependents_invalid'));
      }
    }

    if (typedRecord.retirementConfirmation === undefined) {
      blockers.push(makeBlocker('gate_field_missing'));
    } else if (!isRecord(typedRecord.retirementConfirmation)) {
      blockers.push(makeBlocker('gate_retirement_invalid'));
    } else {
      const confirmation = typedRecord.retirementConfirmation;
      const expectedKeys = ['userIds', 'credentialIds', 'sessionIds', 'operationalDependents'];
      const keysExact =
        Object.keys(confirmation).length === expectedKeys.length &&
        expectedKeys.every((key) => Object.hasOwn(confirmation, key));
      const arraysValid = ['userIds', 'credentialIds', 'sessionIds'].every((key) => {
        const value = confirmation[key];
        return Array.isArray(value) && value.every(isNonEmptyString);
      });
      if (!keysExact || !arraysValid || !isNonNegativeInteger(confirmation.operationalDependents)) {
        blockers.push(makeBlocker('gate_retirement_invalid'));
      }
    }
  }
  return { valid: blockers.length === 0, gate: 'B', blockers };
}

export function planV1DbMigration(input: V1DbMigrationPlanInput): V1DbMigrationPlan {
  const blockers: V1DbMigrationBlocker[] = [];

  const databaseIdentity = validateDatabaseIdentityPin(input.identities.database);
  const mediaIdentity = validateMediaIdentityPin(input.identities.media);
  blockers.push(...databaseIdentity.blockers, ...mediaIdentity.blockers);
  const directionValid = databaseIdentity.valid && mediaIdentity.valid;

  const journalResult = acceptJournalMatrix({
    source: input.journal.source,
    target: input.journal.target,
  });
  blockers.push(...journalResult.blockers);

  const targetsPinnedPrefix =
    journalResult.targetState === 'pinned_prefix_pending_12' ||
    (Array.isArray(input.journal.target) && input.journal.target.length === 9);
  const schemeComparison = compareMigrationSchemas({
    source: input.schema.source,
    target: input.schema.target,
    targetJournalState: targetsPinnedPrefix ? 'pinned_prefix_pending_12' : 'exact_current_plus_0',
  });
  blockers.push(...schemeComparison.blockers);

  const scopeTables = new Set<string>(V1_DB_MIGRATION_TABLES);
  const tableCounts = input.tableCounts ?? {};
  const extraCountKeys = Object.keys(tableCounts).filter((table) => !scopeTables.has(table));
  const missingCountKeys = V1_DB_MIGRATION_TABLES.filter((table) => !(table in tableCounts));
  let invalidTableCounts = 0;
  const tableRows: Record<string, number> = {};
  let tableRowTotal = 0;
  for (const table of V1_DB_MIGRATION_TABLES) {
    const value = tableCounts[table];
    if (isNonNegativeInteger(value)) {
      tableRows[table] = value;
      tableRowTotal += value;
    } else {
      invalidTableCounts += 1;
      tableRows[table] = 0;
    }
  }
  if (missingCountKeys.length + extraCountKeys.length > 0 || invalidTableCounts > 0) {
    blockers.push(
      makeBlocker('table_scope_mismatch', {
        count: missingCountKeys.length + extraCountKeys.length + invalidTableCounts,
      })
    );
  }
  if (invalidTableCounts > 0) {
    blockers.push(makeBlocker('table_count_invalid', { count: invalidTableCounts }));
  }
  const tableScopeValid =
    missingCountKeys.length === 0 && extraCountKeys.length === 0 && invalidTableCounts === 0;

  const outOfScopeInput = input.outOfScopeDependencies ?? {};
  let dependencyInvalid = 0;
  let dependencyTotal = 0;
  const outOfScopeByTable: Record<string, number> = {};
  for (const requiredTable of V1_OUT_OF_SCOPE_DEPENDENCY_TABLES) {
    if (!Object.hasOwn(outOfScopeInput, requiredTable)) {
      dependencyInvalid += 1;
    }
  }
  for (const [table, value] of Object.entries(outOfScopeInput)) {
    if (isNonNegativeInteger(value)) {
      outOfScopeByTable[table] = value;
      dependencyTotal += value;
    } else {
      dependencyInvalid += 1;
    }
  }
  if (dependencyInvalid > 0) {
    blockers.push(makeBlocker('out_of_scope_dependencies_invalid', { count: dependencyInvalid }));
  }
  if (dependencyTotal > 0) {
    blockers.push(makeBlocker('out_of_scope_dependencies', { count: dependencyTotal }));
  }
  const dependenciesClear = dependencyInvalid === 0 && dependencyTotal === 0;

  const demoInput = input.demoInventory;
  const demoFields = [
    demoInput?.users,
    demoInput?.credentials,
    demoInput?.sessions,
    demoInput?.smokeIdentityDependents,
    demoInput?.operationalDependents,
  ];
  const invalidDemoFields = demoFields.filter((value) => !isNonNegativeInteger(value)).length;
  if (invalidDemoFields > 0) {
    blockers.push(makeBlocker('demo_inventory_invalid', { count: invalidDemoFields }));
  }
  const operationalDependents = isNonNegativeInteger(demoInput?.operationalDependents)
    ? demoInput.operationalDependents
    : 0;
  if (operationalDependents > 0) {
    blockers.push(makeBlocker('demo_operational_dependents', { count: operationalDependents }));
  }
  const demoInventoryClear = invalidDemoFields === 0 && operationalDependents === 0;
  const demoInventory: DestinationDemoInventory = {
    users: typeof demoInput?.users === 'number' ? demoInput.users : 0,
    credentials: typeof demoInput?.credentials === 'number' ? demoInput.credentials : 0,
    sessions: typeof demoInput?.sessions === 'number' ? demoInput.sessions : 0,
    smokeIdentityDependents:
      typeof demoInput?.smokeIdentityDependents === 'number'
        ? demoInput.smokeIdentityDependents
        : 0,
    operationalDependents:
      typeof demoInput?.operationalDependents === 'number' ? demoInput.operationalDependents : 0,
  };

  const staffInput = input.staff;
  const selection = classifyStaffSelection({
    matchedUsers: staffInput?.matchedUsers ?? [],
    credentialsByUserId: staffInput?.credentialsByUserId ?? {},
  });
  blockers.push(...selection.blockers);
  let collisionResult: StaffCollisionResult = {
    clear: false,
    counts: { userId: 0, accountEmail: 0, credentialIdentifier: 0, total: 0 },
    blockers: [],
  };
  if (selection.outcome === 'selected' && selection.selectedUserId !== null) {
    const selectedUser = (staffInput.matchedUsers ?? []).find(
      (user) => user.id === selection.selectedUserId
    );
    const selectedCredential = (staffInput.credentialsByUserId?.[selection.selectedUserId] ??
      [])[0];
    collisionResult = classifyStaffCollisions({
      selectedUser: {
        id: selection.selectedUserId,
        email: selectedUser?.email ?? '',
        credentialIdentifiers: selectedCredential
          ? staffCredentialIdentifiers(selectedCredential)
          : [],
      },
      destination: staffInput.destinationAccess,
    });
    blockers.push(...collisionResult.blockers);
  }
  const collisionsClear = selection.outcome === 'selected' && collisionResult.clear;

  const referencedKeyInput = input.media?.referencedKeys ?? [];
  let mediaInvalid = 0;
  const referencedKeys = new Set<string>();
  for (const key of referencedKeyInput) {
    if (typeof key !== 'string' || key.length === 0) {
      mediaInvalid += 1;
      continue;
    }
    referencedKeys.add(key);
  }
  const rawDangling = input.media?.danglingReferenceCount;
  const validDangling = isNonNegativeInteger(rawDangling);
  if (!validDangling) mediaInvalid += 1;
  if (mediaInvalid > 0) {
    blockers.push(makeBlocker('media_inventory_invalid', { count: mediaInvalid }));
  }
  const danglingReferenceCount = validDangling ? rawDangling : 0;
  let mediaClear = mediaInvalid === 0;
  if (validDangling && danglingReferenceCount > 0) {
    const ruling = input.media?.danglingRuling;
    const ruled =
      ruling !== null &&
      ruling !== undefined &&
      ruling.approved === true &&
      ruling.count === danglingReferenceCount;
    if (!ruled) {
      blockers.push(makeBlocker('dangling_media_references', { count: danglingReferenceCount }));
      mediaClear = false;
    }
  }
  if (mediaInvalid > 0) mediaClear = false;

  const journalAccepted = journalResult.accepted;
  const schemaAccepted = schemeComparison.ok;
  const validationClear = blockers.length === 0;
  const targetExactCurrent =
    journalResult.accepted && journalResult.targetState === 'exact_current_plus_0';
  const previewClear = validationClear && journalResult.accepted;
  const applyAllowed = validationClear && targetExactCurrent;
  const writesPlanned: 0 | 18 = applyAllowed ? 18 : 0;
  const tablesToReplace = applyAllowed ? V1_DB_MIGRATION_TABLES.length : 0;
  const targetUpgrade: TargetUpgradeDecision =
    journalResult.accepted && journalResult.targetState === 'pinned_prefix_pending_12'
      ? 'apply_pending_12'
      : journalResult.accepted && journalResult.targetState === 'exact_current_plus_0'
        ? 'noop_plus_0'
        : 'blocked';

  return {
    counts: {
      tableRows,
      tableRowTotal,
      scopeTableCount: V1_DB_MIGRATION_TABLES.length,
      outOfScopeDependencies: {
        byTable: outOfScopeByTable,
        total: dependencyTotal,
      },
      demoInventory,
      collisions: collisionResult.counts,
      media: {
        referencedKeyCount: referencedKeys.size,
        danglingReferences: danglingReferenceCount,
      },
      journals: {
        sourceEntries: Array.isArray(input.journal.source) ? input.journal.source.length : 0,
        targetEntries: Array.isArray(input.journal.target) ? input.journal.target.length : 0,
        pendingMigrations: journalResult.pendingMigrations,
      },
      schemas: {
        absentSourceTables: schemeComparison.absentSourceTables.length,
        absentTargetTables: schemeComparison.absentTargetTables.length,
        mismatchedSourceTables: schemeComparison.mismatchedSourceTables.length,
        mismatchedTargetTables: schemeComparison.mismatchedTargetTables.length,
        unexpectedTargetTables: schemeComparison.unexpectedTargetTables.length,
      },
      staff: {
        outcome: selection.outcome,
        credentialCount: selection.credentialCount,
      },
      tablesToReplace,
    },
    decisions: {
      databaseIdentityValid: databaseIdentity.valid,
      mediaIdentityValid: mediaIdentity.valid,
      directionValid,
      journalAccepted,
      targetUpgrade,
      schemaAccepted,
      tableScopeValid,
      dependenciesClear,
      demoInventoryClear,
      staffSelection: selection.outcome,
      collisionsClear,
      mediaClear,
      previewClear,
      applyAllowed,
      writesPlanned,
    },
    blockers,
  };
}
