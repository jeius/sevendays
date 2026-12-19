import { siteSettingsSchema } from '@sevendays/types';
import { describe, expect, it } from 'vitest';
// biome-ignore lint/performance/noNamespaceImport: the plan pins the `seam.*` namespace handle (the light-entity-state suite's pattern)
import * as seam from './site-settings-state';
import {
  SITE_TAB_CARD_CLASSES,
  SITE_TAB_CARD_CONTENT_CLASSES,
  SITE_TAB_FIELD_ERROR_CLASSES,
  SITE_TAB_LOGO_ROW_CLASSES,
  SITE_TAB_ROW_CLASSES,
  SITE_TAB_ROW_LABEL_CLASSES,
  SITE_TAB_STACK_CLASSES,
} from './site-settings-state';

const read = siteSettingsSchema.parse({
  brandName: 'Sevendays Studio',
  brandTagline: null,
  logoImageUrl: 'https://pub-test.r2.dev/brand/00000000-0000-4000-8000-000000000001.jpg',
  homeTitle: 'Three branches. One standard of light.',
  homeDescription: null,
  packagesTitle: 'Packages',
  packagesDescription: null,
  branchesTitle: 'Branches',
  branchesDescription: null,
  servicesTitle: 'Services',
  servicesDescription: null,
  aboutTitle: 'About',
  aboutDescription: null,
  aboutStory: 'Line one.\n\nLine two.',
  kickerGallery: null,
  kickerPackages: null,
  kickerServices: null,
  kickerTestimonials: null,
  socialInstagram: null,
  socialFacebook: null,
  socialTiktok: null,
  bannerTitle: null,
  bannerBody: null,
  bannerIsActive: false,
  contactEmail: null,
  contactPhone: null,
});

describe('siteSettingsStateFromRead (read → editor state)', () => {
  it('nulls become empty strings; set values pass through; the logo key starts undefined (a read never echoes keys)', () => {
    const state = seam.siteSettingsStateFromRead(read);
    expect(state.brandName).toBe('Sevendays Studio');
    expect(state.brandTagline).toBe('');
    expect(state.aboutStory).toBe('Line one.\n\nLine two.');
    expect(state.bannerIsActive).toBe(false);
    expect(state.logoImageUrl).toBe(
      'https://pub-test.r2.dev/brand/00000000-0000-4000-8000-000000000001.jpg'
    );
    expect(state.logoImageKey).toBeUndefined();
  });
});

describe('buildSiteSettingsSavePayload (state → the full-object PUT body)', () => {
  it('empty strings map to null across every text field (unset = default), bannerIsActive carries', () => {
    const state = seam.siteSettingsStateFromRead(read);
    const payload = seam.buildSiteSettingsSavePayload({ ...state, brandName: '' });
    expect(payload.brandName).toBeNull();
    expect(payload.homeTitle).toBe('Three branches. One standard of light.');
    expect(payload.bannerIsActive).toBe(false);
  });

  it('values pass through with ends trimmed and interior newlines preserved (newlines = paragraphs)', () => {
    const payload = seam.buildSiteSettingsSavePayload({
      ...seam.siteSettingsStateFromRead(read),
      aboutStory: '  Line one.\n\nLine two.  ',
      contactPhone: ' +63 917 000 0000 ',
    });
    expect(payload.aboutStory).toBe('Line one.\n\nLine two.');
    expect(payload.contactPhone).toBe('+63 917 000 0000');
  });

  it('the logo tri-state: undefined = property ABSENT, null = explicit clear, staging string = bind', () => {
    const state = seam.siteSettingsStateFromRead(read);
    expect('logoImageKey' in seam.buildSiteSettingsSavePayload(state)).toBe(false);
    expect(
      seam.buildSiteSettingsSavePayload({ ...state, logoImageKey: null }).logoImageKey
    ).toBeNull();
    expect(
      seam.buildSiteSettingsSavePayload({
        ...state,
        logoImageKey: 'tmp/00000000-0000-4000-8000-000000000002.jpg',
      }).logoImageKey
    ).toBe('tmp/00000000-0000-4000-8000-000000000002.jpg');
  });
});

