import { Link } from '@tanstack/react-router';
import { cn } from 'cn';
import {
  ArrowUpRight,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Pause,
  Play,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { selectFeaturedPackages } from '../../lib/featured';
import { bookAriaLabel, peso } from '../../lib/format';
import { ALL_TAB_ID, deriveGalleryTabs, photosForTab } from '../../lib/gallery-tabs';
import type { HomePrototypeProps } from '../../lib/home-prototype';
import { paginateTestimonials } from '../../lib/home-testimonials';
import { serviceImage } from '../../lib/service-image';
import { GALLERY_ALT_FALLBACK, photoSlides } from '../../lib/viewer';
import { CoverPanel } from '../cover-panel';
import { HERO_PHOTO, HERO_PHOTO_ALT } from '../home-copy';
import { inclusionPhrase } from '../inclusions-list';
import { PhotoViewer } from '../photo-viewer';

// PROTOTYPE Variant C: "Atelier" (Modular Bento, Expanding Services & Live Filter).
// Typography: Instrument Serif (display/headings) + Host Grotesk Variable + Geist Mono.
// Motion thesis: Synchronized hero studio reel with explicit pause control,
// elastic-free flex expansion on the services strip, and filtered gallery reveals.
export function HomeVariantAtelier({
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

  // Auto-cycling hero studio reel built exclusively from HERO_PHOTO + live gallery photos.
  const reelFrames = useMemo(() => {
    const list = [{ id: 'reel-hero', src: HERO_PHOTO, alt: HERO_PHOTO_ALT }];
    for (const photo of gallery.photos.slice(0, 4)) {
      list.push({
        id: photo.id,
        src: photo.photoUrl,
        alt: photo.title ?? GALLERY_ALT_FALLBACK,
      });
    }
    return list;
  }, [gallery.photos]);

  const [reelIndex, setReelIndex] = useState(0);
  const [reelPaused, setReelPaused] = useState(false);
  const safeReelIndex = Math.min(reelIndex, Math.max(0, reelFrames.length - 1));
  const activeReel = reelFrames[safeReelIndex] ?? reelFrames[0];

  useEffect(() => {
    if (reelFrames.length <= 1 || reelPaused) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => {
      setReelIndex((prev) => (prev + 1) % reelFrames.length);
    }, 5000);
    return () => window.clearInterval(id);
  }, [reelFrames.length, reelPaused]);

  const tabs = useMemo(() => deriveGalleryTabs(gallery), [gallery]);
  const [selectedTab, setSelectedTab] = useState<string>(ALL_TAB_ID);
  const activeTabId = tabs.some((t) => t.id === selectedTab) ? selectedTab : ALL_TAB_ID;
  const visiblePhotos = useMemo(() => photosForTab(gallery, activeTabId), [gallery, activeTabId]);

  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const slides = useMemo(() => photoSlides(visiblePhotos, { captions: false }), [visiblePhotos]);

  const pages = paginateTestimonials(testimonials);
  const [page, setPage] = useState(0);
  const safePage = Math.min(page, Math.max(0, pages.length - 1));
  const currentTestimonials = pages[safePage]?.items ?? [];

  return (
    <div data-home-prototype='C' className='font-sans-c'>
      {/* 1. Hero: Contained 12-Column Architectural Bento */}
      <section className='mx-auto max-w-6xl px-6 pt-6 pb-16 md:pt-10'>
        <div className='grid gap-4 lg:grid-cols-12'>
          <div className='flex flex-col justify-between rounded-2xl bg-brand-ink p-8 text-white md:p-12 lg:col-span-6'>
            <div>
              <h1 className='font-display-c text-balance text-5xl font-normal leading-[0.96] tracking-[-0.02em] text-white sm:text-6xl lg:text-7xl'>
                {settings.homeTitle}
              </h1>
              <p className='mt-6 max-w-[46ch] text-pretty text-base leading-relaxed text-white/85 md:text-lg'>
                {settings.homeDescription}
              </p>
            </div>

            <div className='mt-10 flex flex-wrap items-center gap-3'>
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

          <div className='relative aspect-[4/3] overflow-hidden rounded-2xl border border-line-soft bg-brand-ink lg:col-span-6 lg:aspect-auto lg:min-h-[26rem]'>
            {activeReel && (
              <img
                key={activeReel.id}
                src={activeReel.src}
                alt={activeReel.alt}
                className={cn(
                  'animate-plate-dissolve absolute inset-0 size-full object-cover',
                  activeReel.id === 'reel-hero' ? 'object-right' : 'object-[50%_20%]'
                )}
              />
            )}
            <div
              aria-hidden='true'
              className='pointer-events-none absolute inset-0 bg-gradient-to-t from-brand-ink/70 via-transparent to-brand-ink/30'
            />

            {reelFrames.length > 1 && (
              <>
                {/* Top synchronized reel progress strip */}
                <div className='absolute inset-x-4 top-4 flex gap-1.5'>
                  {reelFrames.map((frame, i) => (
                    <button
                      key={frame.id}
                      type='button'
                      onClick={() => setReelIndex(i)}
                      aria-label={`Show studio frame ${i + 1}`}
                      className='h-1 flex-1 overflow-hidden rounded-full bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-focus-ring'
                    >
                      <span
                        key={`${frame.id}-${i === safeReelIndex ? 'active' : 'idle'}-${reelPaused ? 'paused' : 'play'}`}
                        className={cn(
                          'block h-full w-full rounded-full bg-white',
                          i < safeReelIndex && 'scale-x-100',
                          i > safeReelIndex && 'scale-x-0',
                          i === safeReelIndex &&
                            (reelPaused ? 'scale-x-100 opacity-80' : 'animate-reel-progress')
                        )}
                      />
                    </button>
                  ))}
                </div>

                <div className='absolute inset-x-4 bottom-4 flex items-center justify-between gap-2'>
                  <span className='font-mono text-xs text-white/85'>
                    {String(safeReelIndex + 1).padStart(2, '0')} /{' '}
                    {String(reelFrames.length).padStart(2, '0')}
                  </span>
                  <button
                    type='button'
                    onClick={() => setReelPaused((p) => !p)}
                    aria-label={reelPaused ? 'Resume studio reel' : 'Pause studio reel'}
                    className='inline-flex size-9 items-center justify-center rounded-full border border-white/25 bg-brand-ink/75 text-white backdrop-blur-sm transition-colors hover:bg-brand-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring'
                  >
                    {reelPaused ? (
                      <Play className='size-3.5' aria-hidden='true' />
                    ) : (
                      <Pause className='size-3.5' aria-hidden='true' />
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* 2. Services: Interactive Expanding Accordion Strip (elevated for instant clarity) */}
      {services.length > 0 && (
        <section className='mx-auto max-w-6xl px-6 py-12'>
          <div className='flex flex-wrap items-end justify-between gap-4'>
            <h2 className='font-display-c text-balance text-3xl font-normal tracking-[-0.015em] text-brand-ink sm:text-4xl dark:text-foreground'>
              {settings.kickerServices}
            </h2>
            <Link
              to='/services'
              className='text-sm font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 dark:text-brand-300 dark:hover:text-brand-200'
            >
              View all services
            </Link>
          </div>

          <div className='mt-8 flex flex-col gap-3 md:h-80 md:flex-row'>
            {services.map((service) => {
              const price = peso(service.priceCents);
              return (
                <Link
                  key={service.id}
                  to='/book'
                  search={{ service: service.id }}
                  aria-label={bookAriaLabel(service.name, service.priceCents)}
                  className='group relative flex h-44 overflow-hidden rounded-2xl border border-line-soft bg-brand-ink transition-[flex-grow] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring md:h-full md:min-w-0 md:flex-1 md:hover:flex-[1.85] md:focus-visible:flex-[1.85] motion-reduce:transition-none'
                >
                  <img
                    src={serviceImage(service)}
                    alt=''
                    aria-hidden='true'
                    loading='lazy'
                    className='absolute inset-0 size-full object-cover object-[50%_20%] transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none'
                  />
                  <div className='absolute inset-0 bg-brand-ink/35' aria-hidden='true' />
                  <div
                    className='absolute inset-0 bg-gradient-to-t from-brand-ink via-brand-ink/55 to-transparent'
                    aria-hidden='true'
                  />
                  <div className='relative mt-auto flex w-full flex-col gap-3 p-5'>
                    <div>
                      <h3 className='font-display-c text-2xl font-normal leading-tight text-white'>
                        {service.name}
                      </h3>
                      {price && <p className='mt-1 font-mono text-xs text-brand-200'>{price}</p>}
                    </div>
                    <div>
                      <span className='inline-flex items-center gap-1.5 rounded-full border border-white/35 bg-brand-ink/70 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm transition-colors group-hover:border-primary group-hover:bg-primary'>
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

      {/* 3. Featured Packages: Modular 2-Up Architectural Plates */}
      {selection.packages.length > 0 && (
        <section className='border-y border-line-soft bg-wash-a py-20'>
          <div className='mx-auto max-w-6xl px-6'>
            <div className='flex flex-wrap items-end justify-between gap-4'>
              <h2 className='font-display-c text-balance text-3xl font-normal tracking-[-0.015em] text-brand-ink sm:text-4xl dark:text-foreground'>
                {featuredHeading}
              </h2>
              <Link
                to='/packages'
                className='text-sm font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 dark:text-brand-300 dark:hover:text-brand-200'
              >
                All packages
              </Link>
            </div>

            <div className='mt-10 grid gap-6 md:grid-cols-2'>
              {selection.packages.map((pkg) => {
                const price = peso(pkg.priceCents);
                return (
                  <Link
                    key={pkg.id}
                    to='/packages/$slug'
                    params={{ slug: pkg.slug }}
                    className='group flex flex-col overflow-hidden rounded-2xl border border-line-soft bg-card focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring'
                  >
                    <div className='relative aspect-[16/10] overflow-hidden'>
                      <CoverPanel
                        name={pkg.name}
                        coverImageUrl={pkg.coverImageUrl}
                        className='size-full rounded-none transition-transform duration-700 ease-out group-hover:scale-[1.03] motion-reduce:transition-none'
                      />
                    </div>
                    <div className='flex flex-1 flex-col justify-between p-6'>
                      <div>
                        <div className='flex items-baseline justify-between gap-4'>
                          <h3 className='font-display-c text-3xl font-normal text-brand-ink dark:text-foreground'>
                            {pkg.name}
                          </h3>
                          {price && (
                            <span className='shrink-0 font-mono text-sm font-medium text-brand-700 dark:text-brand-300'>
                              {price}
                            </span>
                          )}
                        </div>
                        <p className='mt-2 line-clamp-2 text-sm leading-relaxed text-muted-foreground'>
                          {pkg.description}
                        </p>
                      </div>

                      <div className='mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-4'>
                        <div className='flex flex-wrap gap-2 font-mono text-xs text-muted-foreground'>
                          {pkg.durationMinutes != null && <span>{pkg.durationMinutes} min</span>}
                          {pkg.durationMinutes != null && pkg.inclusions.length > 0 && (
                            <span aria-hidden='true'>·</span>
                          )}
                          {pkg.inclusions.length > 0 && (
                            <span>
                              {pkg.inclusions.length} inclusion
                              {pkg.inclusions.length === 1 ? '' : 's'}
                            </span>
                          )}
                          {pkg.inclusions[0] && (
                            <>
                              <span aria-hidden='true'>·</span>
                              <span className='truncate max-w-[18ch]'>
                                {inclusionPhrase(pkg.inclusions[0])}
                              </span>
                            </>
                          )}
                        </div>
                        <span className='inline-flex items-center gap-1 text-xs font-medium text-brand-700 dark:text-brand-300'>
                          Details
                          <ArrowUpRight className='size-3.5' aria-hidden='true' />
                        </span>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* 4. The Work: Category-Filterable Print Wall */}
      <section className='mx-auto max-w-6xl px-6 py-20'>
        <div className='flex flex-wrap items-end justify-between gap-4'>
          <h2 className='font-display-c text-balance text-3xl font-normal tracking-[-0.015em] text-brand-ink sm:text-4xl dark:text-foreground'>
            {settings.kickerGallery}
          </h2>
          <Link
            to='/about'
            className='text-sm font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 dark:text-brand-300 dark:hover:text-brand-200'
          >
            More of the work on About
          </Link>
        </div>

        {gallery.photos.length > 0 ? (
          <>
            {tabs.length > 1 && (
              <fieldset className='mt-6 flex flex-wrap gap-2 border-0 p-0'>
                <legend className='sr-only'>Gallery categories</legend>
                {tabs.map((tab) => {
                  const active = tab.id === activeTabId;
                  return (
                    <button
                      key={tab.id}
                      type='button'
                      onClick={() => setSelectedTab(tab.id)}
                      aria-pressed={active}
                      className={cn(
                        'rounded-full border px-4 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring',
                        active
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-line-soft bg-card text-foreground hover:bg-wash-a'
                      )}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </fieldset>
            )}

            <div
              key={activeTabId}
              className='animate-plate-dissolve mt-8 grid grid-cols-2 gap-4 md:grid-cols-3'
            >
              {visiblePhotos.map((photo, i) => (
                <button
                  key={photo.id}
                  type='button'
                  onClick={() => setViewerIndex(i)}
                  aria-label={photo.title ?? GALLERY_ALT_FALLBACK}
                  className={cn(
                    'group relative cursor-zoom-in overflow-hidden rounded-2xl border border-line-soft bg-card focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-focus-ring',
                    i === 0 && 'col-span-2 row-span-2 aspect-[4/3] md:aspect-auto',
                    i !== 0 && 'aspect-[4/3]'
                  )}
                >
                  <img
                    src={photo.photoUrl}
                    alt={photo.title ?? GALLERY_ALT_FALLBACK}
                    loading='lazy'
                    className='size-full object-cover object-[50%_20%] transition-transform duration-500 ease-out group-hover:scale-105 motion-reduce:transition-none'
                  />
                  <span
                    aria-hidden='true'
                    className='pointer-events-none absolute right-3 bottom-3 inline-flex size-8 items-center justify-center rounded-full bg-brand-ink/75 text-white opacity-0 backdrop-blur-sm transition-opacity duration-300 group-hover:opacity-100'
                  >
                    <Maximize2 className='size-3.5' />
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className='mt-8 text-muted-foreground'>Portfolio coming soon.</p>
        )}

        <PhotoViewer slides={slides} index={viewerIndex} onClose={() => setViewerIndex(null)} />
      </section>

      {/* 5. Testimonials: Bento Quote Cards */}
      <section className='border-t border-line-soft bg-wash-b py-20'>
        <div className='mx-auto max-w-6xl px-6'>
          <div className='flex flex-wrap items-end justify-between gap-4'>
            <h2 className='font-display-c text-balance text-3xl font-normal tracking-[-0.015em] text-brand-ink sm:text-4xl dark:text-foreground'>
              {settings.kickerTestimonials}
            </h2>
            <Link
              to='/about'
              className='text-sm font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 dark:text-brand-300 dark:hover:text-brand-200'
            >
              More kind words, and share your own
            </Link>
          </div>

          {currentTestimonials.length > 0 ? (
            <>
              <div
                key={pages[safePage]?.id ?? 'page-empty'}
                className='mt-8 grid gap-4 motion-safe:animate-[reveal_500ms_ease-out_both] md:grid-cols-3'
              >
                {currentTestimonials.map((t, i) => (
                  <figure
                    key={t.id}
                    className={cn(
                      'flex flex-col justify-between rounded-2xl border border-line-soft bg-card p-6',
                      i === 0 && 'md:col-span-2 md:p-8'
                    )}
                  >
                    <blockquote
                      className={cn(
                        'font-display-c italic text-brand-ink dark:text-foreground',
                        i === 0 ? 'text-2xl leading-snug md:text-3xl' : 'text-xl leading-snug'
                      )}
                    >
                      “{t.quote}”
                    </blockquote>
                    <figcaption className='mt-6 font-mono text-xs font-semibold uppercase tracking-wider text-brand-700 dark:text-brand-300'>
                      {t.person}
                    </figcaption>
                  </figure>
                ))}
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
