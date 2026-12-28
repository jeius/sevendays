// The CMS query-contract tests (M8 #288): the ruled 5-minute staleness on
// every shared CMS factory (spec D4's Warm/Cold contract), the
// invalidation contract (query keys byte-stable, the screens'
// own-mutation invalidation keys off these factories, and
// invalidateQueries overrides staleness), the out-of-scope tuned values
// (dashboard/audit) pinned untouched, and the loader-priming seam
// (fire-and-forget thunks through queryClient.query). The Gallery and login
// cases run real server handlers with the Start transport and API stubbed.
import { ApiClientError } from '@sevendays/api-client';
import { EMPTY_SITE_SETTINGS, type GalleryPhoto, type GalleryPhotoPage } from '@sevendays/types';
import { QueryClient } from '@tanstack/react-query';
import { getRequestHeaders } from '@tanstack/react-start/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAdminGalleryPhoto } from './admin.functions';
import { auditQueries } from './audit/queries';
import {
  adminAddonQueries,
  adminBranchQueries,
  adminGalleryQueries,
  adminHomeReelQuery,
  adminLookupQueries,
  adminPackageQueries,
  adminStudioServiceQueries,
  adminTestimonialQueries,
  adminTestimonialSubmissionQueries,
  CMS_STALENESS_MS,
  cmsRoutePriming,
  loadLoginPage,
  primeCmsQueries,
  siteSettingsQuery,
} from './cms-queries';
import { metricsQueries } from './metrics-queries';

const { galleryPhotoByIdMock } = vi.hoisted(() => ({
  galleryPhotoByIdMock: vi.fn(),
}));

vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    type Validator = { parse: (input: unknown) => unknown };
    let validator: Validator | undefined;
    const builder = {
      validator: (schema: Validator) => {
        validator = schema;
        return builder;
      },
      handler: <TArgs extends { data?: unknown }, TResult>(fn: (args: TArgs) => TResult) => {
        return async (opts: { data?: unknown } = {}): Promise<Awaited<TResult>> => {
          const data = validator ? validator.parse(opts.data) : opts.data;
          return (await fn({ data } as TArgs)) as Awaited<TResult>;
        };
      },
    };
    return builder;
  },
}));

vi.mock('@tanstack/react-start/server', () => ({
  getRequestHeaders: vi.fn(
    () => new Headers({ cookie: 'better-auth.session_token=test-token.signature' })
  ),
}));

vi.mock('./api.server', () => ({
  getApiClient: () => ({
    siteSettings: { get: async () => ({ ...EMPTY_SITE_SETTINGS, brandName: 'Public studio' }) },
  }),
  getSessionScopedApiClient: () => ({
    admin: { galleryPhotos: { byId: galleryPhotoByIdMock } },
  }),
}));

const allCmsOptions = () => [
  adminPackageQueries.all(),
  adminPackageQueries.byId('00000000-0000-4000-8000-000000000001'),
  adminBranchQueries.all(),
  adminStudioServiceQueries.all(),
  adminAddonQueries.all(),
  adminLookupQueries.printSizes(),
  adminLookupQueries.attires(),
  adminGalleryQueries.categories(),
  adminGalleryQueries.photos(),
  adminGalleryQueries.eligible(),
  adminGalleryQueries.photo('00000000-0000-4000-8000-000000000001'),
  adminTestimonialQueries.all(),
  adminTestimonialSubmissionQueries.all(),
  siteSettingsQuery.all(),
  adminHomeReelQuery.all(),
];

