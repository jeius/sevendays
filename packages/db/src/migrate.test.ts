import { randomBytes } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { describe, expect, it } from 'vitest';
import {
  V1_CATALOG_COLUMNS_SQL,
  V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0008,
  V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0020,
  V1_DB_MIGRATION_JOURNAL,
  V1_DB_MIGRATION_TABLES,
  type CatalogColumnRow,
  type SchemaColumn,
  type SchemaSnapshot,
  shapeCatalogSnapshot,
} from './v1-db-migration-plan.js';
import { defaultMigrationsFolder } from './migrate.js';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const MISSING_TABLE_PROBE = 'v1_missing_table_probe';

type JournalRow = { id: number; hash: string; created_at: string };
type PgClient = ReturnType<typeof postgres>;

function urlForDatabase(baseUrl: string, database: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

async function withDisposableDatabase<T>(run: (url: string) => Promise<T>): Promise<T> {
  const baseUrl = TEST_DATABASE_URL as string;
  const admin = postgres(urlForDatabase(baseUrl, 'postgres'), { prepare: false, max: 1 });
  const database = `v1_mig_test_${randomBytes(8).toString('hex')}`;
  try {
    await admin.unsafe(`create database "${database}"`);
    try {
      return await run(urlForDatabase(baseUrl, database));
    } finally {
      await admin.unsafe(`drop database if exists "${database}" with (force)`).catch(() => {});
    }
  } finally {
    await admin.end({ timeout: 5 });
  }
}

async function createPrefixMigrationsFolder(): Promise<{
  folder: string;
  cleanup: () => Promise<void>;
}> {
  const folder = await mkdtemp(path.join(tmpdir(), 'sevendays-v1-migrations-'));
  const metaDir = path.join(folder, 'meta');
  await mkdir(metaDir, { recursive: true });
  const journal = JSON.parse(
    await readFile(path.join(defaultMigrationsFolder, 'meta', '_journal.json'), 'utf8')
  ) as {
    version: string;
    dialect: string;
    entries: { tag: string }[];
  };
  const entries = journal.entries.slice(0, 9);
  for (const entry of entries) {
    await cp(
      path.join(defaultMigrationsFolder, `${entry.tag}.sql`),
      path.join(folder, `${entry.tag}.sql`)
    );
  }
  await writeFile(
    path.join(metaDir, '_journal.json'),
    JSON.stringify({ ...journal, entries }),
    'utf8'
  );
  return { folder, cleanup: () => rm(folder, { recursive: true, force: true }) };
}

async function readJournal(url: string): Promise<JournalRow[]> {
  const client = postgres(url, { prepare: false, max: 1 });
  try {
    const rows = await client<JournalRow[]>`
      select id, hash, created_at::text
      from drizzle.__drizzle_migrations
      order by id
    `;
    return [...rows];
  } finally {
    await client.end({ timeout: 5 });
  }
}

function expectJournalMatchesPinned(rows: readonly JournalRow[], count: number): void {
  expect(rows).toHaveLength(count);
  expect(rows.map((row) => row.id)).toEqual(
    Array.from({ length: count }, (_value, index) => index + 1)
  );
  expect(rows.map((row) => ({ hash: row.hash, when: Number(row.created_at) }))).toEqual(
    V1_DB_MIGRATION_JOURNAL.slice(0, count).map((entry) => ({
      hash: entry.hash,
      when: entry.when,
    }))
  );
}

async function readCatalogSnapshot(
  client: PgClient,
  tables: readonly string[]
): Promise<SchemaSnapshot> {
  const rows = await client.unsafe<CatalogColumnRow[]>(V1_CATALOG_COLUMNS_SQL, [[...tables]]);
  return shapeCatalogSnapshot(rows, tables);
}

function expectCatalogMatches(
  snapshot: SchemaSnapshot,
  expected: Readonly<Record<string, readonly SchemaColumn[]>>
): void {
  for (const table of V1_DB_MIGRATION_TABLES) {
    const expectedColumns = expected[table];
    const actual = snapshot.tables[table];
    if (!expectedColumns) {
      expect(actual, table).toBeNull();
      continue;
    }
    expect(actual, table).not.toBeNull();
    const actualColumns = actual?.columns ?? [];
    expect(
      [...actualColumns].sort((a, b) => a.name.localeCompare(b.name)),
      table
    ).toEqual([...expectedColumns].sort((a, b) => a.name.localeCompare(b.name)));
  }
  expect(snapshot.tables[MISSING_TABLE_PROBE]).toBeNull();
}

describe('migrateDatabase', () => {
  it('resolves the migrations folder inside the package', () => {
    const expected = fileURLToPath(new URL('../migrations', import.meta.url));
    expect(defaultMigrationsFolder).toBe(expected);
    expect(defaultMigrationsFolder.endsWith('packages/db/migrations')).toBe(true);
  });

  it.runIf(TEST_DATABASE_URL)('applies 0000+0001 to a reachable postgres', async () => {
    const { migrateDatabase } = await import('./migrate.js');
    await expect(migrateDatabase(TEST_DATABASE_URL as string)).resolves.toBeUndefined();
  });

  it.runIf(TEST_DATABASE_URL)(
    'applies 0009 through 0020 from the pinned 0000-0008 state and preserves print_sizes',
    async () => {
      const { migrateDatabase } = await import('./migrate.js');
      await withDisposableDatabase(async (url) => {
        const prefix = await createPrefixMigrationsFolder();
        const client = postgres(url, { prepare: false, max: 1 });
        try {
          await migrateDatabase(url, { migrationsFolder: prefix.folder });
          expectJournalMatchesPinned(await readJournal(url), 9);

          await client`
            insert into print_sizes (code, description, is_active)
            values ('SYNTHETIC-SIZE-0008', 'synthetic print size row', true)
          `;
          const before = await client`
            select id::text as id, code, description, is_active, created_at::text, updated_at::text
            from print_sizes
            where code = 'SYNTHETIC-SIZE-0008'
          `;
          expect(before).toHaveLength(1);

          await migrateDatabase(url);
          const journal = await readJournal(url);
          expectJournalMatchesPinned(journal, 21);

          const after = await client`
            select id::text as id, code, description, is_active, created_at::text, updated_at::text
            from print_sizes
            where code = 'SYNTHETIC-SIZE-0008'
          `;
          expect(after).toEqual(before);
        } finally {
          await client.end({ timeout: 5 });
          await prefix.cleanup();
        }
      });
    }
  );

  it.runIf(TEST_DATABASE_URL)(
    'applies zero migrations to an already-current database',
    async () => {
      const { migrateDatabase } = await import('./migrate.js');
      await withDisposableDatabase(async (url) => {
        await migrateDatabase(url);
        const before = await readJournal(url);
        expectJournalMatchesPinned(before, 21);

        await migrateDatabase(url);
        const after = await readJournal(url);
        expectJournalMatchesPinned(after, 21);
        expect(after).toEqual(before);
      });
    }
  );

  it.runIf(TEST_DATABASE_URL)('reruns apply zero migrations after the pinned upgrade', async () => {
    const { migrateDatabase } = await import('./migrate.js');
    await withDisposableDatabase(async (url) => {
      const prefix = await createPrefixMigrationsFolder();
      try {
        await migrateDatabase(url, { migrationsFolder: prefix.folder });
        expectJournalMatchesPinned(await readJournal(url), 9);
        await migrateDatabase(url);
        const before = await readJournal(url);
        expectJournalMatchesPinned(before, 21);

        await migrateDatabase(url);
        const after = await readJournal(url);
        expectJournalMatchesPinned(after, 21);
        expect(after).toEqual(before);
      } finally {
        await prefix.cleanup();
      }
    });
  });

  it.runIf(TEST_DATABASE_URL)(
    'reports missing-table-safe catalog metadata at 0008 and 0020 with exact journal rows',
    async () => {
      const { migrateDatabase } = await import('./migrate.js');
      await withDisposableDatabase(async (url) => {
        const prefix = await createPrefixMigrationsFolder();
        const client = postgres(url, { prepare: false, max: 1 });
        const catalogTables = [...V1_DB_MIGRATION_TABLES, MISSING_TABLE_PROBE];
        try {
          await migrateDatabase(url, { migrationsFolder: prefix.folder });
          expectJournalMatchesPinned(await readJournal(url), 9);
          const prefixSnapshot = await readCatalogSnapshot(client, catalogTables);
          expectCatalogMatches(prefixSnapshot, V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0008);
          expect(prefixSnapshot.tables[MISSING_TABLE_PROBE]).toBeNull();
          expect(prefixSnapshot.tables.site_settings).toBeNull();

          await migrateDatabase(url);
          expectJournalMatchesPinned(await readJournal(url), 21);
          const currentSnapshot = await readCatalogSnapshot(client, catalogTables);
          expectCatalogMatches(currentSnapshot, V1_DB_MIGRATION_EXPECTED_SCHEMA_AT_0020);
          expect(currentSnapshot.tables[MISSING_TABLE_PROBE]).toBeNull();
        } finally {
          await client.end({ timeout: 5 });
          await prefix.cleanup();
        }
      });
    }
  );
});
