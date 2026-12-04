// Loopback fixture. The experiment rewrites delivery and preserves the approved WOFF2 bytes.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { baselineFont, fontRelease, fontStylesheet, immutableCache } from '../font-assets.mjs';

const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const fallback = 'public, no-cache';
const fontsLink = href => `<link rel="stylesheet" crossorigin="anonymous" href="${href}">`;
const asyncLink = href => `<link rel="stylesheet" crossorigin="anonymous" href="${href}" media="print" onload="this.media='all'"><noscript>${fontsLink(href)}</noscript>`;

// The normal archive lives in SSR HTML. Template batching is an experimental rewrite.
function batchArchive(html) {
  const archive = html.match(/<div class="posts".*?<\/section>\s*<\/div>/s)?.[0];
  if (!archive) throw new Error('Cannot find fixture archive');
  const batched = archive.replace(/(<ul[^>]*>)(.*?)(<\/ul>)/gs, (_, start, list, end) => {
    const items = list.match(/<li\b.*?<\/li>/gs) ?? [];
    let chunks = items.slice(0, 9).join('');
    for (let index = 9; index < items.length; index += 9) {
      chunks += '<template data-batch>' + items.slice(index, index + 9).join('') + '</template>';
    }
    if (items.length > 9) chunks += '<li data-batch-marker aria-hidden="true" style="grid-column:1/-1;height:1px;padding:0"></li>';
    return start + chunks + end;
  }).replace('class="posts"', 'class="posts" data-batched');
  const script = `<script>
    for (const marker of document.querySelectorAll('[data-batch-marker]')) {
      const list = marker.parentElement;
      function append() {
        const batch = list.querySelector('template[data-batch]');
        if (batch) {
          marker.before(batch.content);
          batch.remove();
        }
        if (!list.querySelector('template[data-batch]')) marker.remove();
      }
      if ('IntersectionObserver' in window) {
        const observer = new IntersectionObserver(entries => {
          if (!entries.some(entry => entry.isIntersecting)) return;
          append();
          if (marker.isConnected) { observer.unobserve(marker); observer.observe(marker); }
          else observer.disconnect();
        }, {rootMargin:'500px 0px'});
        observer.observe(marker);
        list.addEventListener('focusin', event => {
          const visible = list.querySelectorAll(':scope > li[data-archive-entry]');
          if (event.target.closest('li') === visible[visible.length - 1]) append();
        });
      } else {
        while (marker.isConnected) append();
      }
    }
  </script>`;
  return html.replace(archive, batched + '<noscript><style>[data-batched]{display:none}</style>' + archive + '</noscript>' + script);
}

