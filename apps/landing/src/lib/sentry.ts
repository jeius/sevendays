// The Sentry options seam (M6 #184, spec § Sentry): a pure builder so the
// errors-only posture is one asserted literal, frontends errors at 100%,
// traces OFF, no session replay (PostHog owns web vitals/audience), PII off
// (sendDefaultPii false + the scaffold's stricter dataCollection block).
// src/instrument.ts is the only consumer; the lib-seam suite owns the
// no-DSN no-op (null) and every pinned option.
export interface SentryFrontendInit {
  dsn: string;
  release?: string;
  environment: string;
  sampleRate: 1;
  tracesSampleRate: 0;
  sendDefaultPii: false;
  sendClientReports: false;
  dataCollection: { userInfo: false; httpBodies: [] };
  initialScope: { tags: { app: 'landing'; project?: string } };
}

const APP = 'landing' as const;

export function buildSentryOptions(input: {
  dsn: string | undefined;
  release: string | undefined;
  environment: string | undefined;
  project?: string;
}): SentryFrontendInit | null {
  if (!input.dsn) return null;
  const project = input.project?.trim();
  return {
    dsn: input.dsn,
    // #445: local errors use a distinct local environment; deployed private
    // environments pass their own `development`/`v1-staging` value verbatim.
    environment: input.environment?.trim() || 'local',
    // #208: an empty-string release is unset too, a CI var that renders
    // empty must not tag events with release: '' (the #184 ledger's edge).
    ...(input.release ? { release: input.release } : {}),
    sampleRate: 1,
    tracesSampleRate: 0,
    sendDefaultPii: false,
    // Client-report tracking (the default) crashes module load in workerd:
    // @sentry/node-core's interval needs Node Timer .unref() and
    // process.on('beforeExit'), neither exists in the CF runtime the
    // frontends SSR in (the #197-class teaser 500s; local dev 500s once a
    // DSN is set). Dropped-event diagnostics add nothing to the
    // errors-only posture.
    sendClientReports: false,
    dataCollection: { userInfo: false, httpBodies: [] },
    initialScope: {
      tags: { app: APP, ...(project ? { project } : {}) },
    },
  };
}
