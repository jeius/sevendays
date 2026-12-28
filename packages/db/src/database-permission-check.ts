// Read-only PostgreSQL permission metadata checker for the public application
// schema. It reads catalog metadata with typed Drizzle queries inside one
// enforced REPEATABLE READ READ ONLY transaction and returns redacted evidence,
// never a safety verdict. No SQL text, mutation, connection, environment
// access, or application rows are handled here.
import { and, asc, eq, gt, inArray, isNotNull } from 'drizzle-orm';
import { boolean, integer, pgSchema, text } from 'drizzle-orm/pg-core';
import type { Database } from './client.js';

export const DATABASE_PERMISSION_SCHEMA = 'public';
const NAMED_ROLES = ['anon', 'authenticated', 'service_role'] as const;
const TARGET_ROLES = [...NAMED_ROLES, 'PUBLIC'] as const;
const SCOPES = ['schema', 'table'] as const;
const TIMINGS = ['current', 'default'] as const;
const DEFAULT_NAMESPACES = ['global', 'public_schema'] as const;
const CREATOR_APPLICABILITIES = ['configured_creator', 'unverified'] as const;
const EXPOSURE_PATHS = [
  'direct',
  'public',
  'inherited',
  'set_role',
  'owner',
  'owner_inherited',
  'owner_set_role',
] as const;
const SCHEMA_PRIVILEGES = ['USAGE', 'CREATE'] as const;
const TABLE_PRIVILEGES = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
  'MAINTAIN',
] as const;
const PRIVILEGES = [...SCHEMA_PRIVILEGES, ...TABLE_PRIVILEGES] as const;
type NamedRole = (typeof NAMED_ROLES)[number];
type TargetRole = (typeof TARGET_ROLES)[number];
type Scope = (typeof SCOPES)[number];
type Timing = (typeof TIMINGS)[number];
type DefaultNamespace = (typeof DEFAULT_NAMESPACES)[number];
type CreatorApplicability = (typeof CREATOR_APPLICABILITIES)[number];
type ExposurePath = (typeof EXPOSURE_PATHS)[number];
type OwnerPath = 'owner' | 'owner_inherited' | 'owner_set_role';
type Privilege = (typeof PRIVILEGES)[number];

export type DatabasePermissionOutOfScope = (typeof DATABASE_PERMISSION_OUT_OF_SCOPE)[number];
export const DATABASE_PERMISSION_OUT_OF_SCOPE = [
  'functions_not_assessed',
  'sequences_not_assessed',
  'function_sequence_type_default_privileges_not_assessed',
  'default_privileges_for_other_creators_not_assessed',
  'rls_policy_effectiveness_not_assessed',
  'owner_administrative_rights_not_assessed',
  'default_privileges_outside_public_schema_not_assessed',
  'predefined_role_implicit_privileges_not_expanded',
  'end_to_end_authentication_and_writer_authorization_not_proven',
] as const;

export type DatabasePermissionCheckStatus = 'complete' | 'incomplete' | 'unsupported';
export type DatabasePermissionLimitationCode =
  | 'schema_missing'
  | 'metadata_unreadable'
  | 'metadata_invalid'
  | 'options_invalid'
  | 'role_missing'
  | 'predefined_role_privileges_unverified'
  | 'default_acl_creator_unverified'
  | 'implicit_owner_defaults_unexpanded'
  | 'owner_unverified'
  | 'membership_unverified'
  | 'column_acl_unverified'
  | 'column_acl_unexpanded'
  | 'unsupported_acl_shape'
  | 'malformed_acl'
  | 'unsupported_acl_privilege'
  | 'unresolved_acl_grantee'
  | 'unresolved_acl_grantor'
  | 'default_acl_unreadable'
  | 'unknown_default_acl_object_type'
  | 'unsupported_default_acl_shape';
