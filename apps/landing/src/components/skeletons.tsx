import { SITE_SETTINGS_DEFAULTS, type SiteSettings } from '@sevendays/types';
import { Skeleton } from '@sevendays/ui/components/skeleton';
import { cn } from 'cn';

// Keep the page's real headings and working links in the accessibility tree.
// Only the missing data is decorative. The root owns the viewport reservation.
export function PendingRegion({
  label,
  reserve,
  children,
}: {
  label: string;
  reserve: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section
      aria-busy='true'
      aria-label={`Loading ${label}`}
      data-reserve={reserve || undefined}
      className='skeleton-grammar flow-root'
    >
      {children}
    </section>
  );
}

export function Placeholder({ className }: { className: string }): React.JSX.Element {
  return (
    <Skeleton aria-hidden='true' className={cn('animate-none bg-brand-gray-light', className)} />
  );
}

// Let the browser wrap the known fallback at the actual font and width.
// Only the resulting line boxes paint; no copy enters the page text or AT.
export function CopyLines({
  measure,
  className,
}: {
  measure: string | null;
  className: string;
}): React.JSX.Element | null {
  if (!measure) return null;
  return (
    <Skeleton
      aria-hidden='true'
      data-measure={measure}
      className={cn(
        'animate-none rounded-none bg-transparent before:box-decoration-clone before:rounded-sm before:bg-brand-gray-light before:text-transparent before:forced-color-adjust-none before:content-[attr(data-measure)]',
        className
      )}
    />
  );
}

// The public indexes share a serif title and optional chrome copy. Only
// unresolved settings reserve copy; a deliberately empty description stays empty.
export function PageIntro({
  page,
  settings,
}: {
  page: 'services' | 'packages' | 'branches' | 'about';
  settings: SiteSettings | undefined;
}): React.JSX.Element {
  const titleClass = 'font-normal font-serif text-4xl text-brand-ink dark:text-foreground';
  const descriptionClass = 'mt-2 max-w-prose text-muted-foreground';
  const descriptionFor = (text: string | null) =>
    page === 'branches' && text !== null
      ? text.replace(/ call ahead or book online\.$/, ' call ahead.')
      : text;
  if (!settings) {
    return (
      <>
        <div className={titleClass}>
          <Placeholder className='h-[1lh] w-48 rounded-md' />
        </div>
        <CopyLines
          measure={descriptionFor(SITE_SETTINGS_DEFAULTS[`${page}Description`])}
          className={descriptionClass}
        />
      </>
    );
  }
  const description = descriptionFor(settings[`${page}Description`]);
  return (
    <>
      <h1 className={titleClass}>{settings[`${page}Title`]}</h1>
      {description && <p className={descriptionClass}>{description}</p>}
    </>
  );
}
