import { isPrivateTargetEnvironment } from '../../lib/runtime-mode';

// ADR-0023: capture only; link out for drill-down, never query Sentry.
// This edition's ratified legacy destination is not a private-build default.
const LEGACY_CONSOLE = 'https://jeius-dev.sentry.io/issues/';

export function buildSentryConsoleUrl({
  environment,
  org,
  project,
  dsn,
}: {
  environment?: string;
  org?: string;
  project?: string;
  dsn?: string;
}): string | null {
  if (!isPrivateTargetEnvironment(environment)) {
    return org !== undefined || project !== undefined ? null : LEGACY_CONSOLE;
  }

  // Release preflight binds the org, project slug and ingestion project ID
  // to the same inventory. The console filter needs the numeric ID, not
  // the slug. Preserve it as a string (it can exceed MAX_SAFE_INTEGER).
  if (!org || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(org)) return null;
  if (!project || !/^[a-z0-9](?:[a-z0-9_-]{0,62}[a-z0-9])?$/.test(project)) return null;
  const projectId = dsn?.match(
    /^https:\/\/[a-zA-Z0-9_-]+@o\d+\.ingest(?:\.[a-z]{2})?\.sentry\.io\/([1-9]\d*)$/
  )?.[1];
  if (!projectId) return null;
  return `https://${org}.sentry.io/issues/?project=${projectId}&environment=${environment}`;
}

export const SENTRY_CONSOLE_URL = buildSentryConsoleUrl({
  environment: import.meta.env.VITE_SENTRY_ENVIRONMENT,
  org: import.meta.env.VITE_SENTRY_ORG,
  project: import.meta.env.VITE_SENTRY_PROJECT,
  dsn: import.meta.env.VITE_SENTRY_DSN,
});