describe('isSiteSettingsDirty (effective Save payload vs baseline)', () => {
  const base = seam.siteSettingsStateFromRead(read);

  it('Site returns to clean', () => {
    expect(seam.isSiteSettingsDirty({ ...base }, base)).toBe(false);

    const dirty = { ...base, bannerIsActive: !base.bannerIsActive };
    expect(seam.isSiteSettingsDirty(dirty, base)).toBe(true);

    expect(seam.isSiteSettingsDirty({ ...dirty, bannerIsActive: base.bannerIsActive }, base)).toBe(
      false
    );
    // Effective values: trailing input whitespace is trimmed on save, and
    // an all-whitespace value is the same unset value as the blank baseline.
    expect(seam.isSiteSettingsDirty({ ...base, brandName: 'Sevendays Studio  ' }, base)).toBe(
      false
    );
    expect(
      seam.isSiteSettingsDirty({ ...base, brandTagline: '   ' }, { ...base, brandTagline: '' })
    ).toBe(false);
  });

  it('a staged logo key or explicit removal differs from omitted logoImageKey', () => {
    expect(seam.isSiteSettingsDirty({ ...base, logoImageKey: undefined }, base)).toBe(false);
    expect(
      seam.isSiteSettingsDirty(
        { ...base, logoImageKey: 'tmp/00000000-0000-4000-8000-000000000002.jpg' },
        base
      )
    ).toBe(true);
    expect(seam.isSiteSettingsDirty({ ...base, logoImageKey: null }, base)).toBe(true);
    // A staged key already held by the baseline is the keep state, clean.
    expect(
      seam.isSiteSettingsDirty(
        { ...base, logoImageKey: 'tmp/00000000-0000-4000-8000-000000000002.jpg' },
        { ...base, logoImageKey: 'tmp/00000000-0000-4000-8000-000000000002.jpg' }
      )
    ).toBe(false);
  });
});

describe('validateSiteSettingsState (the client-side pre-flight, mirroring the schema)', () => {
  it('a non-URL social value and a non-email contact get their field errors; valid state is clean', () => {
    const state = seam.siteSettingsStateFromRead(read);
    const bad = seam.validateSiteSettingsState({
      ...state,
      socialInstagram: 'instagram.com/sevendays',
      contactEmail: 'not-an-email',
    });
    expect(bad.socialInstagram).toBe('Enter a full URL (https://…).');
    expect(bad.contactEmail).toBe('Enter a valid email address.');
    expect(seam.validateSiteSettingsState(state)).toEqual({});
    // Empty values are unset, not invalid, no errors for blanks.
    expect(
      seam.validateSiteSettingsState({ ...state, socialInstagram: '', contactEmail: '' })
    ).toEqual({});
  });
});

describe('fieldErrorsFromDetails (the API 400 → inline field errors)', () => {
  it('maps {path, message} details onto their first path segment', () => {
    expect(
      seam.fieldErrorsFromDetails([
        { path: ['logoImageKey'], message: 'no object at the staging key' },
      ])
    ).toEqual({ logoImageKey: 'no object at the staging key' });
    expect(seam.fieldErrorsFromDetails(undefined)).toEqual({});
  });
});

describe('partitionSiteFieldErrors (inline vs summary-only messages)', () => {
  it('keeps text and icon messages inline, with no duplicate summary entry', () => {
    const errors = {
      brandName: 'Brand',
      contactEmail: 'Email',
      aboutStory: 'Story',
      logoImageKey: 'Logo',
    };
    expect(seam.partitionSiteFieldErrors(errors)).toEqual({
      byField: { brandName: 'Brand', contactEmail: 'Email' },
      unrendered: [
        ['aboutStory', 'Story'],
        ['logoImageKey', 'Logo'],
      ],
    });
  });

  it('retains non-text and unknown messages without inventing controls', () => {
    expect(
      seam.partitionSiteFieldErrors({ bannerIsActive: 'Banner', future: 'Other' }).unrendered
    ).toEqual([
      ['bannerIsActive', 'Banner'],
      ['future', 'Other'],
    ]);
    expect(seam.partitionSiteFieldErrors({})).toEqual({ byField: {}, unrendered: [] });
  });
});

describe('site tab mobile vocabulary (#356)', () => {
  it('stacks settings rows below sm and restores the fixed label column at sm', () => {
    expect(SITE_TAB_ROW_CLASSES).toBe(
      'grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-[10rem_1fr] sm:items-center'
    );
    expect(SITE_TAB_ROW_LABEL_CLASSES).toBe(
      'text-muted-foreground text-left text-xs sm:text-right'
    );
  });

  it('places field errors in the second column only at sm and above', () => {
    expect(SITE_TAB_FIELD_ERROR_CLASSES).toBe('sm:col-start-2');
  });

  it('tightens card spacing below sm without replacing the desktop card token', () => {
    expect(SITE_TAB_STACK_CLASSES).toBe('space-y-4 sm:space-y-6');
    expect(SITE_TAB_CARD_CLASSES).toBe('py-4 sm:py-(--card-spacing)');
    expect(SITE_TAB_CARD_CONTENT_CLASSES).toBe('space-y-1.5 px-4 sm:px-(--card-spacing)');
  });

  it('allows the inner logo controls to wrap only below sm', () => {
    expect(SITE_TAB_LOGO_ROW_CLASSES).toBe('flex-wrap sm:flex-nowrap');
  });
});
