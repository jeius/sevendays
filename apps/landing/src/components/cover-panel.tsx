import { cn } from 'cn';
import { imageForUrl, type ResponsiveImageInput } from '../lib/landing-image';
import { LandingImage } from './landing-image';

// The cover rule (M5 ticket #142): coverImageUrl present → the CMS-bound
// photo (object-cover, alt = the package name, lazy); null → today's
// initials placeholder VERBATIM, so the CDP assertion "placeholder ⇔ no
// cover" stays meaningful. `className` re-boxes both branches (cn is a
// tailwind-merge engine: the surface's classes override the defaults):
// list/detail keep the h-40 card box, home-featured goes edge-to-edge.
// The placeholder gradient runs brand ink → brand primary (petrol): the
// M7 post-flight #241 re-grade, owner-ruled 2026-11-08 (it replaced #97's
// muted 600→800→deep ramp). Both stops are fixed brand points, identical
// in both themes; the lightest stop (primary) is the incumbent's, so the
// white text keeps its AA (white on petrol 5.65:1, tokens.css).
export function CoverPanel({
  name,
  coverImageUrl,
  image,
  className,
}: {
  name: string;
  coverImageUrl: string | null;
  /** Pre-mapped responsive cover (#411); omitted callers keep URL-only imageForUrl. */
  image?: ResponsiveImageInput | null;
  className?: string;
}) {
  const resolved = image ?? (coverImageUrl ? imageForUrl(coverImageUrl) : null);
  if (resolved) {
    return (
      <LandingImage
        image={resolved}
        alt={name}
        className={cn('h-40 w-full rounded-lg object-cover', className)}
      />
    );
  }
  return (
    <div
      className={cn(
        'flex h-40 flex-col items-center justify-center gap-1 rounded-lg bg-[linear-gradient(135deg,var(--brand-ink),var(--brand-primary))]',
        className
      )}
    >
      <span className='font-bold text-3xl text-white'>{initialsOf(name)}</span>
      <span className='text-white/85 text-xs'>Cover photo coming soon</span>
    </div>
  );
}

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}
