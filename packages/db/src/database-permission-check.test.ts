import { getTableName } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { Database } from './client.js';
import {
  checkDatabasePermissions,
  DATABASE_PERMISSION_OUT_OF_SCOPE,
  type DatabasePermissionCheckReport,
  type DatabasePermissionExposure,
} from './database-permission-check.js';
type Scope = DatabasePermissionExposure['scope'];
type Role = DatabasePermissionExposure['role'];
type Privilege = DatabasePermissionExposure['privilege'];
type Path = DatabasePermissionExposure['path'];
type Creator = 'configured_creator' | 'unverified';
type CurrentRow = [Scope, Role, Privilege, Path, boolean];
type DefaultRow = ['global' | 'public_schema', Scope, Role, Privilege, Path, boolean, Creator?];
type TestSnapshot = {
  schema: { oid: number; ownerOid: number; acl: unknown } | null;
  tables: { ownerOid: number; acl: unknown; rlsEnabled: boolean; rlsForced: boolean }[];
  roles: { oid: number; name: string }[];
  memberships: { memberOid: number; roleOid: number; inheritOption: boolean; setOption: boolean }[];
  defaultAcls: { ownerOid: number; namespaceOid: number; objectType: string; acl: unknown }[];
  columnAclCount: number | null;
  currentDatabaseOwnerOid: number | null;
};
const role = (oid: number, name: string) => ({ oid, name });
const table = (ownerOid: number, acl: unknown, rlsEnabled = false, rlsForced = false) => ({
  ownerOid,
  acl,
  rlsEnabled,
  rlsForced,
});
const membership = (
  memberOid: number,
  roleOid: number,
  inheritOption: boolean,
  setOption: boolean
) => ({ memberOid, roleOid, inheritOption, setOption });
const defaultAcl = (ownerOid: number, namespaceOid: number, objectType: string, acl: unknown) => ({
  ownerOid,
  namespaceOid,
  objectType,
  acl,
});
const baseRoles = [
  role(11, 'anon'),
  role(12, 'authenticated'),
  role(13, 'service_role'),
  role(99, 'owner_role'),
];
function snapshot(overrides: Partial<TestSnapshot> = {}): TestSnapshot {
  return {
    schema: { oid: 2200, ownerOid: 99, acl: null },
    tables: [],
    roles: baseRoles,
    memberships: [],
    defaultAcls: [],
    columnAclCount: 0,
    currentDatabaseOwnerOid: null,
    ...overrides,
  };
}
function catalogFromSnapshot(snapshot: TestSnapshot): Record<string, unknown> {
  return {
    pg_namespace: snapshot.schema
      ? [{ oid: snapshot.schema.oid, ownerOid: snapshot.schema.ownerOid, acl: snapshot.schema.acl }]
      : [],
    pg_roles: snapshot.roles,
    pg_auth_members: snapshot.memberships,
    pg_database:
      snapshot.currentDatabaseOwnerOid === null
        ? []
        : [{ ownerOid: snapshot.currentDatabaseOwnerOid }],
    pg_default_acl: snapshot.defaultAcls,
    pg_class:
      snapshot.schema === null
        ? []
        : snapshot.tables.map((row, index) => ({ oid: 1000 + index, ...row })),
    pg_attribute:
      snapshot.schema !== null &&
      typeof snapshot.columnAclCount === 'number' &&
      snapshot.columnAclCount > 0
        ? Array.from({ length: snapshot.columnAclCount }, () => ({ acl: ['x'] }))
        : [],
  };
}
function fakeCatalogDb(rows: Record<string, unknown>): {
  db: Database;
  observedConfigs: unknown[];
} {
  const observedConfigs: unknown[] = [];
  const tx = {
    select: () => ({
      from: (table: unknown) => {
        const tableRows = rows[getTableName(table as never)] ?? [];
        const builder = {
          where: () => builder,
          orderBy: () => builder,
          limit: () => builder,
        };
        Object.defineProperty(builder, 'then', {
          value: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
            Promise.resolve(tableRows).then(resolve, reject),
        });
        return builder;
      },
    }),
  };
  const db = {
    $client: { options: { database: 'sevendays_test' } },
    transaction: async <T>(callback: (transaction: unknown) => Promise<T>, config?: unknown) => {
      observedConfigs.push(config);
      return callback(tx);
    },
  } as unknown as Database;
  return { db, observedConfigs };
}
async function runFake(
  snapshotValue: TestSnapshot,
  options?: { defaultAclCreatorRole?: string }
): Promise<{ report: DatabasePermissionCheckReport; observedConfigs: unknown[] }> {
  const { db, observedConfigs } = fakeCatalogDb(catalogFromSnapshot(snapshotValue));
  return { report: await checkDatabasePermissions(db, options), observedConfigs };
}
const currentExposures = (report: DatabasePermissionCheckReport) =>
  report.exposures.filter((exposure) => exposure.timing === 'current');
