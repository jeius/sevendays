import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

describe('parseEnv', () => {
  it('parses a valid binding (all required vars)', () => {
    const env = parseEnv({
      DATABASE_URL: 'postgres://u:p@host:5432/db',
      RESEND_API_KEY: 're_test_placeholder',
      LANDING_ORIGIN: 'http://localhost:3000',
      CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
      MEDIA_PUBLIC_BASE_URL: 'https://pub-test.r2.dev',
      MEDIA_BUCKET: {},
      IMAGES: {},
      RATE_LIMITER: {},
    });
    expect(env.DATABASE_URL).toBe('postgres://u:p@host:5432/db');
    expect(env.RESEND_API_KEY).toBe('re_test_placeholder');
    expect(env.LANDING_ORIGIN).toBe('http://localhost:3000');
  });

  it('rejects a missing RESEND_API_KEY', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://u:p@host:5432/db',
        LANDING_ORIGIN: 'http://localhost:3000',
      })
    ).toThrow(/RESEND_API_KEY/);
  });

  it('rejects an empty RESEND_API_KEY', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://u:p@host:5432/db',
        RESEND_API_KEY: '',
        LANDING_ORIGIN: 'http://localhost:3000',
      })
    ).toThrow(/RESEND_API_KEY/);
  });

  it('rejects a missing LANDING_ORIGIN', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://u:p@host:5432/db',
        RESEND_API_KEY: 're_test_placeholder',
      })
    ).toThrow(/LANDING_ORIGIN/);
  });

  it('rejects a malformed LANDING_ORIGIN', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://u:p@host:5432/db',
        RESEND_API_KEY: 're_test_placeholder',
        LANDING_ORIGIN: 'not a url',
      })
    ).toThrow(/LANDING_ORIGIN/i);
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });

  it('rejects an empty DATABASE_URL', () => {
    expect(() => parseEnv({ DATABASE_URL: '' })).toThrow(/DATABASE_URL/);
  });

  it('rejects a non-string DATABASE_URL', () => {
    expect(() => parseEnv({ DATABASE_URL: 42 })).toThrow(/DATABASE_URL/);
  });

  it('rejects a malformed URL', () => {
    expect(() => parseEnv({ DATABASE_URL: 'not a url' })).toThrow(/postgres|URL/i);
  });

  it('parses without BETTER_AUTH_SECRET (optional, the auth middleware owns the loud failure)', () => {
    const env = parseEnv({
      DATABASE_URL: 'postgres://u:p@host:5432/db',
      RESEND_API_KEY: 're_test_placeholder',
      LANDING_ORIGIN: 'http://localhost:3000',
      CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
      MEDIA_PUBLIC_BASE_URL: 'https://pub-test.r2.dev',
      MEDIA_BUCKET: {},
      IMAGES: {},
      RATE_LIMITER: {},
    });
    expect(env.BETTER_AUTH_SECRET).toBeUndefined();
  });

  it('rejects an empty BETTER_AUTH_SECRET when present', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://u:p@host:5432/db',
        RESEND_API_KEY: 're_test_placeholder',
        LANDING_ORIGIN: 'http://localhost:3000',
        BETTER_AUTH_SECRET: '',
      })
    ).toThrow(/BETTER_AUTH_SECRET/);
  });
});