describe('the CMS staleness law (M8 #288, spec D4)', () => {
  it('every CMS list/detail factory stales at the ruled 5 minutes and revalidates on focus', () => {
    expect(CMS_STALENESS_MS).toBe(300_000);
    for (const option of allCmsOptions()) {
      expect(option.staleTime).toBe(CMS_STALENESS_MS);
      // The reel factory states 'always' (pinned below); every other
      // factory keeps the boolean focus-revalidate posture.
      if (option.queryKey[1] !== 'home-reel') {
        expect(option.refetchOnWindowFocus).toBe(true);
      }
    }
    // #380 final fix: the reel card explicitly revalidates on mount and
    // window focus even inside the 5-minute staleness window.
    expect(adminHomeReelQuery.all().refetchOnMount).toBe('always');
    expect(adminHomeReelQuery.all().refetchOnWindowFocus).toBe('always');
  });

  it('the query keys are byte-stable, the screens own-mutation-invalidate through them', () => {
    expect(adminPackageQueries.all().queryKey).toEqual(['admin', 'service-packages']);
    expect(adminPackageQueries.byId('p1').queryKey).toEqual(['admin', 'service-packages', 'p1']);
    expect(adminBranchQueries.all().queryKey).toEqual(['admin', 'branches']);
    expect(adminStudioServiceQueries.all().queryKey).toEqual(['admin', 'studio-services']);
    expect(adminAddonQueries.all().queryKey).toEqual(['admin', 'addon-services']);
    expect(adminLookupQueries.printSizes().queryKey).toEqual(['admin', 'print-sizes']);
    expect(adminLookupQueries.attires().queryKey).toEqual(['admin', 'attires']);
    expect(adminGalleryQueries.categories().queryKey).toEqual(['admin', 'gallery-categories']);
    expect(adminGalleryQueries.photos().queryKey).toEqual(['admin', 'gallery-photos']);
    expect(adminGalleryQueries.eligible().queryKey).toEqual([
      'admin',
      'gallery-photos',
      'eligible',
    ]);
    expect(adminGalleryQueries.photo('00000000-0000-4000-8000-000000000001').queryKey).toEqual([
      'admin',
      'gallery-photos',
      '00000000-0000-4000-8000-000000000001',
    ]);
    expect(adminTestimonialQueries.all().queryKey).toEqual(['admin', 'testimonials']);
    expect(adminTestimonialSubmissionQueries.all().queryKey).toEqual([
      'admin',
      'testimonial-submissions',
    ]);
    expect(siteSettingsQuery.all().queryKey).toEqual(['site-settings']);
    // #380: the Home Reel read is its own key, distinct from Site settings.
    expect(adminHomeReelQuery.all().queryKey).toEqual(['admin', 'home-reel']);
    expect(adminHomeReelQuery.all().queryKey).not.toEqual(siteSettingsQuery.all().queryKey);
    expect(adminHomeReelQuery.all().staleTime).toBe(300_000);
    expect(adminHomeReelQuery.all().refetchOnMount).toBe('always');
    expect(adminHomeReelQuery.all().refetchOnWindowFocus).toBe('always');
  });

  it('the dashboard + audit tuned values stay untouched (out of scope, spec D4)', () => {
    expect(metricsQueries.workers('7d')).toMatchObject({ staleTime: 60_000 });
    expect(metricsQueries.dbProbes()).toMatchObject({ staleTime: 60_000 });
    expect(metricsQueries.content()).toMatchObject({ staleTime: 300_000 });
    expect(metricsQueries.traffic('7d')).toMatchObject({ staleTime: 300_000 });
    expect(metricsQueries.storage('7d')).toMatchObject({ staleTime: 600_000 });
    expect(auditQueries.page({ page: 1 })).toMatchObject({ staleTime: 30_000 });
    expect(auditQueries.actors()).toMatchObject({ staleTime: 300_000 });
  });
});

describe('eligible Gallery page options (#394)', () => {
  const photo: GalleryPhoto = {
    id: '00000000-0000-4000-8000-000000000001',
    title: null,
    caption: null,
    categoryId: '00000000-0000-4000-8000-000000000002',
    position: 1,
    isActive: true,
    photoUrl: 'https://pub-test.r2.dev/gallery/photo.jpg',
    createdAt: new Date('2026-09-25T00:00:00.000Z'),
    updatedAt: new Date('2026-09-25T00:00:00.000Z'),
  };
  const twelve = (offset = 0) =>
    Array.from({ length: 12 }, (_, index) => ({ ...photo, position: offset + index + 1 }));
  const page = (overrides: Partial<GalleryPhotoPage> = {}): GalleryPhotoPage => ({
    items: [],
    page: 1,
    pageSize: 12,
    total: 0,
    ...overrides,
  });

  it('eligible cache follows Gallery invalidation', () => {
    const eligible = adminGalleryQueries.eligible();
    expect(eligible.queryKey).toEqual(['admin', 'gallery-photos', 'eligible']);
    expect(eligible.queryKey.slice(0, 2)).toEqual(adminGalleryQueries.photos().queryKey);
    expect(eligible.initialPageParam).toBe(1);
    expect(eligible.staleTime).toBe(CMS_STALENESS_MS);
    expect(eligible.refetchOnWindowFocus).toBe(true);

    const first = page({ page: 1, total: 25, items: twelve() });
    expect(eligible.getNextPageParam?.(first, [first], 1, [1])).toBe(2);
    const pageOneOf24 = page({ page: 1, total: 24, items: twelve() });
    const pageTwoOf24 = page({ page: 2, total: 24, items: twelve(12) });
    expect(
      eligible.getNextPageParam?.(pageTwoOf24, [pageOneOf24, pageTwoOf24], 2, [1, 2])
    ).toBeUndefined();
    const empty = page({ page: 1, total: 0 });
    expect(eligible.getNextPageParam?.(empty, [empty], 1, [1])).toBeUndefined();
  });
});

