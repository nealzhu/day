import { copyFile } from 'node:fs/promises';
import AstroPWA from '@vite-pwa/astro';

const pwaDisabled = process.env.QIANS_PWA_DISABLE === '1';

export const pwa = pwaDisabled ? {
  name: 'retire-pwa',
  hooks: {
    'astro:build:done': ({ dir }) => copyFile(new URL('./pwa-retire.js', import.meta.url), new URL('sw.js', dir)),
  },
} : AstroPWA({
  strategies: 'injectManifest',
  srcDir: 'src/pwa',
  filename: 'sw.ts',
  injectRegister: false,
  manifest: {
    id: '/',
    name: '骞言碎语',
    short_name: '骞言碎语',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    lang: 'zh-CN',
    theme_color: '#faf8f3',
    background_color: '#faf8f3',
    icons: [
      { src: '/pwa/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/pwa/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/pwa/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  },
  injectManifest: {
    globPatterns: ['offline/index.html', 'pwa/*.png', '_astro/*.{css,js}'],
    // Apply the aggregate limit to every generated dependency. Workbox otherwise
    // warns and silently omits oversized files before the manifest transform.
    maximumFileSizeToCacheInBytes: Number.MAX_SAFE_INTEGER,
    manifestTransforms: [async entries => {
      const core = entries.filter(({ url }) => url.startsWith('_astro/'));
      if (core.length > 12 || core.some(({ size }) => size > 128 * 1024) ||
          entries.reduce((sum, { size }) => sum + size, 0) > 192 * 1024) {
        throw new Error('PWA installation assets exceed the 12-chunk / 192 KiB budget');
      }
      return { manifest: entries, warnings: [] };
    }],
  },
});
