import type { SaveSiteSettingsInput, SiteSettings } from '@sevendays/types';
import { z } from 'zod';

// The site-settings editor seam (M7 #215, the light-entity-state pattern):
// the whole Site tab is one full-object editor over the singleton, state
// in (strings; '' = unset), the tri-state logo key, and the two
// client-side format pre-flights mirroring the API schema (the 400's
// field details land inline through fieldErrorsFromDetails).

// The Site tab's responsive layout vocabulary (#356, Item 5 of the
// pre-handover polish spec): below `sm` each field row stacks (label above
// a full-width control) and the cards tighten their inset/gaps; from `sm`
// up the fixed 10rem right-aligned label column and the desktop card
// spacing token are restored unchanged. The error and logo constants are
// layout modifiers only; the component keeps the surrounding typography
// and flex styles around them.
export const SITE_TAB_ROW_CLASSES =
  'grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-[10rem_1fr] sm:items-center';
export const SITE_TAB_ROW_LABEL_CLASSES = 'text-muted-foreground text-left text-xs sm:text-right';
export const SITE_TAB_FIELD_ERROR_CLASSES = 'sm:col-start-2';
export const SITE_TAB_STACK_CLASSES = 'space-y-4 sm:space-y-6';
export const SITE_TAB_CARD_CLASSES = 'py-4 sm:py-(--card-spacing)';
export const SITE_TAB_CARD_CONTENT_CLASSES = 'space-y-1.5 px-4 sm:px-(--card-spacing)';
export const SITE_TAB_LOGO_ROW_CLASSES = 'flex-wrap sm:flex-nowrap';

/** The 24 free-text fields, in wire order, the keyed list both builders walk. */
const TEXT_FIELDS = [
  'brandName',
  'brandTagline',
  'homeTitle',
  'homeDescription',
  'packagesTitle',
  'packagesDescription',
  'branchesTitle',
  'branchesDescription',
  'servicesTitle',
  'servicesDescription',
  'aboutTitle',
  'aboutDescription',
  'aboutStory',
  'kickerGallery',
  'kickerPackages',
  'kickerServices',
  'kickerTestimonials',
  'socialInstagram',
  'socialFacebook',
  'socialTiktok',
  'bannerTitle',
  'bannerBody',
  'contactEmail',
  'contactPhone',
] as const;

type SiteSettingsTextField = (typeof TEXT_FIELDS)[number];

export type SiteSettingsFieldErrors = { [field: string]: string };

/**
 * The editor's whole state: every text field as an input string ('' =
 * unset → null on save), the banner switch, and the three-state logo
 * encoding (the #214 cover law): `logoImageUrl` is the read's resolved
 * logo (preview fallback), `undefined` = unchanged (absent from the PUT),
 * `null` = clear, string = a fresh staging key (ADR-0019) to bind on the
 * next save.
 */
export interface SiteSettingsEditorState {
  brandName: string;
  brandTagline: string;
  homeTitle: string;
  homeDescription: string;
  packagesTitle: string;
  packagesDescription: string;
  branchesTitle: string;
  branchesDescription: string;
  servicesTitle: string;
  servicesDescription: string;
  aboutTitle: string;
  aboutDescription: string;
  aboutStory: string;
  kickerGallery: string;
  kickerPackages: string;
  kickerServices: string;
  kickerTestimonials: string;
  socialInstagram: string;
  socialFacebook: string;
  socialTiktok: string;
  bannerTitle: string;
  bannerBody: string;
  contactEmail: string;
  contactPhone: string;
  bannerIsActive: boolean;
  logoImageUrl: string | null;
  logoImageKey: string | null | undefined;
}

/** `#215 seam: read → editor state`. Nulls become ''; `logoImageKey`
 * starts `undefined`, a read never echoes keys, so the logo is unchanged
 * until the editor says otherwise. */
export function siteSettingsStateFromRead(read: SiteSettings): SiteSettingsEditorState {
  const state = {
    bannerIsActive: read.bannerIsActive,
    logoImageUrl: read.logoImageUrl,
    logoImageKey: undefined,
  } as SiteSettingsEditorState;
  for (const field of TEXT_FIELDS) {
    state[field] = read[field] ?? '';
  }
  return state;
}

