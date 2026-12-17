import { SITE_SETTINGS_DEFAULTS } from '@sevendays/types';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { HomeComposition, HomeFrame } from '../components/home-composition';
import { PendingRegion, Placeholder } from '../components/skeletons';
import { getHomeReel } from '../lib/api.functions';
import { loadHomeReel } from '../lib/home-reel';
import { pageMetaFor } from '../lib/page-head';
import {
  galleryQueries,
  servicePackageQueries,
  siteSettingsQueries,
  studioServiceQueries,
  testimonialQueries,
} from '../lib/queries';

// The production home composition (Darkroom × Atelier, #366) mounted on
// `/`; the reads below feed it (settings + the four data reads + the
// tolerant reel leg, #380) and the head stays settings-driven.
export const Route = createFileRoute('/')({
  loader: async ({ context: { queryClient } }) => {
    // The settings leg never throws (#215's law): home's <head> degrades to
    // code defaults, never to a thrown loader, the four data reads still
    // own their failure surface.
    const settings = queryClient
      .ensureQueryData(siteSettingsQueries.all())
      .catch(() => SITE_SETTINGS_DEFAULTS);
    // The tolerant reel leg hoisted as its own promise (started eagerly,
    // awaited separately) so its failure degrades to the built-in lead
    // without touching the parallel reads' failure surface.
    const homeReelPromise = loadHomeReel(() => getHomeReel());
    const [resolved] = await Promise.all([
      settings,
      queryClient.ensureQueryData(servicePackageQueries.all()),
      queryClient.ensureQueryData(studioServiceQueries.all()),
      queryClient.ensureQueryData(galleryQueries.all()),
      queryClient.ensureQueryData(testimonialQueries.all()),
    ]);
    const homeReel = await homeReelPromise;
    return { settings: resolved, homeReel };
  },
  head: ({ loaderData }) => {
    const settings = loaderData?.settings ?? SITE_SETTINGS_DEFAULTS;
    return { meta: pageMetaFor(settings.homeTitle, settings.homeDescription, settings) };
  },
  component: HomePage,
  pendingComponent: HomePending,
});

function HomePending(): React.JSX.Element {
  const { data: settings } = useQuery(siteSettingsQueries.all());
  const titleClass = 'font-serif text-3xl font-normal tracking-[-0.025em] sm:text-4xl';
  return (
    <PendingRegion label='Home' reserve>
      <HomeFrame
        background={
          <div className='absolute inset-0'>
            <Placeholder className='size-full rounded-none bg-white/10' />
          </div>
        }
        heading={settings?.homeTitle}
        copy={settings?.homeDescription}
        actions={
          <>
            <Placeholder className='h-11 w-34 rounded-lg bg-white/15' />
            <Placeholder className='h-11 w-26 rounded-lg bg-white/15' />
          </>
        }
        featured={
          <>
            {/* The selection decides between the featured and fallback headings. */}
            <div className='lg:col-span-4'>
              <Placeholder className='h-9 w-44 sm:h-10' />
              <Placeholder className='mt-3 h-5 w-4/5' />
            </div>
            <Placeholder className='aspect-[16/10] lg:col-span-8' />
          </>
        }
        gallery={
          <>
            {settings ? (
              <h2 className={titleClass}>{settings.kickerGallery}</h2>
            ) : (
              <Placeholder className='h-9 w-40 bg-white/15 sm:h-10' />
            )}
            <div className='mt-12 grid gap-4 md:grid-cols-3 md:gap-5'>
              <Placeholder className='aspect-square rounded-xl bg-white/10' />
              <Placeholder className='aspect-square rounded-xl bg-white/10 md:mt-10' />
              <Placeholder className='aspect-square rounded-xl bg-white/10' />
            </div>
          </>
        }
        services={
          <>
            {settings ? (
              <h2 className={titleClass}>{settings.kickerServices}</h2>
            ) : (
              <Placeholder className='h-9 w-40 sm:h-10' />
            )}
            <div className='mt-8 flex flex-col gap-3 md:h-80 md:flex-row'>
              {[1, 2, 3].map((slot) => (
                <Placeholder key={slot} className='h-44 md:h-full md:flex-1' />
              ))}
            </div>
          </>
        }
        testimonials={
          <>
            {settings ? (
              <h2 className={titleClass}>{settings.kickerTestimonials}</h2>
            ) : (
              <Placeholder className='h-9 w-40 sm:h-10' />
            )}
            <div className='mt-10 grid gap-8 lg:grid-cols-12'>
              <Placeholder className='h-56 lg:col-span-7' />
              <div className='space-y-3 lg:col-span-5'>
                <Placeholder className='h-24 rounded-xl' />
                <Placeholder className='h-24 rounded-xl' />
              </div>
            </div>
          </>
        }
      />
    </PendingRegion>
  );
}

function HomePage() {
  const { homeReel } = Route.useLoaderData();
  const { data: settings } = useSuspenseQuery(siteSettingsQueries.all());
  const { data: packages } = useSuspenseQuery(servicePackageQueries.all());
  const { data: services } = useSuspenseQuery(studioServiceQueries.all());
  const { data: gallery } = useSuspenseQuery(galleryQueries.all());
  const { data: testimonials } = useSuspenseQuery(testimonialQueries.all());

  return (
    <HomeComposition
      settings={settings}
      packages={packages}
      services={services}
      gallery={gallery}
      testimonials={testimonials}
      homeReel={homeReel}
    />
  );
}
