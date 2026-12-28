// The full Worker binding for integration tests (issue #47 made
// RESEND_API_KEY + LANDING_ORIGIN required env, parseEnv fails without
// them, so every /api/v1 request must carry the complete set). The key is a
// placeholder: the Resend SDK is vi.mock'ed in the suites, so no real key
// (and no network) is ever needed here. BETTER_AUTH_SECRET (M4 ticket 04)
// is a fixed placeholder shared by the API's verification instance and the
// test-shaped auth issuer (helpers/auth.ts), same value on both sides is
// what makes issued sessions verifiable (ADR-0004's shared-secret rule,
// mirrored at test scale). MEDIA_BUCKET/IMAGES (M5 #136) are binding-shaped
// stubs: `{}` passes the env schema's object check, and suites that exercise
// media behavior spread their own purpose-built stubs over these.
// RATE_LIMITER (M7 #216) is the same binding-shaped class: the always-allow
// stub answers every suite that never exercises the submissions gate; the
// submissions suite spreads its own recording stub over this (the r2-stub
// posture).
// The reset-email pair (M7 #221) is intentionally absent here: the optional
// INTERNAL_SEND_TOKEN / RESET_EMAIL_FROM stay unset unless a suite spreads
// its own values (the reset-email suite does), the 503 path is the default
// posture every other suite sees, which is exactly the deployment's.
export const TEST_AUTH_SECRET = 'integration-test-secret-0123456789-0123456789-0123456789';

export function testEnv(databaseUrl: string) {
  return {
    DATABASE_URL: databaseUrl,
    RESEND_API_KEY: 're_test_placeholder',
    LANDING_ORIGIN: 'http://localhost:3000',
    BETTER_AUTH_SECRET: TEST_AUTH_SECRET,
    MEDIA_BUCKET: {},
    IMAGES: {},
    RATE_LIMITER: { limit: async () => ({ success: true }) },
    CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
    MEDIA_PUBLIC_BASE_URL: 'https://pub-test.r2.dev',
  };
}

export const DEV_SITE_ORIGIN = 'https://sevendays-dev-landing.sevendays-nonprod.workers.dev';
export const DEV_ADMIN_ORIGIN = 'https://sevendays-dev-admin.sevendays-nonprod.workers.dev';

/** The #445 private Development target binding with mail off and no provider credentials. */
export function mailOffTestEnv(databaseUrl: string) {
  return {
    DATABASE_URL: databaseUrl,
    BETTER_AUTH_SECRET: TEST_AUTH_SECRET,
    MEDIA_BUCKET: {},
    IMAGES: {},
    RATE_LIMITER: { limit: async () => ({ success: true }) },
    CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
    ENVIRONMENT: 'development',
    APP_MAIL_ENABLED: 'false',
    MEDIA_BUCKET_NAME: 'sevendays-dev-media',
    MEDIA_SITE_ORIGIN: DEV_SITE_ORIGIN,
    MEDIA_ADMIN_ORIGIN: DEV_ADMIN_ORIGIN,
  };
}