const defaultExposures = (report: DatabasePermissionCheckReport) =>
  report.exposures.filter((exposure) => exposure.timing === 'default');
function currentRows(rows: readonly CurrentRow[]): DatabasePermissionExposure[] {
  return rows.map(([scope, role, privilege, path, grantOption]) => ({
    timing: 'current',
    scope,
    role,
    privilege,
    path,
    grantOption,
    count: 1,
  }));
}
function defaultRows(rows: readonly DefaultRow[]): DatabasePermissionExposure[] {
  return rows.map(([defaultNamespace, scope, role, privilege, path, grantOption, creator]) => ({
    timing: 'default',
    defaultNamespace,
    creatorApplicability: creator ?? 'configured_creator',
    scope,
    role,
    privilege,
    path,
    grantOption,
    count: 1,
  }));
}
function expectCurrent(
  report: DatabasePermissionCheckReport,
  rows: readonly CurrentRow[],
  exact = false
): void {
  expect(currentExposures(report)).toEqual(expect.arrayContaining(currentRows(rows)));
  if (exact) expect(currentExposures(report)).toHaveLength(rows.length);
}
function expectDefault(
  report: DatabasePermissionCheckReport,
  rows: readonly DefaultRow[],
  exact = false
): void {
  expect(defaultExposures(report)).toEqual(expect.arrayContaining(defaultRows(rows)));
  if (exact) expect(defaultExposures(report)).toHaveLength(rows.length);
}