export type DatabasePermissionLimitation = {
  readonly code: DatabasePermissionLimitationCode;
  readonly count: number;
};
export type DatabasePermissionExposure = {
  readonly timing: Timing;
  readonly defaultNamespace?: DefaultNamespace;
  readonly creatorApplicability?: CreatorApplicability;
  readonly scope: Scope;
  readonly role: TargetRole;
  readonly privilege: Privilege;
  readonly path: ExposurePath;
  readonly grantOption: boolean;
  readonly count: number;
};
export type DatabasePermissionOwnerAuthority = {
  readonly scope: Scope;
  readonly role: TargetRole;
  readonly path: OwnerPath;
  readonly count: number;
};
export type DatabasePermissionCheckOptions = {
  /** Exact creator role name for default privileges; omit to report applicability unverified. */
  readonly defaultAclCreatorRole?: string;
};
export type DatabasePermissionCheckReport = {
  readonly status: DatabasePermissionCheckStatus;
  readonly scope: {
    readonly schema: typeof DATABASE_PERMISSION_SCHEMA;
    readonly schemaStatus: 'present' | 'missing' | 'unverified';
    readonly scannedRelationsEmpty: boolean | null;
    readonly tableCount: number | null;
  };
  readonly roles: {
    readonly anon: 'present' | 'missing' | 'unverified';
    readonly authenticated: 'present' | 'missing' | 'unverified';
    readonly service_role: 'present' | 'missing' | 'unverified';
    readonly PUBLIC: 'pseudo_role' | 'unverified';
  };
  readonly facts: {
    readonly tablesScanned: number | null;
    readonly rlsEnabledTables: number | null;
    readonly rlsForcedTables: number | null;
    readonly columnAclColumns: number | null;
    readonly membershipEdges: number | null;
    readonly inheritedMembershipEdges: number | null;
    readonly nonInheritingMembershipEdges: number | null;
    readonly setRoleMembershipEdges: number | null;
    readonly defaultAclRows: number | null;
  };
  readonly exposures: readonly DatabasePermissionExposure[];
  readonly ownerGrantAuthority: readonly DatabasePermissionOwnerAuthority[] | null;
  readonly limitations: readonly DatabasePermissionLimitation[];
  readonly outOfScope: readonly DatabasePermissionOutOfScope[];
};
type SnapshotSchema = { oid: number; ownerOid: number; acl: unknown };
type SnapshotTable = { ownerOid: number; acl: unknown; rlsEnabled: boolean; rlsForced: boolean };
type SnapshotRole = { oid: number; name: string };
type SnapshotMembership = {
  memberOid: number;
  roleOid: number;
  inheritOption: boolean;
  setOption: boolean;
};
type SnapshotDefaultAcl = {
  ownerOid: number;
  namespaceOid: number;
  objectType: string;
  acl: unknown;
};
type Snapshot = {
  schema: SnapshotSchema | null;
  tables: readonly SnapshotTable[];
  roles: readonly SnapshotRole[];
  memberships: readonly SnapshotMembership[];
  defaultAcls: readonly SnapshotDefaultAcl[];
  columnAclCount: number | null;
  currentDatabaseOwnerOid: number | null;
};
const LIMITATION_ORDER: readonly DatabasePermissionLimitationCode[] = [
  'schema_missing',
  'metadata_unreadable',
  'metadata_invalid',
  'options_invalid',
  'role_missing',
  'predefined_role_privileges_unverified',
  'default_acl_creator_unverified',
  'implicit_owner_defaults_unexpanded',
  'owner_unverified',
  'membership_unverified',
  'column_acl_unverified',
  'column_acl_unexpanded',
  'unsupported_acl_shape',
  'malformed_acl',
  'unsupported_acl_privilege',
  'unresolved_acl_grantee',
  'unresolved_acl_grantor',
  'default_acl_unreadable',
  'unknown_default_acl_object_type',
  'unsupported_default_acl_shape',
];
const UNSUPPORTED_CODES = new Set<DatabasePermissionLimitationCode>([
  'unsupported_acl_shape',
  'malformed_acl',
  'unsupported_acl_privilege',
  'unknown_default_acl_object_type',
  'unsupported_default_acl_shape',
]);
const SCHEMA_CODES: Readonly<Record<string, Privilege>> = { U: 'USAGE', C: 'CREATE' };
const TABLE_CODES: Readonly<Record<string, Privilege>> = {
  r: 'SELECT',
  a: 'INSERT',
  w: 'UPDATE',
  d: 'DELETE',
  D: 'TRUNCATE',
  x: 'REFERENCES',
  t: 'TRIGGER',
  m: 'MAINTAIN',
};
const KNOWN_EXCLUDED_DEFAULT_TYPES = new Set(['S', 'f', 'T']);
const PREDEFINED_ROLES = [
  'pg_read_all_data',
  'pg_write_all_data',
  'pg_maintain',
  'pg_database_owner',
] as const;
const TABLE_RELKINDS = ['r', 'p', 'v', 'm', 'f'] as const;
const catalog = pgSchema('pg_catalog');
const pgNamespace = catalog.table('pg_namespace', {
  oid: integer('oid').notNull(),
  nspname: text('nspname').notNull(),
  nspowner: integer('nspowner').notNull(),
  nspacl: text('nspacl').array(),
});
const pgClass = catalog.table('pg_class', {
  oid: integer('oid').notNull(),
  relnamespace: integer('relnamespace').notNull(),
  relkind: text('relkind').notNull(),
  relowner: integer('relowner').notNull(),
  relacl: text('relacl').array(),
  relrowsecurity: boolean('relrowsecurity').notNull(),
  relforcerowsecurity: boolean('relforcerowsecurity').notNull(),
});
const pgAttribute = catalog.table('pg_attribute', {
  attrelid: integer('attrelid').notNull(),
  attnum: integer('attnum').notNull(),
  attisdropped: boolean('attisdropped').notNull(),
  attacl: text('attacl').array(),
});
const pgRoles = catalog.table('pg_roles', {
  oid: integer('oid').notNull(),
  rolname: text('rolname').notNull(),
});
const pgAuthMembers = catalog.table('pg_auth_members', {
  roleid: integer('roleid').notNull(),
  member: integer('member').notNull(),
  inherit_option: boolean('inherit_option').notNull(),
  set_option: boolean('set_option').notNull(),
});
const pgDefaultAcl = catalog.table('pg_default_acl', {
  defaclrole: integer('defaclrole').notNull(),
  defaclnamespace: integer('defaclnamespace').notNull(),
  defaclobjtype: text('defaclobjtype').notNull(),
  defaclacl: text('defaclacl').array(),
});
const pgDatabase = catalog.table('pg_database', {
  datname: text('datname').notNull(),
  datdba: integer('datdba').notNull(),
});
const rank = <T extends string>(values: readonly T[], value: T | undefined): number =>
  value === undefined ? -1 : values.indexOf(value);
