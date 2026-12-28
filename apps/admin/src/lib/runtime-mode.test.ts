import { describe, expect, it } from 'vitest';
import {
  adminRuntimeMode,
  isPrivateTargetEnvironment,
  preLoginBrandingReadAllowed,
  usesAdminServiceBinding,
} from './runtime-mode';

describe('admin runtime mode (#445 Task 2)', () => {
  it('classifies only the two deployed private environments as private targets', () => {
    expect(isPrivateTargetEnvironment('development')).toBe(true);
    expect(isPrivateTargetEnvironment('v1-staging')).toBe(true);
    expect(isPrivateTargetEnvironment(undefined)).toBe(false);
    expect(isPrivateTargetEnvironment('dev')).toBe(false);
    expect(isPrivateTargetEnvironment('teaser')).toBe(false);
    expect(isPrivateTargetEnvironment('v1')).toBe(false);
    expect(isPrivateTargetEnvironment('')).toBe(false);
  });

  it('a deployed sevendays-dev-* fixture uses deployed security settings and the API binding, not local mode', () => {
    const deployedDevelopment = {
      environment: 'development',
      origin: 'https://sevendays-dev-admin.sevendays-nonprod.workers.dev',
      buildDev: false,
    };
    expect(adminRuntimeMode(deployedDevelopment.environment)).toBe('private');
    expect(preLoginBrandingReadAllowed(deployedDevelopment.environment)).toBe(false);
    expect(usesAdminServiceBinding(deployedDevelopment.buildDev)).toBe(true);
    // Local dev keeps the legacy local mode and direct API_URL path.
    expect(adminRuntimeMode(undefined)).toBe('local');
    expect(preLoginBrandingReadAllowed(undefined)).toBe(true);
    expect(usesAdminServiceBinding(true)).toBe(false);
  });
});
