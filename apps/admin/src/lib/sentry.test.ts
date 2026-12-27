import { describe, expect, it } from 'vitest';
import { buildSentryOptions } from './sentry';

// The errors-only posture as one asserted literal (M6 #184, spec § Sentry):
// frontends errors at 100%, traces OFF, no replay, PII off. The no-DSN
// no-op is the AC's dev posture, Sentry.init is never called on null.
describe('buildSentryOptions (M6 #184)', () => {
  it('returns null when the DSN is missing, init is never called', () => {
    expect(
      buildSentryOptions({ dsn: undefined, release: 'abc123', environment: 'teaser' })
    ).toBeNull();
  });

  it('builds the exact errors-only options with the app tag and full env', () => {
    expect(
      buildSentryOptions({
        dsn: 'https://key@o0.ingest.sentry.io/0',
        release: 'abc123',
        environment: 'teaser',
      })
    ).toEqual({
      dsn: 'https://key@o0.ingest.sentry.io/0',
      release: 'abc123',
      environment: 'teaser',
      sampleRate: 1,
      tracesSampleRate: 0,
      sendDefaultPii: false,
      sendClientReports: false,
      dataCollection: { userInfo: false, httpBodies: [] },
      initialScope: { tags: { app: 'admin' } },
    });
  });

  it("attributes local errors to a distinct 'local' environment when unset", () => {
    const options = buildSentryOptions({
      dsn: 'https://key@o0.ingest.sentry.io/0',
      release: undefined,
      environment: undefined,
    });
    expect(options?.environment).toBe('local');
  });

  it('omits the release key entirely when unset (no empty-string release tag)', () => {
    const options = buildSentryOptions({
      dsn: 'https://key@o0.ingest.sentry.io/0',
      release: undefined,
      environment: 'local',
    });
    expect(options && 'release' in options).toBe(false);
  });

  it('treats an empty-string release as unset too, the key is omitted, never release: "" (#208)', () => {
    const options = buildSentryOptions({
      dsn: 'https://key@o0.ingest.sentry.io/0',
      release: '',
      environment: 'v1',
    });
    expect(options && 'release' in options).toBe(false);
  });
});

describe('buildSentryOptions, private environments and project binding (#445 Task 2)', () => {
  const RELEASE = '1234567890abcdef1234567890abcdef12345678';

  it('keeps the delegated environment, exact release SHA and project tag for Development', () => {
    const options = buildSentryOptions({
      dsn: 'https://key@o0.ingest.sentry.io/0',
      release: RELEASE,
      environment: 'development',
      project: 'sevendays-dev',
    });
    expect(options).toEqual({
      dsn: 'https://key@o0.ingest.sentry.io/0',
      release: RELEASE,
      environment: 'development',
      sampleRate: 1,
      tracesSampleRate: 0,
      sendDefaultPii: false,
      sendClientReports: false,
      dataCollection: { userInfo: false, httpBodies: [] },
      initialScope: { tags: { app: 'admin', project: 'sevendays-dev' } },
    });
  });

  it('keeps V1 Staging distinct from local and tags its own project', () => {
    const options = buildSentryOptions({
      dsn: 'https://key@o0.ingest.sentry.io/0',
      release: RELEASE,
      environment: 'v1-staging',
      project: 'sevendays-v1-staging',
    });
    expect(options?.environment).toBe('v1-staging');
    expect(options?.release).toBe(RELEASE);
    expect(options?.initialScope.tags).toEqual({
      app: 'admin',
      project: 'sevendays-v1-staging',
    });
    expect(options?.environment).not.toBe('local');
  });

  it('omits an empty/blank project tag', () => {
    const options = buildSentryOptions({
      dsn: 'https://key@o0.ingest.sentry.io/0',
      release: RELEASE,
      environment: 'development',
      project: '   ',
    });
    expect(options?.initialScope.tags).toEqual({ app: 'admin' });
  });
});
