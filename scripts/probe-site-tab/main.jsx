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
    <SiteTab />
    <Toaster />
  </QueryClientProvider>
);
