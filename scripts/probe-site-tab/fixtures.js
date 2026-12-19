// #377, the Site-tab probe's server boundary. Aliased in front of the real
// `#/lib/cms-queries` and `#/lib/admin.functions` modules: reads always
// answer the born-empty fixture, writes answer per the URL's `case` without
// touching a Worker, API, database or credentials.
import { EMPTY_SITE_SETTINGS } from '@sevendays/types';

const SITE_SETTINGS_QUERY_KEY = ['site-settings'];
const MIXED_DETAILS = [
  { path: ['contactEmail'], message: 'Server email error.' },
  { path: ['aboutStory'], message: 'Server story error.' },
  { path: ['brandName'], message: 'Server brand error.' },
];
const STORY_DETAILS = [{ path: ['aboutStory'], message: 'Server story error.' }];

window.saveCalls = 0;
let releasePendingSave = null;

window.releaseSave = () => {
  if (!releasePendingSave) return;
  const release = releasePendingSave;
  releasePendingSave = null;
  release();
};

function currentCase() {
  return new URLSearchParams(window.location.search).get('case') ?? 'ok';
}

export const siteSettingsQuery = {
  all: () => ({
    queryKey: SITE_SETTINGS_QUERY_KEY,
    queryFn: async () => ({ ...EMPTY_SITE_SETTINGS }),
  }),
};

export const presignAdminCoverUpload = async () => ({
  ok: false,
  status: 500,
  message: 'Uploads are unavailable in this probe.',
});

export const saveAdminSiteSettings = async ({ data }) => {
  window.saveCalls += 1;
  const params = new URLSearchParams(window.location.search);
  const mode = currentCase();
  if (mode === 'mixed' && params.get('hold') === '1') {
    await new Promise((resolve) => {
      releasePendingSave = resolve;
    });
  }
  if (mode === 'mixed') {
    return {
      ok: false,
      status: 400,
      message: 'Fix the highlighted fields.',
      details: MIXED_DETAILS,
    };
  }
  if (mode === 'story') {
    return {
      ok: false,
      status: 400,
      message: 'Fix the highlighted fields.',
      details: STORY_DETAILS,
    };
  }
  if (mode === 'toast') {
    return { ok: false, status: 500, message: 'Save failed.' };
  }
  // Default `?case=ok`: read shape, submitted text overlaid on the fixture.
  const read = { ...EMPTY_SITE_SETTINGS, ...data };
  delete read.logoImageKey;
  return { ok: true, data: read };
};
