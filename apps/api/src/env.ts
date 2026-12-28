import { z } from 'zod';

// The Worker's runtime env, Zod-parsed once per request (the binding object is
// per-request under workerd), a missing or malformed var fails loudly here
// instead of surfacing as a mid-request failure. DATABASE_URL is the pooled
// Supabase connection (ADR-0007). The email pair (issue #47) has no fallback
// by design on legacy/local deployments: a deploy without either var fails
// every /api/v1 request rather than silently dropping confirmation emails.
// The private non-production targets (#445) instead require explicit
// ENVIRONMENT, MEDIA_BUCKET_NAME, MEDIA_SITE_ORIGIN, MEDIA_ADMIN_ORIGIN and
// APP_MAIL_ENABLED=false; mail-off deployments parse with no RESEND_API_KEY
// and no public media base URL, and refuse an enabled converter, public
// bucket base or nonempty PostHog configuration.
//
// Two OPTIONAL keys, each with a loud owner (fail-everything would be wrong):
// - BETTER_AUTH_SECRET (M4 ticket 04): the auth middleware owns the missing-
//   secret failure, so only gated routes care.
// - The R2 S3-token pair (M5 #136): the presign service owns the missing-
//   credential failure (MissingR2CredentialsError), so a deploy made before
//   the owner's token mint serves everything except presign, never a silent
//   fallback there either.
// - The Sentry trio (M6 #184): all three OPTIONAL, a deploy without them
//   serves everything (Sentry stays disabled, captures no-op), the same
//   no-op-without-DSN posture the frontends codified. SENTRY_DSN is a Worker
//   secret; SENTRY_RELEASE (the deployed git SHA) and ENVIRONMENT ride
//   `wrangler deploy --var` from CI; local errors default to `local`.
// - The reset-email pair (M7 #221, ADR-0021): INTERNAL_SEND_TOKEN is the
//   shared secret guarding the internal send endpoint (a Worker secret on
//   the api AND the admin, `wrangler secret put`, never committed; unset
//   = the endpoint answers the curated 503 and nothing else degrades);
//   RESET_EMAIL_FROM is the per-environment sender (the LANDING_ORIGIN
//   pattern, #222 sets no-reply@<verified-domain>; until then the
//   sandbox EMAIL_FROM fallback sends).
//
// MEDIA_BUCKET/IMAGES are REQUIRED bindings (they deploy with wrangler.toml
// once the sevendays-media bucket exists, docs/media-bucket-runbook.md), and
// CLOUDFLARE_ACCOUNT_ID/MEDIA_PUBLIC_BASE_URL are REQUIRED legacy
// per-environment values (CI passes them at deploy; the DATABASE_URL posture
// applies). The z.custom object check makes a binding's absence a parse
// failure instead of a mid-route TypeError. The ambient generated global in
// worker-configuration.d.ts stays no longer load-bearing anywhere (the
// R2Bucket/ImagesBinding types come from @cloudflare/workers-types).
// RATE_LIMITER (M7 #216) is the rate-limit binding, same required-binding
// posture, `wrangler dev` simulates it locally.
export const PRIVATE_TARGET_ENVIRONMENTS = ['development', 'v1-staging'] as const;
export type PrivateTargetEnvironment = (typeof PRIVATE_TARGET_ENVIRONMENTS)[number];

export function isPrivateTargetEnvironment(
  environment: string | undefined
): environment is PrivateTargetEnvironment {
  return environment === 'development' || environment === 'v1-staging';
}

/** True only for the explicit mail-off flag; absent/blank/unknown stay legacy-enabled. */
export function isMailDisabledFlag(flag: string | undefined): boolean {
  return flag === 'false';
}

const TARGET_POLICY: Record<
  PrivateTargetEnvironment,
  { bucket: string; siteWorker: string; adminWorker: string }
> = {
  development: {
    bucket: 'sevendays-dev-media',
    siteWorker: 'sevendays-dev-landing',
    adminWorker: 'sevendays-dev-admin',
  },
  'v1-staging': {
    bucket: 'sevendays-v1-staging-media',
    siteWorker: 'sevendays-v1-staging-landing',
    adminWorker: 'sevendays-v1-staging-admin',
  },
};

const WORKERS_SUBDOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

function workersOriginSubdomain(origin: string, worker: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return null;
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.port !== '' ||
    parsed.origin !== origin ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.search !== '' ||
    parsed.hash !== ''
  ) {
    return null;
  }
  const labels = parsed.hostname.split('.');
  if (
    labels.length !== 4 ||
    labels[0] !== worker ||
    labels[2] !== 'workers' ||
    labels[3] !== 'dev' ||
    !WORKERS_SUBDOMAIN.test(labels[1] ?? '')
  ) {
    return null;
  }
  return labels[1] ?? null;
}

const optionalNonEmpty = z.string().min(1).optional();
const optionalUrl = z.url().optional();