describe('parseEnv, media keys (M5 #136)', () => {
  const mediaVars = () => ({
    CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
    MEDIA_PUBLIC_BASE_URL: 'https://pub-test.r2.dev',
  });

  it('parses the media keys, binding-shaped objects pass; the optional S3 pair may be absent', () => {
    const env = parseEnv({
      DATABASE_URL: 'postgres://u:p@host:5432/db',
      RESEND_API_KEY: 're_test_placeholder',
      LANDING_ORIGIN: 'http://localhost:3000',
      ...mediaVars(),
      MEDIA_BUCKET: {},
      IMAGES: {},
      RATE_LIMITER: {},
    });
    expect(env.CLOUDFLARE_ACCOUNT_ID).toBe('0123456789abcdef0123456789abcdef');
    expect(env.MEDIA_PUBLIC_BASE_URL).toBe('https://pub-test.r2.dev');
    expect(env.R2_S3_ACCESS_KEY_ID).toBeUndefined();
    expect(env.R2_S3_SECRET_ACCESS_KEY).toBeUndefined();
  });

  it('rejects a missing MEDIA_BUCKET binding (required, deploys with wrangler.toml once the bucket exists)', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://u:p@host:5432/db',
        RESEND_API_KEY: 're_test_placeholder',
        LANDING_ORIGIN: 'http://localhost:3000',
        ...mediaVars(),
        IMAGES: {},
      })
    ).toThrow(/MEDIA_BUCKET/);
  });

  it('rejects a missing IMAGES binding', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://u:p@host:5432/db',
        RESEND_API_KEY: 're_test_placeholder',
        LANDING_ORIGIN: 'http://localhost:3000',
        ...mediaVars(),
        MEDIA_BUCKET: {},
      })
    ).toThrow(/IMAGES/);
  });

  it('rejects a missing CLOUDFLARE_ACCOUNT_ID', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://u:p@host:5432/db',
        RESEND_API_KEY: 're_test_placeholder',
        LANDING_ORIGIN: 'http://localhost:3000',
        MEDIA_PUBLIC_BASE_URL: 'https://pub-test.r2.dev',
        MEDIA_BUCKET: {},
        IMAGES: {},
      })
    ).toThrow(/CLOUDFLARE_ACCOUNT_ID/);
  });

  it('rejects a missing MEDIA_PUBLIC_BASE_URL', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://u:p@host:5432/db',
        RESEND_API_KEY: 're_test_placeholder',
        LANDING_ORIGIN: 'http://localhost:3000',
        CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
        MEDIA_BUCKET: {},
        IMAGES: {},
      })
    ).toThrow(/MEDIA_PUBLIC_BASE_URL/);
  });

  it('rejects a malformed MEDIA_PUBLIC_BASE_URL', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://u:p@host:5432/db',
        RESEND_API_KEY: 're_test_placeholder',
        LANDING_ORIGIN: 'http://localhost:3000',
        CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
        MEDIA_PUBLIC_BASE_URL: 'not a url',
        MEDIA_BUCKET: {},
        IMAGES: {},
      })
    ).toThrow(/MEDIA_PUBLIC_BASE_URL/);
  });

  it('rejects an empty R2_S3_ACCESS_KEY_ID when present (optional key, no silent blank)', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://u:p@host:5432/db',
        RESEND_API_KEY: 're_test_placeholder',
        LANDING_ORIGIN: 'http://localhost:3000',
        ...mediaVars(),
        MEDIA_BUCKET: {},
        IMAGES: {},
        R2_S3_ACCESS_KEY_ID: '',
      })
    ).toThrow(/R2_S3_ACCESS_KEY_ID/);
  });

  it('rejects an empty R2_S3_SECRET_ACCESS_KEY when present', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://u:p@host:5432/db',
        RESEND_API_KEY: 're_test_placeholder',
        LANDING_ORIGIN: 'http://localhost:3000',
        ...mediaVars(),
        MEDIA_BUCKET: {},
        IMAGES: {},
        R2_S3_SECRET_ACCESS_KEY: '',
      })
    ).toThrow(/R2_S3_SECRET_ACCESS_KEY/);
  });
});

