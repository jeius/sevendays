// V1 database migration carry tooling (Task 2, "guarded target upgrade and
// the gated DB carry"). Owner tooling, never CI. Every input is an explicit
// exported env value or a path to a protected mount: no .env file is read,
// no drizzle config is loaded, and there is no env/localhost fallback.
//
// Modes:
//   --dry-run            read-only preview: counts, decisions, blockers only
//   --upgrade-target     target-only guarded schema upgrade under Gate U
//   --apply              one-transaction 18-table carry + one staff login
//                        under Gate B
//   --retire-demo-access target-only retirement of Gate-B-confirmed demo
//                        user/credential/session ids under Gate B
//
// Env contract (explicit exports only, values never logged):
//   V1_DB_SOURCE_DATABASE_URL, V1_DB_TARGET_DATABASE_URL
//   V1_DB_SOURCE_CA_FILE, V1_DB_TARGET_CA_FILE
//   V1_DB_SOURCE_PROJECT_REF, V1_DB_DESTINATION_PROJECT_REF
//   V1_DB_SOURCE_PROVIDER_PROJECT_REF, V1_DB_DESTINATION_PROVIDER_PROJECT_REF
//   V1_DB_SOURCE_OBSERVED_POOLER_USERNAME, V1_DB_DESTINATION_OBSERVED_POOLER_USERNAME
//     (fixture-only identity observation overrides, loopback hosts only)
//   V1_DB_SOURCE_MEDIA_ACCOUNT_ID, V1_DB_SOURCE_MEDIA_BUCKET
//   V1_DB_DESTINATION_MEDIA_ACCOUNT_ID, V1_DB_DESTINATION_MEDIA_BUCKET
//   V1_DB_STAFF_SELECTOR (exact synthetic/runtime selector; never output)
//   V1_DB_SMOKE_IDENTITY_USER_ID (guard pin for the #192 smoke identity)
//   V1_DB_GATE_U_RECORD_FILE, V1_DB_GATE_B_RECORD_FILE (protected JSON mounts)
//
// Output is counts and opaque blocker codes only: never selector values,
// password hashes, credential material, media keys, personal emails,
// secrets, connection strings, or full URLs.
//
// Source queries always run inside an explicit PostgreSQL READ ONLY
// transaction per query (Supavisor poolers may silently drop startup
// options). Non-loopback transaction-pooler port 6543 connections are
// refused before connecting; session-pooler port 5432 is required for
// both sides (ADR-0007).
import { readFileSync, realpathSync } from 'node:fs';
import process from 'node:process';
import { checkServerIdentity as tlsCheckServerIdentity } from 'node:tls';
import { pathToFileURL } from 'node:url';
import postgres from 'postgres';
import { migrateDatabase } from '../dist/migrate.js';
import {
  acceptJournalMatrix,
  buildDirectionBinding,
  classifyStaffSelection,
  compareMigrationSchemas,
  planV1DbMigration,
  shapeCatalogSnapshot,
  V1_CATALOG_COLUMNS_SQL,
  V1_DB_MIGRATION_DELETE_ORDER,
  V1_DB_MIGRATION_TABLES,
  V1_OUT_OF_SCOPE_DEPENDENCY_TABLES,
  validateDatabaseIdentityPin,
  validateGateBRecord,
  validateGateURecord,
  validateMediaIdentityPin,
} from '../dist/v1-db-migration-plan.js';

const ENV = {
  sourceUrl: 'V1_DB_SOURCE_DATABASE_URL',
  targetUrl: 'V1_DB_TARGET_DATABASE_URL',
  sourceCaFile: 'V1_DB_SOURCE_CA_FILE',
  targetCaFile: 'V1_DB_TARGET_CA_FILE',
  sourceProjectRef: 'V1_DB_SOURCE_PROJECT_REF',
  destinationProjectRef: 'V1_DB_DESTINATION_PROJECT_REF',
  sourceProviderRef: 'V1_DB_SOURCE_PROVIDER_PROJECT_REF',
  destinationProviderRef: 'V1_DB_DESTINATION_PROVIDER_PROJECT_REF',
  sourceObservedPooler: 'V1_DB_SOURCE_OBSERVED_POOLER_USERNAME',
  destinationObservedPooler: 'V1_DB_DESTINATION_OBSERVED_POOLER_USERNAME',
  sourceMediaAccount: 'V1_DB_SOURCE_MEDIA_ACCOUNT_ID',
  sourceMediaBucket: 'V1_DB_SOURCE_MEDIA_BUCKET',
  destinationMediaAccount: 'V1_DB_DESTINATION_MEDIA_ACCOUNT_ID',
  destinationMediaBucket: 'V1_DB_DESTINATION_MEDIA_BUCKET',
  staffSelector: 'V1_DB_STAFF_SELECTOR',
  smokeIdentityUserId: 'V1_DB_SMOKE_IDENTITY_USER_ID',
  gateUFile: 'V1_DB_GATE_U_RECORD_FILE',
  gateBFile: 'V1_DB_GATE_B_RECORD_FILE',
};

export const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0:0:0:0:0:0:0:1']);

export class SafeError extends Error {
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

function decodePart(value) {
  try {
    return decodeURIComponent(value ?? '');
  } catch {
    throw new SafeError('configuration_error', 'connection URL contains invalid encoding');
  }
}

export function parseExplicitConnection(connectionString, ca, label) {
  if (typeof connectionString !== 'string' || connectionString.trim().length === 0) {
    throw new SafeError('configuration_error', `${label} database URL is not set`);
  }
  let parsed;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new SafeError('configuration_error', `${label} database URL is invalid`);
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new SafeError(
      'configuration_error',
      `${label} database URL must use postgres:// or postgresql://`
    );
  }
  const rawHost = parsed.hostname;
  const host = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
  const user = decodePart(parsed.username);
  const pass = decodePart(parsed.password);
  const database = decodePart(parsed.pathname.replace(/^\/+/, ''));
  if (!host || !user || !pass || !database) {
    throw new SafeError(
      'configuration_error',
      `${label} database URL must include an explicit host, user, password, and database`
    );
  }
  const port = parsed.port ? Number(parsed.port) : 5432;
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new SafeError('configuration_error', `${label} database URL has an invalid port`);
  }
  if (typeof ca !== 'string' || ca.trim().length === 0) {
    throw new SafeError('configuration_error', `${label} verify-full CA is required`);
  }
  const connection = { connectionString, host, port, database, user, pass, ca };
  assertSessionPoolerEndpoint(connection, label);
  return connection;
}

// ADR-0007 / the migration plan require the session pooler (port 5432):
// transaction pooling breaks session-level advisory locks. Loopback fixtures
// are exempt so disposable local tests can use arbitrary mapped ports.
export function assertSessionPoolerEndpoint(connection, label) {
  if (connection.port === 6543 && !isLoopbackHost(connection.host)) {
    throw new SafeError(
      'session_pooler_required',
      `${label} database connection must use the session pooler (port 5432)`
    );
  }
}

function loadDatabaseConnection(urlEnv, caEnv, label) {
  const connectionString = requiredEnv(urlEnv);
  const caPath = requiredEnv(caEnv);
  let ca;
  try {
    ca = readFileSync(caPath, 'utf8');
  } catch {
    throw new SafeError('configuration_error', `${caEnv} is missing or unreadable`);
  }
  if (ca.trim().length === 0) {
    throw new SafeError('configuration_error', `${caEnv} is empty`);
  }
  return parseExplicitConnection(connectionString, ca, label);
}

