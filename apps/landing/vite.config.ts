import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { devtools } from '@tanstack/devtools-vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { landingEntryBudget } from './entry-budget';

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  environments: {
    // The viewer probe maps source IDs to emitted client paths from this
    // client manifest; it must not guess identities from filenames or markers.
    client: { build: { manifest: true } },
  },
  plugins: [
    devtools(),
    cloudflare({ viteEnvironment: { name: 'ssr' } }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
    landingEntryBudget(),
  ],
});

export default config;
