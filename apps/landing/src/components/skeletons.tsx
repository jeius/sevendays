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

// The public indexes share a serif title and optional chrome copy. Keep
// the line box even when the settings read itself hasn't resolved.
export function PageIntro({
  title,
  description,
}: {
  title: string | null | undefined;
  description: string | null | undefined;
}): React.JSX.Element {
  const titleClass = 'font-normal font-serif text-4xl text-brand-ink dark:text-foreground';
  return (
    <>
      {title == null ? (
        <div className={titleClass}>
          <Placeholder className='h-[1lh] w-48 rounded-md' />
        </div>
      ) : (
        <h1 className={titleClass}>{title}</h1>
      )}
      {description && <p className='mt-2 max-w-prose text-muted-foreground'>{description}</p>}
    </>
  );
}
