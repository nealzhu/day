// Build an isolated M4 fixture and serve the same HTML with a selectable font revision.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { brotliCompressSync } from 'node:zlib';
import { buildSamplePreview } from './preview.mjs';
import { baselineFont, fontRelease } from '../font-assets.mjs';
import { comments } from '../../src/lib/comments.ts';

const { values } = parseArgs({ options: {
  work: { type: 'string' }, port: { type: 'string', default: '4632' },
  variant: { type: 'string', default: 'baseline' },
  experiment: { type: 'string', default: 'regular' },
  published: { type: 'boolean' }, build: { type: 'boolean' },
} });
const variants = ['baseline', 'frequency', 'cooccurrence'];
const experiments = ['regular', 'priority', 'preload', 'expanded', 'fallback'];
const port = Number(values.port);
if (!values.work || !variants.includes(values.variant) || !experiments.includes(values.experiment) ||
    !Number.isInteger(port) || port < 1024 || port > 65_400) throw new Error('Pass --work, a valid --port, --variant and --experiment');
const work = resolve(values.work);
await readFile(join(work, values.variant, 'faces.css')).catch(error => {
  if (error.code !== 'ENOENT') throw error;
  throw new Error(`Missing ${values.variant} fonts in ${work}. See scripts/performance/README.md.`, { cause: error });
});
const project = join(work, values.published ? 'published-site' : 'fixture-site');
if (values.build) {
  await mkdir(project);
  await buildSamplePreview(project, {
    samples: !values.published, extraPosts: values.published ? undefined : 'tests/fixtures/font-heldout',
  });
}
const dist = join(project, 'dist');
await readFile(join(dist, 'index.html'));

const siteOrigin = `http://localhost:${port}`;
const fontOrigin = `http://localhost:${port + 100}`;
const prefixes = { baseline: baselineFont.prefix, frequency: `${baselineFont.prefix}-r1-frequency`, cooccurrence: fontRelease.prefix };
const mediaTypes = {
  '.html': 'text/html; charset=utf-8', '.xml': 'application/xml', '.txt': 'text/plain',
  '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};
const probeStyles = {
  'display-none': 'display:none', 'visibility-hidden': 'visibility:hidden',
  'opacity-zero': 'opacity:0', 'outside-viewport': 'position:absolute;top:10000px',
  'content-visibility-auto': 'position:absolute;top:10000px;content-visibility:auto;contain-intrinsic-size:100px 30px',
};
const fontBytes = new Map();
const pageBytes = new Map();
const digest = bytes => '"' + createHash('sha256').update(bytes).digest('hex') + '"';
function prepared(bytes, extension) {
  const encodable = ['.html', '.css', '.js', '.mjs', '.json', '.svg', '.txt'].includes(extension);
  const compressed = encodable ? brotliCompressSync(bytes) : undefined;
  return { bytes, tag: digest(bytes), compressed, compressedTag: compressed && digest(compressed), extension };
}

function send(req, res, representation) {
  const { bytes, compressed, tag, compressedTag, extension } = representation;
  const useBr = compressed && /\bbr\b/.test(req.headers['accept-encoding'] ?? '');
  const etag = useBr ? compressedTag : tag;
  const body = useBr ? compressed : bytes;
  if (compressed) res.appendHeader('Vary', 'Accept-Encoding');
  if (useBr) res.setHeader('Content-Encoding', 'br');
  res.setHeader('Content-Type', mediaTypes[extension] ?? 'application/octet-stream');
  res.setHeader('Cache-Control', extension === '.woff2' ? 'public, max-age=31536000, immutable' : 'public, no-cache');
  res.setHeader('ETag', etag);
  if (req.headers['if-none-match'] === etag) return res.writeHead(304).end();
  res.setHeader('Content-Length', body.length);
  res.end(req.method === 'HEAD' ? undefined : body);
}

function expandRanges(css) {
  return css.replace(/unicode-range:([^;}]+)/g, (_, ranges) => 'unicode-range:' + ranges.split(',').flatMap(range => {
    const limits = range.slice(2).split('-').map(hex => Number.parseInt(hex, 16));
    return Array.from({ length: (limits.at(-1) - limits[0]) + 1 }, (_, i) => 'U+' + (limits[0] + i).toString(16).toUpperCase());
  }).join(','));
}

