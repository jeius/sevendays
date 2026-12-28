// /login, the staff front door (M4 spec § Login UI + shell gate): public,
// outside the _shell layout, so the gate never runs for it. The composition
// is the owner-ruled hybrid (2026-09-22 variants pass, prototype branch
// prototype/120-login-variants): variant B's split ink band at lg+, variant
// C's ink canvas with petrol glow below lg, one component, the card
// identical in both. Credential failures render ONE generic line (no
// which-field signal); the redirect round-trip consumes the gate's preserved
// aimed URL through the open-redirect guard.
// Both submit buttons ride the one pending vocabulary (#218's, completed by
// the M7 post-flight #242): disabled + aria-busy + the spinner prefix + the
// "Signing in…" / "Sending…" swap while `submitting` holds.
// #322: the AdminLockup consumes site settings (the brand-lockup seam):
// server-primed by this route's loader, the SD monogram as fallback.

import { Button } from '@sevendays/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader } from '@sevendays/ui/components/card';
import { Input } from '@sevendays/ui/components/input';
import { Label } from '@sevendays/ui/components/label';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import type { FormEvent } from 'react';
import { useState } from 'react';
import { z } from 'zod';
import { PendingSpinner } from '#/components/cms/shared';
import { authClient } from '#/lib/auth-client';
import {
  type BrandLockup,
  brandLockup,
  LOCKUP_MONOGRAM,
  LOGO_IMG_CLASSES,
} from '#/lib/brand-lockup';
import { loadLoginPage, siteSettingsQuery } from '#/lib/cms-queries';
import { SENDING_LABEL, SIGNING_IN_LABEL } from '#/lib/save-contract';

const loginSearchSchema = z.object({
  redirect: z.string().optional(),
  // TanStack's default search serializer JSON-round-trips values: ?reset=1 arrives as the NUMBER 1, accept both, normalize to string (live-proof finding, #221).
  reset: z
    .union([z.string(), z.number()])
    .transform((v) => String(v))
    .optional(),
});

export const Route = createFileRoute('/login')({
  validateSearch: loginSearchSchema,
  head: () => ({ meta: [{ title: 'Sign in | Sevendays Admin' }] }),
  loader: ({ context: { queryClient } }) => loadLoginPage(queryClient),
  component: LoginPage,
});

// Open-redirect guard: the aimed URL only ever navigates same-origin, a
// relative path, never protocol-relative, never absolute.
function safeRedirect(target: string | undefined): string {
  if (target && target.startsWith('/') && !target.startsWith('//')) {
    return target;
  }
  return '/';
}

// Never mount the query on private login, even if the browser still has
// staff settings in memory. A disabled query could still expose cached data.
function PublicAdminLockup() {
  const { data: rawSettings } = useQuery(siteSettingsQuery.all());
  return <AdminLockup lockup={brandLockup(rawSettings)} />;
}

function AdminLockup({ lockup }: { lockup: BrandLockup }) {
  return (
    <div className='flex items-center gap-3'>
      {lockup.logoImageUrl ? (
        <span className='flex size-9 shrink-0 items-center justify-center overflow-hidden'>
          <img src={lockup.logoImageUrl} alt='' aria-hidden='true' className={LOGO_IMG_CLASSES} />
        </span>
      ) : (
        <span className='bg-primary text-primary-foreground flex size-9 items-center justify-center rounded-lg font-mono text-sm font-bold'>
          {LOCKUP_MONOGRAM}
        </span>
      )}
      <span className='flex items-baseline gap-2.5'>
        <span className='text-lg leading-tight font-medium text-white font-sans'>
          {lockup.brandName}
        </span>
        <span className='font-mono text-[0.65rem] tracking-widest text-brand-300 uppercase'>
          Admin
        </span>
      </span>
    </div>
  );
}

