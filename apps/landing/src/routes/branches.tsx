import { SITE_SETTINGS_DEFAULTS } from '@sevendays/types';
import { buttonVariants } from '@sevendays/ui/components/button';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useLocation } from '@tanstack/react-router';
import { cn } from 'cn';
import { BranchCard } from '../components/branch-card';
import { Reveal } from '../components/reveal';
import { PageIntro, PendingRegion, Placeholder } from '../components/skeletons';
import { isEmptyJudgingParam } from '../lib/empty-override';
import { pageMetaFor } from '../lib/page-head';
import { branchQueries, siteSettingsQueries } from '../lib/queries';

export const Route = createFileRoute('/branches')({
  loader: async ({ context: { queryClient } }) => {
    // The never-throwing settings ensure (#215's law, page-local).
    await queryClient.ensureQueryData(branchQueries.all());
    const settings = await queryClient
      .ensureQueryData(siteSettingsQueries.all())
      .catch(() => SITE_SETTINGS_DEFAULTS);
    return { settings };
  },
  head: ({ loaderData }) => {
    const settings = loaderData?.settings ?? SITE_SETTINGS_DEFAULTS;
    return { meta: pageMetaFor(settings.branchesTitle, settings.branchesDescription, settings) };
  },
  component: BranchesPage,
  pendingComponent: BranchesPending,
});

export function BranchesFrame({
  intro,
  cards,
}: Record<'intro' | 'cards', React.ReactNode>): React.JSX.Element {
  return (
    <div>
      <section className='mx-auto max-w-5xl px-6 pt-12 pb-16'>
        {intro}
        <div className='mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2'>{cards}</div>
      </section>
    </div>
  );
}

function BranchesPending(): React.JSX.Element {
  const { data: settings } = useQuery(siteSettingsQueries.all());
  return (
    <PendingRegion label='Branches' reserve>
      <BranchesFrame
        intro={
          <PageIntro title={settings?.branchesTitle} description={settings?.branchesDescription} />
        }
        cards={[1, 2, 3].map((slot) => (
          <div
            key={slot}
            className='overflow-hidden rounded-xl border border-line-soft bg-card shadow-sm'
          >
            <Placeholder className='aspect-[16/9] rounded-none' />
            <div className='flex flex-col gap-2 p-6'>
              <Placeholder className='h-8 w-1/2 rounded-md' />
              <Placeholder className='h-6 w-4/5 rounded-md' />
              <Placeholder className='h-5 w-32 rounded-md' />
              <div aria-hidden='true' className='mt-3 border-line-soft border-t pt-4 pb-8' />
            </div>
          </div>
        ))}
      />
    </PendingRegion>
  );
}

function BranchesPage() {
  // The ?empty=1 judging aid (M7 #223), DEV-gated, never ships.
  const isEmpty = isEmptyJudgingParam(import.meta.env.DEV, useLocation().searchStr);
  const { data: branches } = useSuspenseQuery(branchQueries.all());
  const { settings } = Route.useLoaderData();

  if (isEmpty || branches.length === 0) {
    // The ruled no-branches line (#164 Round 5's copy) + the Back-to-home
    // outline CTA, a branchless read reads as deliberate, not broken.
    return (
      <div className='mx-auto max-w-5xl px-6 py-12'>
        <h1 className='font-normal font-serif text-4xl text-brand-ink dark:text-foreground'>
          {settings.branchesTitle}
        </h1>
        <p className='text-muted-foreground mt-6'>
          Our branches are being set up, so check back soon.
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
    <BranchesFrame
      intro={
        <PageIntro title={settings.branchesTitle} description={settings.branchesDescription} />
      }
      cards={branches.map((b, i) => (
        <Reveal key={b.id} delay={(i % 2) * 90}>
          <BranchCard branch={b} />
        </Reveal>
      ))}
    />
  );
}
