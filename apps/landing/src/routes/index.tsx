import { SITE_SETTINGS_DEFAULTS } from '@sevendays/types';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { PrototypeSwitcher } from '../components/prototype-switcher';
import { HomeVariantAtelier } from '../components/prototypes/home-variant-atelier';
import { HomeVariantDarkroom } from '../components/prototypes/home-variant-darkroom';
import { HomeVariantMix } from '../components/prototypes/home-variant-mix';
import { HomeVariantMonograph } from '../components/prototypes/home-variant-monograph';
import { HomeSkeleton } from '../components/skeletons';
import { DEFAULT_HOME_VARIANT } from '../lib/home-prototype';
import { pageMetaFor } from '../lib/page-head';
import {
  galleryQueries,
  servicePackageQueries,
  siteSettingsQueries,
  studioServiceQueries,
  testimonialQueries,
} from '../lib/queries';

// PROTOTYPE: homepage variants (`?variant=A|B|C|D`) mounted on `/`
// per prototype/UI.md Sub-shape A; existing data loading and head stay intact.
const searchSchema = z.object({
  variant: z.enum(['A', 'B', 'C', 'D']).optional().catch(undefined),
});

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>) => searchSchema.parse(search),
  loader: async ({ context: { queryClient } }) => {
    // The settings leg never throws (#215's law): home's <head> degrades to
    // code defaults, never to a thrown loader, the four data reads still
    // own their failure surface.
    const settings = queryClient
      .ensureQueryData(siteSettingsQueries.all())
      .catch(() => SITE_SETTINGS_DEFAULTS);
    const [resolved] = await Promise.all([
      settings,
      queryClient.ensureQueryData(servicePackageQueries.all()),
      queryClient.ensureQueryData(studioServiceQueries.all()),
      queryClient.ensureQueryData(galleryQueries.all()),
      queryClient.ensureQueryData(testimonialQueries.all()),
    ]);
    return { settings: resolved };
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
  const { variant: rawVariant } = Route.useSearch();
  const variant = rawVariant ?? DEFAULT_HOME_VARIANT;
  const { data: settings } = useSuspenseQuery(siteSettingsQueries.all());
  const { data: packages } = useSuspenseQuery(servicePackageQueries.all());
  const { data: services } = useSuspenseQuery(studioServiceQueries.all());
  const { data: gallery } = useSuspenseQuery(galleryQueries.all());
  const { data: testimonials } = useSuspenseQuery(testimonialQueries.all());

  const props = { settings, packages, services, gallery, testimonials };

  return (
    <>
      {variant === 'A' && <HomeVariantMonograph {...props} />}
      {variant === 'B' && <HomeVariantDarkroom {...props} />}
      {variant === 'C' && <HomeVariantAtelier {...props} />}
      {variant === 'D' && <HomeVariantMix {...props} />}
      <PrototypeSwitcher current={variant} />
    </>
  );
}
