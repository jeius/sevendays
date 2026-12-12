import { SITE_SETTINGS_DEFAULTS } from '@sevendays/types';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { HomeComposition } from '../components/home-composition';
import { HomeSkeleton } from '../components/skeletons';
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
  // The skeleton grammar (#164 Round 5): client navigations only, first
  // loads are server-rendered (the M5 freshness rule); judge by throttling
  // in devtools while clicking between pages.
  pendingComponent: HomeSkeleton,
});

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
