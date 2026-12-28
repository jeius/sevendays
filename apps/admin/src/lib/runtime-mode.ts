// #445 Task 2: the admin Worker's deployed private-target vocabulary. Only
// the two explicit deployed environment names are private targets; an unset
// environment or the historical `dev`/`teaser`/`v1` values stay legacy/local.
// Worker names or origins (`sevendays-dev-*`) NEVER select local mode.
export type AdminRuntimeMode = 'local' | 'private';

export function isPrivateTargetEnvironment(environment: string | undefined): boolean {
  return environment === 'development' || environment === 'v1-staging';
}

export function adminRuntimeMode(environment: string | undefined): AdminRuntimeMode {
  return isPrivateTargetEnvironment(environment) ? 'private' : 'local';
}

/** Legacy/local login keeps the public settings read; private targets use the local fallback pre-login. */
export function preLoginBrandingReadAllowed(environment: string | undefined): boolean {
  return adminRuntimeMode(environment) === 'local';
}

/**
 * Deployed builds always use the API service binding (ADR-0016); the Vite
 * dev server keeps the API_URL network path. A deployed sevendays-dev-*
 * fixture has buildDev=false and therefore uses the binding, never local mode.
 */
export function usesAdminServiceBinding(buildDev: boolean | undefined): boolean {
  return !buildDev;
}