class Limitations {
  private readonly counts = new Map<DatabasePermissionLimitationCode, number>();

  add(code: DatabasePermissionLimitationCode, count = 1): void {
    if (Number.isSafeInteger(count) && count > 0) {
      this.counts.set(code, (this.counts.get(code) ?? 0) + count);
    }
  }

  list(): DatabasePermissionLimitation[] {
    return LIMITATION_ORDER.flatMap((code) => {
      const count = this.counts.get(code);
      return count === undefined ? [] : [{ code, count }];
    });
  }
}
class KeyCounter<T extends object> {
  private readonly groups = new Map<string, { key: T; ids: Set<string> }>();

  constructor(private readonly keyId: (key: T) => string) {}

  add(key: T, objectId: string): void {
    const id = this.keyId(key);
    const existing = this.groups.get(id);
    if (existing) existing.ids.add(objectId);
    else this.groups.set(id, { key, ids: new Set([objectId]) });
  }

  values(): (T & { count: number })[] {
    return [...this.groups.values()].map(({ key, ids }) => ({ ...key, count: ids.size }));
  }
}
type ExposureKey = Omit<DatabasePermissionExposure, 'count'>;
type OwnerAuthorityKey = Omit<DatabasePermissionOwnerAuthority, 'count'>;
const exposureKeyId = (key: ExposureKey): string =>
  [
    key.timing,
    key.defaultNamespace ?? '',
    key.creatorApplicability ?? '',
    key.scope,
    key.role,
    key.privilege,
    key.path,
    key.grantOption ? '1' : '0',
  ].join('|');
const ownerAuthorityKeyId = (key: OwnerAuthorityKey): string =>
  [key.scope, key.role, key.path].join('|');
