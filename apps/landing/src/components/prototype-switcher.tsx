import { useNavigate } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect } from 'react';
import { cycleHomeVariant, getHomeVariantMeta, type HomeVariantId } from '../lib/home-prototype';

// PROTOTYPE switcher bar (prototype/UI.md §4): fixed bottom-center pill,
// hidden in production builds, updates `?variant=` and responds to ArrowLeft
// and ArrowRight when no form input or lightbox dialog is active.
export function PrototypeSwitcher({ current }: { current: HomeVariantId }) {
  const navigate = useNavigate();

  const go = (next: HomeVariantId) => {
    void navigate({
      to: '/',
      search: { variant: next },
      replace: true,
    });
  };

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"], .yarl__root')) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        void navigate({
          to: '/',
          search: { variant: cycleHomeVariant(current, -1) },
          replace: true,
        });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        void navigate({
          to: '/',
          search: { variant: cycleHomeVariant(current, 1) },
          replace: true,
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [current, navigate]);

  if (!import.meta.env.DEV) return null;

  const meta = getHomeVariantMeta(current);

  return (
    <aside
      aria-label='Homepage prototype switcher'
      className='fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/20 bg-zinc-950/92 px-2 py-1.5 text-white shadow-xl backdrop-blur-md'
    >
      <button
        type='button'
        onClick={() => go(cycleHomeVariant(current, -1))}
        aria-label='Previous homepage variant'
        className='inline-flex size-8 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400'
      >
        <ChevronLeft className='size-4' aria-hidden='true' />
      </button>
      <div className='flex items-center gap-2 whitespace-nowrap px-2 text-xs'>
        <span className='font-mono font-semibold text-brand-300'>
          {meta.id} ({meta.name})
        </span>
        <span className='hidden text-white/60 sm:inline'>{meta.typography}</span>
      </div>
      <button
        type='button'
        onClick={() => go(cycleHomeVariant(current, 1))}
        aria-label='Next homepage variant'
        className='inline-flex size-8 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400'
      >
        <ChevronRight className='size-4' aria-hidden='true' />
      </button>
    </aside>
  );
}
