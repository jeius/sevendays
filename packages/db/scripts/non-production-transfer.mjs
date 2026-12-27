// One-time non-production Staging content import tooling (Task 6, #445).
// Owner tooling, never CI. Explicit exported environment values or protected
// mount paths only: no .env file, drizzle-config fallback, or predecessor
// V1_DB_* environment names are read.
//
// Modes (exactly one flag):
//   --dry-run         read-only snapshot/gate-plan preview
//   --upgrade-target  bootstrap the independent fresh Staging project under a
//                     dedicated schema grant (full reviewed 0000-0020 chain)
//   --apply           content-grant-gated single-transaction 18-table import
//   --verify          read-only approved-snapshot and catalog parity proof
//
// The destination is always the pinned Staging environment; Development is
// refused by construction. Schema and content actions are distinct gates: a
// schema grant can never authorize content transfer. Source reads always run
// in per-query READ ONLY transactions; target verification/bootstrap reads use
// guarded READ ONLY clients. Target writes happen only after a fresh gate
// re-read and never overwrite or delete destination-local data.
//
// Env contract (explicit exports only, values never logged):
//   NON_PROD_SOURCE_DATABASE_URL, NON_PROD_SOURCE_DATABASE_CA_FILE
//   NON_PROD_SOURCE_PROJECT_REF
//   NON_PROD_DESTINATION_DATABASE_URL, NON_PROD_DESTINATION_DATABASE_CA_FILE
//   NON_PROD_DESTINATION_PROJECT_REF
//   NON_PROD_SOURCE_MEDIA_ACCOUNT_ID, NON_PROD_SOURCE_MEDIA_BUCKET
//   NON_PROD_DESTINATION_MEDIA_ACCOUNT_ID, NON_PROD_DESTINATION_MEDIA_BUCKET
//   NON_PROD_GATE_FILE (required for --upgrade-target, --apply and --verify;
//     protected JSON mount)
//
// Output is counts, opaque digests, decisions and blocker/error codes only:
// never row data, object keys, project refs, accounts, buckets, emails,
// credential material, connection strings, CA paths or file contents.
import { readFileSync, realpathSync } from 'node:fs';
import process from 'node:process';
import { checkServerIdentity as tlsCheckServerIdentity } from 'node:tls';
import { pathToFileURL } from 'node:url';
import postgres from 'postgres';
import { migrateDatabase } from '../dist/migrate.js';
import {
  compareContentSnapshots,
  computeContentSnapshotDigest,
  NON_PRODUCTION_DATABASE_CONTENT_ACTION,
  NON_PRODUCTION_DATABASE_SCHEMA_ACTION,
  validateNonProductionDirection,
  validateNonProductionGateRecord,
} from '../dist/non-production-transfer.js';
import {
  acceptJournalMatrix,
  buildDirectionBinding,
  compareMigrationSchemas,
  parsePoolerProjectRef,
  shapeCatalogSnapshot,
  V1_CATALOG_COLUMNS_SQL,
  V1_DB_MIGRATION_JOURNAL_TOTAL,
  V1_DB_MIGRATION_TABLES,
} from '../dist/v1-db-migration-plan.js';
import {
  assertSessionPoolerEndpoint,
  createReadOnlySourceClient,
  wrapReadOnlyTransactionClient,
} from './v1-db-carry.mjs';

const ENV = {
  sourceDatabaseUrl: 'NON_PROD_SOURCE_DATABASE_URL',
  sourceDatabaseCaFile: 'NON_PROD_SOURCE_DATABASE_CA_FILE',
  sourceProjectRef: 'NON_PROD_SOURCE_PROJECT_REF',
  destinationDatabaseUrl: 'NON_PROD_DESTINATION_DATABASE_URL',
  destinationDatabaseCaFile: 'NON_PROD_DESTINATION_DATABASE_CA_FILE',
  destinationProjectRef: 'NON_PROD_DESTINATION_PROJECT_REF',
  sourceMediaAccount: 'NON_PROD_SOURCE_MEDIA_ACCOUNT_ID',
  sourceMediaBucket: 'NON_PROD_SOURCE_MEDIA_BUCKET',
  destinationMediaAccount: 'NON_PROD_DESTINATION_MEDIA_ACCOUNT_ID',
  destinationMediaBucket: 'NON_PROD_DESTINATION_MEDIA_BUCKET',
  gateFile: 'NON_PROD_GATE_FILE',
};

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0:0:0:0:0:0:0:1']);
const MODES = new Map([
  ['--dry-run', 'dry-run'],
  ['--upgrade-target', 'upgrade-target'],
  ['--apply', 'apply'],
  ['--verify', 'verify'],
]);
const PRIVATE_TABLES = [
  'appointments',
  'appointment_addon_services',
  'testimonial_submissions',
  'user',
  'account',
  'session',
  'verification',
  'audit_log',
  'rate_limit',
];
const BUSINESS_EXCLUDED_TABLES = [
  'appointments',
  'appointment_addon_services',
  'testimonial_submissions',
];
const PRIVATE_IDENTIFIER_COLUMNS = ['id', 'account_id', 'email', 'token', 'key', 'customer_email'];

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

function readCaFile(env, name) {
  const filePath = requiredEnv(env, name);
  let ca;
  try {
    ca = readFileSync(filePath, 'utf8');
  } catch {
    throw new SafeError('configuration_error', `${name} is missing or unreadable`);
  }
  if (ca.trim().length === 0) {
    throw new SafeError('configuration_error', `${name} is empty`);
  }
  return ca;
}

function isLoopbackHost(host) {
  return LOOPBACK_HOSTS.has(String(host).toLowerCase());
}

function decodePart(value) {
  try {
    return decodeURIComponent(value ?? '');
  } catch {
    throw new SafeError('configuration_error', 'connection URL contains invalid encoding');
  }
}

