import { SITE_SETTINGS_DEFAULTS } from '@sevendays/types';
import { buttonVariants } from '@sevendays/ui/components/button';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useLocation } from '@tanstack/react-router';
import { cn } from 'cn';
import { CatalogPlates, PendingPlate, PlateGrid } from '../../components/catalog-plates';
import { PageIntro, PendingRegion } from '../../components/skeletons';
import { isEmptyJudgingParam } from '../../lib/empty-override';
import { pageMetaFor } from '../../lib/page-head';
import { servicePackageQueries, siteSettingsQueries } from '../../lib/queries';

export const Route = createFileRoute('/packages/')({
  // The never-throwing settings ensure (#215's law, the #223 root-loader
  // posture, page-local): the intro + head degrade to code defaults; the
  // packages read owns its own failure surface.
  loader: async ({ context: { queryClient } }) => {
    await queryClient.ensureQueryData(servicePackageQueries.all());
    const settings = await queryClient
      .ensureQueryData(siteSettingsQueries.all())
      .catch(() => SITE_SETTINGS_DEFAULTS);
    return { settings };
  },
  head: ({ loaderData }) => {
    const settings = loaderData?.settings ?? SITE_SETTINGS_DEFAULTS;
    return { meta: pageMetaFor(settings.packagesTitle, settings.packagesDescription, settings) };
  },
  component: PackagesPage,
  pendingComponent: PackagesPending,
});

export function PackagesFrame({
  intro,
  plates,
}: Record<'intro' | 'plates', React.ReactNode>): React.JSX.Element {
  return (
    <div>
      <section className='mx-auto max-w-5xl px-6 pt-12'>{intro}</section>
      <section className='mx-auto max-w-5xl px-6 pt-8 pb-16'>{plates}</section>
    </div>
  );
}

function PackagesPending(): React.JSX.Element {
  const { data: settings } = useQuery(siteSettingsQueries.all());
  return (
    <PendingRegion label='Packages' reserve>
      <PackagesFrame
        intro={
          <PageIntro title={settings?.packagesTitle} description={settings?.packagesDescription} />
        }
        plates={
          <PlateGrid>
            {[1, 2, 3, 4, 5, 6].map((slot) => (
              <PendingPlate key={slot} />
            ))}
          </PlateGrid>
        }
      />
    </PendingRegion>
  );
}

function PackagesPage() {
  // The ?empty=1 judging aid (M7 #223): DEV-gated, production builds
  // answer false by construction, so the aid never ships. The hooks run
  // unconditionally (rules of hooks); the gate renders after them.
  const isEmpty = isEmptyJudgingParam(import.meta.env.DEV, useLocation().searchStr);
  // The API serves only ACTIVE packages here; inactive are invisible
  // (landing CONTEXT.md: Deactivated (Service Package)).
  const { data: packages } = useSuspenseQuery(servicePackageQueries.all());
  const { settings } = Route.useLoaderData();

  if (isEmpty || packages.length === 0) {
    // The ruled whole-page empty line (#164 Round 5): the M5 line + the
    // Back-to-home outline CTA; the h1 rides the settings title.
    return (
      <div className='mx-auto max-w-5xl px-6 py-12'>
        <h1 className='font-normal font-serif text-4xl text-brand-ink dark:text-foreground'>
          {settings.packagesTitle}
        </h1>
        <p className='text-muted-foreground mt-6'>
          No packages to show right now, so check back soon.
        </p>
        <Link
          to='/'
          className={cn(
            buttonVariants({ variant: 'outline' }),
            'focus-visible:ring-3 focus-visible:ring-brand-focus-ring'
          )}
        >
          Back to home
        </Link>
      </div>
    );
  }

  return (
    <PackagesFrame
      intro={
        <PageIntro title={settings.packagesTitle} description={settings.packagesDescription} />
      }
      plates={<CatalogPlates strip={packages} />}
    />
  );
}