export function isLoopbackHost(host) {
  return LOOPBACK_HOSTS.has(String(host).toLowerCase());
}

function resolveObservedPoolerUsername(connection, overrideEnvName) {
  const override = optionalEnvTrimmed(overrideEnvName);
  if (override.length > 0) {
    if (!isLoopbackHost(connection.host)) {
      throw new SafeError(
        'configuration_error',
        `${overrideEnvName} is only allowed for loopback test fixtures`
      );
    }
    return override;
  }
  return connection.user;
}

function loadConfig(mode) {
  const sourceConn = loadDatabaseConnection(ENV.sourceUrl, ENV.sourceCaFile, 'source');
  const targetConn = loadDatabaseConnection(ENV.targetUrl, ENV.targetCaFile, 'target');
  const sourceProjectRef = requiredEnv(ENV.sourceProjectRef);
  const destinationProjectRef = requiredEnv(ENV.destinationProjectRef);
  const sourceProviderRef = requiredEnv(ENV.sourceProviderRef);
  const destinationProviderRef = requiredEnv(ENV.destinationProviderRef);
  const sourceMedia = {
    accountId: requiredEnv(ENV.sourceMediaAccount),
    bucket: requiredEnv(ENV.sourceMediaBucket),
  };
  const destinationMedia = {
    accountId: requiredEnv(ENV.destinationMediaAccount),
    bucket: requiredEnv(ENV.destinationMediaBucket),
  };
  const databasePin = { sourceProjectRef, destinationProjectRef };
  const mediaPin = { source: sourceMedia, destination: destinationMedia };
  const identities = {
    database: {
      pin: databasePin,
      observed: {
        source: {
          poolerUsername: resolveObservedPoolerUsername(sourceConn, ENV.sourceObservedPooler),
          providerProjectRef: sourceProviderRef,
        },
        destination: {
          poolerUsername: resolveObservedPoolerUsername(targetConn, ENV.destinationObservedPooler),
          providerProjectRef: destinationProviderRef,
        },
      },
    },
    media: {
      pin: mediaPin,
      // The DB carry tool does not touch object storage; media identity is
      // the pinned direction input rechecked by the separate media tool.
      observed: {
        source: { ...sourceMedia },
        destination: { ...destinationMedia },
      },
    },
  };
  const direction = buildDirectionBinding({ databasePin, mediaPin });
  const requiresSmokeGuard = mode !== 'upgrade-target';
  const smokeIdentityUserId = requiresSmokeGuard
    ? requiredEnv(ENV.smokeIdentityUserId)
    : optionalEnvTrimmed(ENV.smokeIdentityUserId) || null;
  return {
    mode,
    sourceConn,
    targetConn,
    identities,
    direction,
    selector: optionalEnvTrimmed(ENV.staffSelector),
    smokeUserId: smokeIdentityUserId,
  };
}

function identityBlockers(identities) {
  return [
    ...validateDatabaseIdentityPin(identities.database).blockers,
    ...validateMediaIdentityPin(identities.media).blockers,
  ];
}

function readGateRecord(pathEnv) {
  const filePath = optionalEnvTrimmed(pathEnv);
  if (filePath.length === 0) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return '__invalid_gate_record__';
  }
}

function gateBindingBlockers(record, expectedSectionName, observed) {
  const blockers = [];
  if (!record || typeof record !== 'object' || Array.isArray(record)) return blockers;
  const section = record[expectedSectionName];
  if (!section || typeof section !== 'object' || Array.isArray(section)) return blockers;
  if (section.state !== observed.state) blockers.push({ code: 'gate_state_mismatch' });
  if (section.journalRevision !== observed.revision)
    blockers.push({ code: 'gate_revision_mismatch' });
  if (section.pendingMigrations !== observed.pending)
    blockers.push({ code: 'gate_pending_mismatch' });
  return blockers;
}

export function sslOptionsFor(connection) {
  return {
    ca: connection.ca,
    rejectUnauthorized: true,
    checkServerIdentity: (_hostname, cert) => tlsCheckServerIdentity(connection.host, cert),
  };
}

export function clientOptionsFor(connection, { readOnly, applicationName }) {
  const connectionParams = {
    application_name: applicationName,
    TimeZone: 'UTC',
  };
  if (readOnly) connectionParams.default_transaction_read_only = 'on';
  // default_transaction_read_only is best-effort only: Supavisor poolers can
  // silently drop startup options, so read-only mode is enforced per query by
  // wrapReadOnlyTransactionClient below, never by trusting this parameter.
  return {
    host: connection.host,
    port: connection.port,
    database: connection.database,
    user: connection.user,
    pass: connection.pass,
    ssl: sslOptionsFor(connection),
    prepare: false,
    max: 1,
    connect_timeout: 15,
    connection: connectionParams,
    onnotice: () => {},
  };
}

async function openClient(connection, options) {
  return postgres(clientOptionsFor(connection, options));
}

// Per-query explicit READ ONLY transaction wrapper: no raw writable client
// escapes, every query gets its own transaction (source counts are re-read
// after apply for drift detection), and errors/results forward unchanged.
export function wrapReadOnlyTransactionClient(client) {
  const readOnlyClient = (strings, ...args) =>
    client.begin('read only', (tx) => tx(strings, ...args));
  readOnlyClient.unsafe = (...args) => client.begin('read only', (tx) => tx.unsafe(...args));
  readOnlyClient.end = (...args) => client.end(...args);
  return readOnlyClient;
}

async function createReadOnlySourceClientWithConnection(connection) {
  assertSessionPoolerEndpoint(connection, 'source');
  let rawClient;
  try {
    rawClient = await openClient(connection, {
      readOnly: true,
      applicationName: 'v1-db-carry-source-ro',
    });
    const wrapped = wrapReadOnlyTransactionClient(rawClient);
    const probe = await wrapped.unsafe(
      "select current_setting('transaction_read_only') as read_only"
    );
    if (probe[0]?.read_only !== 'on') {
      throw new SafeError('source_read_only_not_enforced');
    }
    return wrapped;
  } catch (error) {
    if (rawClient) await rawClient.end({ timeout: 5 }).catch(() => {});
    throw error;
  }
}

export async function createReadOnlySourceClient({ connectionString, ca }) {
  return createReadOnlySourceClientWithConnection(
    parseExplicitConnection(connectionString, ca, 'source')
  );
}

async function openTargetReadOnlyClient(connection) {
  assertSessionPoolerEndpoint(connection, 'target');
  const rawClient = await openClient(connection, {
    readOnly: true,
    applicationName: 'v1-db-carry-target-ro',
  });
  return wrapReadOnlyTransactionClient(rawClient);
}

async function openTargetWriteClient(connection) {
  return openClient(connection, {
    readOnly: false,
    applicationName: 'v1-db-carry-target',
  });
}

export function quoteIdent(name) {
  if (typeof name !== 'string' || !/^[a-z_][a-z0-9_]*$/.test(name)) {
    throw new SafeError('unsafe_identifier_refused');
  }
  return `"${name}"`;
}