function compareExposures(a: DatabasePermissionExposure, b: DatabasePermissionExposure): number {
  return (
    rank(TIMINGS, a.timing) - rank(TIMINGS, b.timing) ||
    rank(DEFAULT_NAMESPACES, a.defaultNamespace) - rank(DEFAULT_NAMESPACES, b.defaultNamespace) ||
    rank(CREATOR_APPLICABILITIES, a.creatorApplicability) -
      rank(CREATOR_APPLICABILITIES, b.creatorApplicability) ||
    rank(SCOPES, a.scope) - rank(SCOPES, b.scope) ||
    rank(TARGET_ROLES, a.role) - rank(TARGET_ROLES, b.role) ||
    rank(PRIVILEGES, a.privilege) - rank(PRIVILEGES, b.privilege) ||
    rank(EXPOSURE_PATHS, a.path) - rank(EXPOSURE_PATHS, b.path) ||
    Number(a.grantOption) - Number(b.grantOption)
  );
}
function compareOwnerAuthority(
  a: DatabasePermissionOwnerAuthority,
  b: DatabasePermissionOwnerAuthority
): number {
  return (
    rank(SCOPES, a.scope) - rank(SCOPES, b.scope) ||
    rank(TARGET_ROLES, a.role) - rank(TARGET_ROLES, b.role) ||
    rank(EXPOSURE_PATHS, a.path) - rank(EXPOSURE_PATHS, b.path)
  );
}
type ParsedGrantee = { kind: 'public' } | { kind: 'role'; name: string };
type ParsedPrivilege = { name: Privilege; grantOption: boolean };
type ParsedAcl = { grantee: ParsedGrantee; grantor: string; privileges: ParsedPrivilege[] };
type ParseIssue = 'malformed_acl' | 'unsupported_acl_privilege';
const isIdentifierStart = (char: string): boolean => /[A-Za-z_\u0080-\uFFFF]/u.test(char);
const isIdentifierPart = (char: string): boolean => /[A-Za-z0-9_$\u0080-\uFFFF]/u.test(char);
function parseUnquotedIdentifier(raw: string): string | null {
  if (raw.length === 0 || !isIdentifierStart(raw[0] ?? '')) return null;
  return [...raw].every(isIdentifierPart) ? raw : null;
}
function parseQuotedIdentifier(raw: string, start: number): { value: string; end: number } | null {
  if (raw[start] !== '"') return null;
  let value = '';
  let index = start + 1;
  while (index < raw.length) {
    if (raw[index] === '"') {
      if (raw[index + 1] === '"') {
        value += '"';
        index += 2;
        continue;
      }
      return value.length === 0 ? null : { value, end: index + 1 };
    }
    value += raw[index];
    index += 1;
  }
  return null;
}
function parseGrantor(raw: string): string | null {
  if (raw.length === 0) return null;
  if (raw[0] === '"') {
    const quoted = parseQuotedIdentifier(raw, 0);
    return quoted && quoted.end === raw.length ? quoted.value : null;
  }
  return parseUnquotedIdentifier(raw);
}
function parseGrantee(raw: string): { grantee: ParsedGrantee; rest: string } | null {
  if (raw.length === 0) return null;
  if (raw[0] === '=') return { grantee: { kind: 'public' }, rest: raw.slice(1) };
  if (raw[0] === '"') {
    const quoted = parseQuotedIdentifier(raw, 0);
    if (!quoted || raw[quoted.end] !== '=') return null;
    return { grantee: { kind: 'role', name: quoted.value }, rest: raw.slice(quoted.end + 1) };
  }
  const equalsIndex = raw.indexOf('=');
  if (equalsIndex <= 0) return null;
  const name = parseUnquotedIdentifier(raw.slice(0, equalsIndex));
  return name === null
    ? null
    : { grantee: { kind: 'role', name }, rest: raw.slice(equalsIndex + 1) };
}
function parsePrivileges(
  raw: string,
  scope: Scope
): { privileges: ParsedPrivilege[] } | { issues: ParseIssue[] } {
  if (raw.length === 0) return { issues: ['malformed_acl'] };
  const codes = scope === 'schema' ? SCHEMA_CODES : TABLE_CODES;
  const privileges: ParsedPrivilege[] = [];
  const seen = new Set<Privilege>();
  const issues: ParseIssue[] = [];
  let current: ParsedPrivilege | null = null;
  for (const char of raw) {
    if (char === '*') {
      if (current === null || current.grantOption) issues.push('malformed_acl');
      else {
        current = { name: current.name, grantOption: true };
        privileges[privileges.length - 1] = current;
      }
      continue;
    }
    const name = codes[char];
    if (name === undefined) {
      issues.push('unsupported_acl_privilege');
      current = null;
    } else if (seen.has(name)) {
      issues.push('malformed_acl');
      current = null;
    } else {
      seen.add(name);
      current = { name, grantOption: false };
      privileges.push(current);
    }
  }
  if (issues.length > 0) return { issues };
  return privileges.length === 0 ? { issues: ['malformed_acl'] } : { privileges };
}
function parseAcl(raw: string, scope: Scope): { item: ParsedAcl } | { issues: ParseIssue[] } {
  const grantee = parseGrantee(raw);
  if (!grantee) return { issues: ['malformed_acl'] };
  const slashIndex = grantee.rest.indexOf('/');
  if (slashIndex <= 0 || slashIndex === grantee.rest.length - 1) {
    return { issues: ['malformed_acl'] };
  }
  const grantor = parseGrantor(grantee.rest.slice(slashIndex + 1));
  if (grantor === null) return { issues: ['malformed_acl'] };
  const privileges = parsePrivileges(grantee.rest.slice(0, slashIndex), scope);
  return 'issues' in privileges
    ? privileges
    : { item: { grantee: grantee.grantee, grantor, privileges: privileges.privileges } };
}
type RoleGraph = {
  rolesByName: ReadonlyMap<string, SnapshotRole>;
  rolesByOid: ReadonlyMap<number, SnapshotRole>;
  inherited: ReadonlyMap<NamedRole, ReadonlySet<number>>;
  settable: ReadonlyMap<NamedRole, ReadonlySet<number>>;
};
function reachable(startOid: number | undefined, adjacency: Map<number, Set<number>>): Set<number> {
  const reached = new Set<number>();
  if (startOid === undefined) return reached;
  const stack = [...(adjacency.get(startOid) ?? [])];
  while (stack.length > 0) {
    const next = stack.pop();
    if (next === undefined || reached.has(next)) continue;
    reached.add(next);
    for (const further of adjacency.get(next) ?? []) if (!reached.has(further)) stack.push(further);
  }
  return reached;
}
function buildRoleGraph(snapshot: Snapshot, limitations: Limitations): RoleGraph {
  const rolesByName = new Map<string, SnapshotRole>();
  const rolesByOid = new Map<number, SnapshotRole>();
  for (const role of snapshot.roles) {
    rolesByName.set(role.name, role);
    rolesByOid.set(role.oid, role);
  }
  const inherit = new Map<number, Set<number>>();
  const setRole = new Map<number, Set<number>>();
  const addEdge = (map: Map<number, Set<number>>, from: number, to: number): void => {
    const current = map.get(from);
    if (current) current.add(to);
    else map.set(from, new Set([to]));
  };
  for (const edge of snapshot.memberships) {
    if (!rolesByOid.has(edge.memberOid) || !rolesByOid.has(edge.roleOid)) {
      limitations.add('membership_unverified');
    }
    if (edge.inheritOption) addEdge(inherit, edge.memberOid, edge.roleOid);
    if (edge.setOption) addEdge(setRole, edge.memberOid, edge.roleOid);
  }
  const inherited = new Map<NamedRole, ReadonlySet<number>>();
  const settable = new Map<NamedRole, ReadonlySet<number>>();
  for (const target of NAMED_ROLES) {
    const targetOid = rolesByName.get(target)?.oid;
    inherited.set(target, reachable(targetOid, inherit));
    const afterSet = new Set<number>();
    for (const roleOid of reachable(targetOid, setRole)) {
      afterSet.add(roleOid);
      for (const further of reachable(roleOid, inherit)) afterSet.add(further);
    }
    settable.set(target, afterSet);
  }
  return { rolesByName, rolesByOid, inherited, settable };
}
const targetOid = (graph: RoleGraph, role: NamedRole): number | undefined =>
  graph.rolesByName.get(role)?.oid;
