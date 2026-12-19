// The Site tab (M7 #215, moved verbatim at #221 when the Settings screen
// became the three-tab strip): the all-staff singleton editor, ONE
// full-object save, unset fields fall back to the defaults pinned in
// packages/types. The Save button moved from the screen header to this
// tab's footer when the header stopped being Site-only; its shape is
// the #215 build's plus #242's pending vocabulary on the footer Save.
import type {
  MediaPresignRequest,
  MediaPresignResponse,
  SaveSiteSettingsInput,
  SiteSettings,
} from '@sevendays/types';
import { SITE_SETTINGS_DEFAULTS } from '@sevendays/types';
import {
  FacebookIcon,
  GmailIcon,
  InstagramIcon,
  TiktokIcon,
} from '@sevendays/ui/components/brand-icons';
import { Button } from '@sevendays/ui/components/button';
import { Card, CardContent } from '@sevendays/ui/components/card';
import { Checkbox } from '@sevendays/ui/components/checkbox';
import { Input } from '@sevendays/ui/components/input';
import { Skeleton } from '@sevendays/ui/components/skeleton';
import { toast } from '@sevendays/ui/components/sonner';
import { Textarea } from '@sevendays/ui/components/textarea';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'lucide-react';
import {
  type ComponentType,
  type ReactNode,
  type SVGProps,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { QUERY_ERROR_LINE, QueryErrorState } from '#/components/cms/shared';
import { SECTION_FEEDBACK_ID, SectionActions } from '#/components/settings/SectionActions';
import { presignAdminCoverUpload, saveAdminSiteSettings } from '#/lib/admin.functions';
import { siteSettingsQuery } from '#/lib/cms-queries';
import { type CoverUploadStatus, uploadCover } from '#/lib/cover-upload';
import {
  buildSiteSettingsSavePayload,
  fieldErrorsFromDetails,
  isSiteSettingsDirty,
  partitionSiteFieldErrors,
  SITE_TAB_CARD_CLASSES,
  SITE_TAB_CARD_CONTENT_CLASSES,
  SITE_TAB_FIELD_ERROR_CLASSES,
  SITE_TAB_LOGO_ROW_CLASSES,
  SITE_TAB_ROW_CLASSES,
  SITE_TAB_ROW_LABEL_CLASSES,
  SITE_TAB_STACK_CLASSES,
  type SiteSettingsEditorState,
  type SiteSettingsFieldErrors,
  siteSettingsStateFromRead,
  validateSiteSettingsState,
} from '#/lib/site-settings-state';

// The keyed field lists the Cards walk (wire-order; keys are the seam's).
type TextKeys = {
  [K in keyof SiteSettingsEditorState]: SiteSettingsEditorState[K] extends string ? K : never;
}[keyof SiteSettingsEditorState];

const PAGE_SECTIONS: { title: string; fields: { key: TextKeys; label: string }[] }[] = [
  {
    title: 'Home',
    fields: [
      { key: 'homeTitle', label: 'Headline' },
      { key: 'homeDescription', label: 'Blurb' },
    ],
  },
  {
    title: 'Packages',
    fields: [
      { key: 'packagesTitle', label: 'Title' },
      { key: 'packagesDescription', label: 'Description' },
    ],
  },
  {
    title: 'Branches',
    fields: [
      { key: 'branchesTitle', label: 'Title' },
      { key: 'branchesDescription', label: 'Description' },
    ],
  },
  {
    title: 'Services',
    fields: [
      { key: 'servicesTitle', label: 'Title' },
      { key: 'servicesDescription', label: 'Description' },
    ],
  },
  {
    title: 'About',
    fields: [
      { key: 'aboutTitle', label: 'Title' },
      { key: 'aboutDescription', label: 'Description' },
    ],
  },
];

const KICKER_FIELDS: { key: TextKeys; label: string }[] = [
  { key: 'kickerGallery', label: 'Gallery kicker' },
  { key: 'kickerPackages', label: 'Featured packages kicker' },
  { key: 'kickerServices', label: 'Services kicker' },
  { key: 'kickerTestimonials', label: 'Testimonials kicker' },
];

const ICON_FIELDS: {
  key: TextKeys;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  placeholder?: string;
}[] = [
  { key: 'socialInstagram', label: 'Instagram URL', icon: InstagramIcon, placeholder: 'https://…' },
  { key: 'socialFacebook', label: 'Facebook URL', icon: FacebookIcon, placeholder: 'https://…' },
  { key: 'socialTiktok', label: 'TikTok URL', icon: TiktokIcon, placeholder: 'https://…' },
  { key: 'contactEmail', label: 'Studio email', icon: GmailIcon },
];

const SUMMARY_ERROR_LABELS = new Map<string, string>([
  ['aboutStory', 'About story'],
  ['logoImageKey', 'Logo'],
  ['bannerIsActive', 'Banner active'],
]);

// The compact row (the ruled variant C): from `sm` up the label is
// right-aligned in a 10rem column and the control fills the rest; below
// `sm` the row stacks, label above a full-width control (#356). No
// per-field hints.
function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className={SITE_TAB_ROW_CLASSES}>
      <span className={SITE_TAB_ROW_LABEL_CLASSES}>{label}</span>
      {children}
    </div>
  );
}

