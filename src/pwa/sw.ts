/// <reference lib="webworker" />

import { setCacheNameDetails } from 'workbox-core';
import { matchPrecache, precacheAndRoute, type PrecacheEntry } from 'workbox-precaching';
import type { RouteHandlerCallback } from 'workbox-core/types.js';
import { CacheExpiration, ExpirationPlugin } from 'workbox-expiration';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';
import offlinePage from '../../public/offline/index.html?raw';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: PrecacheEntry[] };

const origin = self.location.origin;
const cdn = 'https://site-cdn.qians.day';
const corePath = /^\/_astro\/[\w.-]+\.[\w-]{8}\.(?:js|css)$/;
const pagePath = /^\/(?:posts\/[^/]+\/?|categories(?:\/[^/]+)?\/?)?$/;
const fontPath = /^\/fonts\/lxgw-wenkai\/v[\w.-]+\/[a-f0-9]{20}\.woff2$/;
const fontSheetPath = /^\/fonts\/lxgw-wenkai\/v[\w.-]+\/faces(?:\.[a-f0-9]{16})?\.css$/;
const imagePath = /^\/(?:posts\/[\w-]+\/[^/]+|site\/card-placeholder)-[a-f0-9]{12}\.webp$/;
const KiB = 1024;
const day = 86400;

function cache(kind: string, maxEntries: number, days: number, maxBytes: number, mime: RegExp, cdnPolicy?: 'immutable' | 'revalidate') {
  const cacheName = `qians-pwa-${kind}-v1`;
  const expiration = {
    maxEntries,
    maxAgeSeconds: days * day,
    // Workbox tracks expiration by URL. CDN responses can vary by Origin.
    ...(cdnPolicy && { matchOptions: { ignoreVary: true } }),
  };

  if (cdnPolicy) {
    // An older worker could remove the timestamp but leave the CDN response behind.
    self.addEventListener('activate', event => {
      event.waitUntil((async () => {
        if (!await caches.has(cacheName)) return;
        const store = await caches.open(cacheName);
        const policy = new CacheExpiration(cacheName, expiration);
        for (const request of await store.keys()) {
          if (await policy.isURLExpired(request.url)) await store.delete(request, expiration.matchOptions);
        }
        await policy.expireEntries();
      })().catch(() => {}));
    });
  }

  return {
    cacheName,
    plugins: [
      {
        async cacheWillUpdate({ request, response }: { request: Request; response: Response }) {
          const control = response.headers.get('cache-control') ?? '';
          const vary = response.headers.get('vary') ?? '';
          if (response.status !== 200 || response.redirected || response.url !== request.url ||
              !['basic', 'cors'].includes(response.type) || !mime.test(response.headers.get('content-type') ?? '') ||
              /\b(?:private|no-store)\b/i.test(control) || /(?:\*|cookie|authorization)/i.test(vary) ||
              (cdnPolicy === 'immutable' && !/\bimmutable\b/i.test(control)) ||
              Number(response.headers.get('content-length')) > maxBytes) return null;

          // The wire length may be missing or compressed. Bound decoded bytes before writing.
          const reader = response.clone().body?.getReader();
          if (!reader) return null;
          let bytes = 0;
          try {
            for (;;) {
              const { value, done } = await reader.read();
              if (done) return response;
              bytes += value.byteLength;
              if (bytes > maxBytes) return null;
            }
          } catch {
            return null;
          } finally {
            void reader.cancel().catch(() => {});
          }
        },
      },
      new ExpirationPlugin(expiration),
    ],
  };
}

const assets = new CacheFirst(cache('assets', 72, 45, 128 * KiB, /^(?:text\/css|(?:text|application)\/javascript)\b/i));
const images = new CacheFirst(cache('images', 32, 30, 640 * KiB, /^image\/webp\b/i, 'immutable'));
const fonts = new CacheFirst(cache('fonts', 192, 45, 96 * KiB, /^font\/woff2\b/i, 'immutable'));
const fontSheets = new NetworkFirst({
  ...cache('font-css', 6, 45, 384 * KiB, /^text\/css\b/i, 'revalidate'),
  networkTimeoutSeconds: 2,
});
const html = cache('html', 32, 30, 384 * KiB, /^text\/html\b/i);
const pages = new NetworkFirst({
  cacheName: html.cacheName,
  networkTimeoutSeconds: 2.5,
  plugins: [
    ...html.plugins,
    {
      requestWillFetch: async ({ request }) => new Request(request, { signal: AbortSignal.timeout(10_000) }),
      async fetchDidSucceed({ request, response }) {
        if (response.status >= 500) throw new Error('Page server unavailable');
        if (response.status === 404 || response.status === 410) {
          await caches.open(html.cacheName).then(store => store.delete(request)).catch(() => false);
        }
        return response;
      },
    },
  ],
});