function ownerPath(role: NamedRole, ownerOid: number, graph: RoleGraph): OwnerPath | null {
  const roleOid = targetOid(graph, role);
  if (roleOid === undefined) return null;
  if (roleOid === ownerOid) return 'owner';
  if (graph.inherited.get(role)?.has(ownerOid)) return 'owner_inherited';
  return graph.settable.get(role)?.has(ownerOid) ? 'owner_set_role' : null;
}
function aclPath(role: NamedRole, granteeOid: number, graph: RoleGraph): ExposurePath | null {
  const roleOid = targetOid(graph, role);
  if (roleOid === undefined) return null;
  if (roleOid === granteeOid) return 'direct';
  if (graph.inherited.get(role)?.has(granteeOid)) return 'inherited';
  return graph.settable.get(role)?.has(granteeOid) ? 'set_role' : null;
}
type AclContext = {
  collector: KeyCounter<ExposureKey>;
  ownerAuthority?: KeyCounter<OwnerAuthorityKey>;
  limitations: Limitations;
  graph: RoleGraph;
  scope: Scope;
  timing: Timing;
  defaultNamespace?: DefaultNamespace;
  creatorApplicability?: CreatorApplicability;
  ownerOid?: number;
  ownerVerified: boolean;
  objectId: string;
};
function record(
  context: AclContext,
  role: TargetRole,
  privilege: Privilege,
  path: ExposurePath,
  grantOption: boolean
): void {
  context.collector.add(
    {
      timing: context.timing,
      ...(context.defaultNamespace === undefined
        ? {}
        : { defaultNamespace: context.defaultNamespace }),
      ...(context.creatorApplicability === undefined
        ? {}
        : { creatorApplicability: context.creatorApplicability }),
      scope: context.scope,
      role,
      privilege,
      path,
      grantOption,
    },
    context.objectId
  );
}
function applyOwner(context: AclContext, acl: unknown): void {
  if (context.ownerOid === undefined || !context.ownerVerified) return;
  const privileges = context.scope === 'schema' ? SCHEMA_PRIVILEGES : TABLE_PRIVILEGES;
  for (const role of NAMED_ROLES) {
    const path = ownerPath(role, context.ownerOid, context.graph);
    if (path === null) continue;
    context.ownerAuthority?.add({ scope: context.scope, role, path }, context.objectId);
    if (acl === null) {
      for (const privilege of privileges) record(context, role, privilege, path, true);
    }
  }
}
function applyAcl(context: AclContext, value: unknown): void {
  if (value === null) return;
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    context.limitations.add('unsupported_acl_shape');
    return;
  }
  for (const raw of value as string[]) {
    const parsed = parseAcl(raw, context.scope);
    if ('issues' in parsed) {
      for (const issue of parsed.issues) context.limitations.add(issue);
      continue;
    }
    const item = parsed.item;
    if (!context.graph.rolesByName.has(item.grantor)) {
      context.limitations.add('unresolved_acl_grantor');
      continue;
    }
    if (item.grantee.kind === 'public') {
      const roles: TargetRole[] = NAMED_ROLES.filter((role) => context.graph.rolesByName.has(role));
      roles.push('PUBLIC');
      for (const role of roles) {
        for (const privilege of item.privileges) {
          record(context, role, privilege.name, 'public', privilege.grantOption);
        }
      }
      continue;
    }
    const grantee = context.graph.rolesByName.get(item.grantee.name);
    if (!grantee) {
      context.limitations.add('unresolved_acl_grantee');
      continue;
    }
    for (const role of NAMED_ROLES) {
      const path = aclPath(role, grantee.oid, context.graph);
      if (path === null) continue;
      for (const privilege of item.privileges) {
        record(context, role, privilege.name, path, privilege.grantOption);
      }
    }
  }
}
function flagPredefinedCoverage(
  snapshot: Snapshot,
  graph: RoleGraph,
  limitations: Limitations
): void {
  const specialOids = PREDEFINED_ROLES.map((name) => graph.rolesByName.get(name)?.oid).filter(
    (oid): oid is number => oid !== undefined
  );
  const dbOwner = graph.rolesByName.has('pg_database_owner')
    ? snapshot.currentDatabaseOwnerOid
    : undefined;
  const affected = NAMED_ROLES.some((target) => {
    const oid = targetOid(graph, target);
    if (oid === undefined) return false;
    const closures = [graph.inherited.get(target), graph.settable.get(target)];
    const reaches = (candidate: number) =>
      candidate === oid || closures.some((closure) => closure?.has(candidate));
    return (
      specialOids.some(reaches) || (dbOwner !== undefined && (dbOwner === null || reaches(dbOwner)))
    );
  });
  if (affected) limitations.add('predefined_role_privileges_unverified');
}
function targetReachesRole(graph: RoleGraph, roleOid: number): boolean {
  return NAMED_ROLES.some((target) => {
    const oid = targetOid(graph, target);
    if (oid === undefined) return false;
    return (
      oid === roleOid ||
      graph.inherited.get(target)?.has(roleOid) === true ||
      graph.settable.get(target)?.has(roleOid) === true
    );
  });
}
function defaultAclPlacement(
  row: SnapshotDefaultAcl,
  schema: SnapshotSchema | null
): { scope: Scope; namespace: DefaultNamespace } | 'unsupported_shape' | 'unknown' | null {
  const global = row.namespaceOid === 0;
  const isPublic = schema !== null && row.namespaceOid === schema.oid;
  if (!global && !isPublic) return null;
  if (KNOWN_EXCLUDED_DEFAULT_TYPES.has(row.objectType)) return null;
  if (row.objectType === 'r') {
    return { scope: 'table', namespace: global ? 'global' : 'public_schema' };
  }
  if (row.objectType === 'n') {
    return row.namespaceOid === 0 ? { scope: 'schema', namespace: 'global' } : 'unsupported_shape';
  }
  return 'unknown';
}
function failedReport(code: DatabasePermissionLimitationCode): DatabasePermissionCheckReport {
  return {
    status: 'incomplete',
    scope: {
      schema: DATABASE_PERMISSION_SCHEMA,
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
    facts: {
      tablesScanned: null,
      rlsEnabledTables: null,
      rlsForcedTables: null,
      columnAclColumns: null,
      membershipEdges: null,
      inheritedMembershipEdges: null,
      nonInheritingMembershipEdges: null,
      setRoleMembershipEdges: null,
      defaultAclRows: null,
    },
    exposures: [],
    ownerGrantAuthority: null,
    limitations: [{ code, count: 1 }],
    outOfScope: DATABASE_PERMISSION_OUT_OF_SCOPE,
  };
}
function assess(
  snapshot: Snapshot,
  options: DatabasePermissionCheckOptions
): DatabasePermissionCheckReport {
  const limitations = new Limitations();
  const collector = new KeyCounter<ExposureKey>(exposureKeyId);
  const ownerAuthority = new KeyCounter<OwnerAuthorityKey>(ownerAuthorityKeyId);
  const graph = buildRoleGraph(snapshot, limitations);
  const roles: DatabasePermissionCheckReport['roles'] = {
    anon: graph.rolesByName.has('anon') ? 'present' : 'missing',
    authenticated: graph.rolesByName.has('authenticated') ? 'present' : 'missing',
    service_role: graph.rolesByName.has('service_role') ? 'present' : 'missing',
    PUBLIC: 'pseudo_role',
  };
  const missing = NAMED_ROLES.filter((role) => roles[role] === 'missing').length;
  if (missing > 0) limitations.add('role_missing', missing);
  flagPredefinedCoverage(snapshot, graph, limitations);

  const assessObject = (scope: Scope, objectId: string, ownerOid: number, acl: unknown): void => {
    const ownerVerified = graph.rolesByOid.has(ownerOid);
    if (!ownerVerified) limitations.add('owner_unverified');
    const context: AclContext = {
      collector,
      ownerAuthority,
      limitations,
      graph,
      scope,
      timing: 'current',
      ownerOid,
      ownerVerified,
      objectId,
    };
    applyOwner(context, acl);
    applyAcl(context, acl);
  };

  if (snapshot.schema === null) {
    limitations.add('schema_missing');
    if (snapshot.columnAclCount !== null) limitations.add('column_acl_unverified');
  } else {
    assessObject('schema', 'schema:public', snapshot.schema.ownerOid, snapshot.schema.acl);
    snapshot.tables.forEach((tableRow, index) => {
      assessObject('table', `table:${index}`, tableRow.ownerOid, tableRow.acl);
    });
  }
  if (snapshot.columnAclCount === null) {
    if (snapshot.schema !== null) limitations.add('column_acl_unverified');
  } else if (!Number.isSafeInteger(snapshot.columnAclCount) || snapshot.columnAclCount < 0) {
    limitations.add('column_acl_unverified');
  } else if (snapshot.columnAclCount > 0) {
    limitations.add('column_acl_unexpanded', snapshot.columnAclCount);
  }

  const creatorName = options.defaultAclCreatorRole;
  const creatorConfigured = creatorName !== undefined;
  const configuredCreator =
    creatorName === undefined ? undefined : graph.rolesByName.get(creatorName);
  if (creatorConfigured && !configuredCreator) {
    limitations.add('default_acl_creator_unverified');
  }
  if (configuredCreator) {
    const hasGlobalTableAcl = snapshot.defaultAcls.some(
      (row) =>
        row.ownerOid === configuredCreator.oid && row.namespaceOid === 0 && row.objectType === 'r'
    );
    if (targetReachesRole(graph, configuredCreator.oid) && !hasGlobalTableAcl) {
      limitations.add('implicit_owner_defaults_unexpanded');
    }
  }

  snapshot.defaultAcls.forEach((row, index) => {
    const placement = defaultAclPlacement(row, snapshot.schema);
    if (placement === null) return;
    if (placement === 'unsupported_shape') {
      limitations.add('unsupported_default_acl_shape');
      return;
    }
    if (placement === 'unknown') {
      limitations.add('unknown_default_acl_object_type');
      return;
    }
    const applicability: CreatorApplicability | 'other' = !creatorConfigured
      ? 'unverified'
      : !configuredCreator
        ? 'unverified'
        : configuredCreator.oid === row.ownerOid
          ? 'configured_creator'
          : 'other';
    if (applicability === 'other') return;
    if (applicability === 'unverified' && !creatorConfigured) {
      limitations.add('default_acl_creator_unverified');
    }
    const ownerVerified = graph.rolesByOid.has(row.ownerOid);
    if (!ownerVerified) limitations.add('owner_unverified');
    if (row.acl === null) {
      limitations.add('default_acl_unreadable');
      return;
    }
    applyAcl(
      {
        collector,
        limitations,
        graph,
        scope: placement.scope,
        timing: 'default',
        defaultNamespace: placement.namespace,
        creatorApplicability: applicability,
        ownerVerified,
        objectId: `default_acl:${index}`,
      },
      row.acl
    );
  });

  const limitationList = limitations.list();
  const status: DatabasePermissionCheckStatus = limitationList.some((item) =>
    UNSUPPORTED_CODES.has(item.code)
  )
    ? 'unsupported'
    : limitationList.length > 0
      ? 'incomplete'
      : 'complete';
  const present = snapshot.schema !== null;
  const tablesScanned = present ? snapshot.tables.length : 0;
  return {
    status,
    scope: {
      schema: DATABASE_PERMISSION_SCHEMA,
      schemaStatus: present ? 'present' : 'missing',
      scannedRelationsEmpty: present ? snapshot.tables.length === 0 : null,
      tableCount: tablesScanned,
    },
    roles,
    facts: {
      tablesScanned,
      rlsEnabledTables: present ? snapshot.tables.filter((row) => row.rlsEnabled).length : 0,
      rlsForcedTables: present ? snapshot.tables.filter((row) => row.rlsForced).length : 0,
      columnAclColumns: snapshot.columnAclCount,
      membershipEdges: snapshot.memberships.length,
      inheritedMembershipEdges: snapshot.memberships.filter((row) => row.inheritOption).length,
      nonInheritingMembershipEdges: snapshot.memberships.filter((row) => !row.inheritOption).length,
      setRoleMembershipEdges: snapshot.memberships.filter((row) => row.setOption).length,
      defaultAclRows: snapshot.defaultAcls.length,
    },
    exposures: collector.values().sort(compareExposures),
    ownerGrantAuthority: ownerAuthority.values().sort(compareOwnerAuthority),
    limitations: limitationList,
    outOfScope: DATABASE_PERMISSION_OUT_OF_SCOPE,
  };
}
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isOid = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 0xffffffff;
const isBool = (value: unknown): value is boolean => typeof value === 'boolean';
const isArrayOf = <T>(value: unknown, guard: (item: unknown) => item is T): value is T[] =>
  Array.isArray(value) && value.every(guard);
const isSchema = (value: unknown): value is SnapshotSchema =>
  isRecord(value) && isOid(value.oid) && isOid(value.ownerOid);
const isTable = (value: unknown): value is SnapshotTable =>
  isRecord(value) && isOid(value.ownerOid) && isBool(value.rlsEnabled) && isBool(value.rlsForced);
const isRole = (value: unknown): value is SnapshotRole =>
  isRecord(value) && isOid(value.oid) && typeof value.name === 'string';
const isMembership = (value: unknown): value is SnapshotMembership =>
  isRecord(value) &&
  isOid(value.memberOid) &&
  isOid(value.roleOid) &&
  isBool(value.inheritOption) &&
  isBool(value.setOption);
const isDefaultAcl = (value: unknown): value is SnapshotDefaultAcl =>
  isRecord(value) &&
  isOid(value.ownerOid) &&
  isOid(value.namespaceOid) &&
  typeof value.objectType === 'string';
function isSnapshot(value: unknown): value is Snapshot {
  return (
    isRecord(value) &&
    (value.schema === null || isSchema(value.schema)) &&
    isArrayOf(value.tables, isTable) &&
    isArrayOf(value.roles, isRole) &&
    isArrayOf(value.memberships, isMembership) &&
    isArrayOf(value.defaultAcls, isDefaultAcl) &&
    (value.columnAclCount === null ||
      (Number.isSafeInteger(value.columnAclCount) && Number(value.columnAclCount) >= 0)) &&
    (value.currentDatabaseOwnerOid === null || isOid(value.currentDatabaseOwnerOid))
  );
}
function normalizeOptions(value: unknown): DatabasePermissionCheckOptions | null {
  if (value === undefined) return {};
  if (!isRecord(value)) return null;
  const creator = value.defaultAclCreatorRole;
  if (creator === undefined) return {};
  return typeof creator === 'string' && creator.length > 0
    ? { defaultAclCreatorRole: creator }
    : null;
}
function connectedDatabaseName(db: Database): string | null {
  const name = (db as unknown as { $client?: { options?: { database?: unknown } } }).$client
    ?.options?.database;
  return typeof name === 'string' && name.length > 0 ? name : null;
}
async function readSnapshot(db: Database): Promise<Snapshot> {
  return db.transaction(
    async (tx) => {
      const namespaceRows = await tx
        .select({ oid: pgNamespace.oid, ownerOid: pgNamespace.nspowner, acl: pgNamespace.nspacl })
        .from(pgNamespace)
        .where(eq(pgNamespace.nspname, DATABASE_PERMISSION_SCHEMA))
        .limit(1);
      const schemaRow = namespaceRows[0];
      const roleRows = await tx
        .select({ oid: pgRoles.oid, name: pgRoles.rolname })
        .from(pgRoles)
        .orderBy(asc(pgRoles.oid));
      const membershipRows = await tx
        .select({
          roleOid: pgAuthMembers.roleid,
          memberOid: pgAuthMembers.member,
          inheritOption: pgAuthMembers.inherit_option,
          setOption: pgAuthMembers.set_option,
        })
        .from(pgAuthMembers)
        .orderBy(asc(pgAuthMembers.member), asc(pgAuthMembers.roleid));
      const databaseName = connectedDatabaseName(db);
      const databaseRows = databaseName
        ? await tx
            .select({ ownerOid: pgDatabase.datdba })
            .from(pgDatabase)
            .where(eq(pgDatabase.datname, databaseName))
            .limit(1)
        : [];
      const currentDatabaseOwnerOid = databaseRows[0]?.ownerOid ?? null;
      const defaultAclRows = await tx
        .select({
          ownerOid: pgDefaultAcl.defaclrole,
          namespaceOid: pgDefaultAcl.defaclnamespace,
          objectType: pgDefaultAcl.defaclobjtype,
          acl: pgDefaultAcl.defaclacl,
        })
        .from(pgDefaultAcl)
        .where(inArray(pgDefaultAcl.defaclnamespace, schemaRow ? [0, schemaRow.oid] : [0]))
        .orderBy(
          asc(pgDefaultAcl.defaclrole),
          asc(pgDefaultAcl.defaclnamespace),
          asc(pgDefaultAcl.defaclobjtype)
        );
      if (!schemaRow) {
        return {
          schema: null,
          tables: [],
          roles: roleRows,
          memberships: membershipRows,
          defaultAcls: defaultAclRows,
          columnAclCount: null,
          currentDatabaseOwnerOid,
        };
      }
      const tableRows = await tx
        .select({
          oid: pgClass.oid,
          ownerOid: pgClass.relowner,
          acl: pgClass.relacl,
          rlsEnabled: pgClass.relrowsecurity,
          rlsForced: pgClass.relforcerowsecurity,
        })
        .from(pgClass)
        .where(
          and(
            eq(pgClass.relnamespace, schemaRow.oid),
            inArray(pgClass.relkind, [...TABLE_RELKINDS])
          )
        )
        .orderBy(asc(pgClass.oid));
      let columnAclCount = 0;
      if (tableRows.length > 0) {
        const columnRows = await tx
          .select({ acl: pgAttribute.attacl })
          .from(pgAttribute)
          .where(
            and(
              inArray(
                pgAttribute.attrelid,
                tableRows.map((row) => row.oid)
              ),
              gt(pgAttribute.attnum, 0),
              eq(pgAttribute.attisdropped, false),
              isNotNull(pgAttribute.attacl)
            )
          );
        columnAclCount = columnRows.filter(
          (row) => row.acl !== null && (!Array.isArray(row.acl) || row.acl.length > 0)
        ).length;
      }
      return {
        schema: { oid: schemaRow.oid, ownerOid: schemaRow.ownerOid, acl: schemaRow.acl },
        tables: tableRows.map((row) => ({
          ownerOid: row.ownerOid,
          acl: row.acl,
          rlsEnabled: row.rlsEnabled,
          rlsForced: row.rlsForced,
        })),
        roles: roleRows,
        memberships: membershipRows,
        defaultAcls: defaultAclRows,
        columnAclCount,
        currentDatabaseOwnerOid,
      };
    },
    { accessMode: 'read only', isolationLevel: 'repeatable read' }
  );
}

/**
 * Assesses current and default schema/table grant evidence for public and the
 * fixed anon, authenticated, service_role, and PUBLIC roles. The caller owns
 * the existing Database handle, credentials, and lifecycle; this opens no
 * connection, reads no environment, writes nothing, and reads only catalog
 * metadata in one enforced REPEATABLE READ READ ONLY transaction. Pass
 * defaultAclCreatorRole to scope creator-specific default privileges;
 * otherwise creator applicability is unverified. The report is redacted
 * evidence, not an end-to-end safety verdict.
 */
export async function checkDatabasePermissions(
  db: Database,
  options?: DatabasePermissionCheckOptions
): Promise<DatabasePermissionCheckReport> {
  const normalized = normalizeOptions(options);
  if (!normalized) return failedReport('options_invalid');
  try {
    const snapshot = await readSnapshot(db);
    return isSnapshot(snapshot) ? assess(snapshot, normalized) : failedReport('metadata_invalid');
  } catch {
    return failedReport('metadata_unreadable');
  }
}
