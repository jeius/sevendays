import { Link } from '@tanstack/react-router';
import { cn } from 'cn';
import { ArrowRight, ArrowUpRight, CalendarPlus, Maximize2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { selectFeaturedPackages } from '../../lib/featured';
import { bookAriaLabel, peso } from '../../lib/format';
import type { HomePrototypeProps } from '../../lib/home-prototype';
import { serviceImage } from '../../lib/service-image';
import { GALLERY_ALT_FALLBACK, photoSlides } from '../../lib/viewer';
import { CoverPanel } from '../cover-panel';
import { HERO_PHOTO, HERO_PHOTO_ALT } from '../home-copy';
import { inclusionPhrase } from '../inclusions-list';
import { PhotoViewer } from '../photo-viewer';

// PROTOTYPE Variant B: "Darkroom" (Cinematic Viewfinder & Exhibition Scroll).
// Typography: Bricolage Grotesque Variable (display/headings) + Figtree + Geist Mono.
// Motion thesis: Optical rack-focus entrance in the hero viewfinder, active
// IntersectionObserver sticky-rail tracking on package plates, and subtle
// opposing-column drift on the dark-floor gallery wall (reduced-motion safe).
export function HomeVariantDarkroom({
  settings,
  packages,
  services,
  gallery,
  testimonials,
}: HomePrototypeProps) {
  const selection = selectFeaturedPackages(packages);
  const featuredHeading = selection.isFeatured
    ? (settings.kickerPackages ?? selection.heading)
    : selection.heading;

  const [activePkgIndex, setActivePkgIndex] = useState(0);
  const pkgRefs = useRef<(HTMLDivElement | null)[]>([]);

  const [hoveredServiceIdx, setHoveredServiceIdx] = useState(0);
  const safeServiceIdx = Math.min(hoveredServiceIdx, Math.max(0, services.length - 1));
  const activeService = services[safeServiceIdx];

  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const slides = useMemo(() => photoSlides(gallery.photos, { captions: false }), [gallery.photos]);

  // Split gallery photos into 3 balanced columns for the staggered dark exhibition wall.
  const galleryColumns = useMemo(() => {
    const colItems: Array<
      Array<{ photo: (typeof gallery.photos)[number]; originalIndex: number }>
    > = [[], [], []];
    gallery.photos.forEach((photo, i) => {
      colItems[i % 3]?.push({ photo, originalIndex: i });
    });
    return [
      { id: 'col-left', isCenter: false, items: colItems[0] ?? [] },
      { id: 'col-center', isCenter: true, items: colItems[1] ?? [] },
      { id: 'col-right', isCenter: false, items: colItems[2] ?? [] },
    ];
  }, [gallery.photos]);

  const [activeTestimonialIdx, setActiveTestimonialIdx] = useState(0);
  const safeTestimonialIdx = Math.min(activeTestimonialIdx, Math.max(0, testimonials.length - 1));
  const activeTestimonial = testimonials[safeTestimonialIdx];

  // Bounded scroll-linked drift for the hero background and middle gallery column.
  const heroBgRef = useRef<HTMLDivElement>(null);
  const midColRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let rafId = 0;

    const update = () => {
      rafId = 0;
      const y = window.scrollY;
      if (heroBgRef.current) {
        const shift = Math.min(72, y * 0.14);
        heroBgRef.current.style.transform = `translate3d(0, ${shift}px, 0)`;
      }
      if (midColRef.current && window.innerWidth >= 768) {
        const rect = midColRef.current.getBoundingClientRect();
        const centerOffset = (window.innerHeight * 0.5 - rect.top) * 0.04;
        const clamped = Math.max(-24, Math.min(24, centerOffset));
        midColRef.current.style.transform = `translate3d(0, ${clamped}px, 0)`;
      } else if (midColRef.current) {
        midColRef.current.style.transform = '';
      }
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(update);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    update();
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const pkgCount = selection.packages.length;
  // Track which featured package plate is currently centered in the viewport.
  useEffect(() => {
    if (pkgCount === 0) return;
    const els = pkgRefs.current.filter((el): el is HTMLDivElement => el !== null);
    if (els.length === 0) return;

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const idx = els.indexOf(entry.target as HTMLDivElement);
            if (idx !== -1) setActivePkgIndex(idx);
          }
        }
      },
      { rootMargin: '-35% 0px -45% 0px', threshold: 0.1 }
    );

    for (const el of els) io.observe(el);
    return () => io.disconnect();
  }, [pkgCount]);

  const scrollToPackage = (index: number) => {
    const el = pkgRefs.current[index];
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
  };

  return (
    <div data-home-prototype='B'>
      {/* 1. Hero: Full-Viewport Viewfinder with Rack-Focus Entrance */}
      <section className='relative -mt-14 flex min-h-[82vh] items-end overflow-hidden bg-brand-ink pt-24 pb-14 md:pb-20'>
        <div
          ref={heroBgRef}
          className='pointer-events-none absolute inset-0 will-change-transform'
          aria-hidden='true'
        >
          <img
            src={HERO_PHOTO}
            alt={HERO_PHOTO_ALT}
            className='animate-rack-focus size-full object-cover object-right opacity-65'
          />
        </div>
        <div
          aria-hidden='true'
          className='pointer-events-none absolute inset-0 bg-gradient-to-r from-brand-ink/95 via-brand-ink/65 to-brand-ink/20'
        />
        <div
          aria-hidden='true'
          className='pointer-events-none absolute inset-0 bg-gradient-to-t from-brand-ink/85 via-transparent to-brand-ink/30'
        />

        {/* Optical viewfinder corner ticks (pure geometric framing) */}
        <div
          aria-hidden='true'
          className='pointer-events-none absolute inset-x-6 top-20 bottom-8 mx-auto hidden max-w-6xl md:block'
        >
          <span className='absolute top-0 left-0 size-5 border-t border-l border-brand-300/45' />
          <span className='absolute top-0 right-0 size-5 border-t border-r border-brand-300/45' />
          <span className='absolute bottom-0 left-0 size-5 border-b border-l border-brand-300/45' />
          <span className='absolute right-0 bottom-0 size-5 border-r border-b border-brand-300/45' />
        </div>

        <div className='relative mx-auto w-full max-w-6xl px-6'>
          <div className='max-w-2xl'>
            <h1 className='font-display-b text-balance text-5xl font-bold leading-[0.98] tracking-[-0.03em] text-white sm:text-6xl lg:text-7xl'>
              {settings.homeTitle}
            </h1>
            <p className='mt-5 max-w-[46ch] text-pretty text-base leading-relaxed text-white/90 md:text-lg'>
              {settings.homeDescription}
            </p>
            <div className='mt-7 flex flex-wrap items-center gap-3'>
              <Link
                to='/book'
                className='inline-flex h-11 items-center gap-2 rounded-lg bg-primary px-6 text-sm font-medium text-primary-foreground transition-colors hover:bg-brand-primary-hover focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring'
              >
                <CalendarPlus className='size-4' aria-hidden='true' />
                Book now
              </Link>
              <Link
                to='/services'
                className='inline-flex h-11 items-center rounded-lg border border-white/40 bg-brand-ink/40 px-6 text-sm font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring'
              >
                Services
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Featured Packages: Sticky Index Rail + Exhibition Plates */}
      {selection.packages.length > 0 && (
        <section className='mx-auto max-w-6xl px-6 py-24'>
          <div className='grid gap-12 lg:grid-cols-12'>
            <div className='lg:sticky lg:top-24 lg:col-span-4 lg:self-start'>
              <h2 className='font-display-b text-balance text-3xl font-bold tracking-[-0.025em] text-brand-ink sm:text-4xl dark:text-foreground'>
                {featuredHeading}
              </h2>
              <p className='mt-3 text-sm leading-relaxed text-muted-foreground'>
                Select a session plate to inspect pricing, duration, and included prints.
              </p>

              <nav aria-label='Featured packages index' className='mt-8 hidden space-y-1 lg:block'>
                {selection.packages.map((pkg, i) => {
                  const active = i === activePkgIndex;
                  const price = peso(pkg.priceCents);
                  return (
                    <button
                      key={pkg.id}
                      type='button'
                      onClick={() => scrollToPackage(i)}
                      className={cn(
                        'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring',
                        active
                          ? 'bg-brand-ink font-medium text-white dark:bg-card dark:text-foreground'
                          : 'text-muted-foreground hover:bg-wash-a hover:text-foreground'
                      )}
                    >
                      <span className='truncate'>{pkg.name}</span>
                      {price && <span className='shrink-0 font-mono text-xs'>{price}</span>}
                    </button>
                  );
                })}
              </nav>

              <Link
                to='/packages'
                className='mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 dark:text-brand-300 dark:hover:text-brand-200'
              >
                View all packages
                <ArrowRight className='size-4' aria-hidden='true' />
              </Link>
            </div>

            <div className='space-y-10 lg:col-span-8'>
              {selection.packages.map((pkg, i) => {
                const active = i === activePkgIndex;
                const price = peso(pkg.priceCents);
                return (
                  <div
                    key={pkg.id}
                    ref={(el) => {
                      pkgRefs.current[i] = el;
                    }}
                  >
                    <Link
                      to='/packages/$slug'
                      params={{ slug: pkg.slug }}
                      className={cn(
                        'group block overflow-hidden rounded-2xl border bg-card transition-all duration-500 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring',
                        active
                          ? 'border-primary/50'
                          : 'border-line-soft opacity-95 hover:opacity-100'
                      )}
                    >
                      <div className='relative aspect-[16/10] overflow-hidden'>
                        <CoverPanel
                          name={pkg.name}
                          coverImageUrl={pkg.coverImageUrl}
                          className='size-full rounded-none transition-transform duration-700 ease-out group-hover:scale-[1.03] motion-reduce:transition-none'
                        />
                      </div>
                      <div className='p-6 md:p-8'>
                        <div className='flex flex-wrap items-baseline justify-between gap-4'>
                          <h3 className='font-display-b text-2xl font-bold tracking-[-0.02em] text-brand-ink md:text-3xl dark:text-foreground'>
                            {pkg.name}
                          </h3>
                          {price && (
                            <span className='font-mono text-base font-semibold text-brand-700 dark:text-brand-300'>
                              {price}
                            </span>
                          )}
                        </div>
                        <p className='mt-2 text-sm leading-relaxed text-muted-foreground'>
                          {pkg.description}
                        </p>
                        <div className='mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-line-soft pt-4'>
                          <div className='flex flex-wrap gap-2'>
                            {pkg.durationMinutes != null && (
                              <span className='rounded-md bg-wash-a px-2.5 py-1 font-mono text-xs text-foreground'>
                                {pkg.durationMinutes} min
                              </span>
                            )}
                            {pkg.inclusions.slice(0, 2).map((inc) => (
                              <span
                                key={inc.id}
                                className='rounded-md bg-wash-a px-2.5 py-1 font-mono text-xs text-muted-foreground'
                              >
                                {inclusionPhrase(inc)}
                              </span>
                            ))}
                          </div>
                          <span className='inline-flex items-center gap-1 text-sm font-medium text-brand-700 dark:text-brand-300'>
                            Inspect package
                            <ArrowUpRight className='size-4' aria-hidden='true' />
                          </span>
                        </div>
                      </div>
                    </Link>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* 3. The Work: Dark-Floor Exhibition Wall with Parallax Columns */}
      <section className='bg-brand-ink py-24 text-white'>
        <div className='mx-auto max-w-6xl px-6'>
          <div className='flex flex-wrap items-end justify-between gap-4'>
            <h2 className='font-display-b text-balance text-3xl font-bold tracking-[-0.025em] text-white sm:text-4xl'>
              {settings.kickerGallery}
            </h2>
            <Link
              to='/about'
              className='text-sm font-medium text-brand-200 underline underline-offset-4 hover:text-white'
            >
              More of the work on About
            </Link>
          </div>

          {gallery.photos.length > 0 ? (
            <div className='mt-12 grid gap-4 md:grid-cols-3 md:gap-5'>
              {galleryColumns.map((col) => (
                <div
                  key={col.id}
                  ref={col.isCenter ? midColRef : undefined}
                  className={cn('space-y-4 md:space-y-5', col.isCenter && 'md:pt-10')}
                >
                  {col.items.map(({ photo, originalIndex }) => (
                    <button
                      key={photo.id}
                      type='button'
                      onClick={() => setViewerIndex(originalIndex)}
                      aria-label={photo.title ?? GALLERY_ALT_FALLBACK}
                      className='group relative block w-full cursor-zoom-in overflow-hidden rounded-xl border border-white/10 bg-brand-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring'
                    >
                      <img
                        src={photo.photoUrl}
                        alt={photo.title ?? GALLERY_ALT_FALLBACK}
                        loading='lazy'
                        className='w-full object-cover object-[50%_20%] transition-transform duration-700 ease-out group-hover:scale-[1.03] motion-reduce:transition-none'
                      />
                      <span
                        aria-hidden='true'
                        className='pointer-events-none absolute right-3 bottom-3 inline-flex size-9 items-center justify-center rounded-full bg-brand-ink/75 text-white opacity-0 backdrop-blur-sm transition-opacity duration-300 group-hover:opacity-100'
                      >
                        <Maximize2 className='size-4' />
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <p className='mt-8 text-white/70'>Portfolio coming soon.</p>
          )}

          <PhotoViewer slides={slides} index={viewerIndex} onClose={() => setViewerIndex(null)} />
        </div>
      </section>

      {/* 4. Services: Interactive Directory + Pinned Darkroom Preview */}
      {services.length > 0 && activeService && (
        <section className='border-b border-line-soft bg-wash-a py-24'>
          <div className='mx-auto max-w-6xl px-6'>
            <div className='flex flex-wrap items-end justify-between gap-4'>
              <h2 className='font-display-b text-balance text-3xl font-bold tracking-[-0.025em] text-brand-ink sm:text-4xl dark:text-foreground'>
                {settings.kickerServices}
              </h2>
              <Link
                to='/services'
                className='text-sm font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 dark:text-brand-300 dark:hover:text-brand-200'
              >
                View all services
              </Link>
            </div>

            <div className='mt-10 grid gap-10 md:grid-cols-12 md:items-center'>
              <div className='divide-y divide-line-soft border-y border-line-soft md:col-span-7'>
                {services.map((service, i) => {
                  const active = i === safeServiceIdx;
                  const price = peso(service.priceCents);
                  return (
                    <Link
                      key={service.id}
                      to='/book'
                      search={{ service: service.id }}
                      aria-label={bookAriaLabel(service.name, service.priceCents)}
                      onMouseEnter={() => setHoveredServiceIdx(i)}
                      onFocus={() => setHoveredServiceIdx(i)}
                      className={cn(
                        'group flex items-center justify-between gap-4 py-5 transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring',
                        active ? 'md:px-3' : 'md:px-3 md:opacity-80 md:hover:opacity-100'
                      )}
                    >
                      <div className='flex items-center gap-4'>
                        <img
                          src={serviceImage(service)}
                          alt=''
                          aria-hidden='true'
                          className='size-14 shrink-0 rounded-lg object-cover md:hidden'
                        />
                        <div>
                          <h3 className='font-display-b text-xl font-bold text-brand-ink transition-transform duration-300 group-hover:translate-x-1 md:text-2xl dark:text-foreground'>
                            {service.name}
                          </h3>
                          {price && (
                            <p className='mt-0.5 font-mono text-xs text-brand-700 dark:text-brand-300'>
                              {price}
                            </p>
                          )}
                        </div>
                      </div>
                      <span className='inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line-soft bg-card px-3.5 py-1.5 text-xs font-medium text-foreground transition-colors group-hover:border-primary group-hover:bg-primary group-hover:text-primary-foreground'>
                        <CalendarPlus className='size-3.5' aria-hidden='true' />
                        Book
                      </span>
                    </Link>
                  );
                })}
              </div>

              <div className='hidden md:col-span-5 md:block'>
                <Link
                  to='/book'
                  search={{ service: activeService.id }}
                  aria-label={bookAriaLabel(activeService.name, activeService.priceCents)}
                  className='group relative block aspect-[4/3] overflow-hidden rounded-2xl border border-line-soft bg-brand-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring'
                >
                  <img
                    key={activeService.id}
                    src={serviceImage(activeService)}
                    alt=''
                    aria-hidden='true'
                    className='animate-plate-dissolve size-full object-cover object-[50%_20%] transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none'
                  />
                  <div
                    aria-hidden='true'
                    className='absolute inset-0 bg-gradient-to-t from-brand-ink via-brand-ink/40 to-transparent'
                  />
                  <div className='absolute inset-x-0 bottom-0 p-6'>
                    <p className='font-display-b text-2xl font-bold text-white'>
                      {activeService.name}
                    </p>
                    <p className='mt-1 font-mono text-sm text-brand-200'>
                      {peso(activeService.priceCents) ?? 'Book at a participating branch'}
                    </p>
                  </div>
                </Link>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 5. Testimonials: Interactive Spotlight Selector */}
      <section className='bg-wash-b py-24'>
        <div className='mx-auto max-w-6xl px-6'>
          <div className='flex flex-wrap items-end justify-between gap-4'>
            <h2 className='font-display-b text-balance text-3xl font-bold tracking-[-0.025em] text-brand-ink sm:text-4xl dark:text-foreground'>
              {settings.kickerTestimonials}
            </h2>
            <Link
              to='/about'
              className='text-sm font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 dark:text-brand-300 dark:hover:text-brand-200'
            >
              More kind words, and share your own
            </Link>
          </div>

          {activeTestimonial ? (
            <div className='mt-10 grid gap-8 lg:grid-cols-12'>
              <figure
                key={activeTestimonial.id}
                className='animate-plate-dissolve rounded-2xl border border-line-soft bg-card p-8 md:p-10 lg:col-span-7'
              >
                <blockquote className='font-display-b text-2xl font-semibold leading-snug text-brand-ink md:text-3xl dark:text-foreground'>
                  “{activeTestimonial.quote}”
                </blockquote>
                <figcaption className='mt-6 font-mono text-xs font-semibold uppercase tracking-wider text-brand-700 dark:text-brand-300'>
                  {activeTestimonial.person}
                </figcaption>
              </figure>

              <div className='flex flex-col gap-3 lg:col-span-5'>
                {testimonials.slice(0, 4).map((t, i) => {
                  const selected = i === safeTestimonialIdx;
                  return (
                    <button
                      key={t.id}
                      type='button'
                      onClick={() => setActiveTestimonialIdx(i)}
                      aria-pressed={selected}
                      className={cn(
                        'rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring',
                        selected
                          ? 'border-primary bg-card'
                          : 'border-line-soft bg-card/55 hover:bg-card'
                      )}
                    >
                      <p className='line-clamp-2 text-sm text-foreground/90'>“{t.quote}”</p>
                      <p className='mt-2 font-mono text-xs font-semibold text-brand-700 dark:text-brand-300'>
                        {t.person}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className='mt-8 text-muted-foreground'>
              Client words are on their way! Check back soon.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