export async function tableExists(client, table) {
  const rows = await client.unsafe('select to_regclass($1) is not null as present', [
    `public.${quoteIdent(table)}`,
  ]);
  return rows[0]?.present === true;
}

export async function readJournal(client) {
  const present = await client.unsafe(
    "select to_regclass('drizzle.__drizzle_migrations') is not null as present"
  );
  if (present[0]?.present !== true) return null;
  const rows = await client.unsafe(
    'select id, hash, created_at::text as created_at from drizzle.__drizzle_migrations order by id'
  );
  return rows.map((row) => ({ hash: row.hash, createdAt: row.created_at }));
}

async function readCatalogSnapshot(client) {
  const tables = [...V1_DB_MIGRATION_TABLES];
  const rows = await client.unsafe(V1_CATALOG_COLUMNS_SQL, [tables]);
  return shapeCatalogSnapshot(rows, tables);
}

function targetJournalSummary(journal) {
  const result = acceptJournalMatrix({ source: null, target: journal });
  return {
    entries: Array.isArray(journal) ? journal.length : 0,
    state: result.targetState,
    pendingMigrations: result.pendingMigrations,
    revision:
      result.targetState === 'pinned_prefix_pending_12'
        ? '0008'
        : result.targetState === 'exact_current_plus_0'
          ? '0020'
          : null,
  };
}

async function readSourceTableCounts(client) {
  const counts = {};
  for (const table of V1_DB_MIGRATION_TABLES) {
    if (!(await tableExists(client, table))) {
      counts[table] = -1;
      continue;
    }
    const rows = await client.unsafe(`select count(*)::int as n from ${quoteIdent(table)}`);
    counts[table] = rows[0]?.n ?? 0;
  }
  return counts;
}

async function readOutOfScopeDependencies(client) {
  const counts = {};
  for (const table of V1_OUT_OF_SCOPE_DEPENDENCY_TABLES) {
    if (!(await tableExists(client, table))) {
      counts[table] = -1;
      continue;
    }
    const rows = await client.unsafe(`select count(*)::int as n from ${quoteIdent(table)}`);
    counts[table] = rows[0]?.n ?? 0;
  }
  return counts;
}

async function readTargetAuthRows(client) {
  const hasUser = await tableExists(client, 'user');
  const hasAccount = await tableExists(client, 'account');
  const hasSession = await tableExists(client, 'session');
  if (!hasUser || !hasAccount || !hasSession) {
    return { users: null, accounts: null, sessions: null };
  }
  const users = await client.unsafe('select id, email from "user" order by id');
  const accounts = await client.unsafe('select id, user_id, account_id from account order by id');
  const sessions = await client.unsafe('select id, user_id from session order by id');
  return { users, accounts, sessions };
}

async function readDemoInventory(client, smokeUserId) {
  const auth = await readTargetAuthRows(client);
  if (!auth.users || !auth.accounts || !auth.sessions) {
    return {
      users: -1,
      credentials: 0,
      sessions: 0,
      smokeIdentityDependents: 0,
      operationalDependents: 0,
    };
  }
  const smoke = smokeUserId || null;
  const demoUserIds = auth.users.map((u) => u.id).filter((id) => id !== smoke);
  const demoUserSet = new Set(demoUserIds);
  const credentials = auth.accounts.filter((a) => demoUserSet.has(a.user_id)).length;
  const sessions = auth.sessions.filter((s) => demoUserSet.has(s.user_id)).length;
  const smokeExists = smoke ? auth.users.some((u) => u.id === smoke) : false;
  const smokeDependents = smokeExists
    ? auth.accounts.filter((a) => a.user_id === smoke).length +
      auth.sessions.filter((s) => s.user_id === smoke).length
    : 0;
  let operationalDependents = 0;
  if (demoUserIds.length > 0 && (await tableExists(client, 'audit_log'))) {
    const rows = await client.unsafe(
      'select count(*)::int as n from audit_log where actor_id = any($1::text[])',
      [demoUserIds]
    );
    operationalDependents = rows[0]?.n ?? 0;
  }
  return {
    users: demoUserIds.length,
    credentials,
    sessions,
    smokeIdentityDependents: smokeDependents,
    operationalDependents,
  };
}

async function readDestinationAccess(client) {
  const auth = await readTargetAuthRows(client);
  if (!auth.users || !auth.accounts) {
    return { userIds: null, accountEmails: null, credentialIdentifiers: null };
  }
  const credentialIdentifiers = [];
  for (const account of auth.accounts) {
    if (typeof account.id === 'string' && account.id.length > 0) {
      credentialIdentifiers.push(account.id);
    }
    if (typeof account.account_id === 'string' && account.account_id.length > 0) {
      credentialIdentifiers.push(account.account_id);
    }
  }
  return {
    userIds: auth.users.map((u) => u.id),
    accountEmails: auth.users.map((u) => u.email),
    credentialIdentifiers,
  };
}

async function readStaffSelection(client, selector) {
  if (
    typeof selector !== 'string' ||
    selector.trim().length === 0 ||
    !(await tableExists(client, 'user'))
  ) {
    return { matchedUsers: [], credentialsByUserId: {} };
  }
  const rows = await client.unsafe(
    'select id, email, name, role, banned from "user" where id = $1 or email = $1',
    [selector]
  );
  const matchedUsers = rows.map((row) => ({
    id: row.id,
    email: row.email,
    name: row.name ?? undefined,
    role: row.role ?? null,
    banned: row.banned === true,
  }));
  const credentialsByUserId = {};
  if (matchedUsers.length === 1 && (await tableExists(client, 'account'))) {
    const user = matchedUsers[0];
    const credentialRows = await client.unsafe(
      'select id, user_id, provider_id, account_id, password from account where user_id = $1 order by id',
      [user.id]
    );
    credentialsByUserId[user.id] = credentialRows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      providerId: row.provider_id,
      accountId: row.account_id ?? null,
      password: row.password ?? null,
    }));
  }
  return { matchedUsers, credentialsByUserId };
}