function parseExplicitConnection(connectionString, ca, label) {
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

export function parseArguments(argv) {
  if (!Array.isArray(argv) || argv.length !== 1 || !MODES.has(argv[0])) {
    throw new SafeError(
      'usage_error',
      'expected exactly one mode: --dry-run, --upgrade-target, --apply, or --verify'
    );
  }
  return { mode: MODES.get(argv[0]) };
}

export function loadConfig(argv, env = process.env) {
  const { mode } = parseArguments(argv);
  const action =
    mode === 'upgrade-target'
      ? NON_PRODUCTION_DATABASE_SCHEMA_ACTION
      : NON_PRODUCTION_DATABASE_CONTENT_ACTION;
  const sourceCa = readCaFile(env, ENV.sourceDatabaseCaFile);
  const destinationCa = readCaFile(env, ENV.destinationDatabaseCaFile);
  const sourceDb = parseExplicitConnection(
    requiredEnv(env, ENV.sourceDatabaseUrl),
    sourceCa,
    'source'
  );
  const destinationDb = parseExplicitConnection(
    requiredEnv(env, ENV.destinationDatabaseUrl),
    destinationCa,
    'destination'
  );
  const sourceProjectRef = requiredEnv(env, ENV.sourceProjectRef);
  const destinationProjectRef = requiredEnv(env, ENV.destinationProjectRef);
  const sourceMedia = {
    accountId: requiredEnv(env, ENV.sourceMediaAccount),
    bucket: requiredEnv(env, ENV.sourceMediaBucket),
  };
  const destinationMedia = {
    accountId: requiredEnv(env, ENV.destinationMediaAccount),
    bucket: requiredEnv(env, ENV.destinationMediaBucket),
  };
  const direction = buildDirectionBinding({
    databasePin: { sourceProjectRef, destinationProjectRef },
    mediaPin: { source: sourceMedia, destination: destinationMedia },
  });
  // Observed identities come from the actual connection URLs (never
  // synthesized from the pins); loopback fixtures keep the documented
  // postgres user normalization while non-loopback connections must carry
  // postgres.<project-ref> pooler usernames.
  const sourceParsed = parsePoolerProjectRef(sourceDb.user);
  const destinationParsed = parsePoolerProjectRef(destinationDb.user);
  const observedSourcePooler =
    sourceParsed === null && isLoopbackHost(sourceDb.host)
      ? `postgres.${sourceProjectRef}`
      : sourceDb.user;
  const observedDestinationPooler =
    destinationParsed === null && isLoopbackHost(destinationDb.host)
      ? `postgres.${destinationProjectRef}`
      : destinationDb.user;
  const sourceProviderRef = sourceParsed ?? sourceProjectRef;
  const destinationProviderRef = destinationParsed ?? destinationProjectRef;
  return {
    mode,
    environment: 'v1-staging',
    action,
    sourceDb,
    destinationDb,
    direction,
    observedMedia: {
      source: { ...sourceMedia },
      destination: { ...destinationMedia },
    },
    observedDatabase: {
      source: {
        poolerUsername: observedSourcePooler,
        providerProjectRef: sourceProviderRef,
      },
      destination: {
        poolerUsername: observedDestinationPooler,
        providerProjectRef: destinationProviderRef,
      },
    },
    request:
      action === NON_PRODUCTION_DATABASE_SCHEMA_ACTION
        ? { databaseDestination: true, schemaApply: true }
        : { databaseDestination: true },
    gateFile:
      mode === 'dry-run'
        ? optionalEnvTrimmed(env, ENV.gateFile) || null
        : requiredEnv(env, ENV.gateFile),
  };
}

function readGateRecordFile(filePath) {
  if (!filePath) return null;
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function readGateSafely(readGateFile, filePath) {
  try {
    return readGateFile(filePath);
  } catch {
    return '__invalid_gate_record__';
  }
}

function nowValue(now) {
  if (typeof now === 'function') return now();
  if (now !== undefined) return now;
  return new Date();
}

function shapeBlockers(blockers) {
  return (blockers ?? []).map((blocker) => {
    if (blocker && typeof blocker === 'object') {
      const shaped = { code: String(blocker.code) };
      if (typeof blocker.count === 'number') shaped.count = blocker.count;
      if (typeof blocker.table === 'string') shaped.table = blocker.table;
      return shaped;
    }
    return { code: String(blocker) };
  });
}

function dedupeBlockers(blockers) {
  const seen = new Set();
  const result = [];
  for (const blocker of blockers ?? []) {
    if (!blocker || typeof blocker !== 'object') continue;
    const key = `${blocker.code}|${blocker.table ?? ''}|${blocker.count ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(blocker);
  }
  return result;
}

function emptyCounts() {
  return {
    scopeTableCount: V1_DB_MIGRATION_TABLES.length,
    sourceTableRows: {},
    targetTableRows: {},
    sourceTotalRows: 0,
    targetTotalRows: 0,
    sourceJournalEntries: 0,
    targetJournalEntries: 0,
    pendingMigrations: 0,
    copiedRows: 0,
    copiedPrivateRows: 0,
    preservedDestinationRows: 0,
  };
}

function blockedResult(mode, counts, blockers, extra = {}) {
  return {
    mode,
    environment: 'v1-staging',
    status: 'blocked',
    counts,
    blockers: shapeBlockers(dedupeBlockers(blockers)),
    ...extra,
  };
}

function errorResult(mode, counts, error, fallbackCode) {
  if (error instanceof SafeError) {
    return {
      mode,
      environment: 'v1-staging',
      status: 'error',
      errorCode: error.safeCode,
      counts,
      ...(error.safeDetail ? { detail: error.safeDetail } : {}),
    };
  }
  const cause = safeCauseCode(error);
  return {
    mode,
    environment: 'v1-staging',
    status: 'error',
    errorCode: fallbackCode,
    counts,
    ...(cause ? { causeCode: cause } : {}),
  };
}

function sslOptionsFor(connection) {
  return {
    ca: connection.ca,
    rejectUnauthorized: true,
    checkServerIdentity: (_hostname, cert) => tlsCheckServerIdentity(connection.host, cert),
  };
}

function clientOptionsFor(connection, { readOnly, applicationName }) {
  const connectionParams = {
    application_name: applicationName,
    TimeZone: 'UTC',
  };
  if (readOnly) connectionParams.default_transaction_read_only = 'on';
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

async function defaultCreateSourceClient(config) {
  try {
    return await createReadOnlySourceClient({
      connectionString: config.sourceDb.connectionString,
      ca: config.sourceDb.ca,
    });
  } catch (error) {
    if (error instanceof SafeError) throw error;
    throw new SafeError('source_connection_failed');
  }
}

async function defaultCreateTargetReadClient(config) {
  let rawClient;
  try {
    rawClient = postgres(
      clientOptionsFor(config.destinationDb, {
        readOnly: true,
        applicationName: 'nonprod-transfer-target-ro',
      })
    );
    const wrapped = wrapReadOnlyTransactionClient(rawClient);
    const probe = await wrapped.unsafe(
      "select current_setting('transaction_read_only') as read_only"
    );
    if (probe[0]?.read_only !== 'on') {
      throw new SafeError('target_read_only_not_enforced');
    }
    return wrapped;
  } catch (error) {
    if (rawClient) await rawClient.end({ timeout: 5 }).catch(() => {});
    if (error instanceof SafeError) throw error;
    throw new SafeError('target_connection_failed');
  }
}

async function defaultCreateTargetWriteClient(config) {
  try {
    return postgres(
      clientOptionsFor(config.destinationDb, {
        readOnly: false,
        applicationName: 'nonprod-transfer-target',
      })
    );
  } catch {
    throw new SafeError('target_connection_failed');
  }
}

async function defaultMigrateTarget(config) {
  await migrateDatabase(config.destinationDb.connectionString, {
    explicitTarget: true,
    verifyFullCa: config.destinationDb.ca,
    noFallback: true,
  });
}

async function openSourceClient(config, deps) {
  const factory = deps.createSourceClient ?? defaultCreateSourceClient;
  try {
    return await factory(config);
  } catch (error) {
    if (error instanceof SafeError) throw error;
    throw new SafeError('source_connection_failed');
  }
}

async function openTargetReadClient(config, deps) {
  const factory = deps.createTargetReadClient ?? defaultCreateTargetReadClient;
  try {
    return await factory(config);
  } catch (error) {
    if (error instanceof SafeError) throw error;
    throw new SafeError('target_connection_failed');
  }
}

async function openTargetWriteClient(config, deps) {
  const factory = deps.createTargetWriteClient ?? defaultCreateTargetWriteClient;
  try {
    return await factory(config);
  } catch (error) {
    if (error instanceof SafeError) throw error;
    throw new SafeError('target_connection_failed');
  }
}

async function closeClient(client) {
  if (client) await client.end({ timeout: 5 }).catch(() => {});
}

function quoteIdent(name) {
  if (typeof name !== 'string' || !/^[a-z_][a-z0-9_]*$/.test(name)) {
    throw new SafeError('unsafe_identifier_refused');
  }
  return `"${name}"`;
}

function canonicalRow(row) {
  if (!row || typeof row !== 'object') return '[]';
  return JSON.stringify(
    Object.keys(row)
      .sort()
      .map((key) => [key, row[key] === undefined ? null : row[key]])
  );
}

async function tableExists(client, table) {
  const rows = await client.unsafe('select to_regclass($1) is not null as present', [
    `public.${quoteIdent(table)}`,
  ]);
  return rows[0]?.present === true;
}

async function tableColumnDefs(client, table) {
  const rows = await client.unsafe(
    `select a.attname as column_name, format_type(a.atttypid, a.atttypmod) as type_sql
       from pg_attribute a
       join pg_class c on c.oid = a.attrelid
       join pg_namespace n on n.oid = c.relnamespace
      where c.relname = $1
        and c.relkind = 'r'
        and n.nspname = 'public'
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

async function readTableRowsText(client, table) {
  if (!(await tableExists(client, table))) return null;
  const columns = await tableColumnDefs(client, table);
  if (columns.length === 0) return [];
  const selectList = columns
    .map((column) => `${quoteIdent(column.name)}::text as ${quoteIdent(column.name)}`)
    .join(', ');
  const rows = await client.unsafe(`select ${selectList} from ${quoteIdent(table)}`);
  return rows.map((row) => {
    const shaped = {};
    for (const column of columns) {
      shaped[column.name] = row[column.name] === undefined ? null : row[column.name];
    }
    return shaped;
  });
}

async function insertTableRows(tx, table, rows) {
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
      columns.map((col) => (row[col] === undefined ? null : row[col]))
    );
  }
  return rows.length;
}

async function readJournal(client) {
  const present = await client.unsafe(
    "select to_regclass('drizzle.__drizzle_migrations') is not null as present"
  );
  if (present[0]?.present !== true) return null;
  const rows = await client.unsafe(
    'select id, hash, created_at::text as created_at from drizzle.__drizzle_migrations order by id'
  );
  return rows.map((row) => ({ hash: row.hash, createdAt: row.created_at }));
}

function summarizeJournal(journal) {
  const entries = Array.isArray(journal) ? journal.length : 0;
  const result = acceptJournalMatrix({ source: null, target: journal });
  return {
    entries,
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

function sourceJournalBlockers(journal) {
  const result = acceptJournalMatrix({ source: journal, target: null });
  if (result.sourceState === 'exact_current') return [];
  const blockers = result.blockers.filter(
    (blocker) => typeof blocker.code === 'string' && blocker.code.startsWith('journal_source_')
  );
  if (blockers.length === 0) blockers.push({ code: 'journal_source_missing' });
  return blockers;
}

async function readCatalogSnapshot(client) {
  const rows = await client.unsafe(V1_CATALOG_COLUMNS_SQL, [[...V1_DB_MIGRATION_TABLES]]);
  return shapeCatalogSnapshot(rows, [...V1_DB_MIGRATION_TABLES]);
}

async function readContentSnapshot(client) {
  const snapshot = {};
  const missingTables = [];
  const tableCounts = {};
  for (const table of V1_DB_MIGRATION_TABLES) {
    const rows = await readTableRowsText(client, table);
    if (rows === null) {
      missingTables.push(table);
      snapshot[table] = [];
      tableCounts[table] = 0;
    } else {
      snapshot[table] = rows;
      tableCounts[table] = rows.length;
    }
  }
  return { snapshot, missingTables, tableCounts };
}

async function readPrivateTables(client) {
  const rowsByTable = {};
  let totalRows = 0;
  for (const table of PRIVATE_TABLES) {
    const rows = await readTableRowsText(client, table);
    rowsByTable[table] = rows ?? [];
    totalRows += rowsByTable[table].length;
  }
  return { rowsByTable, totalRows };
}

function serializeRowsByTable(rowsByTable) {
  const shaped = {};
  for (const table of PRIVATE_TABLES) {
    shaped[table] = (rowsByTable[table] ?? []).map(canonicalRow).sort();
  }
  return JSON.stringify(shaped);
}

function countImportedPrivateRows(sourcePrivate, targetPrivate) {
  let count = 0;
  for (const table of PRIVATE_TABLES) {
    const sourceRows = sourcePrivate[table] ?? [];
    const targetRows = targetPrivate[table] ?? [];
    const sourceRowSignatures = new Set(sourceRows.map(canonicalRow));
    for (const row of targetRows) {
      if (sourceRowSignatures.has(canonicalRow(row))) count += 1;
    }
    for (const column of PRIVATE_IDENTIFIER_COLUMNS) {
      const values = new Set(
        sourceRows
          .map((row) => row[column])
          .filter((value) => typeof value === 'string' && value.length > 0)
      );
      if (values.size === 0) continue;
      for (const row of targetRows) {
        const value = row[column];
        if (typeof value === 'string' && values.has(value)) count += 1;
      }
    }
  }
  return count;
}

async function defaultInspectTargetInventory(client) {
  const journal = await readJournal(client);
  const counts = await client.unsafe(`
    select
      (select count(*)::int
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public') as relation_count,
      (select count(*)::int
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public') as function_count,
      (select count(*)::int
         from pg_type t
         join pg_namespace n on n.oid = t.typnamespace
        where n.nspname = 'public'
          and t.typtype in ('e', 'd', 'c', 'r', 'm')) as type_count
  `);
  const relationCount = Number(counts[0]?.relation_count ?? 0);
  const functionCount = Number(counts[0]?.function_count ?? 0);
  const typeCount = Number(counts[0]?.type_count ?? 0);
  return {
    journal,
    journalPresent: journal !== null,
    journalEntries: Array.isArray(journal) ? journal.length : 0,
    objectCount: relationCount + functionCount + typeCount,
    relationCount,
    functionCount,
    typeCount,
  };
}

async function inspectTargetInventory(client, deps) {
  const inspector = deps.inspectTargetInventory ?? defaultInspectTargetInventory;
  try {
    return await inspector(client);
  } catch (error) {
    if (error instanceof SafeError && error.safeCode === 'target_inventory_unreadable') {
      throw error;
    }
    throw new SafeError('target_inventory_unreadable');
  }
}

function fillSourceCounts(counts, sourceState) {
  counts.sourceTableRows = { ...sourceState.content.tableCounts };
  counts.sourceTotalRows = sourceState.totalRows;
  counts.sourceJournalEntries = Array.isArray(sourceState.journal) ? sourceState.journal.length : 0;
}

function fillTargetCounts(counts, targetState) {
  if (!targetState) return;
  if (targetState.content) {
    counts.targetTableRows = { ...targetState.content.tableCounts };
    counts.targetTotalRows = targetState.totalRows;
  }
  if (targetState.inventory) {
    counts.targetJournalEntries = targetState.inventory.journalEntries;
  }
  counts.pendingMigrations =
    targetState.state === 'current' || targetState.state === 'identical'
      ? 0
      : (targetState.pendingMigrations ?? counts.pendingMigrations);
  if (targetState.targetPrivate) {
    counts.preservedDestinationRows = targetState.targetPrivate.totalRows;
  }
}

async function validateSourceState(_config, sourceClient) {
  let journal;
  let schema;
  let content;
  let privateRows;
  try {
    journal = await readJournal(sourceClient);
    schema = await readCatalogSnapshot(sourceClient);
    content = await readContentSnapshot(sourceClient);
    privateRows = await readPrivateTables(sourceClient);
  } catch (error) {
    if (error instanceof SafeError) throw error;
    throw new SafeError('source_read_failed');
  }
  const journalBlockers = sourceJournalBlockers(journal);
  const schemaResult = compareMigrationSchemas({
    source: schema,
    target: schema,
    targetJournalState: 'exact_current_plus_0',
  });
  const schemaBlockers = schemaResult.ok ? [] : schemaResult.blockers;
  const blockers = dedupeBlockers([...journalBlockers, ...schemaBlockers]);
  const totalRows = Object.values(content.tableCounts).reduce((total, value) => total + value, 0);
  return {
    journal,
    schema,
    content,
    privateRows,
    contentDigest: computeContentSnapshotDigest(content.snapshot),
    journalBlockers,
    schemaBlockers,
    blockers,
    totalRows,
  };
}

async function validateTargetCurrentState({ sourceState, targetClient, inventory }) {
  const base = {
    inventory,
    content: null,
    targetPrivate: null,
    comparison: null,
    totalRows: 0,
    pendingMigrations: 0,
    state: 'invalid',
    blockers: [],
  };
  if (!inventory) {
    return { ...base, blockers: [{ code: 'target_inventory_unreadable' }] };
  }
  const fresh = inventory.journalEntries === 0 && inventory.objectCount === 0;
  if (fresh) {
    return {
      ...base,
      state: 'fresh',
      blockers: [{ code: 'target_schema_not_initialized' }, { code: 'journal_target_missing' }],
    };
  }
  if (inventory.journalEntries === 0) {
    return {
      ...base,
      state: 'missing_journal',
      blockers: [{ code: 'target_schema_without_journal' }, { code: 'journal_target_missing' }],
    };
  }
  const targetJournal = inventory.journal ?? [];
  const matrix = acceptJournalMatrix({
    source: sourceState.journal,
    target: targetJournal,
  });
  const journalBlockers = [];
  if (matrix.targetState === 'pinned_prefix_pending_12') {
    journalBlockers.push({ code: 'journal_target_unexpected_prefix', count: targetJournal.length });
  }
  if (!(matrix.accepted && matrix.targetState === 'exact_current_plus_0')) {
    journalBlockers.push(...matrix.blockers);
    if (journalBlockers.length === 0) journalBlockers.push({ code: 'journal_target_missing' });
  }
  if (journalBlockers.length > 0) {
    return {
      ...base,
      state: 'unexpected_journal',
      blockers: dedupeBlockers(journalBlockers),
    };
  }

  let targetSchema;
  let content;
  let targetPrivate;
  try {
    targetSchema = await readCatalogSnapshot(targetClient);
    content = await readContentSnapshot(targetClient);
    targetPrivate = await readPrivateTables(targetClient);
  } catch (error) {
    if (error instanceof SafeError) throw error;
    throw new SafeError('target_inventory_unreadable');
  }
  const schemaResult = compareMigrationSchemas({
    source: sourceState.schema,
    target: targetSchema,
    targetJournalState: 'exact_current_plus_0',
  });
  if (!schemaResult.ok) {
    return {
      ...base,
      state: 'schema_mismatch',
      content,
      targetPrivate,
      totalRows: Object.values(content.tableCounts).reduce((total, value) => total + value, 0),
      blockers: schemaResult.blockers,
    };
  }
  if (content.missingTables.length > 0) {
    return {
      ...base,
      state: 'schema_mismatch',
      content,
      targetPrivate,
      totalRows: Object.values(content.tableCounts).reduce((total, value) => total + value, 0),
      blockers: content.missingTables.map((table) => ({ code: 'table_absent_target', table })),
    };
  }

  const comparison = compareContentSnapshots({
    source: sourceState.content.snapshot,
    target: content.snapshot,
  });
  const contentBlockers = [];
  let state = 'empty';
  if (comparison.targetTotalRows > 0) {
    if (comparison.ok) {
      state = 'identical';
    } else {
      state = 'mismatch';
      contentBlockers.push({
        code: 'unknown_destination_data',
        count: comparison.targetTotalRows,
      });
      const sourceTablesWithRows = V1_DB_MIGRATION_TABLES.filter(
        (table) => (comparison.sourceTableCounts[table] ?? 0) > 0
      );
      const looksComplete =
        sourceTablesWithRows.length > 0 &&
        sourceTablesWithRows.every((table) => (comparison.targetTableCounts[table] ?? 0) > 0);
      if (looksComplete) {
        contentBlockers.push({
          code: 'prior_handoff_detected',
          count: comparison.mismatchedTables.length,
        });
      }
      contentBlockers.push(...comparison.blockers);
    }
  }

  let businessRows = 0;
  for (const table of BUSINESS_EXCLUDED_TABLES) {
    businessRows += (targetPrivate.rowsByTable[table] ?? []).length;
  }
  if (businessRows > 0) {
    contentBlockers.push({ code: 'unknown_destination_data', count: businessRows });
  }
  const importedPrivateCount = countImportedPrivateRows(
    sourceState.privateRows.rowsByTable,
    targetPrivate.rowsByTable
  );
  if (importedPrivateCount > 0) {
    contentBlockers.push({ code: 'imported_private_rows', count: importedPrivateCount });
  }

  return {
    inventory,
    content,
    targetPrivate,
    comparison,
    state,
    totalRows: comparison.targetTotalRows,
    pendingMigrations: 0,
    blockers: dedupeBlockers(contentBlockers),
  };
}

async function validateTargetSchemaOnly({ sourceState, targetClient, inventory }) {
  if (!inventory) return { state: 'invalid', blockers: [{ code: 'target_inventory_unreadable' }] };
  if (inventory.journalEntries === 0) {
    if (inventory.objectCount === 0) {
      return {
        state: 'fresh',
        inventory,
        blockers: [{ code: 'target_schema_not_initialized' }, { code: 'journal_target_missing' }],
      };
    }
    return {
      state: 'missing_journal',
      inventory,
      blockers: [{ code: 'target_schema_without_journal' }, { code: 'journal_target_missing' }],
    };
  }
  const targetJournal = inventory.journal ?? [];
  const matrix = acceptJournalMatrix({
    source: sourceState.journal,
    target: targetJournal,
  });
  const journalBlockers = [];
  if (matrix.targetState === 'pinned_prefix_pending_12') {
    journalBlockers.push({ code: 'journal_target_unexpected_prefix', count: targetJournal.length });
  }
  if (!(matrix.accepted && matrix.targetState === 'exact_current_plus_0')) {
    journalBlockers.push(...matrix.blockers);
    if (journalBlockers.length === 0) journalBlockers.push({ code: 'journal_target_missing' });
  }
  if (journalBlockers.length > 0) {
    return {
      state: 'unexpected_journal',
      inventory,
      blockers: dedupeBlockers(journalBlockers),
    };
  }
  const targetSchema = await readCatalogSnapshot(targetClient);
  const schemaResult = compareMigrationSchemas({
    source: sourceState.schema,
    target: targetSchema,
    targetJournalState: 'exact_current_plus_0',
  });
  if (!schemaResult.ok) {
    return { state: 'schema_mismatch', inventory, blockers: schemaResult.blockers };
  }
  return { state: 'current', inventory, blockers: [] };
}

function validateGate(config, gateRecord, now, digest) {
  return validateNonProductionGateRecord(gateRecord, {
    action: config.action,
    environment: config.environment,
    direction: config.direction,
    now: nowValue(now),
    ...(digest === undefined ? {} : { inventoryDigest: digest }),
  });
}

async function runDryRun(config, deps) {
  const counts = emptyCounts();
  let sourceClient = null;
  let targetClient = null;
  try {
    sourceClient = await openSourceClient(config, deps);
    targetClient = await openTargetReadClient(config, deps);
    const sourceState = await validateSourceState(config, sourceClient);
    fillSourceCounts(counts, sourceState);
    const inventory = await inspectTargetInventory(targetClient, deps);
    counts.targetJournalEntries = inventory.journalEntries;
    const targetState = await validateTargetCurrentState({
      sourceState,
      targetClient,
      inventory,
    });
    fillTargetCounts(counts, targetState);
    const blockers = dedupeBlockers([...sourceState.blockers, ...targetState.blockers]);
    const decisions = {
      directionValid: true,
      sourceJournalValid: sourceState.journalBlockers.length === 0,
      sourceSchemaValid: sourceState.schemaBlockers.length === 0,
      targetInventoryReadable: true,
      targetFresh: targetState.state === 'fresh',
      targetCurrent: targetState.state !== 'fresh' && targetState.state !== 'unexpected_journal',
      targetContentEmpty: targetState.state === 'empty',
      targetContentIdentical: targetState.state === 'identical',
      dryRunClear: blockers.length === 0,
      applyAllowed: blockers.length === 0 && targetState.state === 'empty',
      identicalRetry: targetState.state === 'identical',
    };
    const base = {
      digest: sourceState.contentDigest,
      counts,
      decisions,
      blockers: shapeBlockers(blockers),
    };
    return blockers.length === 0
      ? {
          exitCode: 0,
          result: { mode: 'dry-run', environment: 'v1-staging', status: 'ok', ...base },
        }
      : {
          exitCode: 1,
          result: { mode: 'dry-run', environment: 'v1-staging', status: 'blocked', ...base },
        };
  } catch (error) {
    return {
      exitCode: 1,
      result: errorResult('dry-run', counts, error, 'dry_run_failed'),
    };
  } finally {
    await closeClient(targetClient);
    await closeClient(sourceClient);
  }
}

async function readTargetJournalSummarySafe(config, deps) {
  let client = null;
  try {
    client = await openTargetReadClient(config, deps);
    return summarizeJournal(await readJournal(client));
  } catch {
    return null;
  } finally {
    await closeClient(client);
  }
}

async function runUpgradeTarget(config, deps) {
  const counts = emptyCounts();
  let sourceClient = null;
  let targetClient = null;
  try {
    sourceClient = await openSourceClient(config, deps);
    targetClient = await openTargetReadClient(config, deps);
    const sourceState = await validateSourceState(config, sourceClient);
    fillSourceCounts(counts, sourceState);
    if (sourceState.blockers.length > 0) {
      return {
        exitCode: 1,
        result: blockedResult('upgrade-target', counts, sourceState.blockers, {
          digest: sourceState.contentDigest,
        }),
      };
    }
    const gateRecord = readGateSafely(deps.readGateFile, config.gateFile);
    const gateResult = validateGate(config, gateRecord, deps.now, sourceState.contentDigest);
    if (!gateResult.valid) {
      return {
        exitCode: 1,
        result: blockedResult('upgrade-target', counts, gateResult.blockers, {
          digest: sourceState.contentDigest,
        }),
      };
    }
    const inventory = await inspectTargetInventory(targetClient, deps);
    counts.targetJournalEntries = inventory.journalEntries;
    const fresh = inventory.journalEntries === 0 && inventory.objectCount === 0;
    if (fresh) {
      await closeClient(targetClient);
      targetClient = null;
      const sourceAgain = await validateSourceState(config, sourceClient);
      fillSourceCounts(counts, sourceAgain);
      const recheckBlockers = [...sourceAgain.blockers];
      if (sourceAgain.contentDigest !== sourceState.contentDigest) {
        recheckBlockers.push({ code: 'gate_inventory_mismatch' });
      }
      const gateAgain = validateGate(
        config,
        readGateSafely(deps.readGateFile, config.gateFile),
        deps.now,
        sourceAgain.contentDigest
      );
      if (!gateAgain.valid) recheckBlockers.push(...gateAgain.blockers);
      if (recheckBlockers.length > 0) {
        return {
          exitCode: 1,
          result: blockedResult('upgrade-target', counts, recheckBlockers, {
            digest: sourceAgain.contentDigest,
          }),
        };
      }
      try {
        await (deps.migrateTarget ?? defaultMigrateTarget)(config);
      } catch (error) {
        const targetJournal = await readTargetJournalSummarySafe(config, deps);
        return {
          exitCode: 1,
          result: {
            ...errorResult('upgrade-target', counts, error, 'migration_failed'),
            targetJournal,
          },
        };
      }
      targetClient = await openTargetReadClient(config, deps);
      const afterJournal = await readJournal(targetClient);
      const afterSchema = await readCatalogSnapshot(targetClient);
      const afterMatrix = acceptJournalMatrix({
        source: sourceAgain.journal,
        target: afterJournal,
      });
      const afterBlockers = [];
      if (!(afterMatrix.accepted && afterMatrix.targetState === 'exact_current_plus_0')) {
        afterBlockers.push(...afterMatrix.blockers);
        if (afterBlockers.length === 0) afterBlockers.push({ code: 'journal_target_missing' });
      }
      const afterSchemaResult = compareMigrationSchemas({
        source: sourceAgain.schema,
        target: afterSchema,
        targetJournalState: 'exact_current_plus_0',
      });
      if (!afterSchemaResult.ok) afterBlockers.push(...afterSchemaResult.blockers);
      const gateAfter = validateGate(
        config,
        readGateSafely(deps.readGateFile, config.gateFile),
        deps.now,
        sourceAgain.contentDigest
      );
      if (!gateAfter.valid) afterBlockers.push(...gateAfter.blockers);
      const summary = summarizeJournal(afterJournal);
      counts.targetJournalEntries = summary.entries;
      counts.pendingMigrations = summary.pendingMigrations;
      if (afterBlockers.length > 0) {
        return {
          exitCode: 1,
          result: {
            mode: 'upgrade-target',
            environment: 'v1-staging',
            status: 'error',
            errorCode: 'post_upgrade_verification_failed',
            targetJournal: summary,
            blockers: shapeBlockers(dedupeBlockers(afterBlockers)),
            counts,
          },
        };
      }
      return {
        exitCode: 0,
        result: {
          mode: 'upgrade-target',
          environment: 'v1-staging',
          status: 'ok',
          decision: 'bootstrap_full_chain',
          appliedMigrations: V1_DB_MIGRATION_JOURNAL_TOTAL,
          verified: true,
          schemaVerified: true,
          digest: sourceAgain.contentDigest,
          targetJournal: summary,
          counts,
        },
      };
    }

    const targetSchemaState = await validateTargetSchemaOnly({
      sourceState,
      targetClient,
      inventory,
    });
    const summary = summarizeJournal(inventory.journal);
    counts.targetJournalEntries = summary.entries;
    counts.pendingMigrations = summary.pendingMigrations;
    if (targetSchemaState.blockers.length > 0) {
      return {
        exitCode: 1,
        result: blockedResult('upgrade-target', counts, targetSchemaState.blockers, {
          digest: sourceState.contentDigest,
          targetJournal: summary,
        }),
      };
    }
    return {
      exitCode: 0,
      result: {
        mode: 'upgrade-target',
        environment: 'v1-staging',
        status: 'ok',
        decision: 'noop_plus_0',
        appliedMigrations: 0,
        verified: true,
        schemaVerified: true,
        digest: sourceState.contentDigest,
        targetJournal: summary,
        counts,
      },
    };
  } catch (error) {
    return {
      exitCode: 1,
      result: errorResult('upgrade-target', counts, error, 'upgrade_failed'),
    };
  } finally {
    await closeClient(targetClient);
    await closeClient(sourceClient);
  }
}

async function runApply(config, deps) {
  const counts = emptyCounts();
  let sourceClient = null;
  let targetClient = null;
  let targetWriteClient = null;
  try {
    sourceClient = await openSourceClient(config, deps);
    targetClient = await openTargetReadClient(config, deps);
    const sourceState = await validateSourceState(config, sourceClient);
    fillSourceCounts(counts, sourceState);
    if (sourceState.blockers.length > 0) {
      return {
        exitCode: 1,
        result: blockedResult('apply', counts, sourceState.blockers, {
          digest: sourceState.contentDigest,
        }),
      };
    }
    const gateRecord = readGateSafely(deps.readGateFile, config.gateFile);
    const gateResult = validateGate(config, gateRecord, deps.now, sourceState.contentDigest);
    if (!gateResult.valid) {
      return {
        exitCode: 1,
        result: blockedResult('apply', counts, gateResult.blockers, {
          digest: sourceState.contentDigest,
        }),
      };
    }
    const inventory = await inspectTargetInventory(targetClient, deps);
    counts.targetJournalEntries = inventory.journalEntries;
    const targetState = await validateTargetCurrentState({
      sourceState,
      targetClient,
      inventory,
    });
    fillTargetCounts(counts, targetState);
    const preBlockers = dedupeBlockers([...targetState.blockers]);
    if (preBlockers.length > 0) {
      return {
        exitCode: 1,
        result: blockedResult('apply', counts, preBlockers, {
          digest: sourceState.contentDigest,
        }),
      };
    }
    if (targetState.state === 'identical') {
      return {
        exitCode: 0,
        result: {
          mode: 'apply',
          environment: 'v1-staging',
          status: 'ok',
          applied: false,
          identical: true,
          appliedRows: 0,
          verified: true,
          writes: 0,
          digest: sourceState.contentDigest,
          counts,
        },
      };
    }
    if (targetState.state !== 'empty') {
      return {
        exitCode: 1,
        result: blockedResult(
          'apply',
          counts,
          [{ code: 'unknown_destination_data', count: targetState.totalRows }],
          { digest: sourceState.contentDigest }
        ),
      };
    }

    // Fresh revalidation of source, gate and empty destination immediately
    // before any write-capable target client is opened.
    const sourceAgain = await validateSourceState(config, sourceClient);
    fillSourceCounts(counts, sourceAgain);
    const recheckBlockers = [...sourceAgain.blockers];
    if (sourceAgain.contentDigest !== sourceState.contentDigest) {
      recheckBlockers.push({ code: 'gate_inventory_mismatch' });
    }
    const gateAgain = validateGate(
      config,
      readGateSafely(deps.readGateFile, config.gateFile),
      deps.now,
      sourceAgain.contentDigest
    );
    if (!gateAgain.valid) recheckBlockers.push(...gateAgain.blockers);
    const inventoryAgain = await inspectTargetInventory(targetClient, deps);
    const targetAgain = await validateTargetCurrentState({
      sourceState: sourceAgain,
      targetClient,
      inventory: inventoryAgain,
    });
    fillTargetCounts(counts, targetAgain);
    if (targetAgain.state !== 'empty') {
      recheckBlockers.push({ code: 'destination_changed_before_write' });
    }
    recheckBlockers.push(...targetAgain.blockers);
    if (recheckBlockers.length > 0) {
      return {
        exitCode: 1,
        result: blockedResult('apply', counts, recheckBlockers, {
          digest: sourceAgain.contentDigest,
        }),
      };
    }
    const targetPrivateBefore = serializeRowsByTable(targetAgain.targetPrivate.rowsByTable);

    await closeClient(targetClient);
    targetClient = null;
    targetWriteClient = await openTargetWriteClient(config, deps);
    let copiedRows = 0;
    try {
      await targetWriteClient.begin(async (tx) => {
        const txJournal = await readJournal(tx);
        const txMatrix = acceptJournalMatrix({
          source: sourceAgain.journal,
          target: txJournal,
        });
        if (!(txMatrix.accepted && txMatrix.targetState === 'exact_current_plus_0')) {
          throw new SafeError('journal_changed_before_write');
        }
        for (const table of V1_DB_MIGRATION_TABLES) {
          const existingRows = await readTableRowsText(tx, table);
          if (existingRows === null) throw new SafeError('table_absent_target');
          if (existingRows.length !== 0) throw new SafeError('destination_changed_before_write');
        }
        for (const table of V1_DB_MIGRATION_TABLES) {
          copiedRows += await insertTableRows(tx, table, sourceAgain.content.snapshot[table] ?? []);
        }
        const txContent = await readContentSnapshot(tx);
        const txComparison = compareContentSnapshots({
          source: sourceAgain.content.snapshot,
          target: txContent.snapshot,
        });
        if (txContent.missingTables.length > 0 || !txComparison.ok) {
          throw new SafeError('post_apply_parity_failed');
        }
      });
    } catch (error) {
      const safe = error instanceof SafeError ? error : null;
      const cause = safeCauseCode(error);
      return {
        exitCode: 1,
        result: {
          mode: 'apply',
          environment: 'v1-staging',
          status: 'error',
          errorCode: 'apply_failed',
          ...(safe ? { detail: safe.safeCode } : {}),
          ...(cause ? { causeCode: cause } : {}),
          counts,
        },
      };
    } finally {
      await closeClient(targetWriteClient);
      targetWriteClient = null;
    }

    targetClient = await openTargetReadClient(config, deps);
    const postInventory = await inspectTargetInventory(targetClient, deps);
    const postState = await validateTargetCurrentState({
      sourceState: sourceAgain,
      targetClient,
      inventory: postInventory,
    });
    fillTargetCounts(counts, postState);
    counts.copiedRows = copiedRows;
    counts.copiedPrivateRows = 0;
    const postBlockers = [...postState.blockers];
    if (postState.state !== 'identical') {
      postBlockers.push({ code: 'post_apply_parity_failed' });
    }
    const postPrivate = await readPrivateTables(targetClient);
    if (serializeRowsByTable(postPrivate.rowsByTable) !== targetPrivateBefore) {
      postBlockers.push({ code: 'destination_private_table_changed' });
    }
    if (postBlockers.length > 0) {
      return {
        exitCode: 1,
        result: {
          mode: 'apply',
          environment: 'v1-staging',
          status: 'error',
          errorCode: 'post_apply_verification_failed',
          blockers: shapeBlockers(dedupeBlockers(postBlockers)),
          counts,
        },
      };
    }
    return {
      exitCode: 0,
      result: {
        mode: 'apply',
        environment: 'v1-staging',
        status: 'ok',
        applied: true,
        identical: false,
        appliedRows: copiedRows,
        tablesApplied: V1_DB_MIGRATION_TABLES.length,
        verified: true,
        digest: sourceAgain.contentDigest,
        counts,
      },
    };
  } catch (error) {
    return {
      exitCode: 1,
      result: errorResult('apply', counts, error, 'apply_failed'),
    };
  } finally {
    await closeClient(targetWriteClient);
    await closeClient(targetClient);
    await closeClient(sourceClient);
  }
}

async function runVerify(config, deps) {
  const counts = emptyCounts();
  let sourceClient = null;
  let targetClient = null;
  try {
    sourceClient = await openSourceClient(config, deps);
    targetClient = await openTargetReadClient(config, deps);
    const sourceState = await validateSourceState(config, sourceClient);
    fillSourceCounts(counts, sourceState);
    if (sourceState.blockers.length > 0) {
      return {
        exitCode: 1,
        result: blockedResult('verify', counts, sourceState.blockers, {
          digest: sourceState.contentDigest,
        }),
      };
    }
    const gateRecord = readGateSafely(deps.readGateFile, config.gateFile);
    const gateResult = validateGate(config, gateRecord, deps.now, sourceState.contentDigest);
    if (!gateResult.valid) {
      return {
        exitCode: 1,
        result: blockedResult('verify', counts, gateResult.blockers, {
          digest: sourceState.contentDigest,
        }),
      };
    }
    const inventory = await inspectTargetInventory(targetClient, deps);
    counts.targetJournalEntries = inventory.journalEntries;
    const targetState = await validateTargetCurrentState({
      sourceState,
      targetClient,
      inventory,
    });
    fillTargetCounts(counts, targetState);
    const blockers = [...targetState.blockers];
    if (targetState.state === 'empty') blockers.push({ code: 'target_content_missing' });
    if (targetState.state !== 'identical' && blockers.length === 0) {
      blockers.push({ code: 'target_content_mismatch' });
    }
    if (blockers.length > 0) {
      return {
        exitCode: 1,
        result: blockedResult('verify', counts, blockers, {
          digest: sourceState.contentDigest,
        }),
      };
    }
    return {
      exitCode: 0,
      result: {
        mode: 'verify',
        environment: 'v1-staging',
        status: 'ok',
        verified: true,
        writes: 0,
        digest: sourceState.contentDigest,
        counts,
      },
    };
  } catch (error) {
    return {
      exitCode: 1,
      result: errorResult('verify', counts, error, 'verify_failed'),
    };
  } finally {
    await closeClient(targetClient);
    await closeClient(sourceClient);
  }
}

export async function runCli(argv, options = {}) {
  const env = options.env ?? process.env;
  const readGateFile = options.readGateFile ?? readGateRecordFile;
  const deps = { ...options, env, readGateFile, now: options.now ?? (() => new Date()) };
  let mode = 'unknown';
  try {
    const args = parseArguments(argv);
    mode = args.mode;
    const config = loadConfig(argv, env);
    const identity = validateNonProductionDirection({
      environment: config.environment,
      action: config.action,
      direction: config.direction,
      observedMedia: config.observedMedia,
      observedDatabase: config.observedDatabase,
      request: config.request,
    });
    if (!identity.valid) {
      return {
        exitCode: 1,
        result: blockedResult(mode, emptyCounts(), identity.blockers),
      };
    }
    if (mode !== 'dry-run') {
      const gateRecord = readGateSafely(readGateFile, config.gateFile);
      const staticGate = validateGate(config, gateRecord, deps.now, undefined);
      if (!staticGate.valid) {
        return {
          exitCode: 1,
          result: blockedResult(mode, emptyCounts(), staticGate.blockers),
        };
      }
    }
    if (mode === 'dry-run') return await runDryRun(config, deps);
    if (mode === 'upgrade-target') return await runUpgradeTarget(config, deps);
    if (mode === 'apply') return await runApply(config, deps);
    return await runVerify(config, deps);
  } catch (error) {
    return {
      exitCode: 1,
      result: errorResult(mode, emptyCounts(), error, 'unexpected_error'),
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
          environment: 'v1-staging',
          status: 'error',
          errorCode: 'unexpected_error',
          counts: emptyCounts(),
        })
      );
      process.exitCode = 1;
    });
}
