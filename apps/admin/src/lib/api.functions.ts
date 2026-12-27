import { startSpan } from '@sentry/tanstackstart-react';
import { createServerFn } from '@tanstack/react-start';
import { getRequestHeaders } from '@tanstack/react-start/server';
import { getApiClient, getSessionScopedApiClient } from './api.server';
import { isMailDisabledFlag, passwordResetUiState } from './reset-email';
import { preLoginBrandingReadAllowed } from './runtime-mode';
import { loadAdminSiteSettings } from './site-settings-source';

export const getBranches = createServerFn().handler(async () => {
  // .cursorrules: server functions get a Sentry span (no-op when Sentry is
  // uninitialized, dev without VITE_SENTRY_DSN). Named import per the repo
  // Biome rule (no namespace imports).
  return startSpan({ name: 'GET /api/v1/branches' }, async () => {
    return getApiClient().branches.list();
  });
});

// Both public auth routes need the same answers on SSR and client navigations.
// Only the presentation decisions cross the server boundary, never the env.
export const getLoginUi = createServerFn({ method: 'GET' }).handler(async () => {
  return startSpan({ name: 'auth login UI' }, () => ({
    readBranding: preLoginBrandingReadAllowed(process.env.ENVIRONMENT),
    passwordReset: passwordResetUiState(!isMailDisabledFlag(process.env.APP_MAIL_ENABLED)),
  }));
});

// The Site tab's singleton read: public on legacy deployments, session-scoped
// on private targets where the logo must resolve at the Admin origin.
export const getSiteSettings = createServerFn({ method: 'GET' }).handler(async () => {
  return startSpan({ name: 'GET /api/v1/site-settings' }, async () => {
    const cookie = getRequestHeaders().get('cookie');
    return loadAdminSiteSettings({
      environment: process.env.ENVIRONMENT,
      hasSessionCookie:
        typeof cookie === 'string' &&
        /(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=/.test(cookie),
      readPublic: () => getApiClient().siteSettings.get(),
      readStaff: () => getSessionScopedApiClient(cookie).admin.siteSettings.get(),
    });
  });
});