async function handleFonts(req, res) {
  const pathname = new URL(req.url, fontOrigin).pathname;
  const name = pathname.split('/').at(-1);
  const variant = variants.find(v => pathname === `/${prefixes[v]}/${name}`);
  if (!variant || !/^(?:[a-f0-9]{20}\.woff2|faces\.css|OFL\.txt)$/.test(name)) return res.writeHead(404).end();
  const dir = join(work, variant);
  if (!fontBytes.has(pathname)) {
    let bytes = await readFile(join(dir, name));
    if (name === 'faces.css' && variant === values.variant) {
      if (values.experiment === 'expanded') bytes = Buffer.from(expandRanges(bytes.toString()));
      if (values.experiment === 'fallback') bytes = Buffer.from(bytes.toString().replaceAll('font-display:swap', 'font-display:fallback'));
    }
    fontBytes.set(pathname, prepared(bytes, extname(name)));
  }
  const requestOrigin = req.headers.origin;
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Origin', requestOrigin === comments.providerOrigin ? requestOrigin : siteOrigin);
  res.setHeader('Timing-Allow-Origin', siteOrigin);
  send(req, res, fontBytes.get(pathname));
}

async function handleSite(req, res) {
  const request = new URL(req.url, siteOrigin);
  const variant = request.searchParams.get('font') ?? values.variant;
  if (!variants.includes(variant)) return res.writeHead(404).end();
  const css = `${fontOrigin}/${prefixes[variant]}/faces.css`;
  const probe = request.pathname.match(/^\/__font-probe\/([^/]+)$/)?.[1];
  if (probe && Object.hasOwn(probeStyles, probe)) {
    const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" crossorigin href="${css}"><p id="probe" style="font-family:'Day Reading';${probeStyles[probe]}">𠮷</p></html>`;
    return send(req, res, prepared(Buffer.from(html), '.html'));
  }
  const path = resolve(dist, '.' + decodeURIComponent(request.pathname) + (request.pathname.endsWith('/') ? 'index.html' : ''));
  if (!path.startsWith(dist + sep)) return res.writeHead(404).end();
  const extension = extname(path);
  const cacheKey = extension === '.html' ? [path, variant].join('|') : path;
  if (!pageBytes.has(cacheKey)) {
    let bytes = await readFile(path);
    if (extension === '.html') {
      let html = bytes.toString().replace(/href="\/fonts\/lxgw-wenkai\/[^/"?]+\/faces(?:\.[a-f0-9]{16})?\.css"/g, `href="${css}"`);
      if (values.experiment === 'preload' || values.experiment === 'priority') {
        const first = JSON.parse(await readFile(join(work, variant + '.json'), 'utf8')).assets[0].file;
        const priority = values.experiment === 'priority' ? ' fetchpriority="high"' : '';
        const preload = `<link rel="preload" as="font" type="font/woff2" crossorigin${priority} href="${fontOrigin}/${prefixes[variant]}/${first}">`;
        html = html.replace('<head>', '<head>' + preload);
      }
      bytes = Buffer.from(html);
    }
    pageBytes.set(cacheKey, prepared(bytes, extension));
  }
  send(req, res, pageBytes.get(cacheKey));
}

async function listen(handler, bindPort) {
  const server = createServer((req, res) => handler(req, res).catch(error => {
    if (error.code !== 'ENOENT') console.error(error);
    res.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
  }));
  await new Promise((ready, reject) => server.once('error', reject).listen(bindPort, '127.0.0.1', ready));
}

await listen(handleFonts, port + 100);
await listen(handleSite, port);
console.log(`${siteOrigin} · ${fontOrigin} · ${values.variant} · ${values.experiment}`);