export async function tableColumnDefs(client, table) {
  const rows = await client.unsafe(
    `select a.attname as column_name, format_type(a.atttypid, a.atttypmod) as type_sql
       from pg_attribute a
       join pg_class c on c.oid = a.attrelid
      where c.relname = $1
        and c.relkind = 'r'
        and c.relnamespace = 'public'::regnamespace
        and a.attnum > 0
        and not a.attisdropped
      order by a.attnum`,
    [table]
  );
  return rows
    .map((row) => ({
      name: row.column_name,
      typeSql: typeof row.type_sql === 'string' ? row.type_sql : '',
    }))
    .filter(
      (column) =>
        typeof column.name === 'string' &&
        /^[a-z_][a-z0-9_]*$/.test(column.name) &&
        /^[A-Za-z0-9_ "().[\]]+$/.test(column.typeSql)
    );
}

export async function readTableRowsText(client, table) {
  if (!(await tableExists(client, table))) return null;
  const columns = await tableColumnDefs(client, table);
  if (columns.length === 0) return [];
  const selectList = columns
    .map((column) => `${quoteIdent(column.name)}::text as ${quoteIdent(column.name)}`)
    .join(', ');
  const rows = await client.unsafe(`select ${selectList} from ${quoteIdent(table)}`);
  return rows.map((row) => {
    const shaped = {};
    for (const column of columns) shaped[column.name] = row[column.name] ?? null;
    return shaped;
  });
}

async function readRowByText(client, table, column, value) {
  if (!(await tableExists(client, table))) return null;
  const columns = await tableColumnDefs(client, table);
  if (columns.length === 0) return null;
  const selectList = columns
    .map((col) => `${quoteIdent(col.name)}::text as ${quoteIdent(col.name)}`)
    .join(', ');
  const rows = await client.unsafe(
    `select ${selectList} from ${quoteIdent(table)} where ${quoteIdent(column)} = $1`,
    [value]
  );
  const row = rows[0];
  if (!row) return null;
  const shaped = {};
  for (const col of columns) shaped[col.name] = row[col.name] ?? null;
  return shaped;
}

async function readRowsByTextWhere(client, table, column, value) {
  if (!(await tableExists(client, table))) return [];
  const columns = await tableColumnDefs(client, table);
  if (columns.length === 0) return [];
  const selectList = columns
    .map((col) => `${quoteIdent(col.name)}::text as ${quoteIdent(col.name)}`)
    .join(', ');
  const rows = await client.unsafe(
    `select ${selectList} from ${quoteIdent(table)} where ${quoteIdent(column)} = $1 order by ${quoteIdent('id')}`,
    [value]
  );
  return rows.map((row) => {
    const shaped = {};
    for (const col of columns) shaped[col.name] = row[col.name] ?? null;
    return shaped;
  });
}

export async function insertTableRows(tx, table, rows) {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  const columnDefs = await tableColumnDefs(tx, table);
  const typeByColumn = new Map(columnDefs.map((column) => [column.name, column.typeSql]));
  const columns = Object.keys(rows[0]);
  if (columns.length === 0) return 0;
  for (const row of rows) {
    const rowColumns = Object.keys(row);
    if (rowColumns.length !== columns.length || columns.some((col) => !(col in row))) {
      throw new SafeError('row_shape_mismatch');
    }
  }
  const columnList = columns.map((col) => quoteIdent(col)).join(', ');
  // $n::text keeps postgres.js from running inferred timestamp parameters
  // through its JS Date serializer (which would lose sub-millisecond digits
  // and shift local-time strings); the explicit second cast restores the
  // target column type server-side with the exact text value.
  const placeholders = columns
    .map((col, index) => {
      const typeSql = typeByColumn.get(col);
      if (!typeSql) throw new SafeError('table_column_metadata_missing');
      return `$${index + 1}::text::${typeSql}`;
    })
    .join(', ');
  const statement = `insert into ${quoteIdent(table)} (${columnList}) values (${placeholders})`;
  for (const row of rows) {
    await tx.unsafe(
      statement,
      columns.map((col) => row[col])
    );
  }
  return rows.length;
}

async function readAuthCounts(client) {
  const counts = {};
  for (const table of ['user', 'account', 'session', 'verification', 'audit_log', 'rate_limit']) {
    if (!(await tableExists(client, table))) {
      counts[table] = null;
      continue;
    }
    const rows = await client.unsafe(`select count(*)::int as n from ${quoteIdent(table)}`);
    counts[table] = rows[0]?.n ?? 0;
  }
  return counts;
}

async function readProtectedIdentitySnapshot(client, userId) {
  if (!userId) return null;
  const user = await readRowByText(client, 'user', 'id', userId);
  const accounts = await readRowsByTextWhere(client, 'account', 'user_id', userId);
  const sessions = await readRowsByTextWhere(client, 'session', 'user_id', userId);
  return { user, accounts, sessions };
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

async function buildPlanContext({ source, target, config }) {
  const sourceJournal = await readJournal(source);
  const targetJournal = await readJournal(target);
  const sourceSchema = await readCatalogSnapshot(source);
  const targetSchema = await readCatalogSnapshot(target);
  const tableCounts = await readSourceTableCounts(source);
  const outOfScopeDependencies = await readOutOfScopeDependencies(target);
  const demoInventory = await readDemoInventory(target, config.smokeUserId);
  const destinationAccess = await readDestinationAccess(target);
  const staffRaw = await readStaffSelection(source, config.selector);
  const staffSelection = classifyStaffSelection({
    matchedUsers: staffRaw.matchedUsers,
    credentialsByUserId: staffRaw.credentialsByUserId,
  });
  const plan = planV1DbMigration({
    identities: config.identities,
    journal: { source: sourceJournal, target: targetJournal },
    schema: { source: sourceSchema, target: targetSchema },
    tableCounts,
    outOfScopeDependencies,
    demoInventory,
    staff: {
      matchedUsers: staffRaw.matchedUsers,
      credentialsByUserId: staffRaw.credentialsByUserId,
      destinationAccess,
    },
    media: { referencedKeys: [], danglingReferenceCount: 0 },
  });
  return {
    plan,
    sourceJournal,
    targetJournal,
    sourceSchema,
    targetSchema,
    tableCounts,
    outOfScopeDependencies,
    demoInventory,
    destinationAccess,
    staffRaw,
    staffSelection,
  };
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

async function runDryRun(config) {
  const source = await createReadOnlySourceClientWithConnection(config.sourceConn);
  let target = null;
  try {
    target = await openTargetReadOnlyClient(config.targetConn);
    const context = await buildPlanContext({ source, target, config });
    return {
      exitCode: 0,
      result: {
        mode: 'dry-run',
        status: 'ok',
        plan: context.plan,
      },
    };
  } finally {
    if (target) await target.end({ timeout: 5 }).catch(() => {});
    await source.end({ timeout: 5 }).catch(() => {});
  }
}

async function readTargetJournalSafe(connection) {
  let client = null;
  try {
    client = await openTargetReadOnlyClient(connection);
    return await readJournal(client);
  } catch {
    return undefined;
  } finally {
    if (client) await client.end({ timeout: 5 }).catch(() => {});
  }
}

async function runUpgradeTarget(config) {
  const blockersBeforeConnect = identityBlockers(config.identities);
  if (blockersBeforeConnect.length > 0) {
    return { exitCode: 1, result: blockedResult('upgrade-target', blockersBeforeConnect) };
  }
  const source = await createReadOnlySourceClientWithConnection(config.sourceConn);
  try {
    let targetRo = null;
    try {
      targetRo = await openTargetReadOnlyClient(config.targetConn);
      const sourceJournal = await readJournal(source);
      const targetJournal = await readJournal(targetRo);
      const journalResult = acceptJournalMatrix({ source: sourceJournal, target: targetJournal });
      const sourceSchema = await readCatalogSnapshot(source);
      const targetSchema = await readCatalogSnapshot(targetRo);
      const targetSummary = targetJournalSummary(targetJournal);

      if (journalResult.accepted && journalResult.targetState === 'exact_current_plus_0') {
        const schemaResult = compareMigrationSchemas({
          source: sourceSchema,
          target: targetSchema,
          targetJournalState: 'exact_current_plus_0',
        });
        if (!schemaResult.ok) {
          return {
            exitCode: 1,
            result: blockedResult('upgrade-target', schemaResult.blockers, {
              targetJournal: targetSummary,
            }),
          };
        }
        // Record the +0 proof without applying anything and re-verify.
        const sourceJournalAfter = await readJournal(source);
        const targetJournalAfter = await readJournal(targetRo);
        const journalAfter = acceptJournalMatrix({
          source: sourceJournalAfter,
          target: targetJournalAfter,
        });
        const sourceSchemaAfter = await readCatalogSnapshot(source);
        const targetSchemaAfter = await readCatalogSnapshot(targetRo);
        const schemaAfter = compareMigrationSchemas({
          source: sourceSchemaAfter,
          target: targetSchemaAfter,
          targetJournalState: 'exact_current_plus_0',
        });
        const afterSummary = targetJournalSummary(targetJournalAfter);
        if (
          !(journalAfter.accepted && journalAfter.targetState === 'exact_current_plus_0') ||
          !schemaAfter.ok
        ) {
          return {
            exitCode: 1,
            result: blockedResult(
              'upgrade-target',
              [...journalAfter.blockers, ...schemaAfter.blockers],
              { targetJournal: afterSummary }
            ),
          };
        }
        return {
          exitCode: 0,
          result: {
            mode: 'upgrade-target',
            status: 'ok',
            decision: 'noop_plus_0',
            appliedMigrations: 0,
            schemaVerified: true,
            targetJournal: afterSummary,
          },
        };
      }

      if (!(journalResult.accepted && journalResult.targetState === 'pinned_prefix_pending_12')) {
        return {
          exitCode: 1,
          result: blockedResult('upgrade-target', journalResult.blockers, {
            targetJournal: targetSummary,
          }),
        };
      }

      const schemaResult = compareMigrationSchemas({
        source: sourceSchema,
        target: targetSchema,
        targetJournalState: 'pinned_prefix_pending_12',
      });
      if (!schemaResult.ok) {
        return {
          exitCode: 1,
          result: blockedResult('upgrade-target', schemaResult.blockers, {
            targetJournal: targetSummary,
          }),
        };
      }

      const gateRecord = readGateRecord(ENV.gateUFile);
      const gateValidation = validateGateURecord(gateRecord, { direction: config.direction });
      if (!gateValidation.valid) {
        return {
          exitCode: 1,
          result: blockedResult('upgrade-target', gateValidation.blockers, {
            targetJournal: targetSummary,
          }),
        };
      }
      const observedPre = { state: 'pinned_prefix', revision: '0008', pending: 12 };
      const bindingBlockers = gateBindingBlockers(gateRecord, 'targetPreUpgrade', observedPre);
      if (bindingBlockers.length > 0) {
        return {
          exitCode: 1,
          result: blockedResult('upgrade-target', bindingBlockers, {
            targetJournal: targetSummary,
          }),
        };
      }
    } finally {
      if (targetRo) await targetRo.end({ timeout: 5 }).catch(() => {});
    }

    try {
      await migrateDatabase(config.targetConn.connectionString, {
        explicitTarget: true,
        verifyFullCa: config.targetConn.ca,
        noFallback: true,
      });
    } catch (error) {
      const journalAfter = await readTargetJournalSafe(config.targetConn);
      const summary = journalAfter === undefined ? null : targetJournalSummary(journalAfter);
      return {
        exitCode: 1,
        result: {
          mode: 'upgrade-target',
          status: 'error',
          errorCode: 'migration_failed',
          ...(safeCauseCode(error) ? { causeCode: safeCauseCode(error) } : {}),
          targetJournal: summary,
        },
      };
    }

    let verifyTarget = null;
    try {
      verifyTarget = await openTargetReadOnlyClient(config.targetConn);
      const sourceJournalAfter = await readJournal(source);
      const targetJournalAfter = await readJournal(verifyTarget);
      const journalAfter = acceptJournalMatrix({
        source: sourceJournalAfter,
        target: targetJournalAfter,
      });
      const sourceSchemaAfter = await readCatalogSnapshot(source);
      const targetSchemaAfter = await readCatalogSnapshot(verifyTarget);
      const schemaAfter = compareMigrationSchemas({
        source: sourceSchemaAfter,
        target: targetSchemaAfter,
        targetJournalState: 'exact_current_plus_0',
      });
      const summary = targetJournalSummary(targetJournalAfter);
      const gateRecord = readGateRecord(ENV.gateUFile);
      const gateValidation = validateGateURecord(gateRecord, { direction: config.direction });
      const observedPost = { state: 'exact_current', revision: '0020', pending: 0 };
      const postBinding = gateBindingBlockers(gateRecord, 'targetPostUpgrade', observedPost);
      if (
        !(journalAfter.accepted && journalAfter.targetState === 'exact_current_plus_0') ||
        !schemaAfter.ok
      ) {
        return {
          exitCode: 1,
          result: {
            mode: 'upgrade-target',
            status: 'error',
            errorCode: 'post_upgrade_verification_failed',
            targetJournal: summary,
            blockers: blockedResult('upgrade-target', [
              ...journalAfter.blockers,
              ...schemaAfter.blockers,
            ]).blockers,
          },
        };
      }
      if (!gateValidation.valid || postBinding.length > 0) {
        return {
          exitCode: 1,
          result: blockedResult('upgrade-target', [...gateValidation.blockers, ...postBinding], {
            targetJournal: summary,
          }),
        };
      }
      return {
        exitCode: 0,
        result: {
          mode: 'upgrade-target',
          status: 'ok',
          decision: 'apply_pending_12',
          appliedMigrations: 12,
          schemaVerified: true,
          targetJournal: summary,
        },
      };
    } finally {
      if (verifyTarget) await verifyTarget.end({ timeout: 5 }).catch(() => {});
    }
  } finally {
    await source.end({ timeout: 5 }).catch(() => {});
  }
}

async function runApply(config) {
  const preBlockers = identityBlockers(config.identities);
  if (preBlockers.length > 0) {
    return { exitCode: 1, result: blockedResult('apply', preBlockers) };
  }
  const gateRecord = readGateRecord(ENV.gateBFile);
  const gateValidation = validateGateBRecord(gateRecord, { direction: config.direction });
  if (!gateValidation.valid) {
    return { exitCode: 1, result: blockedResult('apply', gateValidation.blockers) };
  }

  let source = null;
  let targetRo = null;
  let target = null;
  try {
    source = await createReadOnlySourceClientWithConnection(config.sourceConn);
    targetRo = await openTargetReadOnlyClient(config.targetConn);
    const context = await buildPlanContext({ source, target: targetRo, config });
    const outOfScopeTotal = context.plan.counts.outOfScopeDependencies.total;
    const recordedDisposition = gateRecord?.operationalDependentsDisposition;
    const dispositionMatchesObserved =
      recordedDisposition !== null &&
      typeof recordedDisposition === 'object' &&
      !Array.isArray(recordedDisposition) &&
      V1_OUT_OF_SCOPE_DEPENDENCY_TABLES.every(
        (table) => recordedDisposition[table] === context.outOfScopeDependencies[table]
      );
    let dispositionRecorded = false;
    const blockers = [...context.plan.blockers];
    if (outOfScopeTotal > 0) {
      if (dispositionMatchesObserved) {
        dispositionRecorded = true;
      } else {
        blockers.push({ code: 'out_of_scope_disposition_missing', count: outOfScopeTotal });
      }
    } else if (!dispositionMatchesObserved) {
      blockers.push({ code: 'out_of_scope_disposition_mismatch' });
    }
    const effectiveBlockers = blockers.filter(
      (blocker) => !(blocker.code === 'out_of_scope_dependencies' && dispositionRecorded)
    );
    if (
      !(
        context.plan.decisions.journalAccepted &&
        targetJournalSummary(context.targetJournal).state === 'exact_current_plus_0'
      )
    ) {
      effectiveBlockers.push({ code: 'target_journal_not_current' });
    }
    const observedTargetState = {
      state: 'exact_current',
      revision: '0020',
      pending: 0,
    };
    effectiveBlockers.push(...gateBindingBlockers(gateRecord, 'targetState', observedTargetState));
    if (effectiveBlockers.length > 0) {
      return {
        exitCode: 1,
        result: blockedResult('apply', effectiveBlockers, {
          counts: context.plan.counts,
        }),
      };
    }

    const selectedUserId = context.staffSelection.selectedUserId;
    const selectedCredential = selectedUserId
      ? (context.staffRaw.credentialsByUserId[selectedUserId] ?? [])[0]
      : null;
    if (!selectedUserId || !selectedCredential) {
      return {
        exitCode: 1,
        result: blockedResult('apply', [{ code: 'staff_selection_invalid' }], {
          counts: context.plan.counts,
        }),
      };
    }

    const sourceRowsByTable = {};
    const carriedCounts = {};
    for (const table of V1_DB_MIGRATION_TABLES) {
      const rows = await readTableRowsText(source, table);
      if (rows === null) {
        return {
          exitCode: 1,
          result: blockedResult('apply', [{ code: 'table_absent_source', table }]),
        };
      }
      if (rows.length !== context.tableCounts[table]) {
        return {
          exitCode: 1,
          result: blockedResult('apply', [{ code: 'source_counts_changed', table }]),
        };
      }
      sourceRowsByTable[table] = rows;
      carriedCounts[table] = rows.length;
    }
    const selectedUserRow = await readRowByText(source, 'user', 'id', selectedUserId);
    const selectedCredentialRow = await readRowByText(
      source,
      'account',
      'id',
      selectedCredential.id
    );
    if (!selectedUserRow || !selectedCredentialRow) {
      return {
        exitCode: 1,
        result: blockedResult('apply', [{ code: 'staff_selection_invalid' }]),
      };
    }
    const beforeAuthCounts = await readAuthCounts(targetRo);

    // Re-verify the matching Gate B record and exact-current journal right
    // before any write-capable client is opened.
    const gateReread = readGateRecord(ENV.gateBFile);
    const gateRevalidated = validateGateBRecord(gateReread, { direction: config.direction });
    const finalSourceJournal = await readJournal(source);
    const finalTargetJournal = await readJournal(targetRo);
    const finalJournal = acceptJournalMatrix({
      source: finalSourceJournal,
      target: finalTargetJournal,
    });
    const recheckBlockers = [];
    if (!gateRevalidated.valid) recheckBlockers.push(...gateRevalidated.blockers);
    if (!(finalJournal.accepted && finalJournal.targetState === 'exact_current_plus_0')) {
      recheckBlockers.push({ code: 'journal_revalidation_failed' });
    }
    if (recheckBlockers.length > 0) {
      return {
        exitCode: 1,
        result: blockedResult('apply', recheckBlockers, { counts: context.plan.counts }),
      };
    }

    await targetRo.end({ timeout: 5 });
    targetRo = null;

    target = await openTargetWriteClient(config.targetConn);
    let disposedCounts = {
      appointments: 0,
      appointment_addon_services: 0,
    };
    try {
      await target.begin(async (tx) => {
        const txJournal = await readJournal(tx);
        const txAccept = acceptJournalMatrix({
          source: finalSourceJournal,
          target: txJournal,
        });
        if (!(txAccept.accepted && txAccept.targetState === 'exact_current_plus_0')) {
          throw new SafeError('journal_changed_before_write');
        }
        if (dispositionRecorded && outOfScopeTotal > 0) {
          const childDeleted = await tx.unsafe(
            'delete from "appointment_addon_services" as aas where exists (select 1 from "appointments" a where a.id = aas.appointment_id) or exists (select 1 from "addon_services" s where s.id = aas.addon_service_id) returning 1 as one'
          );
          const parentDeleted = await tx.unsafe(
            'delete from "appointments" as a where exists (select 1 from "branches" b where b.id = a.branch_id) or exists (select 1 from "service_packages" p where p.id = a.service_package_id) or exists (select 1 from "studio_services" s where s.id = a.studio_service_id) returning 1 as one'
          );
          disposedCounts = {
            appointments: parentDeleted.length,
            appointment_addon_services: childDeleted.length,
          };
          if (
            disposedCounts.appointments !== context.outOfScopeDependencies.appointments ||
            disposedCounts.appointment_addon_services !==
              context.outOfScopeDependencies.appointment_addon_services
          ) {
            throw new SafeError('out_of_scope_disposition_count_mismatch');
          }
        }
        for (const table of V1_DB_MIGRATION_DELETE_ORDER) {
          await tx.unsafe(`delete from ${quoteIdent(table)}`);
        }
        for (const table of V1_DB_MIGRATION_TABLES) {
          await insertTableRows(tx, table, sourceRowsByTable[table]);
        }
        await insertTableRows(tx, 'user', [selectedUserRow]);
        await insertTableRows(tx, 'account', [selectedCredentialRow]);
      });
    } finally {
      await target.end({ timeout: 5 }).catch(() => {});
      target = null;
    }

    let verifyClient = null;
    try {
      verifyClient = await openTargetReadOnlyClient(config.targetConn);
      const tableCountsAfter = {};
      for (const table of V1_DB_MIGRATION_TABLES) {
        const rows = await verifyClient.unsafe(
          `select count(*)::int as n from ${quoteIdent(table)}`
        );
        const count = rows[0]?.n ?? 0;
        tableCountsAfter[table] = count;
        if (count !== carriedCounts[table]) {
          return {
            exitCode: 1,
            result: {
              mode: 'apply',
              status: 'error',
              errorCode: 'post_apply_count_mismatch',
              table,
            },
          };
        }
      }
      const afterAuthCounts = await readAuthCounts(verifyClient);
      const copiedUser = await readRowByText(verifyClient, 'user', 'id', selectedUserId);
      const copiedCredential = await readRowByText(
        verifyClient,
        'account',
        'id',
        selectedCredential.id
      );
      const authExpected =
        beforeAuthCounts.user !== null &&
        beforeAuthCounts.account !== null &&
        beforeAuthCounts.session === afterAuthCounts.session &&
        beforeAuthCounts.verification === afterAuthCounts.verification &&
        beforeAuthCounts.audit_log === afterAuthCounts.audit_log &&
        beforeAuthCounts.rate_limit === afterAuthCounts.rate_limit &&
        afterAuthCounts.user === beforeAuthCounts.user + 1 &&
        afterAuthCounts.account === beforeAuthCounts.account + 1;
      if (
        !authExpected ||
        !sameJson(copiedUser, selectedUserRow) ||
        !sameJson(copiedCredential, selectedCredentialRow)
      ) {
        return {
          exitCode: 1,
          result: {
            mode: 'apply',
            status: 'error',
            errorCode: 'post_apply_auth_verification_failed',
          },
        };
      }
      let outOfScopeAfter = 0;
      for (const table of V1_OUT_OF_SCOPE_DEPENDENCY_TABLES) {
        const rows = await verifyClient.unsafe(
          `select count(*)::int as n from ${quoteIdent(table)}`
        );
        outOfScopeAfter += rows[0]?.n ?? 0;
      }
      if (dispositionRecorded && outOfScopeTotal > 0 && outOfScopeAfter !== 0) {
        return {
          exitCode: 1,
          result: {
            mode: 'apply',
            status: 'error',
            errorCode: 'out_of_scope_disposal_verification_failed',
          },
        };
      }
      return {
        exitCode: 0,
        result: {
          mode: 'apply',
          status: 'ok',
          carried: {
            tableCount: V1_DB_MIGRATION_TABLES.length,
            tableRows: carriedCounts,
            totalRows: Object.values(carriedCounts).reduce((total, n) => total + n, 0),
            staffUsersCopied: 1,
            credentialsCopied: 1,
            sessionsCopied: 0,
            verificationCopied: 0,
            auditCopied: 0,
            rateLimitCopied: 0,
            outOfScopeDisposed: disposedCounts,
            outOfScopeDisposedTotal:
              disposedCounts.appointments + disposedCounts.appointment_addon_services,
          },
          verified: true,
        },
      };
    } finally {
      if (verifyClient) await verifyClient.end({ timeout: 5 }).catch(() => {});
    }
  } finally {
    if (target) await target.end({ timeout: 5 }).catch(() => {});
    if (targetRo) await targetRo.end({ timeout: 5 }).catch(() => {});
    if (source) await source.end({ timeout: 5 }).catch(() => {});
  }
}

async function runRetireDemoAccess(config) {
  const preBlockers = identityBlockers(config.identities);
  if (preBlockers.length > 0) {
    return { exitCode: 1, result: blockedResult('retire-demo-access', preBlockers) };
  }
  const gateRecord = readGateRecord(ENV.gateBFile);
  const gateValidation = validateGateBRecord(gateRecord, { direction: config.direction });
  if (!gateValidation.valid) {
    return { exitCode: 1, result: blockedResult('retire-demo-access', gateValidation.blockers) };
  }

  let source = null;
  let targetRo = null;
  let target = null;
  try {
    source = await createReadOnlySourceClientWithConnection(config.sourceConn);
    targetRo = await openTargetReadOnlyClient(config.targetConn);

    const sourceJournal = await readJournal(source);
    const targetJournal = await readJournal(targetRo);
    const journalResult = acceptJournalMatrix({ source: sourceJournal, target: targetJournal });
    const targetSummary = targetJournalSummary(targetJournal);
    const blockers = [];
    if (!(journalResult.accepted && journalResult.targetState === 'exact_current_plus_0')) {
      blockers.push(...journalResult.blockers);
      if (targetSummary.state !== 'exact_current_plus_0') {
        blockers.push({ code: 'target_journal_not_current' });
      }
    }
    const sourceSchema = await readCatalogSnapshot(source);
    const targetSchema = await readCatalogSnapshot(targetRo);
    const schemaResult = compareMigrationSchemas({
      source: sourceSchema,
      target: targetSchema,
      targetJournalState: 'exact_current_plus_0',
    });
    if (!schemaResult.ok) blockers.push(...schemaResult.blockers);
    blockers.push(
      ...gateBindingBlockers(gateRecord, 'targetState', {
        state: 'exact_current',
        revision: '0020',
        pending: 0,
      })
    );

    const staffRaw = await readStaffSelection(source, config.selector);
    const selection = classifyStaffSelection({
      matchedUsers: staffRaw.matchedUsers,
      credentialsByUserId: staffRaw.credentialsByUserId,
    });
    if (selection.outcome !== 'selected' || !selection.selectedUserId) {
      blockers.push(...selection.blockers);
    }

    const auth = await readTargetAuthRows(targetRo);
    if (!auth.users || !auth.accounts || !auth.sessions) {
      blockers.push({ code: 'target_auth_tables_missing' });
      return {
        exitCode: 1,
        result: blockedResult('retire-demo-access', blockers, { targetJournal: targetSummary }),
      };
    }
    const confirmation = gateRecord.retirementConfirmation;
    const userIds = confirmation.userIds;
    const credentialIds = confirmation.credentialIds;
    const sessionIds = confirmation.sessionIds;

    const transferId = selection.selectedUserId;
    const transferCredentialIds = new Set();
    if (transferId) {
      const sourceCreds = staffRaw.credentialsByUserId[transferId] ?? [];
      for (const credential of sourceCreds) {
        if (typeof credential.id === 'string') transferCredentialIds.add(credential.id);
      }
      for (const account of auth.accounts) {
        if (account.user_id === transferId) transferCredentialIds.add(account.id);
      }
    }
    const transferSessionIds = new Set(
      auth.sessions.filter((session) => session.user_id === transferId).map((session) => session.id)
    );
    const smokeId = config.smokeUserId || null;
    const smokeCredentialIds = new Set(
      smokeId
        ? auth.accounts
            .filter((account) => account.user_id === smokeId)
            .map((account) => account.id)
        : []
    );
    const smokeSessionIds = new Set(
      smokeId
        ? auth.sessions
            .filter((session) => session.user_id === smokeId)
            .map((session) => session.id)
        : []
    );

    if (
      new Set(userIds).size !== userIds.length ||
      new Set(credentialIds).size !== credentialIds.length ||
      new Set(sessionIds).size !== sessionIds.length
    ) {
      blockers.push({ code: 'retirement_counts_mismatch' });
    }
    if (
      (transferId && userIds.includes(transferId)) ||
      credentialIds.some((id) => transferCredentialIds.has(id)) ||
      sessionIds.some((id) => transferSessionIds.has(id))
    ) {
      blockers.push({ code: 'retirement_targets_transferred_staff' });
    }
    if (
      (smokeId && userIds.includes(smokeId)) ||
      credentialIds.some((id) => smokeCredentialIds.has(id)) ||
      sessionIds.some((id) => smokeSessionIds.has(id))
    ) {
      blockers.push({ code: 'retirement_targets_smoke_identity' });
    }

    const userSet = new Set(userIds);
    const credentialSet = new Set(credentialIds);
    const sessionSet = new Set(sessionIds);
    let missingCount = 0;
    let unexpectedDependents = 0;
    for (const id of userIds) {
      const row = auth.users.find((user) => user.id === id);
      if (!row) missingCount += 1;
    }
    for (const id of credentialIds) {
      const row = auth.accounts.find((account) => account.id === id);
      if (!row) {
        missingCount += 1;
      } else {
        if (!userSet.has(row.user_id)) unexpectedDependents += 1;
        if (row.user_id === transferId || (smokeId && row.user_id === smokeId)) {
          // caught by the protected-identity checks above
        }
      }
    }
    for (const id of sessionIds) {
      const row = auth.sessions.find((session) => session.id === id);
      if (!row) {
        missingCount += 1;
      } else if (!userSet.has(row.user_id)) {
        unexpectedDependents += 1;
      }
    }
    for (const user of auth.users) {
      if (user.id === smokeId || user.id === transferId) continue;
      if (!userSet.has(user.id)) unexpectedDependents += 1;
    }
    for (const account of auth.accounts) {
      if (userSet.has(account.user_id) && !credentialSet.has(account.id)) {
        unexpectedDependents += 1;
      }
    }
    for (const session of auth.sessions) {
      if (userSet.has(session.user_id) && !sessionSet.has(session.id)) {
        unexpectedDependents += 1;
      }
    }
    if (missingCount > 0) {
      blockers.push({ code: 'retirement_counts_mismatch', count: missingCount });
    }
    if (unexpectedDependents > 0) {
      blockers.push({ code: 'retirement_unexpected_dependents', count: unexpectedDependents });
    }
    let observedOperationalDependents = 0;
    if (userIds.length > 0 && (await tableExists(targetRo, 'audit_log'))) {
      const rows = await targetRo.unsafe(
        'select count(*)::int as n from audit_log where actor_id = any($1::text[])',
        [userIds]
      );
      observedOperationalDependents = rows[0]?.n ?? 0;
    }
    // Retirement-specific confirmation count (distinct from the Gate B
    // operationalDependentsDisposition disposal counts used by --apply).
    const recordedOperational = confirmation.operationalDependents;
    if (
      observedOperationalDependents > recordedOperational ||
      (observedOperationalDependents > 0 && observedOperationalDependents !== recordedOperational)
    ) {
      blockers.push({
        code: 'retirement_unexpected_dependents',
        count: observedOperationalDependents,
      });
    }

    if (blockers.length > 0) {
      return {
        exitCode: 1,
        result: blockedResult('retire-demo-access', blockers, { targetJournal: targetSummary }),
      };
    }

    const transferredBefore = await readProtectedIdentitySnapshot(targetRo, transferId);
    const smokeBefore = await readProtectedIdentitySnapshot(targetRo, smokeId);

    // Re-verify matching gate record and exact-current journal before opening
    // any write-capable client.
    const gateReread = readGateRecord(ENV.gateBFile);
    const gateRevalidated = validateGateBRecord(gateReread, { direction: config.direction });
    const finalSourceJournal = await readJournal(source);
    const finalTargetJournal = await readJournal(targetRo);
    const finalJournal = acceptJournalMatrix({
      source: finalSourceJournal,
      target: finalTargetJournal,
    });
    const recheckBlockers = [];
    if (!gateRevalidated.valid) recheckBlockers.push(...gateRevalidated.blockers);
    if (!(finalJournal.accepted && finalJournal.targetState === 'exact_current_plus_0')) {
      recheckBlockers.push({ code: 'journal_revalidation_failed' });
    }
    if (recheckBlockers.length > 0) {
      return {
        exitCode: 1,
        result: blockedResult('retire-demo-access', recheckBlockers, {
          targetJournal: targetSummary,
        }),
      };
    }

    await targetRo.end({ timeout: 5 });
    targetRo = null;
    target = await openTargetWriteClient(config.targetConn);
    let removed = null;
    try {
      await target.begin(async (tx) => {
        const txJournal = await readJournal(tx);
        const txAccept = acceptJournalMatrix({
          source: finalSourceJournal,
          target: txJournal,
        });
        if (!(txAccept.accepted && txAccept.targetState === 'exact_current_plus_0')) {
          throw new SafeError('journal_changed_before_write');
        }
        const sessionsDeleted = await tx.unsafe(
          'delete from "session" where id = any($1::text[]) returning id',
          [sessionIds]
        );
        const accountsDeleted = await tx.unsafe(
          'delete from "account" where id = any($1::text[]) returning id',
          [credentialIds]
        );
        const usersDeleted = await tx.unsafe(
          'delete from "user" where id = any($1::text[]) returning id',
          [userIds]
        );
        if (
          sessionsDeleted.length !== sessionIds.length ||
          accountsDeleted.length !== credentialIds.length ||
          usersDeleted.length !== userIds.length
        ) {
          throw new SafeError('retirement_delete_count_mismatch');
        }
        const transferredAfter = await readProtectedIdentitySnapshot(tx, transferId);
        const smokeAfter = await readProtectedIdentitySnapshot(tx, smokeId);
        if (!sameJson(transferredBefore, transferredAfter) || !sameJson(smokeBefore, smokeAfter)) {
          throw new SafeError('protected_identity_changed');
        }
        removed = {
          users: usersDeleted.length,
          credentials: accountsDeleted.length,
          sessions: sessionsDeleted.length,
        };
      });
    } finally {
      await target.end({ timeout: 5 }).catch(() => {});
      target = null;
    }

    let verifyClient = null;
    try {
      verifyClient = await openTargetReadOnlyClient(config.targetConn);
      const transferredAfterCommit = await readProtectedIdentitySnapshot(verifyClient, transferId);
      const smokeAfterCommit = await readProtectedIdentitySnapshot(verifyClient, smokeId);
      if (
        !sameJson(transferredBefore, transferredAfterCommit) ||
        !sameJson(smokeBefore, smokeAfterCommit)
      ) {
        return {
          exitCode: 1,
          result: {
            mode: 'retire-demo-access',
            status: 'error',
            errorCode: 'post_retire_protected_identity_changed',
          },
        };
      }
      const remainingUsers = await verifyClient.unsafe('select count(*)::int as n from "user"');
      const remainingAccounts = await verifyClient.unsafe('select count(*)::int as n from account');
      const remainingSessions = await verifyClient.unsafe('select count(*)::int as n from session');
      return {
        exitCode: 0,
        result: {
          mode: 'retire-demo-access',
          status: 'ok',
          removed,
          remaining: {
            users: remainingUsers[0]?.n ?? 0,
            credentials: remainingAccounts[0]?.n ?? 0,
            sessions: remainingSessions[0]?.n ?? 0,
          },
          transferredStaffPreserved: true,
          smokeIdentityPreserved: true,
        },
      };
    } finally {
      if (verifyClient) await verifyClient.end({ timeout: 5 }).catch(() => {});
    }
  } finally {
    if (target) await target.end({ timeout: 5 }).catch(() => {});
    if (targetRo) await targetRo.end({ timeout: 5 }).catch(() => {});
    if (source) await source.end({ timeout: 5 }).catch(() => {});
  }
}

function parseMode(argv) {
  const modes = new Set(['--dry-run', '--upgrade-target', '--retire-demo-access', '--apply']);
  const flags = argv.filter((arg) => modes.has(arg));
  if (flags.length !== 1 || argv.length !== 1) {
    throw new SafeError(
      'usage_error',
      'expected exactly one mode: --dry-run, --upgrade-target, --retire-demo-access, or --apply'
    );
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
    let outcome;
    if (mode === 'dry-run') outcome = await runDryRun(config);
    else if (mode === 'upgrade-target') outcome = await runUpgradeTarget(config);
    else if (mode === 'apply') outcome = await runApply(config);
    else outcome = await runRetireDemoAccess(config);
    emit(outcome.result);
    return outcome.exitCode;
  } catch (error) {
    if (error instanceof SafeError) {
      emit({
        mode,
        status: 'error',
        errorCode: error.safeCode,
        ...(error.safeDetail ? { detail: error.safeDetail } : {}),
      });
      return 1;
    }
    emit({
      mode,
      status: 'error',
      errorCode: 'unexpected_error',
      ...(safeCauseCode(error) ? { causeCode: safeCauseCode(error) } : {}),
    });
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
