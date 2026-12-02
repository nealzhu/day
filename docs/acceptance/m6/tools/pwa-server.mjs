// Loopback-only production artifacts, with replaceable Pages releases and an R2 representation.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { fontDirectory, fontPrefix } from '../../../../scripts/font-assets.mjs';
import { giscusClientFixture, giscusWidgetFixture } from '../../../../tests/fixtures.mjs';
import { cardPlaceholderFile, cardPlaceholderKey } from '../../../../scripts/card-placeholder.mjs';

if (!process.argv[2]) throw new Error('Pass the PWA fixture directory');
const root = resolve(process.argv[2]);
const records = [];
let release = 'A';
let fault = '';

const types = {
  html: 'text/html', js: 'application/javascript', css: 'text/css', json: 'application/json',
  webmanifest: 'application/manifest+json', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2',
};
const immutable = 'public, max-age=31536000, immutable';
const defaultCache = 'max-age=0, must-revalidate';
const notFound = () => ({ status: 404, data: '404', type: 'text/plain' });

async function send(req, res, { status = 200, data, type, headers = {}, compress = true }) {
  const body = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const encoded = compress && /^(?:text\/|application\/(?:javascript|json|manifest))/.test(type) &&
    req.headers['accept-encoding']?.includes('br') ? brotliCompressSync(body) : body;
  if (records.length < 20000) records.push({ release, url: req.url, method: req.method, worker: req.headers['service-worker'],
    destination: req.headers['sec-fetch-dest'], mode: req.headers['sec-fetch-mode'], status, bytes: encoded.length });
  // Apply response latency to both direct browser requests and worker fetches.
  if (fault === 'shape-transport' && !req.url.startsWith('/__fixture/')) {
    await new Promise(resolve => setTimeout(resolve, 150 + encoded.length / 600));
  }
  res.writeHead(status, {
    'Content-Type': type, 'Cache-Control': defaultCache, 'Content-Length': encoded.length,
    ...(encoded === body ? {} : { 'Content-Encoding': 'br' }), ...headers,
  });
  res.end(req.method === 'HEAD' ? undefined : encoded);
}

async function pageOrigin(req, url) {
  const { pathname } = url;
  if (pathname.startsWith('/__fixture/')) {
    if (req.method === 'POST') {
      const next = url.searchParams.get('release');
      if (['base', 'candidate', 'A', 'B', 'retire'].includes(next)) release = next;
      if (url.searchParams.has('fault')) fault = url.searchParams.get('fault');
      if (url.searchParams.has('reset')) records.length = 0;
    }
    return { data: JSON.stringify(pathname.endsWith('/records') ? records : { release, fault }), type: 'application/json', compress: false };
  }
  const dist = join(root, release, 'dist');
  if (fault === 'slow-html' && pathname === '/posts/m2-smoke-test/') await new Promise(resolve => setTimeout(resolve, 4500));
  if (fault === 'bad-html' && pathname === '/posts/m2-smoke-test/') return { status: 502, data: '502', type: 'text/html' };
  if (pathname.endsWith('/index.html') && pathname !== '/index.html') {
    return { status: 308, data: '', type: 'text/html', headers: { Location: pathname.slice(0, -10) + url.search } };
  }
  let path = join(dist, pathname);
  const file = await stat(path).catch(() => null);
  if (!file) return notFound();
  if (file.isDirectory()) {
    if (!pathname.endsWith('/')) return { status: 308, data: '', type: 'text/html', headers: { Location: pathname + '/' + url.search } };
    path = join(path, 'index.html');
  }
  const data = await readFile(path).catch(() => null);
  if (!data) return notFound();
  const headers = {};
  const rules = await readFile(join(dist, '_headers'), 'utf8');
  for (const rule of rules.trim().split(/\n\s*\n/)) {
    const [pattern, ...values] = rule.split('\n');
    const matches = pattern.endsWith('*') ? pathname.startsWith(pattern.slice(0, -1)) : pathname === pattern;
    if (matches) Object.assign(headers, Object.fromEntries(values.map(line => line.trim().split(/:\s+/, 2))));
  }
  return { data, type: types[path.split('.').at(-1)] ?? 'application/octet-stream', headers };
}

async function cdnOrigin(req, url) {
  const { pathname } = url;
  const site = 'http://localhost:37640';
  const headers = { Vary: 'Origin', 'Timing-Allow-Origin': site };
  if (req.headers.origin === site && fault !== 'no-cors') headers['Access-Control-Allow-Origin'] = site;
  if (pathname === '/client.js') return { data: giscusClientFixture, type: types.js, headers };
  if (pathname === '/zh-CN/widget') return { data: giscusWidgetFixture({ discussion: false }), type: types.html, headers };
  let path;
  const ext = pathname.split('.').at(-1);
  if (pathname.startsWith('/' + fontPrefix + '/')) {
    if (fault === ext) return { ...notFound(), status: 503, headers };
    const name = pathname.split('/').at(-1);
    path = join(fontDirectory, ext === 'css' ? 'faces.css' : name);
  } else if (pathname === '/' + cardPlaceholderKey || pathname.endsWith('/' + cardPlaceholderKey.split('/').at(-1))) {
    path = cardPlaceholderFile;
  } else if (pathname.endsWith('/test-27e984fd8dc5.webp')) {
    path = 'src/content/posts/01K00000000000000000000000/assets/test-27e984fd8dc5.webp';
  }
  if (!path) return { ...notFound(), headers };
  headers['Cache-Control'] = fault === 'mutable' ? defaultCache : immutable;
  if (fault === 'wrong-mime' && ext === 'webp') return { status: 200, data: 'wrong type', type: types.html, headers };
  return { data: await readFile(path), type: types[ext], headers };
}

for (const [port, get] of [[37640, pageOrigin], [37641, cdnOrigin]]) {
  createServer(async (req, res) => {
    if (fault === 'offline' && !req.url.startsWith('/__fixture/')) return res.destroy();
    try { await send(req, res, await get(req, new URL(req.url, `http://localhost:${port}`))); }
    catch (error) {
      console.error(error);
      res.writeHead(500).end();
    }
  }).listen(port, 'localhost', () => console.log('PWA fixture', port));
}