describe('selected Gallery photo read (#394)', () => {
  it('one selected photo cannot shadow a page', async () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(adminGalleryQueries.photo(id).queryKey).toEqual(['admin', 'gallery-photos', id]);
    expect(adminGalleryQueries.photo(id).queryKey).not.toEqual(
      adminGalleryQueries.eligible().queryKey
    );

    galleryPhotoByIdMock.mockReset();
    galleryPhotoByIdMock.mockRejectedValueOnce(
      new ApiClientError(404, { error: 'Photo not found.' })
    );
    expect(await fetchAdminGalleryPhoto({ data: { id } })).toEqual({
      ok: false,
      status: 404,
      message: 'Photo not found.',
    });
  });
});

describe('login loader (#445)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.mocked(getRequestHeaders).mockReset();
  });

  it.each(['development', 'v1-staging'])(
    'leaves staff settings untouched and disables recovery on %s',
    async (environment) => {
      vi.stubEnv('ENVIRONMENT', environment);
      vi.stubEnv('APP_MAIL_ENABLED', 'false');
      vi.mocked(getRequestHeaders).mockReturnValue(new Headers());
      const client = new QueryClient();
      const ui = await loadLoginPage(client);
      expect(ui).toEqual({
        readBranding: false,
        passwordReset: {
          available: false,
          message: 'Password reset is unavailable here. Contact the owner for help.',
        },
      });
      const { queryKey } = siteSettingsQuery.all();
      expect(client.getQueryState(queryKey)).toBeUndefined();

      // A signed-out browser may still have a previous staff member's logo.
      const saved = { ...EMPTY_SITE_SETTINGS, logoImageUrl: 'https://admin.test/media/site-logo' };
      client.setQueryData(queryKey, saved);
      expect((await loadLoginPage(client)).readBranding).toBe(false);
      expect(client.getQueryData(queryKey)).toEqual(saved);
    }
  );

  it('keeps legacy branding and derives recovery independently from the Worker mail flag', async () => {
    vi.stubEnv('ENVIRONMENT', undefined);
    vi.stubEnv('APP_MAIL_ENABLED', undefined);
    const client = new QueryClient();
    expect(await loadLoginPage(client)).toEqual({
      readBranding: true,
      passwordReset: { available: true },
    });
    expect(client.getQueryData(siteSettingsQuery.all().queryKey)?.brandName).toBe('Public studio');
    vi.stubEnv('APP_MAIL_ENABLED', 'false');
    expect((await loadLoginPage(client)).passwordReset.available).toBe(false);
  });
});

describe('primeCmsQueries, the loader-time priming seam (M8 #288)', () => {
  it('runs every thunk exactly once (fire-and-forget)', () => {
    const primes = [vi.fn(async () => undefined), vi.fn(async () => undefined)];
    primeCmsQueries(primes);
    expect(primes[0]).toHaveBeenCalledTimes(1);
    expect(primes[1]).toHaveBeenCalledTimes(1);
  });

  it('a rejected prime never escapes the helper, a failing read cannot fail a navigation', () => {
    const prime = vi.fn(async () => {
      throw new Error('boom');
    });
    expect(() => primeCmsQueries([prime])).not.toThrow();
  });

  it('the per-route priming lists carry exactly the factories each screen consumes', () => {
    const captured: Array<readonly unknown[]> = [];
    const queryClient = {
      query: (options: { queryKey: readonly unknown[] }) => {
        captured.push(options.queryKey);
        return Promise.resolve(undefined);
      },
    } as unknown as QueryClient;
    const keysFor = (build: (client: QueryClient) => Array<() => Promise<unknown>>) => {
      captured.length = 0;
      for (const thunk of build(queryClient)) void thunk();
      return [...captured];
    };

    expect(keysFor(cmsRoutePriming.packagesIndex)).toEqual([['admin', 'service-packages']]);
    expect(keysFor((client) => cmsRoutePriming.packageEdit(client, 'p1'))).toEqual([
      ['admin', 'service-packages', 'p1'],
      ['admin', 'print-sizes'],
      ['admin', 'attires'],
    ]);
    expect(keysFor(cmsRoutePriming.packageNew)).toEqual([
      ['admin', 'print-sizes'],
      ['admin', 'attires'],
    ]);
    expect(keysFor(cmsRoutePriming.branches)).toEqual([['admin', 'branches']]);
    expect(keysFor(cmsRoutePriming.studioServices)).toEqual([
      ['admin', 'studio-services'],
      ['admin', 'branches'],
    ]);
    expect(keysFor(cmsRoutePriming.addOns)).toEqual([
      ['admin', 'addon-services'],
      ['admin', 'studio-services'],
    ]);
    expect(keysFor(cmsRoutePriming.lookups)).toEqual([
      ['admin', 'print-sizes'],
      ['admin', 'attires'],
    ]);
    expect(keysFor(cmsRoutePriming.gallery)).toEqual([
      ['admin', 'gallery-photos'],
      ['admin', 'gallery-categories'],
    ]);
    expect(keysFor(cmsRoutePriming.testimonials)).toEqual([
      ['admin', 'testimonials'],
      ['admin', 'testimonial-submissions'],
    ]);
  });
});
