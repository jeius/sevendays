import { EMPTY_SITE_SETTINGS, type SiteSettings } from '@sevendays/types';
import { adminRuntimeMode } from './runtime-mode';

export interface LoadAdminSiteSettingsInput {
  environment: string | undefined;
  hasSessionCookie: boolean;
  readPublic: () => Promise<SiteSettings>;
  readStaff: () => Promise<SiteSettings>;
}

/**
 * #445 Task 2: private targets read the singleton through the staff-session
 * admin surface after authentication, and render the local fallback before
 * staff authentication (no public settings read, no cross-origin logo).
 * Legacy/local retains its existing public read.
 */
export async function loadAdminSiteSettings(
  input: LoadAdminSiteSettingsInput
): Promise<SiteSettings> {
  if (adminRuntimeMode(input.environment) === 'local') {
    return input.readPublic();
  }
  if (!input.hasSessionCookie) {
    return EMPTY_SITE_SETTINGS;
  }
  return input.readStaff();
}