/** `#215 seam: state → the full-object PUT body`. Text: trimmed, '' →
 * null (unset → default). The logo's tri-state rides the same encoding as
 * the branch/packages covers. */
export function buildSiteSettingsSavePayload(
  state: SiteSettingsEditorState
): SaveSiteSettingsInput {
  const payload = {
    bannerIsActive: state.bannerIsActive,
  } as SaveSiteSettingsInput;
  for (const field of TEXT_FIELDS) {
    const value = state[field].trim();
    payload[field] = value === '' ? null : value;
  }
  if (state.logoImageKey !== undefined) {
    payload.logoImageKey = state.logoImageKey;
  }
  return payload;
}

/**
 * #394: effective dirty comparison for the Site editor. Two states are the
 * same draft when their Save payloads are identical: trimmed text ('' and
 * all-whitespace both become null), the banner switch, and the logo
 * tri-state (absent key = keep, null = explicit remove, string = staged
 * replace). Transient upload progress is unfinished work tracked separately
 * by the editor, never part of this comparison.
 */
export function isSiteSettingsDirty(
  draft: SiteSettingsEditorState,
  baseline: SiteSettingsEditorState
): boolean {
  const draftPayload = buildSiteSettingsSavePayload(draft);
  const baselinePayload = buildSiteSettingsSavePayload(baseline);
  if (draftPayload.bannerIsActive !== baselinePayload.bannerIsActive) {
    return true;
  }
  for (const field of TEXT_FIELDS) {
    if (draftPayload[field] !== baselinePayload[field]) {
      return true;
    }
  }
  const draftHasLogoKey = 'logoImageKey' in draftPayload;
  const baselineHasLogoKey = 'logoImageKey' in baselinePayload;
  if (draftHasLogoKey !== baselineHasLogoKey) {
    return true;
  }
  return draftHasLogoKey && draftPayload.logoImageKey !== baselinePayload.logoImageKey;
}

/** The two format pre-flights the API schema enforces (socials are URLs,
 * contact is an email), surfaced inline BEFORE the save; everything else
 * (length caps) the API owns, its 400 details landing via
 * fieldErrorsFromDetails. */
export function validateSiteSettingsState(state: SiteSettingsEditorState): SiteSettingsFieldErrors {
  const errors: SiteSettingsFieldErrors = {};
  for (const field of ['socialInstagram', 'socialFacebook', 'socialTiktok'] as const) {
    const value = state[field].trim();
    if (value !== '' && !z.url().safeParse(value).success) {
      errors[field] = 'Enter a full URL (https://…).';
    }
  }
  const email = state.contactEmail.trim();
  if (email !== '' && !z.email().safeParse(email).success) {
    errors.contactEmail = 'Enter a valid email address.';
  }
  return errors;
}

/** The API's 400 field details → inline per-field errors (the
 * result-valued server fn carries `details?: unknown` across the RPC
 * boundary; this is the whole mapping). */
export function fieldErrorsFromDetails(details: unknown): SiteSettingsFieldErrors {
  if (!Array.isArray(details)) return {};
  const errors: SiteSettingsFieldErrors = {};
  for (const detail of details) {
    if (
      detail &&
      typeof detail === 'object' &&
      'path' in detail &&
      'message' in detail &&
      typeof detail.message === 'string'
    ) {
      const first = Array.isArray(detail.path) ? detail.path[0] : undefined;
      if (typeof first === 'string') {
        errors[first] = detail.message;
      }
    }
  }
  return errors;
}

/** #377: split one error map for the Site tab. Every TEXT_FIELDS member with
 * an inline message slot stays there; aboutStory (no inline error paragraph)
 * and every nonmember (logo, banner, unknown server paths) go to the
 * accessible summary. */
export function partitionSiteFieldErrors(errors: SiteSettingsFieldErrors): {
  byField: Partial<Record<SiteSettingsTextField, string>>;
  unrendered: ReadonlyArray<readonly [string, string]>;
} {
  const byField: Partial<Record<SiteSettingsTextField, string>> = {};
  const unrendered: [string, string][] = [];
  for (const [field, message] of Object.entries(errors)) {
    if (field !== 'aboutStory' && TEXT_FIELDS.includes(field as SiteSettingsTextField)) {
      byField[field as SiteSettingsTextField] = message;
    } else {
      unrendered.push([field, message]);
    }
  }
  return { byField, unrendered };
}