export function SiteTab() {
  const queryClient = useQueryClient();
  const { data: settings, isPending, isError, refetch } = useQuery(siteSettingsQuery.all());
  const [editorState, setEditorState] = useState<SiteSettingsEditorState | null>(null);
  // #394: the baseline the draft is diffed against is separate from the
  // newest successful read (`settings`). A read that lands while the draft
  // is dirty never advances either one; Discard rebuilds from the newest
  // read instead.
  const [baseline, setBaseline] = useState<SiteSettingsEditorState | null>(null);
  const [appliedSettings, setAppliedSettings] = useState<SiteSettings | null>(null);
  const [fieldErrors, setFieldErrors] = useState<SiteSettingsFieldErrors>({});
  const fieldIdPrefix = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const errorFocusPendingRef = useRef(false);

  function reportFieldErrors(errors: SiteSettingsFieldErrors): void {
    errorFocusPendingRef.current = Object.keys(errors).length > 0;
    setFieldErrors(errors);
  }

  function clearFieldErrors() {
    errorFocusPendingRef.current = false;
    setFieldErrors({});
  }

  // The logo loop (M7 #215, the #214 Cover card ported to the 'site-logo'
  // purpose): presign → XHR PUT → the staging key rides the NEXT save.
  const [logoStatus, setLogoStatus] = useState<CoverUploadStatus>({ phase: 'idle' });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewUrlRef = useRef<string | null>(null);
  const logoUploadControllerRef = useRef<AbortController | null>(null);
  const logoUploadGenerationRef = useRef(0);
  const logoUploading = logoStatus.phase === 'presigning' || logoStatus.phase === 'uploading';
  const siteDirty = editorState && baseline ? isSiteSettingsDirty(editorState, baseline) : false;

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  // Seed the editor and its baseline once the read lands. A clean draft may
  // follow a newer successful read; a dirty draft (or unfinished logo work)
  // never does. The comparison is against `appliedSettings`, not the
  // baseline, so a deferred newer read is applied once the draft is clean.
  const latestSavedState = settings ? siteSettingsStateFromRead(settings) : null;
  if (settings && latestSavedState && editorState === null) {
    setEditorState(latestSavedState);
    setBaseline(latestSavedState);
    setAppliedSettings(settings);
  } else if (settings && latestSavedState && editorState && baseline) {
    if (settings !== appliedSettings && !logoUploading && !siteDirty) {
      setEditorState(latestSavedState);
      setBaseline(latestSavedState);
      setAppliedSettings(settings);
      clearFieldErrors();
    }
  }

  // Retire only the changed field's previous error; the next validation or
  // server response replaces the whole map.
  function retireFieldError(key: string) {
    setFieldErrors((prev) => {
      if (!Object.hasOwn(prev, key)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function presign(req: MediaPresignRequest): Promise<MediaPresignResponse> {
    const result = await presignAdminCoverUpload({ data: req });
    if (!result.ok) {
      throw new Error(result.message);
    }
    return result.data;
  }

  function handleLogoStatus(generation: number, next: CoverUploadStatus) {
    if (logoUploadGenerationRef.current !== generation) {
      // Discard (or another upload) invalidated this generation: a late
      // bound callback must never resurrect the discarded logo, and its
      // local preview is released on sight.
      if (next.phase === 'bound') {
        URL.revokeObjectURL(next.previewUrl);
      }
      return;
    }
    if (next.phase === 'bound' || next.phase === 'failed' || next.phase === 'idle') {
      logoUploadControllerRef.current = null;
    }
    setLogoStatus(next);
    if (next.phase === 'bound') {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
      previewUrlRef.current = next.previewUrl;
      retireFieldError('logoImageKey');
      setEditorState((prev) => (prev ? { ...prev, logoImageKey: next.stagingKey } : prev));
    }
  }

  async function startLogoUpload(file: File) {
    const generation = ++logoUploadGenerationRef.current;
    logoUploadControllerRef.current?.abort();
    const controller = new AbortController();
    logoUploadControllerRef.current = controller;
    try {
      await uploadCover(
        file,
        presign,
        (status) => handleLogoStatus(generation, status),
        'site-logo',
        controller.signal
      );
    } catch {
      // XHR error/abort already emitted `failed` through onStatus.
    } finally {
      if (logoUploadControllerRef.current === controller) {
        logoUploadControllerRef.current = null;
      }
    }
  }

  function removeLogo() {
    logoUploadGenerationRef.current += 1;
    logoUploadControllerRef.current?.abort();
    logoUploadControllerRef.current = null;
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setLogoStatus({ phase: 'idle' });
    retireFieldError('logoImageKey');
    // Three-state encoding: null = explicit clear on the next save.
    setEditorState((prev) => (prev ? { ...prev, logoImageKey: null } : prev));
  }

  const saveRequestedRef = useRef(false);
  const save = useMutation({
    mutationFn: (payload: SaveSiteSettingsInput) => saveAdminSiteSettings({ data: payload }),
    onSuccess: async (result) => {
      if (result.ok) {
        // Cancel an in-flight read BEFORE installing the Save response: an
        // older GET must never overwrite the just-saved values.
        await queryClient.cancelQueries({ queryKey: siteSettingsQuery.all().queryKey });
        queryClient.setQueryData(siteSettingsQuery.all().queryKey, result.data);
        // Seed BOTH the draft and its baseline from the save response: the
        // tri-state resets to unchanged and a just-bound logo previews from
        // its stored URL.
        const next = siteSettingsStateFromRead(result.data);
        setEditorState(next);
        setBaseline(next);
        setAppliedSettings(result.data);
        clearFieldErrors();
        setLogoStatus({ phase: 'idle' });
        if (previewUrlRef.current) {
          URL.revokeObjectURL(previewUrlRef.current);
          previewUrlRef.current = null;
        }
        toast.success('Saved.', { id: SECTION_FEEDBACK_ID.Site });
      } else {
        // Failure retains the inputs and surfaces the API's field details.
        reportFieldErrors(fieldErrorsFromDetails(result.details));
        toast.error(result.message, { id: SECTION_FEEDBACK_ID.Site });
      }
    },
    onError: (error) => {
      toast.error(error.message, { id: SECTION_FEEDBACK_ID.Site });
    },
    onSettled: () => {
      saveRequestedRef.current = false;
    },
  });
  const saving = save.isPending;

  // Deliver one focus pass after the failed Save's errors render and its
  // controls are enabled. Targets are scoped to the Site section and walked
  // in DOM order, never the error map's key order.
  useEffect(() => {
    if (!errorFocusPendingRef.current || save.isPending) {
      return;
    }
    errorFocusPendingRef.current = false;
    if (Object.keys(fieldErrors).length === 0) {
      return;
    }
    const section = sectionRef.current;
    if (!section) {
      return;
    }
    const inlineTarget = Array.from(
      section.querySelectorAll<HTMLElement>('[data-site-inline-error]')
    ).find((node) => !node.hasAttribute('disabled'));
    const target = inlineTarget ?? section.querySelector<HTMLElement>('[data-site-error-summary]');
    target?.focus();
  }, [fieldErrors, save.isPending]);

  if (isError && editorState === null) {
    return (
      <div className='space-y-6'>
        <QueryErrorState line={QUERY_ERROR_LINE} onRetry={() => void refetch()} />
      </div>
    );
  }

  if (isPending || editorState === null || baseline === null) {
    return (
      <div className='space-y-4'>
        <Skeleton className='h-40 w-full' />
        <Skeleton className='h-64 w-full' />
        <Skeleton className='h-40 w-full' />
      </div>
    );
  }

  const { byField, unrendered } = partitionSiteFieldErrors(fieldErrors);
  const aboutStoryError = unrendered.find(([key]) => key === 'aboutStory')?.[1];
  const errorIdFor = (field: string) => `${fieldIdPrefix}-${field}-error`;
  const summaryTitleId = `${fieldIdPrefix}-summary-title`;
  const summaryListId = `${fieldIdPrefix}-summary-list`;

  function setField(key: TextKeys, value: string) {
    retireFieldError(key);
    setEditorState((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  // Arrow consts (not hoisted fn declarations): created after the early
  // returns, so `editorState`'s non-null narrowing holds inside them.
  const textField = (key: TextKeys, label: string, placeholder?: string) => {
    const error = byField[key];
    const errorId = errorIdFor(key);
    return (
      <Row key={key} label={label}>
        <Input
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          data-site-inline-error={error ? '' : undefined}
          className='h-8 scroll-mt-44 text-sm'
          value={editorState[key]}
          placeholder={placeholder}
          disabled={saving}
          onChange={(e) => setField(key, e.target.value)}
        />
        {error ? (
          <p id={errorId} className={`${SITE_TAB_FIELD_ERROR_CLASSES} text-destructive text-xs`}>
            {error}
          </p>
        ) : null}
      </Row>
    );
  };

  const iconTextField = (
    key: TextKeys,
    label: string,
    Icon: ComponentType<SVGProps<SVGSVGElement>>,
    placeholder?: string
  ) => {
    const error = byField[key];
    const errorId = errorIdFor(key);
    return (
      <Row
        key={key}
        label={
          <span className='inline-flex items-center gap-1.5'>
            <Icon className='size-3.5' />
            {label}
          </span>
        }
      >
        <Input
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          data-site-inline-error={error ? '' : undefined}
          className='h-8 scroll-mt-44 text-sm'
          value={editorState[key]}
          placeholder={placeholder}
          disabled={saving}
          onChange={(e) => setField(key, e.target.value)}
        />
        {error ? (
          <p id={errorId} className={`${SITE_TAB_FIELD_ERROR_CLASSES} text-destructive text-xs`}>
            {error}
          </p>
        ) : null}
      </Row>
    );
  };

  const handleSave = () => {
    // A double click can beat the disabled render: the synchronous guard
    // keeps one form submit to one PUT.
    if (saveRequestedRef.current || save.isPending || logoUploading) {
      return;
    }
    const errors = validateSiteSettingsState(editorState);
    reportFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      toast.error('Fix the highlighted fields.', { id: SECTION_FEEDBACK_ID.Site });
      return;
    }
    saveRequestedRef.current = true;
    save.mutate(buildSiteSettingsSavePayload(editorState));
  };

  const handleDiscard = () => {
    // Invalidate late upload callbacks BEFORE aborting, then release only
    // local previews and rebuild draft + baseline from the newest saved
    // Site read with the logo key omitted (a read never echoes keys).
    logoUploadGenerationRef.current += 1;
    logoUploadControllerRef.current?.abort();
    logoUploadControllerRef.current = null;
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setLogoStatus({ phase: 'idle' });
    clearFieldErrors();
    const latest = settings ? siteSettingsStateFromRead(settings) : baseline;
    setEditorState(latest);
    setBaseline(latest);
    setAppliedSettings(settings ?? null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <section
      ref={sectionRef}
      data-settings-section='site'
      aria-labelledby='site-section-heading'
      className={SITE_TAB_STACK_CLASSES}
    >
      <SectionActions
        title='Site'
        dirty={siteDirty || logoUploading}
        canSave={!logoUploading}
        saving={saving}
        onSave={handleSave}
        onDiscard={handleDiscard}
      />
      {unrendered.length > 0 ? (
        <div
          data-site-error-summary=''
          role='region'
          aria-labelledby={summaryTitleId}
          aria-describedby={summaryListId}
          tabIndex={-1}
          className='scroll-mt-44 space-y-1 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm'
        >
          <p id={summaryTitleId} className='font-medium text-destructive text-xs'>
            Fix the highlighted fields.
          </p>
          <ul id={summaryListId} className='list-disc space-y-0.5 pl-4 text-xs'>
            {unrendered.map(([key, message]) => {
              const label = SUMMARY_ERROR_LABELS.get(key);
              return (
                <li key={key}>
                  {label ? (
                    <>
                      <span className='font-medium'>{label}</span>{' '}
                    </>
                  ) : null}
                  <span id={errorIdFor(key)}>{message}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {isError ? (
        <div
          role='alert'
          className='flex flex-wrap items-center gap-2 rounded-lg bg-muted px-3 py-2 text-[13px] text-muted-foreground'
        >
          {QUERY_ERROR_LINE} Your Site edits are still here.
          <Button variant='outline' size='sm' type='button' onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : null}
      <Card className={SITE_TAB_CARD_CLASSES}>
        <CardContent className={SITE_TAB_CARD_CONTENT_CLASSES}>
          <h2 className='text-sm font-semibold'>Brand</h2>
          {textField('brandName', 'Brand name', SITE_SETTINGS_DEFAULTS.brandName ?? undefined)}
          {textField('brandTagline', 'Tagline', SITE_SETTINGS_DEFAULTS.brandTagline ?? undefined)}
          <Row label='Logo'>
            <div className={`flex items-center gap-2 ${SITE_TAB_LOGO_ROW_CLASSES}`}>
              {/* Preview precedence (the packages editor's law): a fresh bound
                  upload shows the local object URL; a pending removal shows the
                  placeholder; else the read's logoImageUrl; else the placeholder. */}
              {logoStatus.phase === 'bound' ? (
                <img
                  src={logoStatus.previewUrl}
                  alt={`${editorState.brandName || 'Studio'} logo`}
                  className='bg-muted grid size-10 place-items-center rounded-md object-contain p-1'
                />
              ) : editorState.logoImageKey === null ? (
                <div className='bg-muted text-muted-foreground grid size-10 place-items-center rounded-md'>
                  <Image aria-hidden='true' className='size-4' />
                </div>
              ) : editorState.logoImageUrl ? (
                <img
                  src={editorState.logoImageUrl}
                  alt={`${editorState.brandName || 'Studio'} logo`}
                  className='bg-muted size-10 rounded-md object-contain p-1'
                />
              ) : (
                <div className='bg-muted text-muted-foreground grid size-10 place-items-center rounded-md'>
                  <Image aria-hidden='true' className='size-4' />
                </div>
              )}
              <input
                ref={fileInputRef}
                type='file'
                accept='image/jpeg,image/png'
                className='hidden'
                disabled={saving}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) {
                    void startLogoUpload(file);
                  }
                }}
              />
              <Button
                variant='outline'
                size='sm'
                type='button'
                disabled={logoUploading || saving}
                onClick={() => fileInputRef.current?.click()}
              >
                Upload
              </Button>
              <Button
                variant='ghost'
                size='sm'
                type='button'
                disabled={logoUploading || saving}
                onClick={removeLogo}
              >
                Remove
              </Button>
            </div>
          </Row>
          {logoStatus.phase === 'presigning' ? (
            <p className='text-muted-foreground text-xs'>Presigning…</p>
          ) : null}
          {logoStatus.phase === 'uploading' ? (
            <p className='text-muted-foreground text-xs'>
              Uploading…{' '}
              {logoStatus.total > 0 ? Math.round((logoStatus.sent / logoStatus.total) * 100) : 0}%
            </p>
          ) : null}
          {logoStatus.phase === 'bound' ? (
            <p className='text-muted-foreground text-xs'>Logo ready: save to bind it.</p>
          ) : null}
          {logoStatus.phase === 'failed' ? (
            <p className='text-destructive text-xs'>Upload failed: {logoStatus.message}</p>
          ) : null}
          <p className='text-muted-foreground text-xs'>JPG or PNG, up to 10 MiB.</p>
        </CardContent>
      </Card>

      <Card className={SITE_TAB_CARD_CLASSES}>
        <CardContent className={SITE_TAB_CARD_CONTENT_CLASSES}>
          <h2 className='text-sm font-semibold'>Pages</h2>
          {PAGE_SECTIONS.map((section) => (
            <div
              key={section.title}
              className='space-y-1.5'
              role='group'
              aria-label={section.title}
            >
              <p className='text-muted-foreground pt-2 text-xs font-medium uppercase tracking-wide'>
                {section.title}
              </p>
              {section.fields.map((field) => textField(field.key, field.label))}
            </div>
          ))}
          <Row label='About story'>
            <Textarea
              aria-label='About story'
              aria-invalid={aboutStoryError ? true : undefined}
              aria-describedby={aboutStoryError ? errorIdFor('aboutStory') : undefined}
              rows={4}
              className='text-sm'
              value={editorState.aboutStory}
              placeholder={SITE_SETTINGS_DEFAULTS.aboutStory ?? undefined}
              disabled={saving}
              onChange={(e) => setField('aboutStory', e.target.value)}
            />
          </Row>
        </CardContent>
      </Card>

      <Card className={SITE_TAB_CARD_CLASSES}>
        <CardContent className={SITE_TAB_CARD_CONTENT_CLASSES}>
          <h2 className='text-sm font-semibold'>Home kickers</h2>
          {KICKER_FIELDS.map((field) =>
            textField(
              field.key,
              field.label.replace(' kicker', ''),
              SITE_SETTINGS_DEFAULTS[field.key] ?? undefined
            )
          )}
        </CardContent>
      </Card>

      <Card className={SITE_TAB_CARD_CLASSES}>
        <CardContent className={SITE_TAB_CARD_CONTENT_CLASSES}>
          <h2 className='text-sm font-semibold'>Banner & social</h2>
          <Row label='Banner active'>
            <label htmlFor='bannerIsActive-input' className='flex items-center gap-2 text-sm'>
              <Checkbox
                id='bannerIsActive-input'
                checked={editorState.bannerIsActive}
                disabled={saving}
                onCheckedChange={(checked) => {
                  retireFieldError('bannerIsActive');
                  setEditorState({ ...editorState, bannerIsActive: checked === true });
                }}
              />
              Show the announcement banner
            </label>
          </Row>
          {textField('bannerTitle', 'Banner title')}
          {textField('bannerBody', 'Banner text')}
          {ICON_FIELDS.filter((f) => f.key !== 'contactEmail').map((field) =>
            iconTextField(field.key, field.label, field.icon, field.placeholder)
          )}
        </CardContent>
      </Card>

      <Card className={SITE_TAB_CARD_CLASSES}>
        <CardContent className={SITE_TAB_CARD_CONTENT_CLASSES}>
          <h2 className='text-sm font-semibold'>Contact</h2>
          {ICON_FIELDS.filter((f) => f.key === 'contactEmail').map((field) =>
            iconTextField(field.key, field.label, field.icon, field.placeholder)
          )}
          {textField('contactPhone', 'Studio phone')}
        </CardContent>
      </Card>
    </section>
  );
}