describe('database permission metadata checker', () => {
  it('distinguishes an existing empty schema from a missing schema without a verdict', async () => {
    const { report, observedConfigs } = await runFake(snapshot());
    expect(observedConfigs).toEqual([
      { accessMode: 'read only', isolationLevel: 'repeatable read' },
    ]);
    expect(report).toMatchObject({
      status: 'complete',
      scope: {
        schema: 'public',
        schemaStatus: 'present',
        scannedRelationsEmpty: true,
        tableCount: 0,
      },
      roles: {
        anon: 'present',
        authenticated: 'present',
        service_role: 'present',
        PUBLIC: 'pseudo_role',
      },
      exposures: [],
      ownerGrantAuthority: [],
      limitations: [],
      outOfScope: DATABASE_PERMISSION_OUT_OF_SCOPE,
    });
    expect(Object.values(report.facts).every((value) => value === 0)).toBe(true);
    expect(report.outOfScope).toEqual(
      expect.arrayContaining([
        'functions_not_assessed',
        'sequences_not_assessed',
        'rls_policy_effectiveness_not_assessed',
        'end_to_end_authentication_and_writer_authorization_not_proven',
      ])
    );
    expect('safe' in report).toBe(false);
    expect('verdict' in report).toBe(false);

    const missing = await runFake(snapshot({ schema: null, columnAclCount: null }));
    expect(missing.report).toMatchObject({
      status: 'incomplete',
      scope: {
        schema: 'public',
        schemaStatus: 'missing',
        scannedRelationsEmpty: null,
        tableCount: 0,
      },
      facts: { tablesScanned: 0, columnAclColumns: null },
      limitations: [{ code: 'schema_missing', count: 1 }],
      exposures: [],
      ownerGrantAuthority: [],
    });
    expect(missing.report.roles.service_role).toBe('present');
  });
  it('reports PUBLIC, direct, and grant-option exposures even when RLS is enabled or forced', async () => {
    const { report } = await runFake(
      snapshot({
        schema: { oid: 2200, ownerOid: 99, acl: ['=U/owner_role', 'anon=C*/owner_role'] },
        tables: [
          table(
            99,
            ['=r/owner_role', 'anon=r*w*/owner_role', 'authenticated=D/owner_role'],
            true,
            true
          ),
          table(99, ['service_role=ar/owner_role']),
        ],
      })
    );
    expect(report.status).toBe('complete');
    expect(report.scope).toMatchObject({ scannedRelationsEmpty: false, tableCount: 2 });
    expect(report.facts).toMatchObject({ rlsEnabledTables: 1, rlsForcedTables: 1 });
    expectCurrent(
      report,
      [
        ['schema', 'anon', 'USAGE', 'public', false],
        ['schema', 'anon', 'CREATE', 'direct', true],
        ['schema', 'authenticated', 'USAGE', 'public', false],
        ['schema', 'service_role', 'USAGE', 'public', false],
        ['schema', 'PUBLIC', 'USAGE', 'public', false],
        ['table', 'anon', 'SELECT', 'direct', true],
        ['table', 'anon', 'SELECT', 'public', false],
        ['table', 'anon', 'UPDATE', 'direct', true],
        ['table', 'authenticated', 'SELECT', 'public', false],
        ['table', 'authenticated', 'TRUNCATE', 'direct', false],
        ['table', 'service_role', 'SELECT', 'direct', false],
        ['table', 'service_role', 'SELECT', 'public', false],
        ['table', 'service_role', 'INSERT', 'direct', false],
        ['table', 'PUBLIC', 'SELECT', 'public', false],
      ],
      true
    );
    expect(defaultExposures(report)).toEqual([]);
  });
  it('reports inherited, non-inheriting, SET ROLE, and owner default paths separately', async () => {
    const { report } = await runFake(
      snapshot({
        schema: { oid: 2200, ownerOid: 21, acl: null },
        tables: [
          table(99, ['role_b=r*/owner_role', 'role_c=a/owner_role', 'role_d=d/owner_role']),
          table(99, ['role_f=r/owner_role']),
        ],
        roles: [
          ...baseRoles,
          role(21, 'role_a'),
          role(22, 'role_b'),
          role(23, 'role_c'),
          role(24, 'role_d'),
          role(25, 'role_e'),
          role(26, 'role_f'),
        ],
        memberships: [
          membership(11, 21, true, false),
          membership(21, 22, true, false),
          membership(12, 23, false, true),
          membership(13, 24, false, false),
          membership(11, 25, false, true),
          membership(25, 26, true, false),
        ],
      })
    );
    expect(report.status).toBe('complete');
    expect(report.facts).toMatchObject({
      membershipEdges: 6,
      inheritedMembershipEdges: 3,
      nonInheritingMembershipEdges: 3,
      setRoleMembershipEdges: 2,
    });
    expectCurrent(
      report,
      [
        ['schema', 'anon', 'USAGE', 'owner_inherited', true],
        ['schema', 'anon', 'CREATE', 'owner_inherited', true],
        ['table', 'anon', 'SELECT', 'inherited', true],
        ['table', 'anon', 'SELECT', 'set_role', false],
        ['table', 'authenticated', 'INSERT', 'set_role', false],
      ],
      true
    );
    expect(report.ownerGrantAuthority).toEqual([
      { scope: 'schema', role: 'anon', path: 'owner_inherited', count: 1 },
    ]);
  });
  it('separates owner grant authority from ACL grants for empty, default-null, and explicit owner ACLs', async () => {
    const authority = [
      { scope: 'schema', role: 'anon', path: 'owner', count: 1 },
      { scope: 'table', role: 'anon', path: 'owner', count: 1 },
    ];
    const empty = await runFake(
      snapshot({
        schema: { oid: 2200, ownerOid: 11, acl: [] },
        tables: [table(11, [])],
      })
    );
    expect(empty.report.status).toBe('complete');
    expect(empty.report.exposures).toEqual([]);
    expect(empty.report.ownerGrantAuthority).toEqual(authority);

    const defaults = await runFake(
      snapshot({
        schema: { oid: 2200, ownerOid: 11, acl: null },
        tables: [table(11, null)],
      })
    );
    expect(defaults.report.status).toBe('complete');
    expectCurrent(defaults.report, [
      ['schema', 'anon', 'USAGE', 'owner', true],
      ['schema', 'anon', 'CREATE', 'owner', true],
      ['table', 'anon', 'SELECT', 'owner', true],
    ]);
    expect(defaults.report.ownerGrantAuthority).toEqual(authority);

    const explicit = await runFake(
      snapshot({
        schema: { oid: 2200, ownerOid: 11, acl: ['anon=U*/owner_role'] },
        tables: [table(11, null)],
        roles: [role(11, 'anon'), role(12, 'authenticated'), role(99, 'owner_role')],
        columnAclCount: 2,
      })
    );
    expect(explicit.report).toMatchObject({
      status: 'incomplete',
      roles: {
        anon: 'present',
        authenticated: 'present',
        service_role: 'missing',
        PUBLIC: 'pseudo_role',
      },
      ownerGrantAuthority: authority,
    });
    expect(explicit.report.limitations).toEqual(
      expect.arrayContaining([
        { code: 'role_missing', count: 1 },
        { code: 'column_acl_unexpanded', count: 2 },
      ])
    );
    expectCurrent(
      explicit.report,
      [
        ['schema', 'anon', 'USAGE', 'direct', true],
        ['table', 'anon', 'SELECT', 'owner', true],
        ['table', 'anon', 'INSERT', 'owner', true],
        ['table', 'anon', 'UPDATE', 'owner', true],
        ['table', 'anon', 'DELETE', 'owner', true],
        ['table', 'anon', 'TRUNCATE', 'owner', true],
        ['table', 'anon', 'REFERENCES', 'owner', true],
        ['table', 'anon', 'TRIGGER', 'owner', true],
        ['table', 'anon', 'MAINTAIN', 'owner', true],
      ],
      true
    );
  });
  it('parses all table privileges, per-privilege grant options, quoted names, and counts', async () => {
    const { report } = await runFake(
      snapshot({
        schema: { oid: 2201, ownerOid: 99, acl: null },
        tables: [
          table(99, ['anon=arwdDxtm*/"Grantor Role"', '"Mixed Role"=r/"Grantor Role"']),
          table(99, ['"Mixed Role"=r/"Grantor Role"']),
        ],
        roles: [
          role(11, 'anon'),
          role(12, 'authenticated'),
          role(13, 'service_role'),
          role(22, 'Mixed Role'),
          role(98, 'Grantor Role'),
          role(99, 'owner_role'),
        ],
        memberships: [membership(11, 22, true, false), membership(12, 99, false, true)],
      })
    );
    expect(report.status).toBe('complete');
    expect(report.limitations).toEqual([]);
    expect(currentExposures(report)).toHaveLength(11);
    expectCurrent(report, [
      ['table', 'anon', 'SELECT', 'direct', false],
      ['table', 'anon', 'INSERT', 'direct', false],
      ['table', 'anon', 'UPDATE', 'direct', false],
      ['table', 'anon', 'DELETE', 'direct', false],
      ['table', 'anon', 'TRUNCATE', 'direct', false],
      ['table', 'anon', 'REFERENCES', 'direct', false],
      ['table', 'anon', 'TRIGGER', 'direct', false],
      ['table', 'anon', 'MAINTAIN', 'direct', true],
      ['schema', 'authenticated', 'USAGE', 'owner_set_role', true],
      ['schema', 'authenticated', 'CREATE', 'owner_set_role', true],
    ]);
    expect(
      currentExposures(report).find(
        (row) => row.role === 'anon' && row.privilege === 'SELECT' && row.path === 'inherited'
      )?.count
    ).toBe(2);
    expect(
      currentExposures(report).some((row) => row.role === 'service_role' && row.scope === 'table')
    ).toBe(false);
    expect(report.ownerGrantAuthority).toEqual(
      expect.arrayContaining([
        { scope: 'schema', role: 'authenticated', path: 'owner_set_role', count: 1 },
        { scope: 'table', role: 'authenticated', path: 'owner_set_role', count: 2 },
      ])
    );
  });
  it('fails closed on unreadable defaults, bad membership, unresolved grantors, bad default shape, and column ACLs', async () => {
    const { report } = await runFake(
      snapshot({
        tables: [table(99, null)],
        columnAclCount: 2,
        memberships: [membership(11, 555, true, false)],
        defaultAcls: [
          defaultAcl(99, 0, 'r', null),
          defaultAcl(99, 0, 'n', ['=U/ghost_grantor']),
          defaultAcl(99, 2200, 'n', ['=U/owner_role']),
        ],
      }),
      { defaultAclCreatorRole: 'owner_role' }
    );
    expect(report.status).toBe('unsupported');
    expect(report.facts.columnAclColumns).toBe(2);
    expect(report.facts.defaultAclRows).toBe(3);
    expect(report.limitations).toEqual(
      expect.arrayContaining([
        { code: 'membership_unverified', count: 1 },
        { code: 'column_acl_unexpanded', count: 2 },
        { code: 'default_acl_unreadable', count: 1 },
        { code: 'unresolved_acl_grantor', count: 1 },
        { code: 'unsupported_default_acl_shape', count: 1 },
      ])
    );
    expect(report.exposures).toEqual([]);
    expect(JSON.stringify(report)).not.toContain('ghost_grantor');
  });
  it('separates current grants from creator-scoped global and public-namespace default privileges', async () => {
    const { report } = await runFake(
      snapshot({
        tables: [table(99, ['=r/owner_role'])],
        defaultAcls: [
          defaultAcl(99, 0, 'r', ['anon=r*/owner_role', '=a/owner_role']),
          defaultAcl(99, 2200, 'r', ['authenticated=r*/owner_role', '=w/owner_role']),
          defaultAcl(99, 0, 'n', ['=U/owner_role']),
        ],
      }),
      { defaultAclCreatorRole: 'owner_role' }
    );
    expect(report.status).toBe('complete');
    expectCurrent(
      report,
      [
        ['table', 'anon', 'SELECT', 'public', false],
        ['table', 'authenticated', 'SELECT', 'public', false],
        ['table', 'service_role', 'SELECT', 'public', false],
        ['table', 'PUBLIC', 'SELECT', 'public', false],
      ],
      true
    );
    expectDefault(report, [
      ['global', 'table', 'anon', 'SELECT', 'direct', true],
      ['global', 'table', 'PUBLIC', 'INSERT', 'public', false],
      ['public_schema', 'table', 'authenticated', 'SELECT', 'direct', true],
      ['public_schema', 'table', 'PUBLIC', 'UPDATE', 'public', false],
      ['global', 'schema', 'PUBLIC', 'USAGE', 'public', false],
    ]);
    expect(defaultExposures(report)).toHaveLength(14);
    expect(
      defaultExposures(report).some(
        (row) => row.scope === 'schema' && row.defaultNamespace !== 'global'
      )
    ).toBe(false);
    expect(
      defaultExposures(report).some(
        (row) => row.scope === 'table' && row.role === 'service_role' && row.path === 'direct'
      )
    ).toBe(false);
  });
  it('fails closed and redacts malformed ACLs, unsupported privileges, unresolved grantees and owners', async () => {
    const { report } = await runFake(
      snapshot({
        schema: { oid: 2200, ownerOid: 99, acl: 'not-an-array' },
        tables: [table(777, ['not-an-acl', 'anon=Z/owner_role', 'ghost=r/owner_role'])],
        roles: [role(11, 'anon'), role(12, 'authenticated'), role(99, 'owner_role')],
      })
    );
    expect(report.status).toBe('unsupported');
    expect(report.scope.schemaStatus).toBe('present');
    expect(report.limitations).toEqual(
      expect.arrayContaining([
        { code: 'role_missing', count: 1 },
        { code: 'unsupported_acl_shape', count: 1 },
        { code: 'malformed_acl', count: 1 },
        { code: 'unsupported_acl_privilege', count: 1 },
        { code: 'unresolved_acl_grantee', count: 1 },
        { code: 'owner_unverified', count: 1 },
      ])
    );
    expect(report.exposures).toEqual([]);
    const json = JSON.stringify(report);
    for (const value of ['ghost', 'not-an-acl', 'not-an-array', 'owner_role']) {
      expect(json).not.toContain(value);
    }
  });
  it('returns a redacted incomplete report when the DB handle cannot run the read transaction', async () => {
    const broken = {
      transaction: async () => {
        throw new Error(
          'postgres://syntheticuser:syntheticpass@db.example.test/secret ACL=ghost=r/x'
        );
      },
    } as unknown as Database;
    const report = await checkDatabasePermissions(broken);
    expect(report).toMatchObject({
      status: 'incomplete',
      scope: {
        schema: 'public',
        schemaStatus: 'unverified',
        scannedRelationsEmpty: null,
        tableCount: null,
      },
      roles: {
        anon: 'unverified',
        authenticated: 'unverified',
        service_role: 'unverified',
        PUBLIC: 'unverified',
      },
      exposures: [],
      ownerGrantAuthority: null,
      limitations: [{ code: 'metadata_unreadable', count: 1 }],
    });
    expect(Object.values(report.facts).every((value) => value === null)).toBe(true);
    const json = JSON.stringify(report);
    for (const value of [
      'syntheticuser',
      'syntheticpass',
      'db.example.test',
      'ghost',
      'postgres://',
    ]) {
      expect(json).not.toContain(value);
    }
  });
  it('ignores known excluded default ACL object types and flags only unknown object types', async () => {
    const ignored = await runFake(
      snapshot({
        defaultAcls: [
          defaultAcl(99, 0, 'f', ['malformed']),
          defaultAcl(99, 2200, 'S', null),
          defaultAcl(99, 2200, 'T', ['malformed']),
          defaultAcl(98, 9999, 'r', ['malformed']),
        ],
      }),
      { defaultAclCreatorRole: 'owner_role' }
    );
    expect(ignored.report.status).toBe('complete');
    expect(ignored.report.limitations).toEqual([]);
    expect(ignored.report.exposures).toEqual([]);
    const unknown = await runFake(snapshot({ defaultAcls: [defaultAcl(99, 0, 'Z', [])] }), {
      defaultAclCreatorRole: 'owner_role',
    });
    expect(unknown.report.status).toBe('unsupported');
    expect(unknown.report.limitations).toEqual([
      { code: 'unknown_default_acl_object_type', count: 1 },
    ]);
  });
  it('distinguishes configured creator, unrelated creators, and unverified creator applicability', async () => {
    const roles = [
      role(11, 'anon'),
      role(12, 'authenticated'),
      role(13, 'service_role'),
      role(99, 'migration_creator'),
      role(98, 'unrelated_creator'),
    ];
    const matching = await runFake(
      snapshot({
        roles,
        defaultAcls: [
          defaultAcl(99, 0, 'r', ['anon=r*/migration_creator']),
          defaultAcl(98, 0, 'r', ['anon=r*/unrelated_creator']),
        ],
      }),
      { defaultAclCreatorRole: 'migration_creator' }
    );
    expect(matching.report.status).toBe('complete');
    expectDefault(matching.report, [['global', 'table', 'anon', 'SELECT', 'direct', true]], true);
    const unrelated = await runFake(
      snapshot({
        roles,
        defaultAcls: [defaultAcl(98, 0, 'r', ['anon=r*/unrelated_creator'])],
      }),
      { defaultAclCreatorRole: 'migration_creator' }
    );
    expect(unrelated.report.status).toBe('complete');
    expect(defaultExposures(unrelated.report)).toEqual([]);
    const target = snapshot({
      roles,
      defaultAcls: [defaultAcl(99, 0, 'r', ['anon=r*/migration_creator'])],
    });
    const unverified = await runFake(target);
    expect(unverified.report.status).toBe('incomplete');
    expect(unverified.report.limitations).toEqual([
      { code: 'default_acl_creator_unverified', count: 1 },
    ]);
    expectDefault(
      unverified.report,
      [['global', 'table', 'anon', 'SELECT', 'direct', true, 'unverified']],
      true
    );
    const missing = await runFake(target, { defaultAclCreatorRole: 'missing_creator' });
    expect(missing.report.status).toBe('incomplete');
    expect(missing.report.limitations).toEqual([
      { code: 'default_acl_creator_unverified', count: 1 },
    ]);
  });
  it.each(['pg_read_all_data', 'pg_write_all_data', 'pg_maintain', 'pg_database_owner'])(
    'flags predefined role membership coverage for %s',
    async (predefinedRole) => {
      const { report } = await runFake(
        snapshot({
          roles: [...baseRoles, role(50, predefinedRole)],
          memberships: [membership(11, 50, true, false)],
          currentDatabaseOwnerOid: 10,
        })
      );
      expect(report.status).toBe('incomplete');
      expect(report.limitations).toContainEqual({
        code: 'predefined_role_privileges_unverified',
        count: 1,
      });
    }
  );
  it('flags implicit pg_database_owner coverage when the database owner is a target role', async () => {
    const { report } = await runFake(
      snapshot({
        roles: [...baseRoles, role(10, 'postgres'), role(50, 'pg_database_owner')],
        currentDatabaseOwnerOid: 11,
      })
    );
    expect(report.status).toBe('incomplete');
    expect(report.limitations).toContainEqual({
      code: 'predefined_role_privileges_unverified',
      count: 1,
    });
  });
  it('keeps ACL spelling exact and emits PUBLIC grants only for present target roles', async () => {
    const exact = await runFake(
      snapshot({
        roles: [...baseRoles, role(15, 'Anon')],
        tables: [table(99, ['Anon=r/owner_role']), table(99, ['anon=r/owner_role'])],
      })
    );
    expect(exact.report.status).toBe('complete');
    expectCurrent(exact.report, [['table', 'anon', 'SELECT', 'direct', false]], true);

    const publicGrant = await runFake(
      snapshot({
        roles: [role(11, 'anon'), role(99, 'owner_role')],
        schema: { oid: 2200, ownerOid: 99, acl: ['=U/owner_role'] },
      })
    );
    expect(publicGrant.report.roles).toEqual({
      anon: 'present',
      authenticated: 'missing',
      service_role: 'missing',
      PUBLIC: 'pseudo_role',
    });
    expect(publicGrant.report.limitations).toContainEqual({ code: 'role_missing', count: 2 });
    expectCurrent(
      publicGrant.report,
      [
        ['schema', 'anon', 'USAGE', 'public', false],
        ['schema', 'PUBLIC', 'USAGE', 'public', false],
      ],
      true
    );
  });
  it('returns redacted metadata_invalid evidence for corrupt catalog shapes and invalid options', async () => {
    for (const corrupt of [{ pg_default_acl: 'not-an-array' }, { pg_roles: [null] }]) {
      const { db } = fakeCatalogDb({ ...catalogFromSnapshot(snapshot()), ...corrupt });
      const report = await checkDatabasePermissions(db);
      expect(report.status).toBe('incomplete');
      expect(report.scope.scannedRelationsEmpty).toBeNull();
      expect(report.facts.tablesScanned).toBeNull();
      expect(report.ownerGrantAuthority).toBeNull();
      expect(report.limitations).toEqual([{ code: 'metadata_invalid', count: 1 }]);
      expect(JSON.stringify(report)).not.toContain('not-an-array');
    }
    const { db } = fakeCatalogDb(catalogFromSnapshot(snapshot()));
    const invalidOptions = await (
      checkDatabasePermissions as (
        db: Database,
        options?: unknown
      ) => Promise<DatabasePermissionCheckReport>
    )(db, { defaultAclCreatorRole: 42 });
    expect(invalidOptions.status).toBe('incomplete');
    expect(invalidOptions.limitations).toEqual([{ code: 'options_invalid', count: 1 }]);
    const module = await import('./database-permission-check.js');
    expect('assessDatabasePermissionMetadata' in module).toBe(false);
  });
  it('runs the actual checker over a populated Supabase-like fake catalog', async () => {
    const { report, observedConfigs } = await runFake(
      snapshot({
        schema: {
          oid: 2200,
          ownerOid: 6171,
          acl: ['pg_database_owner=UC/pg_database_owner', '=U/pg_database_owner'],
        },
        tables: [
          table(20, ['anon=r*/migration_creator', 'authenticated=arwdDxtm/postgres'], true, false),
          table(12, [], true, true),
        ],
        roles: [
          role(10, 'postgres'),
          role(11, 'anon'),
          role(12, 'authenticated'),
          role(13, 'service_role'),
          role(20, 'migration_creator'),
          role(6171, 'pg_database_owner'),
        ],
        defaultAcls: [
          defaultAcl(20, 0, 'r', ['anon=r/migration_creator']),
          defaultAcl(20, 2200, 'r', ['=r/migration_creator']),
          defaultAcl(20, 0, 'n', ['=U/migration_creator']),
        ],
        currentDatabaseOwnerOid: 10,
      }),
      { defaultAclCreatorRole: 'migration_creator' }
    );
    expect(observedConfigs).toEqual([
      { accessMode: 'read only', isolationLevel: 'repeatable read' },
    ]);
    expect(report.status).toBe('complete');
    expect(report.scope.scannedRelationsEmpty).toBe(false);
    expect(report.roles).toEqual({
      anon: 'present',
      authenticated: 'present',
      service_role: 'present',
      PUBLIC: 'pseudo_role',
    });
    expect(report.facts).toMatchObject({
      tablesScanned: 2,
      rlsEnabledTables: 2,
      rlsForcedTables: 1,
      columnAclColumns: 0,
    });
    expectCurrent(report, [
      ['schema', 'anon', 'USAGE', 'public', false],
      ['schema', 'authenticated', 'USAGE', 'public', false],
      ['schema', 'service_role', 'USAGE', 'public', false],
      ['schema', 'PUBLIC', 'USAGE', 'public', false],
      ['table', 'anon', 'SELECT', 'direct', true],
      ['table', 'authenticated', 'SELECT', 'direct', false],
    ]);
    expectDefault(report, [
      ['global', 'table', 'anon', 'SELECT', 'direct', false],
      ['public_schema', 'table', 'authenticated', 'SELECT', 'public', false],
      ['global', 'schema', 'PUBLIC', 'USAGE', 'public', false],
    ]);
    expect(report.ownerGrantAuthority).toEqual(
      expect.arrayContaining([{ scope: 'table', role: 'authenticated', path: 'owner', count: 1 }])
    );
  });
  it('flags unexpanded implicit owner defaults when a target reaches the configured creator without a global table ACL', async () => {
    const { report } = await runFake(
      snapshot({
        roles: [...baseRoles, role(20, 'migration_creator')],
        memberships: [
          membership(11, 20, true, false),
          membership(12, 20, false, true),
          membership(13, 20, false, false),
        ],
      }),
      { defaultAclCreatorRole: 'migration_creator' }
    );
    expect(report.status).toBe('incomplete');
    expect(report.limitations).toEqual([{ code: 'implicit_owner_defaults_unexpanded', count: 1 }]);
    expect(report.exposures).toEqual([]);
  });
  it('does not treat per-schema, excluded, schema, or other-creator defaults as a global table ACL', async () => {
    const { report } = await runFake(
      snapshot({
        roles: [...baseRoles, role(20, 'migration_creator'), role(21, 'unrelated_creator')],
        memberships: [membership(11, 20, true, false)],
        defaultAcls: [
          defaultAcl(20, 2200, 'r', []),
          defaultAcl(20, 0, 'f', ['malformed']),
          defaultAcl(20, 0, 'n', []),
          defaultAcl(21, 0, 'r', []),
        ],
      }),
      { defaultAclCreatorRole: 'migration_creator' }
    );
    expect(report.status).toBe('incomplete');
    expect(report.limitations).toEqual([{ code: 'implicit_owner_defaults_unexpanded', count: 1 }]);
    expect(report.exposures).toEqual([]);
  });
  it('flags a missing configured creator independently when no default ACL rows exist', async () => {
    const { report } = await runFake(snapshot(), {
      defaultAclCreatorRole: 'missing_creator',
    });
    expect(report.status).toBe('incomplete');
    expect(report.limitations).toEqual([{ code: 'default_acl_creator_unverified', count: 1 }]);
    expect(report.exposures).toEqual([]);
  });
  it('does not flag implicit owner defaults with a matching global table ACL or without target reachability', async () => {
    const matching = await runFake(
      snapshot({
        roles: [...baseRoles, role(20, 'migration_creator')],
        memberships: [membership(11, 20, true, false)],
        defaultAcls: [defaultAcl(20, 0, 'r', ['anon=r/migration_creator'])],
      }),
      { defaultAclCreatorRole: 'migration_creator' }
    );
    expect(matching.report.status).toBe('complete');
    expect(matching.report.limitations).toEqual([]);
    expectDefault(matching.report, [['global', 'table', 'anon', 'SELECT', 'direct', false]], true);

    const unreachable = await runFake(
      snapshot({
        roles: [...baseRoles, role(20, 'migration_creator'), role(21, 'unrelated_creator')],
        defaultAcls: [defaultAcl(21, 0, 'r', ['anon=r/unrelated_creator'])],
      }),
      { defaultAclCreatorRole: 'migration_creator' }
    );
    expect(unreachable.report.status).toBe('complete');
    expect(unreachable.report.limitations).toEqual([]);
    expect(unreachable.report.exposures).toEqual([]);
  });
});
