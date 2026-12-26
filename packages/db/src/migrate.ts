import type { PeerCertificate } from 'node:tls';
import { checkServerIdentity as tlsCheckServerIdentity } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

export const defaultMigrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));

export type MigrateDatabaseOptions = {
  migrationsFolder?: string;
  /**
   * Require an explicit target connection string and fail closed when it is
   * missing. Never falls back to env values, drizzle config, or localhost.
   */
  explicitTarget?: boolean;
  /** Verify-full TLS CA bundle (PEM) for the explicit target connection. */
  verifyFullCa?: string;
  /**
   * No-fallback semantics for guarded callers: requires an explicit target
   * connection, rejects partial URLs, and never consults env/default hosts.
   */
  noFallback?: boolean;
};

function explicitTargetHostOptions(connectionString: string, ca: string) {
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error('explicit target connection must be a valid postgres URL');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('explicit target connection must use postgres:// or postgresql://');
  }
  const rawHost = parsed.hostname;
  const host = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
  const user = decodeURIComponent(parsed.username);
  const pass = decodeURIComponent(parsed.password);
  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (!host || !user || !pass || !database) {
    throw new Error(
      'explicit target connection must include an explicit host, user, password, and database'
    );
  }
  const port = parsed.port ? Number(parsed.port) : 5432;
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error('explicit target connection has an invalid port');
  }
  return {
    host,
    port,
    database,
    user,
    pass,
    ssl: {
      ca,
      rejectUnauthorized: true,
      // postgres.js omits servername for IP literals; verify the certificate
      // against the explicit target host in every case (verify-full).
      checkServerIdentity: (_hostname: string, cert: PeerCertificate) =>
        tlsCheckServerIdentity(host, cert),
    },
    prepare: false,
    max: 1,
    connect_timeout: 15,
    connection: { application_name: 'sevendays-v1-migrate' },
    onnotice: () => {},
  } as const;
}

/**
 * Programmatic migration apply for test global setup (ADR-0008): opens its
 * own postgres-js client (prepare:false, session-pooler compatible), runs
 * the drizzle migrator over packages/db/migrations, and closes the client.
 * Never hand-edit packages/db/migrations, generated via db:generate only.
 *
 * Guarded callers (the v1 target upgrade) pass explicitTarget/noFallback +
 * verifyFullCa: the connection is then built only from the explicit URL and
 * the pinned CA with verify-full hostname checking, and any missing target
 * or CA fails closed instead of selecting env/drizzle/localhost defaults.
 */
export async function migrateDatabase(
  connectionString: string,
  opts?: MigrateDatabaseOptions
): Promise<void> {
  const guarded =
    opts !== undefined &&
    (opts.explicitTarget === true || opts.noFallback === true || opts.verifyFullCa !== undefined);
  let client: ReturnType<typeof postgres>;
  if (guarded) {
    if (typeof connectionString !== 'string' || connectionString.trim().length === 0) {
      throw new Error('explicit target connection string is required (no fallback)');
    }
    if (typeof opts?.verifyFullCa !== 'string' || opts.verifyFullCa.trim().length === 0) {
      throw new Error('verify-full CA is required for explicit target connections (no fallback)');
    }
    client = postgres(explicitTargetHostOptions(connectionString, opts.verifyFullCa));
  } else {
    client = postgres(connectionString, { prepare: false, onnotice: () => {} });
  }
  try {
    await migrate(drizzle(client), {
      migrationsFolder: opts?.migrationsFolder ?? defaultMigrationsFolder,
    });
  } finally {
    await client.end({ timeout: 5 });
  }
}
