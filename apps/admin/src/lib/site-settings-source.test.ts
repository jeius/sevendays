import type { SiteSettings } from '@sevendays/types';
import { EMPTY_SITE_SETTINGS, SITE_SETTINGS_DEFAULTS } from '@sevendays/types';
import { describe, expect, it, vi } from 'vitest';
import { loadAdminSiteSettings } from './site-settings-source';

const saved = { ...SITE_SETTINGS_DEFAULTS, brandName: 'Studio Saved' } as SiteSettings;

describe('loadAdminSiteSettings (#445 Task 2 pre-login private fallback)', () => {
  it('serves the local fallback in a private environment before staff authentication (no public read or logo)', async () => {
    const readPublic = vi.fn(async () => saved);
    const readStaff = vi.fn(async () => saved);
    const result = await loadAdminSiteSettings({
      environment: 'development',
      hasSessionCookie: false,
      readPublic,
      readStaff,
    });
    expect(result).toEqual(EMPTY_SITE_SETTINGS);
    expect(result.logoImageUrl).toBeNull();
    expect(readPublic).not.toHaveBeenCalled();
    expect(readStaff).not.toHaveBeenCalled();
  });

  it('uses the session-scoped admin read after staff authentication in a private environment', async () => {
    const readPublic = vi.fn(async () => saved);
    const readStaff = vi.fn(async () => saved);
    const result = await loadAdminSiteSettings({
      environment: 'v1-staging',
      hasSessionCookie: true,
      readPublic,
      readStaff,
    });
    expect(result).toEqual(saved);
    expect(readPublic).not.toHaveBeenCalled();
    expect(readStaff).toHaveBeenCalledTimes(1);
  });

  it('preserves the public settings read in legacy/local mode', async () => {
    const readPublic = vi.fn(async () => saved);
    const readStaff = vi.fn(async () => saved);
    const result = await loadAdminSiteSettings({
      environment: undefined,
      hasSessionCookie: false,
      readPublic,
      readStaff,
    });
    expect(result).toEqual(saved);
    expect(readPublic).toHaveBeenCalledTimes(1);
    expect(readStaff).not.toHaveBeenCalled();
  });
});
