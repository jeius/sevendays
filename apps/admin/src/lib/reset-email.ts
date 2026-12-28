// The reset-email forward seam (M7 #221, ADR-0021): the admin Worker stays
// Resend-free, sendResetPassword forwards over the API service binding to
// the internal send endpoint. NEVER THROWS: anti-enumeration means the auth
// request answers identically whether the email exists, the send failed,
// or the secret is unprovisioned, a throw here would 500 the request and
// leak existence. Failures resolve { sent: false }; the caller logs
// console.error (the #186 metrics-seam posture, Workers Logs retains it).
import type { ResetEmailSendInput } from '@sevendays/types';

export interface ResetEmailDeps {
  fetch: typeof fetch;
  baseUrl: string;
  /** The INTERNAL_SEND_TOKEN shared secret; undefined = the API answers the curated 503. */
  token: string | undefined;
  /** #445: explicit mail-off flag; false suppresses every reset forward. */
  mailEnabled?: boolean;
}

/** Owner-pinned #445 copy for the unavailable recovery path. */
export const PASSWORD_RESET_UNAVAILABLE_COPY =
  'Password reset is unavailable here. Contact the owner for help.';

export function isMailDisabledFlag(flag: string | undefined): boolean {
  return flag === 'false';
}

export function passwordResetUiState(
  mailEnabled: boolean
): { available: true } | { available: false; message: string } {
  return mailEnabled
    ? { available: true }
    : { available: false, message: PASSWORD_RESET_UNAVAILABLE_COPY };
}

/**
 * #445: direct auth reset requests are disabled server-side when mail is off
 * (not just the form). The answer is a fixed, non-account-disclosing 503.
 */
export function guardPasswordResetRequest(
  request: Request,
  env: Record<string, string | undefined> = process.env
): Response | null {
  if (!isMailDisabledFlag(env.APP_MAIL_ENABLED)) return null;
  let pathname: string;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return null;
  }
  if (!pathname.endsWith('/request-password-reset') && !pathname.includes('/reset-password')) {
    return null;
  }
  return new Response(JSON.stringify({ error: PASSWORD_RESET_UNAVAILABLE_COPY }), {
    status: 503,
    headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store' },
  });
}

export interface ResetEmailOutcome {
  sent: boolean;
  status?: number;
}

export async function sendResetEmailOverApi(
  input: ResetEmailSendInput,
  deps: ResetEmailDeps
): Promise<ResetEmailOutcome> {
  if (deps.mailEnabled === false) {
    return { sent: false };
  }
  try {
    const response = await deps.fetch(`${deps.baseUrl}/internal/reset-email`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(deps.token ? { 'x-internal-token': deps.token } : {}),
      },
      body: JSON.stringify(input),
    });
    if (!response.ok) {
      return { sent: false, status: response.status };
    }
    return { sent: true, status: response.status };
  } catch {
    return { sent: false };
  }
}

/** BetterAuth's sendResetPassword callback shape (1.7.5, probed in dist):
 * ({ user, url, token }, request), we consume user.email/user.name + url. */
export interface SendResetPasswordParams {
  user: { email: string; name: string };
  url: string;
  token: string;
}

export function makeSendResetPassword(
  deps: ResetEmailDeps
): (params: SendResetPasswordParams) => Promise<void> {
  if (deps.mailEnabled === false) {
    return async () => {};
  }
  return async ({ user, url }) => {
    const outcome = await sendResetEmailOverApi({ to: user.email, url, name: user.name }, deps);
    if (!outcome.sent) {
      console.error(
        `[reset-email] the reset email to ${'<recipient redacted>'} did not send (status ${outcome.status ?? 'n/a'})`
      );
    }
  };
}
