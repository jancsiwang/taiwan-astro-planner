import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { aircraftProxyConfig } from './src/proxy/aircraftProxy';

// The aircraft proxy only exists while `vite` or `vite preview` runs; a static deployment has no proxy and
// the aircraft layer says so.
export default defineConfig(({ mode }) => {
  // `npm run build:public` (GitHub Pages): see src/buildFlags.d.ts. Relative paths, because the site is served
  // under /<repository>/; and a file with our own licences and those of the bundled packages, which their terms ask
  // to ship along.
  const isPublic = mode === 'public';
  return {
    plugins: [
      react(),
      // An empty icon: otherwise browsers ask for /favicon.ico at the domain root, outside the site, and get a 404.
      isPublic && { name: 'public-icon', transformIndexHtml: () => [{ tag: 'link', attrs: { rel: 'icon', href: 'data:,' }, injectTo: 'head' as const }] },
      // Vite writes licenses.txt for the bundled packages; put the licences of this project in front.
      isPublic && {
        name: 'own-licences',
        generateBundle: {
          order: 'post' as const,
          handler(_options: unknown, bundle: Record<string, { source?: string | Uint8Array }>) {
            const own = ['LICENSE', 'src/data/LICENSE-landmarks.md'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8').trim());
            const file = bundle['licenses.txt'];
            file.source = [...own, file.source].join('\n\n---\n\n');
          },
        },
      },
    ],
    define: { __PUBLIC_BUILD__: isPublic },
    ...(isPublic && { base: './', build: { license: { fileName: 'licenses.txt' } } }),
    server: { port: 5173, strictPort: true, proxy: aircraftProxyConfig() },
    preview: { proxy: aircraftProxyConfig() },
    test: {
      include: ['src/**/*.test.ts'],
      environment: 'node',
    },
  };
});