export const envSchema = z
  .object({
    DATABASE_URL: optionalUrl,
    RESEND_API_KEY: optionalNonEmpty,
    LANDING_ORIGIN: optionalUrl,
    BETTER_AUTH_SECRET: optionalNonEmpty,
    MEDIA_BUCKET: z.custom<R2Bucket>((v) => v !== null && typeof v === 'object').optional(),
    IMAGES: z.custom<ImagesBinding>((v) => v !== null && typeof v === 'object').optional(),
    RATE_LIMITER: z.custom<RateLimit>((v) => v !== null && typeof v === 'object').optional(),
    CLOUDFLARE_ACCOUNT_ID: z.string().min(1).optional(),
    MEDIA_PUBLIC_BASE_URL: optionalUrl,
    MEDIA_BUCKET_NAME: optionalNonEmpty,
    MEDIA_SITE_ORIGIN: optionalUrl,
    MEDIA_ADMIN_ORIGIN: optionalUrl,
    // #411: default-off switch for Service Package cover Renditions. Only the
    // exact string 'on' enables derivation; absent, empty and unknown values
    // stay off. A separately reviewed per-Worker secret binding may set it
    // later; never a checked-in var, dashboard plain var or request input.
    COVER_RENDITIONS_ENABLED: z.string().optional(),
    R2_S3_ACCESS_KEY_ID: optionalNonEmpty,
    R2_S3_SECRET_ACCESS_KEY: optionalNonEmpty,
    SENTRY_DSN: optionalNonEmpty,
    SENTRY_RELEASE: optionalNonEmpty,
    ENVIRONMENT: z.string().min(1).optional(),
    APP_MAIL_ENABLED: z.enum(['true', 'false']).optional(),
    INTERNAL_SEND_TOKEN: optionalNonEmpty,
    RESET_EMAIL_FROM: optionalNonEmpty,
    POSTHOG_API_KEY: optionalNonEmpty,
    POSTHOG_PERSONAL_API_KEY: optionalNonEmpty,
    POSTHOG_PROJECT_ID: optionalNonEmpty,
    POSTHOG_LANDING_HOSTS: optionalNonEmpty,
    POSTHOG_API_HOST: optionalNonEmpty,
  })
  .superRefine((env, ctx) => {
    for (const key of [
      'DATABASE_URL',
      'MEDIA_BUCKET',
      'IMAGES',
      'RATE_LIMITER',
      'CLOUDFLARE_ACCOUNT_ID',
    ] as const) {
      if (env[key] === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `${key} is required`,
        });
      }
    }
    if (isPrivateTargetEnvironment(env.ENVIRONMENT)) {
      const policy = TARGET_POLICY[env.ENVIRONMENT];
      if (env.MEDIA_BUCKET_NAME !== policy.bucket) {
        ctx.addIssue({
          code: 'custom',
          path: ['MEDIA_BUCKET_NAME'],
          message: `MEDIA_BUCKET_NAME must equal ${policy.bucket} for ${env.ENVIRONMENT}`,
        });
      }
      const siteSubdomain = env.MEDIA_SITE_ORIGIN
        ? workersOriginSubdomain(env.MEDIA_SITE_ORIGIN, policy.siteWorker)
        : null;
      if (!siteSubdomain) {
        ctx.addIssue({
          code: 'custom',
          path: ['MEDIA_SITE_ORIGIN'],
          message: `MEDIA_SITE_ORIGIN must be the exact HTTPS origin for ${policy.siteWorker}`,
        });
      }
      const adminSubdomain = env.MEDIA_ADMIN_ORIGIN
        ? workersOriginSubdomain(env.MEDIA_ADMIN_ORIGIN, policy.adminWorker)
        : null;
      if (!adminSubdomain) {
        ctx.addIssue({
          code: 'custom',
          path: ['MEDIA_ADMIN_ORIGIN'],
          message: `MEDIA_ADMIN_ORIGIN must be the exact HTTPS origin for ${policy.adminWorker}`,
        });
      }
      if (siteSubdomain && adminSubdomain && siteSubdomain !== adminSubdomain) {
        ctx.addIssue({
          code: 'custom',
          path: ['MEDIA_ADMIN_ORIGIN'],
          message: 'MEDIA_SITE_ORIGIN and MEDIA_ADMIN_ORIGIN must share the account subdomain',
        });
      }
      if (env.APP_MAIL_ENABLED !== 'false') {
        ctx.addIssue({
          code: 'custom',
          path: ['APP_MAIL_ENABLED'],
          message: 'APP_MAIL_ENABLED must be explicitly false for a private target environment',
        });
      }
      if (env.MEDIA_PUBLIC_BASE_URL !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['MEDIA_PUBLIC_BASE_URL'],
          message: 'MEDIA_PUBLIC_BASE_URL must not be set for a private target environment',
        });
      }
      if (env.COVER_RENDITIONS_ENABLED === 'on') {
        ctx.addIssue({
          code: 'custom',
          path: ['COVER_RENDITIONS_ENABLED'],
          message: 'COVER_RENDITIONS_ENABLED must stay off for a private target environment',
        });
      }
      for (const key of [
        'POSTHOG_API_KEY',
        'POSTHOG_PERSONAL_API_KEY',
        'POSTHOG_PROJECT_ID',
        'POSTHOG_LANDING_HOSTS',
        'POSTHOG_API_HOST',
      ] as const) {
        if (env[key] !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} must be empty for a private target environment`,
          });
        }
      }
      return;
    }

    // Legacy/local deployments keep the pre-#445 required mail/provider and
    // public-media base validation (never silently loosened by APP_MAIL_ENABLED).
    if (env.RESEND_API_KEY === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['RESEND_API_KEY'],
        message: 'RESEND_API_KEY is required for legacy mail configuration',
      });
    }
    if (env.LANDING_ORIGIN === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['LANDING_ORIGIN'],
        message: 'LANDING_ORIGIN is required for legacy deployments',
      });
    }
    if (env.MEDIA_PUBLIC_BASE_URL === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['MEDIA_PUBLIC_BASE_URL'],
        message: 'MEDIA_PUBLIC_BASE_URL is required for legacy deployments',
      });
    }
  });

export type Env = z.infer<typeof envSchema> & {
  DATABASE_URL: string;
  MEDIA_BUCKET: R2Bucket;
  IMAGES: ImagesBinding;
  RATE_LIMITER: RateLimit;
  CLOUDFLARE_ACCOUNT_ID: string;
};

export function parseEnv(input: unknown): Env {
  return envSchema.parse(input) as Env;
}