function LoginPage() {
  const navigate = useNavigate();
  const { redirect: redirectTo, reset } = Route.useSearch();
  const { readBranding, passwordReset } = Route.useLoaderData();
  const lockup = readBranding ? <PublicAdminLockup /> : <AdminLockup lockup={brandLockup(null)} />;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [failure, setFailure] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [mode, setMode] = useState<'signin' | 'forgot'>('signin');
  const [sent, setSent] = useState(false);
  const showForgot = passwordReset.available && mode === 'forgot';

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setFailure(false);
    const { error } = await authClient.signIn.email({ email, password });
    if (error) {
      // Generic by design (AC): one fixed line for ANY failure, wrong
      // credentials, throttling, network, never a which-field signal.
      setFailure(true);
      setSubmitting(false);
      return;
    }
    await navigate({ href: safeRedirect(redirectTo) });
  };

  return (
    // Below lg (variant C): the whole canvas is ink with the glow behind the
    // card. At lg+ (variant B): a two-column split, the ink band left, the
    // wash panel (lg:bg-background) centering the card right.
    <main className='bg-brand-ink relative flex min-h-svh flex-col items-center justify-center gap-8 overflow-hidden p-6 lg:grid lg:grid-cols-[1.1fr_1fr] lg:p-0'>
      <div
        aria-hidden='true'
        className='bg-brand-deep/60 absolute -top-40 left-1/2 h-[36rem] w-[36rem] -translate-x-1/2 rounded-full blur-3xl lg:left-[18%]'
      />
      {/* The band, variant B's left column, lg+ only */}
      <section className='relative hidden w-full flex-col justify-between gap-16 p-14 lg:flex'>
        {lockup}
        <div className='max-w-md space-y-4 pb-8'>
          <p className='font-mono text-[0.65rem] tracking-[0.18em] text-brand-200 uppercase'>
            Internal tool
          </p>
          <p className='text-2xl leading-snug font-semibold text-white'>
            The studio's appointments, catalog, and branches sit behind one door.
          </p>
          <p className='text-sm text-brand-200'>Staff sign-in only.</p>
        </div>
      </section>
      {/* The form column, centered on ink (C) / on wash (B) */}
      <section className='relative flex w-full flex-col items-center justify-center gap-8 p-6 lg:min-h-svh lg:bg-background'>
        <div className='lg:hidden'>{lockup}</div>
        {passwordReset.available && reset === '1' && (
          <p role='status' className='text-muted-foreground max-w-sm text-center text-sm'>
            {/* Owner-ratified verbatim, 2026-10-19 (#221 round). */}
            Password updated. Sign in with your new password.
          </p>
        )}
        <Card className='w-full max-w-sm'>
          <CardHeader>
            {showForgot ? (
              <>
                {/* Owner-ratified verbatim, 2026-10-19 (#221 round). */}
                <h1 className='text-lg font-semibold'>Reset your password</h1>
                <CardDescription>
                  {/* Owner-ratified verbatim, 2026-10-19 (#221 round). */}
                  Enter your account email and we’ll send a reset link.
                </CardDescription>
              </>
            ) : (
              <>
                <h1 className='text-lg font-semibold'>Welcome back</h1>
                <CardDescription>Sign in to the Sevendays studio console</CardDescription>
              </>
            )}
          </CardHeader>
          <CardContent>
            {/* The forgot-password toggle (M7 #221): one card, two modes, the
                anti-enumeration law is ONE generic line for every outcome (unknown
                email, limiter 429, send failure, BetterAuth already answers 200
                identically for the miss; the UI matches). */}
            {showForgot ? (
              <form
                className='space-y-4'
                onSubmit={async (event) => {
                  event.preventDefault();
                  setSubmitting(true);
                  await authClient.requestPasswordReset({
                    email,
                    redirectTo: `${window.location.origin}/login/reset`,
                  });
                  setSent(true); // every outcome, see the anti-enumeration note above
                  setSubmitting(false);
                }}
              >
                <div className='space-y-2'>
                  <Label htmlFor='login-email'>Email</Label>
                  <Input
                    id='login-email'
                    type='email'
                    autoComplete='email'
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </div>
                {sent && (
                  <p role='status' className='text-muted-foreground text-sm'>
                    {/* Owner-ratified verbatim, 2026-10-19 (#221 round). */}
                    If that account exists, a reset link is on its way.
                  </p>
                )}
                <Button
                  type='submit'
                  className='w-full'
                  disabled={submitting}
                  aria-busy={submitting}
                >
                  {submitting ? <PendingSpinner /> : null}
                  {/* Idle label owner-ratified verbatim, 2026-10-19 (#221 round); the busy label 2026-11-08 (#242). */}
                  {submitting ? SENDING_LABEL : 'Send reset link'}
                </Button>
                <button
                  type='button'
                  className='text-muted-foreground w-full text-center text-xs underline-offset-4 hover:underline'
                  onClick={() => {
                    setMode('signin');
                    setSent(false);
                  }}
                >
                  {/* Owner-ratified verbatim, 2026-10-19 (#221 round). */}
                  Back to sign in
                </button>
              </form>
            ) : (
              <form className='space-y-4' onSubmit={(event) => void onSubmit(event)}>
                <div className='space-y-2'>
                  <Label htmlFor='login-email'>Email</Label>
                  <Input
                    id='login-email'
                    type='email'
                    autoComplete='email'
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </div>
                <div className='space-y-2'>
                  <Label htmlFor='login-password'>Password</Label>
                  <Input
                    id='login-password'
                    type='password'
                    autoComplete='current-password'
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </div>
                {failure && (
                  <p role='alert' className='text-destructive text-sm'>
                    Invalid email or password.
                  </p>
                )}
                <Button
                  type='submit'
                  className='w-full'
                  disabled={submitting}
                  aria-busy={submitting}
                >
                  {submitting ? <PendingSpinner /> : null}
                  {submitting ? SIGNING_IN_LABEL : 'Sign in'}
                </Button>
                <p className='text-center text-xs text-muted-foreground'>
                  Accounts are provisioned by the studio owner.
                </p>
                {passwordReset.available ? (
                  <button
                    type='button'
                    className='text-muted-foreground w-full text-center text-xs underline-offset-4 hover:underline'
                    onClick={() => {
                      setMode('forgot');
                      setFailure(false);
                    }}
                  >
                    {/* Owner-ratified verbatim, 2026-10-19 (#221 round). */}
                    Forgot password?
                  </button>
                ) : (
                  <p className='text-center text-muted-foreground text-sm'>
                    {passwordReset.message}
                  </p>
                )}
              </form>
            )}
          </CardContent>
        </Card>
        <p className='font-mono text-[0.65rem] tracking-[0.18em] text-brand-300 uppercase lg:hidden'>
          Studio staff only
        </p>
      </section>
    </main>
  );
}
