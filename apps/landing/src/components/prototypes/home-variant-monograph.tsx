import { Link } from '@tanstack/react-router';
import { cn } from 'cn';
import { ArrowUpRight, CalendarPlus, ChevronLeft, ChevronRight, Maximize2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { selectFeaturedPackages } from '../../lib/featured';
import { bookAriaLabel, peso } from '../../lib/format';
import type { HomePrototypeProps } from '../../lib/home-prototype';
import { paginateTestimonials } from '../../lib/home-testimonials';
import { serviceImage } from '../../lib/service-image';
import { GALLERY_ALT_FALLBACK, photoSlides } from '../../lib/viewer';
import { CoverPanel } from '../cover-panel';
import { HERO_PHOTO, HERO_PHOTO_ALT } from '../home-copy';
import { inclusionPhrase } from '../inclusions-list';
import { PhotoViewer } from '../photo-viewer';

// PROTOTYPE Variant A: "Monograph" (Editorial Light Table & Contact Sheet).
// Typography: Bodoni Moda Variable (display/headings) + Figtree + Geist Mono.
// Motion thesis: Shutter-wipe reveal on light-table frames + smooth cross-dissolve
// when inspecting contact-sheet photographs or previewing package plates.
export function HomeVariantMonograph({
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

  // Build up to 3 light-table hero frames from real studio/gallery imagery only.
  const heroFrames = useMemo(() => {
    const base = [{ id: 'hero-studio', src: HERO_PHOTO, alt: HERO_PHOTO_ALT }];
    for (const photo of gallery.photos.slice(0, 2)) {
      base.push({
        id: photo.id,
        src: photo.photoUrl,
        alt: photo.title ?? GALLERY_ALT_FALLBACK,
      });
    }
    return base;
  }, [gallery.photos]);

  const [heroIndex, setHeroIndex] = useState(0);
  const safeHeroIndex = Math.min(heroIndex, Math.max(0, heroFrames.length - 1));
  const activeHero = heroFrames[safeHeroIndex] ?? heroFrames[0];

  const [gallerySelected, setGallerySelected] = useState(0);
  const safeGalleryIndex = Math.min(gallerySelected, Math.max(0, gallery.photos.length - 1));
  const activeGalleryPhoto = gallery.photos[safeGalleryIndex];
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const slides = useMemo(() => photoSlides(gallery.photos, { captions: false }), [gallery.photos]);

  const [hoveredPackageIdx, setHoveredPackageIdx] = useState(0);
  const safePkgIdx = Math.min(hoveredPackageIdx, Math.max(0, selection.packages.length - 1));
  const activePackage = selection.packages[safePkgIdx];

  const pages = paginateTestimonials(testimonials);
  const [page, setPage] = useState(0);
  const safePage = Math.min(page, Math.max(0, pages.length - 1));
  const currentTestimonials = pages[safePage]?.items ?? [];
  const lead = currentTestimonials[0];
  const sides = currentTestimonials.slice(1, 3);

  return (
    <div data-home-prototype='A'>
      {/* 1. Hero: Asymmetric Light-Table Split under the sticky glass header */}
      <section className='relative -mt-14 overflow-hidden bg-brand-ink pt-24 pb-16 md:pt-28 md:pb-24'>
        <div className='mx-auto grid max-w-6xl items-center gap-10 px-6 lg:grid-cols-12 lg:gap-12'>
          <div className='lg:col-span-6'>
            <h1 className='font-display-a text-balance text-4xl font-semibold leading-[1.03] tracking-[-0.025em] text-white sm:text-5xl lg:text-6xl'>
              {settings.homeTitle}
            </h1>
            <p className='mt-6 max-w-[46ch] text-pretty text-base leading-relaxed text-white/85 md:text-lg'>
              {settings.homeDescription}
            </p>
            <div className='mt-9 flex flex-wrap items-center gap-3'>
              <Link
                to='/book'
                className='inline-flex h-11 items-center gap-2 rounded-lg bg-primary px-6 text-sm font-medium text-primary-foreground transition-colors hover:bg-brand-primary-hover focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring'
              >
                <CalendarPlus className='size-4' aria-hidden='true' />
                Book now
              </Link>
              <Link
                to='/services'
                className='inline-flex h-11 items-center rounded-lg border border-white/35 px-6 text-sm font-medium text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring'
              >
                Services
              </Link>
            </div>
          </div>

          <div className='lg:col-span-6'>
            <div className='relative aspect-[4/3] overflow-hidden rounded-2xl border border-white/15 bg-brand-ink'>
              {activeHero && (
                <img
                  key={activeHero.id}
                  src={activeHero.src}
                  alt={activeHero.alt}
                  className='animate-shutter-wipe animate-ken-burns size-full object-cover'
                />
              )}
              <div
                aria-hidden='true'
                className='pointer-events-none absolute inset-0 bg-gradient-to-t from-brand-ink/45 via-transparent to-transparent'
              />
            </div>

            {heroFrames.length > 1 && (
              <div className='mt-4 flex items-center justify-between gap-4'>
                <div className='flex items-center gap-2.5'>
                  {heroFrames.map((frame, i) => (
                    <button
                      key={frame.id}
                      type='button'
                      onClick={() => setHeroIndex(i)}
                      aria-label={`Preview frame ${i + 1}: ${frame.alt}`}
                      aria-pressed={i === safeHeroIndex}
                      className={cn(
                        'relative size-14 overflow-hidden rounded-lg border transition-all focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring',
                        i === safeHeroIndex
                          ? 'border-brand-300 ring-2 ring-brand-400/50'
                          : 'border-white/15 opacity-60 hover:opacity-100'
                      )}
                    >
                      <img src={frame.src} alt='' className='size-full object-cover' />
                    </button>
                  ))}
                </div>
                <span className='font-mono text-xs tracking-wider text-brand-200'>
                  {String(safeHeroIndex + 1).padStart(2, '0')} /{' '}
                  {String(heroFrames.length).padStart(2, '0')}
                </span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. The Work: Contact Sheet Stage (active light-table plate + thumbnail index) */}
      <section className='mx-auto max-w-6xl px-6 py-20'>
        <div className='flex flex-wrap items-end justify-between gap-4'>
          <h2 className='font-display-a text-balance text-3xl font-semibold tracking-[-0.02em] text-brand-ink sm:text-4xl dark:text-foreground'>
            {settings.kickerGallery}
          </h2>
          <Link
            to='/about'
            className='text-sm font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 dark:text-brand-300 dark:hover:text-brand-200'
          >
            More of the work on About
          </Link>
        </div>

        {gallery.photos.length > 0 && activeGalleryPhoto ? (
          <div className='mt-10 grid gap-8 lg:grid-cols-12 lg:items-start'>
            <div className='lg:col-span-7'>
              <button
                type='button'
                onClick={() => setViewerIndex(safeGalleryIndex)}
                aria-label={`Open ${activeGalleryPhoto.title ?? GALLERY_ALT_FALLBACK} in viewer`}
                className='group relative block aspect-[4/3] w-full cursor-zoom-in overflow-hidden rounded-2xl border border-line-soft bg-card focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring'
              >
                <img
                  key={activeGalleryPhoto.id}
                  src={activeGalleryPhoto.photoUrl}
                  alt={activeGalleryPhoto.title ?? GALLERY_ALT_FALLBACK}
                  className='animate-plate-dissolve size-full object-cover object-[50%_20%] transition-transform duration-700 ease-out group-hover:scale-[1.02] motion-reduce:transition-none'
                />
                <span className='pointer-events-none absolute right-4 bottom-4 inline-flex items-center gap-1.5 rounded-full bg-brand-ink/80 px-3 py-1.5 font-mono text-xs text-white backdrop-blur-sm transition-transform duration-300 group-hover:scale-105'>
                  <Maximize2 className='size-3.5' aria-hidden='true' />
                  Inspect
                </span>
              </button>
            </div>

            <div className='lg:col-span-5'>
              <div className='grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-3'>
                {gallery.photos.map((photo, i) => {
                  const selected = i === safeGalleryIndex;
                  return (
                    <button
                      key={photo.id}
                      type='button'
                      onClick={() => setGallerySelected(i)}
                      aria-label={`Select frame ${i + 1}: ${photo.title ?? GALLERY_ALT_FALLBACK}`}
                      aria-pressed={selected}
                      className={cn(
                        'group relative aspect-square overflow-hidden rounded-xl border bg-card transition-all focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring',
                        selected
                          ? 'border-primary ring-2 ring-primary/35'
                          : 'border-line-soft opacity-75 hover:opacity-100'
                      )}
                    >
                      <img
                        src={photo.photoUrl}
                        alt=''
                        loading='lazy'
                        className='size-full object-cover object-[50%_20%] transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none'
                      />
                    </button>
                  );
                })}
              </div>
              <p className='mt-4 font-mono text-xs text-muted-foreground'>
                Frame {safeGalleryIndex + 1} of {gallery.photos.length}. Click any frame to preview,
                then inspect full screen.
              </p>
            </div>
          </div>
        ) : (
          <p className='mt-8 text-muted-foreground'>Portfolio coming soon.</p>
        )}

        <PhotoViewer slides={slides} index={viewerIndex} onClose={() => setViewerIndex(null)} />
      </section>

      {/* 3. Featured Packages: Editorial Spec Ledger + Sticky Preview Plate */}
      {selection.packages.length > 0 && activePackage && (
        <section className='border-y border-line-soft bg-wash-a py-20'>
          <div className='mx-auto max-w-6xl px-6'>
            <div className='flex flex-wrap items-end justify-between gap-4'>
              <h2 className='font-display-a text-balance text-3xl font-semibold tracking-[-0.02em] text-brand-ink sm:text-4xl dark:text-foreground'>
                {featuredHeading}
              </h2>
              <Link
                to='/packages'
                className='text-sm font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 dark:text-brand-300 dark:hover:text-brand-200'
              >
                All packages
              </Link>
            </div>

            <div className='mt-10 grid gap-8 lg:grid-cols-12 lg:items-start'>
              <div className='divide-y divide-line-soft border-y border-line-soft lg:col-span-5'>
                {selection.packages.map((pkg, i) => {
                  const isActive = i === safePkgIdx;
                  const price = peso(pkg.priceCents);
                  return (
                    <Link
                      key={pkg.id}
                      to='/packages/$slug'
                      params={{ slug: pkg.slug }}
                      onMouseEnter={() => setHoveredPackageIdx(i)}
                      onFocus={() => setHoveredPackageIdx(i)}
                      className={cn(
                        'group block py-5 transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring',
                        isActive ? 'lg:bg-card/80 lg:px-4' : 'lg:px-4 lg:hover:bg-card/50'
                      )}
                    >
                      <div className='mb-4 overflow-hidden rounded-xl lg:hidden'>
                        <CoverPanel
                          name={pkg.name}
                          coverImageUrl={pkg.coverImageUrl}
                          className='aspect-[16/10] h-auto w-full rounded-xl'
                        />
                      </div>
                      <div className='flex items-baseline justify-between gap-4'>
                        <h3 className='font-display-a text-2xl font-semibold text-brand-ink dark:text-foreground'>
                          {pkg.name}
                        </h3>
                        {price && (
                          <span className='shrink-0 font-mono text-sm font-medium text-brand-700 dark:text-brand-300'>
                            {price}
                          </span>
                        )}
                      </div>
                      <p className='mt-1.5 font-mono text-xs text-muted-foreground'>
                        {[
                          pkg.durationMinutes != null ? `${pkg.durationMinutes} min` : null,
                          `${pkg.inclusions.length} inclusion${pkg.inclusions.length === 1 ? '' : 's'}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      <p className='mt-2 line-clamp-2 text-sm text-muted-foreground'>
                        {pkg.description}
                      </p>
                    </Link>
                  );
                })}
              </div>

              <div className='hidden lg:sticky lg:top-24 lg:col-span-7 lg:block'>
                <Link
                  to='/packages/$slug'
                  params={{ slug: activePackage.slug }}
                  className='group block overflow-hidden rounded-2xl border border-line-soft bg-card focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring'
                >
                  <div className='relative aspect-[4/3] overflow-hidden'>
                    <div key={activePackage.id} className='animate-plate-dissolve size-full'>
                      <CoverPanel
                        name={activePackage.name}
                        coverImageUrl={activePackage.coverImageUrl}
                        className='size-full rounded-none transition-transform duration-700 ease-out group-hover:scale-[1.03] motion-reduce:transition-none'
                      />
                    </div>
                  </div>
                  <div className='p-6'>
                    <div className='flex items-baseline justify-between gap-4'>
                      <h3 className='font-display-a text-2xl font-semibold text-brand-ink dark:text-foreground'>
                        {activePackage.name}
                      </h3>
                      <span className='inline-flex items-center gap-1 text-sm font-medium text-brand-700 dark:text-brand-300'>
                        View details
                        <ArrowUpRight className='size-4' aria-hidden='true' />
                      </span>
                    </div>
                    {activePackage.inclusions.length > 0 && (
                      <ul className='mt-4 grid grid-cols-2 gap-x-4 gap-y-1.5'>
                        {activePackage.inclusions.slice(0, 4).map((inc) => (
                          <li
                            key={inc.id}
                            className='flex items-center gap-2 text-sm text-foreground/85'
                          >
                            <span className='size-1 shrink-0 rounded-full bg-primary' />
                            <span className='truncate'>{inclusionPhrase(inc)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </Link>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 4. Services: Studio Lens Grid */}
      {services.length > 0 && (
        <section className='mx-auto max-w-6xl px-6 py-20'>
          <div className='flex flex-wrap items-end justify-between gap-4'>
            <h2 className='font-display-a text-balance text-3xl font-semibold tracking-[-0.02em] text-brand-ink sm:text-4xl dark:text-foreground'>
              {settings.kickerServices}
            </h2>
            <Link
              to='/services'
              className='text-sm font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 dark:text-brand-300 dark:hover:text-brand-200'
            >
              View all services
            </Link>
          </div>

          <div className='mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4'>
            {services.map((service) => {
              const price = peso(service.priceCents);
              return (
                <Link
                  key={service.id}
                  to='/book'
                  search={{ service: service.id }}
                  aria-label={bookAriaLabel(service.name, service.priceCents)}
                  className='group relative block h-80 overflow-hidden rounded-2xl border border-line-soft bg-brand-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring'
                >
                  <img
                    src={serviceImage(service)}
                    alt=''
                    aria-hidden='true'
                    loading='lazy'
                    className='absolute inset-0 size-full object-cover object-[50%_20%] transition-transform duration-500 ease-out group-hover:scale-105 motion-reduce:transition-none'
                  />
                  <div className='absolute inset-0 bg-brand-ink/35' aria-hidden='true' />
                  <div
                    className='absolute inset-0 bg-gradient-to-t from-brand-ink via-brand-ink/55 to-transparent'
                    aria-hidden='true'
                  />
                  <div className='absolute inset-x-0 bottom-0 p-5'>
                    <h3 className='font-display-a text-xl font-semibold text-white'>
                      {service.name}
                    </h3>
                    <div className='mt-2 flex items-center justify-between gap-2'>
                      <span className='font-mono text-sm text-brand-200'>{price ?? ''}</span>
                      <span className='inline-flex items-center gap-1.5 rounded-full border border-white/35 bg-brand-ink/70 px-3 py-1 text-xs font-medium text-white backdrop-blur-sm transition-colors group-hover:bg-primary group-hover:border-primary'>
                        <CalendarPlus className='size-3.5' aria-hidden='true' />
                        Book
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* 5. Testimonials: Single-Voice Monograph Pull-Quote */}
      <section className='border-t border-line-soft bg-wash-b py-20'>
        <div className='mx-auto max-w-6xl px-6'>
          <div className='flex flex-wrap items-end justify-between gap-4'>
            <h2 className='font-display-a text-balance text-3xl font-semibold tracking-[-0.02em] text-brand-ink sm:text-4xl dark:text-foreground'>
              {settings.kickerTestimonials}
            </h2>
            <Link
              to='/about'
              className='text-sm font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 dark:text-brand-300 dark:hover:text-brand-200'
            >
              More kind words, and share your own
            </Link>
          </div>

          {lead ? (
            <>
              <div
                key={pages[safePage]?.id ?? 'page-empty'}
                className='mt-10 motion-safe:animate-[reveal_500ms_ease-out_both]'
              >
                <figure className='max-w-4xl'>
                  <blockquote className='font-display-a text-2xl font-normal italic leading-snug text-brand-ink sm:text-3xl md:text-4xl dark:text-foreground'>
                    “{lead.quote}”
                  </blockquote>
                  <figcaption className='mt-4 font-mono text-xs font-semibold uppercase tracking-wider text-brand-700 dark:text-brand-300'>
                    {lead.person}
                  </figcaption>
                </figure>

                {sides.length > 0 && (
                  <div className='mt-10 grid gap-4 md:grid-cols-2'>
                    {sides.map((t) => (
                      <figure key={t.id} className='rounded-xl border border-line-soft bg-card p-6'>
                        <blockquote className='text-sm leading-relaxed text-foreground/90'>
                          “{t.quote}”
                        </blockquote>
                        <figcaption className='mt-3 font-mono text-xs font-semibold uppercase tracking-wider text-brand-700 dark:text-brand-300'>
                          {t.person}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                )}
              </div>

              {pages.length > 1 && (
                <div className='mt-8 flex items-center gap-3'>
                  <button
                    type='button'
                    onClick={() => setPage(Math.max(0, safePage - 1))}
                    disabled={safePage === 0}
                    aria-label='Previous testimonials'
                    className='inline-flex size-9 items-center justify-center rounded-full border border-line-soft bg-card text-brand-ink transition-opacity hover:bg-wash-a focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring disabled:opacity-40 dark:text-foreground'
                  >
                    <ChevronLeft className='size-4' aria-hidden='true' />
                  </button>
                  <span className='font-mono text-xs text-muted-foreground'>
                    {safePage + 1} / {pages.length}
                  </span>
                  <button
                    type='button'
                    onClick={() => setPage(Math.min(pages.length - 1, safePage + 1))}
                    disabled={safePage === pages.length - 1}
                    aria-label='Next testimonials'
                    className='inline-flex size-9 items-center justify-center rounded-full border border-line-soft bg-card text-brand-ink transition-opacity hover:bg-wash-a focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring disabled:opacity-40 dark:text-foreground'
                  >
                    <ChevronRight className='size-4' aria-hidden='true' />
                  </button>
                </div>
              )}
            </>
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