describe('parseEnv, private non-production targets (#445 Task 2)', () => {
  const basePrivate = (overrides: Record<string, unknown> = {}) => ({
    DATABASE_URL: 'postgres://u:p@host:5432/db',
    BETTER_AUTH_SECRET: 'test-secret-0123456789-0123456789',
    MEDIA_BUCKET: {},
    IMAGES: {},
    RATE_LIMITER: {},
    CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
    ENVIRONMENT: 'development',
    APP_MAIL_ENABLED: 'false',
    MEDIA_BUCKET_NAME: 'sevendays-dev-media',
    MEDIA_SITE_ORIGIN: 'https://sevendays-dev-landing.sevendays-nonprod.workers.dev',
    MEDIA_ADMIN_ORIGIN: 'https://sevendays-dev-admin.sevendays-nonprod.workers.dev',
    ...overrides,
  });

  it('parses Development and V1 Staging with mail off and no provider or public-booking vars', () => {
    const dev = parseEnv(basePrivate());
    expect(dev.ENVIRONMENT).toBe('development');
    expect(dev.APP_MAIL_ENABLED).toBe('false');
    expect(dev.MEDIA_BUCKET_NAME).toBe('sevendays-dev-media');
    expect(dev.MEDIA_SITE_ORIGIN).toBe(
      'https://sevendays-dev-landing.sevendays-nonprod.workers.dev'
    );
    expect(dev.MEDIA_ADMIN_ORIGIN).toBe(
      'https://sevendays-dev-admin.sevendays-nonprod.workers.dev'
    );
    expect(dev.RESEND_API_KEY).toBeUndefined();
    expect(dev.LANDING_ORIGIN).toBeUndefined();
    expect(dev.MEDIA_PUBLIC_BASE_URL).toBeUndefined();

    const staging = parseEnv(
      basePrivate({
        ENVIRONMENT: 'v1-staging',
        MEDIA_BUCKET_NAME: 'sevendays-v1-staging-media',
        MEDIA_SITE_ORIGIN: 'https://sevendays-v1-staging-landing.sevendays-nonprod.workers.dev',
        MEDIA_ADMIN_ORIGIN: 'https://sevendays-v1-staging-admin.sevendays-nonprod.workers.dev',
      })
    );
    expect(staging.ENVIRONMENT).toBe('v1-staging');
  });

  it('rejects missing or non-false APP_MAIL_ENABLED for a private target', () => {
    const { APP_MAIL_ENABLED: _omit, ...missing } = basePrivate();
    expect(() => parseEnv(missing)).toThrow(/APP_MAIL_ENABLED/);
    expect(() => parseEnv(basePrivate({ APP_MAIL_ENABLED: 'true' }))).toThrow(/APP_MAIL_ENABLED/);
    expect(() => parseEnv(basePrivate({ APP_MAIL_ENABLED: '' }))).toThrow(/APP_MAIL_ENABLED/);
  });

  it('rejects missing or cross-environment MEDIA_BUCKET_NAME', () => {
    const { MEDIA_BUCKET_NAME: _omit, ...missing } = basePrivate();
    expect(() => parseEnv(missing)).toThrow(/MEDIA_BUCKET_NAME/);
    expect(() => parseEnv(basePrivate({ MEDIA_BUCKET_NAME: 'sevendays-media' }))).toThrow(
      /MEDIA_BUCKET_NAME/
    );
    expect(() =>
      parseEnv(basePrivate({ MEDIA_BUCKET_NAME: 'sevendays-v1-staging-media' }))
    ).toThrow(/MEDIA_BUCKET_NAME/);
  });

  it('rejects missing, non-HTTPS, malformed and foreign media origins', () => {
    const { MEDIA_SITE_ORIGIN: _omitSite, ...missingSite } = basePrivate();
    expect(() => parseEnv(missingSite)).toThrow(/MEDIA_SITE_ORIGIN/);
    const { MEDIA_ADMIN_ORIGIN: _omitAdmin, ...missingAdmin } = basePrivate();
    expect(() => parseEnv(missingAdmin)).toThrow(/MEDIA_ADMIN_ORIGIN/);
    for (const origin of [
      'http://sevendays-dev-landing.sevendays-nonprod.workers.dev',
      'https://sevendays-dev-landing.sevendays-nonprod.workers.dev/',
      'https://sevendays-dev-landing.sevendays-nonprod.workers.dev/media',
      'https://sevendays-v1-staging-landing.sevendays-nonprod.workers.dev',
      'https://sevendays-dev-admin.sevendays-nonprod.workers.dev',
      'https://evil.example',
    ]) {
      expect(() => parseEnv(basePrivate({ MEDIA_SITE_ORIGIN: origin }))).toThrow(
        /MEDIA_SITE_ORIGIN/
      );
    }
    expect(() =>
      parseEnv(
        basePrivate({
          MEDIA_ADMIN_ORIGIN: 'https://sevendays-dev-admin.other-sub.workers.dev',
        })
      )
    ).toThrow(/MEDIA_ADMIN_ORIGIN|subdomain/i);
  });

  it('rejects public media base, enabled cover renditions and nonempty PostHog configuration', () => {
    expect(() =>
      parseEnv(basePrivate({ MEDIA_PUBLIC_BASE_URL: 'https://pub-test.r2.dev' }))
    ).toThrow(/MEDIA_PUBLIC_BASE_URL/);
    expect(() => parseEnv(basePrivate({ COVER_RENDITIONS_ENABLED: 'on' }))).toThrow(
      /COVER_RENDITIONS_ENABLED/
    );
    expect(
      parseEnv(basePrivate({ COVER_RENDITIONS_ENABLED: 'off' })).COVER_RENDITIONS_ENABLED
    ).toBe('off');
    for (const key of [
      'POSTHOG_API_KEY',
      'POSTHOG_PERSONAL_API_KEY',
      'POSTHOG_PROJECT_ID',
      'POSTHOG_LANDING_HOSTS',
      'POSTHOG_API_HOST',
    ]) {
      expect(() => parseEnv(basePrivate({ [key]: 'nonempty-probe' }))).toThrow(/POSTHOG|PostHog/);
    }
  });

  it('preserves strict legacy mail validation when no private target is declared', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://u:p@host:5432/db',
        LANDING_ORIGIN: 'http://localhost:3000',
        CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
        MEDIA_PUBLIC_BASE_URL: 'https://pub-test.r2.dev',
        MEDIA_BUCKET: {},
        IMAGES: {},
        RATE_LIMITER: {},
      })
    ).toThrow(/RESEND_API_KEY/);
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://u:p@host:5432/db',
        RESEND_API_KEY: 're_test_placeholder',
        LANDING_ORIGIN: 'http://localhost:3000',
        CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
        MEDIA_BUCKET: {},
        IMAGES: {},
        RATE_LIMITER: {},
      })
    ).toThrow(/MEDIA_PUBLIC_BASE_URL/);
  });
});
