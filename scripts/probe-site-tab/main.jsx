import { Toaster } from '@sevendays/ui/components/sonner';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import '../../apps/admin/src/styles.css';
import { SiteTab } from '#/components/settings/site-tab';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false },
    mutations: { retry: false },
  },
});

createRoot(document.getElementById('app')).render(
  <QueryClientProvider client={queryClient}>
    {/* The admin shell's sticky top bar and the content above the Site tab,
        so SectionActions starts unstuck like _shell + SettingsScreen. */}
    <header
      data-probe-chrome="topbar"
      className="bg-background/95 sticky top-0 z-10 flex h-14 items-center gap-3 border-b px-4 backdrop-blur"
    >
      <span className="text-sm font-semibold">Sevendays admin</span>
    </header>
    <div data-probe-chrome="spacer" aria-hidden="true" style={{ height: 120 }} />
    <SiteTab />
    <Toaster />
  </QueryClientProvider>
);