setCacheNameDetails({ prefix: 'qians-pwa', precache: 'shell', suffix: 'v1' });
const manifest = self.__WB_MANIFEST;
const entryUrl = (entry: string | PrecacheEntry) => typeof entry === 'string' ? entry : entry.url;
const isCore = (entry: string | PrecacheEntry) => corePath.test(new URL(entryUrl(entry), origin).pathname);
const core = manifest.filter(isCore).map(entryUrl);
precacheAndRoute(manifest.filter(entry => !isCore(entry) && entryUrl(entry) !== 'manifest.webmanifest'), {
  directoryIndex: 'index.html',
  cleanURLs: false,
  ignoreURLParametersMatching: [],
});

// Retain hashed dependencies across worker versions. A still-open tab may request its lazy
// gallery chunk for the first time after the production origin has moved to B (or back to A).
self.addEventListener('install', event => {
  event.waitUntil(Promise.all(core.map(async url => {
    const request = new Request(new URL(url, origin));
    const [response, completed] = assets.handleAll({ event, request });
    const [result] = await Promise.all([response, completed]);
    if (!result.ok || !(await caches.match(request, { cacheName: assets.cacheName }))) {
      throw new Error(`PWA dependency could not be stored: ${url}`);
    }
  })));
});

async function offlineResponse() {
  const shell = await matchPrecache('/offline/index.html');
  return new Response(shell?.body ?? offlinePage, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function publicRequest(request: Request, url: URL) {
  return !url.search && !request.headers.has('authorization') && !request.headers.has('range');
}

registerRoute(
  ({ request, url }) => url.origin === origin && request.mode === 'navigate' &&
    publicRequest(request, url) && pagePath.test(url.pathname),
  ({ event, request }) => pages.handle({ event, request }).catch(offlineResponse),
);
registerRoute(
  ({ request, url }) => url.origin === origin && request.mode === 'navigate' &&
    publicRequest(request, url) && !/^\/(?:api|auth|comments|pagefind|_astro)(?:\/|$)/.test(url.pathname) &&
    !/\.[a-z\d]+$/i.test(url.pathname),
  ({ request }) => fetch(request).catch(offlineResponse),
);
registerRoute(
  ({ request, url }) => url.origin === origin && corePath.test(url.pathname) && publicRequest(request, url),
  assets,
);
function validatedCdnFetch(strategy: CacheFirst): RouteHandlerCallback {
  return async ({ event, request }) => {
    if (request.mode === 'cors') return strategy.handle({ event, request });
    // Images and WebKit fonts can use no-cors. Fetch an inspectable, credential-free copy.
    const cors = new Request(request, { mode: 'cors', credentials: 'omit', redirect: 'error' });
    try {
      return await strategy.handle({ event, request: cors });
    } catch {
      // An earlier uncontrolled no-cors request may have populated the HTTP
      // cache with a representation that has no Access-Control-Allow-Origin.
      try {
        return await strategy.handle({ event, request: new Request(cors, { cache: 'reload' }) });
      } catch {
        // Keep the browser's normal request working on origins without R2 CORS access.
        return fetch(request);
      }
    }
  };
}

registerRoute(
  ({ request, url }) => url.origin === cdn && request.destination === 'font' &&
    publicRequest(request, url) && fontPath.test(url.pathname),
  validatedCdnFetch(fonts),
);
registerRoute(
  ({ request, url }) => url.origin === cdn && request.mode === 'cors' && request.destination === 'style' &&
    publicRequest(request, url) && fontSheetPath.test(url.pathname),
  fontSheets,
);
registerRoute(
  ({ request, url }) => url.origin === cdn && request.destination === 'image' &&
    publicRequest(request, url) && imagePath.test(url.pathname),
  validatedCdnFetch(images),
);