export async function startResourceStaging(work, port) {
  const releases = [{ ...baselineFont, directory: join(work, 'baseline') }, fontRelease].map(release => ({
    ...release, prefix: '/' + release.prefix + '/',
  }));
  const site = `http://127.0.0.1:${port}`;
  const cdn = `http://127.0.0.1:${port + 1}`;
  const resources = new Map();
  const servers = [];
  let scenario = {};

  function send(req, res, key, extension, body, policy = fallback, extra = {}) {
    if (!resources.has(key)) {
      const bytes = Buffer.from(typeof body === 'function' ? body() : body);
      const compress = ['.html', '.css', '.js', '.svg'].includes(extension);
      const encoded = compress ? brotliCompressSync(bytes) : bytes;
      resources.set(key, { encoded, compress, tag: '"' + createHash('sha256').update(encoded).digest('hex') + '"' });
    }
    const { encoded, tag, compress } = resources.get(key);
    const headers = { 'content-type': types[extension] ?? 'application/octet-stream',
      'cache-control': policy, etag: tag, ...extra };
    if (compress) {
      headers['content-encoding'] = 'br';
      headers.vary = headers.vary ? headers.vary + ', Accept-Encoding' : 'Accept-Encoding';
    }
    if (req.headers['if-none-match'] === tag) return res.writeHead(304, headers).end();
    res.writeHead(200, { ...headers, 'content-length': encoded.length }).end(encoded);
  }

  async function serve(req, res, isCdn) {
    const url = new URL(req.url, isCdn ? cdn : site);
    const pathname = url.pathname;
    const release = releases.find(release => pathname.startsWith(release.prefix));
    if (release) {
      const { prefix } = release;
      const hashed = release.revision === fontRelease.revision && pathname === prefix + fontStylesheet;
      const extension = extname(pathname);
      if (scenario.fault?.startsWith(extension === '.css' ? 'css-' : 'woff2-')) {
        if (scenario.fault.endsWith('-failure')) return req.socket.destroy();
        if (scenario.fault.endsWith('-slow')) await new Promise(resolve => setTimeout(resolve, 3500));
      }
      const extra = { 'access-control-allow-origin': site, 'timing-allow-origin': site, vary: 'Origin' };
      if (pathname === prefix + 'faces.css' || hashed) {
        return send(req, res, (isCdn ? 'remote' : 'same-origin') + pathname, '.css', () => {
          const declarations = readFileSync(join(release.directory, 'faces.css'), 'utf8');
          return isCdn ? declarations : declarations.replaceAll('url("./', 'url("' + cdn + prefix);
        }, (scenario.immutable || hashed) ? immutableCache : fallback, extra);
      }
      const name = pathname.slice(prefix.length);
      if (isCdn && /^[a-f0-9]{20}\.woff2$/.test(name)) {
        return send(req, res, pathname, '.woff2', () => readFileSync(join(release.directory, name)), immutableCache, extra);
      }
      return res.writeHead(404).end();
    }
    const dist = resolve(work, 'site-' + (scenario.size ?? 2), 'dist');
    const path = resolve(dist, '.' + pathname + (pathname.endsWith('/') ? 'index.html' : ''));
    if (isCdn || !path.startsWith(dist + sep)) return res.writeHead(404).end();
    const extension = extname(path);
    const htmlKey = extension === '.html' ? JSON.stringify(scenario) : '';
    return send(req, res, path + htmlKey, extension, () => {
      if (extension !== '.html') return readFileSync(path);
      if (scenario.style === 'as-built') {
        const fontPath = '/' + fontRelease.prefix;
        return readFileSync(path, 'utf8')
          .replaceAll('https://site-cdn.qians.day' + fontPath, cdn + fontPath)
          .replaceAll('href="' + fontPath, 'href="' + cdn + fontPath);
      }
      const { prefix } = scenario.style === 'blocking-legacy' ? releases[0] : releases[1];
      const stylesheet = prefix + 'faces.css';
      const href = scenario.style === 'same-origin' ? stylesheet : cdn + stylesheet;
      const early = scenario.style?.includes('preconnect')
        ? `<link rel="preconnect" href="${cdn}" crossorigin>` : '';
      const link = scenario.style?.startsWith('async') ? asyncLink(href) : fontsLink(href);
      let html = readFileSync(path, 'utf8')
        .replace('<head>', '<head>' + early)
        .replace(/<link\b[^>]+href="[^"]*\/faces(?:\.[a-f0-9]{16})?\.css"[^>]*>(?:\s*<noscript><link[^>]+href="[^"]*\/faces(?:\.[a-f0-9]{16})?\.css"[^>]*><\/noscript>)?/, link);
      if (scenario.batch) html = batchArchive(html);
      if (scenario.image) {
        html = html.replace(/(<li data-archive-entry=.*?<img [^>]*?)loading="lazy"/s, (_, start) =>
          start + (scenario.image === 'eager' ? 'loading="eager"' : 'loading="lazy"') +
          ' fetchpriority="high" width="5" height="3"');
      }
      return html;
    }, extension === '.webp' ? immutableCache : fallback);
  }

  for (const isCdn of [true, false]) {
    const server = createServer((req, res) => serve(req, res, isCdn).catch(error => {
      if (error.code !== 'ENOENT') console.error(error);
      res.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
    }));
    await new Promise((ready, fail) => server.once('error', fail).listen(port + Number(isCdn), '127.0.0.1', ready));
    servers.push(server);
  }
  return { site, cdn, select: value => { scenario = value; }, close: () => servers.forEach(server => server.close()) };
}
