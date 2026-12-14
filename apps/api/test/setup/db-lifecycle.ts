import type { Database } from '@sevendays/db';
import { afterAll, afterEach, beforeEach, vi } from 'vitest';

// Test-only DB client lifecycle (#391): the API acquires one postgres.js
// pool per request (ADR-0011) and the Worker request scope reclaims it.
// Node has no such reclamation, so without this wrapper every test request
// leaves an open pool behind and a CI Postgres at max_connections=100 runs
// out ("sorry, too many clients already").
//
// The wrapper returns the real client untouched, so query behavior is
// unchanged. Clients created after a test's baseline are closed when that
// test ends; module-scope fixture pools (created before the first test)
// survive every test and close in afterAll.
type TrackedClient = Pick<Database, '$client'>;

const state = vi.hoisted(() => ({
  clients: [] as TrackedClient[],
  baseline: 0,
}));

vi.mock('@sevendays/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sevendays/db')>();
  return {
    ...actual,
    createDbClient: (connectionString: string) => {
      const db = actual.createDbClient(connectionString);
      state.clients.push(db);
      return db;
    },
  };
});

beforeEach(() => {
  state.baseline = state.clients.length;
});

afterEach(async () => {
  const created = state.clients.splice(state.baseline);
  await Promise.allSettled(created.map((db) => db.$client.end({ timeout: 5 })));
});

afterAll(async () => {
  const remaining = state.clients.splice(0);
  await Promise.allSettled(remaining.map((db) => db.$client.end({ timeout: 5 })));
});
