import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright-core';
import { cls, collectNetwork, installObservers, renderedFonts } from '../../tools/instrument.mjs';

const site = 'https://qians.day';
const out = process.argv[2];
if (!out) throw new Error('Pass a JSONL output path');
const viewport = { width: 390, height: 844 };
const proxy = process.env.QIANS_TEST_PROXY;
const log = row => appendFile(out, JSON.stringify({ at: new Date().toISOString(), ...row }) + '\n');

function observeGlyphCoverage() {
  if (self !== top) return;
  const frames = window.__glyphFrames = [];
  const selectors = '.post-card h2, .post-card p, .card-title, .card-summary, main h1, .prose p, main h2, main a';
  let lastKey;
  function measure(ms) {
    const nodes = [...document.querySelectorAll(selectors)].filter(el => {
      const style = getComputedStyle(el);
      const bounds = el.getBoundingClientRect();
      return style.fontFamily.includes('Day Reading') && style.visibility === 'visible' &&
        bounds.width && bounds.height && bounds.top < innerHeight && bounds.bottom > 0;
    });
    const glyphs = [...new Set(nodes.flatMap(el => el.textContent.match(/\p{Script=Han}/gu) ?? []))];
    const loaded = [...document.fonts].filter(f => f.family.includes('Day Reading') && f.status === 'loaded')
      .flatMap(f => f.unicodeRange.split(',')).map(range => {
        const [first, last] = range.trim().slice(2).split('-');
        return first.includes('?') ? [parseInt(first.replaceAll('?', '0'), 16), parseInt(first.replaceAll('?', 'F'), 16)] :
          [parseInt(first, 16), parseInt(last ?? first, 16)];
      });
    const covered = glyphs.filter(char => loaded.some(([min, max]) => char.codePointAt(0) >= min && char.codePointAt(0) <= max));
    const key = glyphs.join('') + '|' + covered.join('');
    if (glyphs.length && key !== lastKey) {
      frames.push({ ms, glyphs: glyphs.join(''), covered: covered.join(''), faces: document.fonts.size });
      lastKey = key;
    }
    if (ms < 16_000) requestAnimationFrame(measure);
  }
  requestAnimationFrame(measure);
}

async function open(profile, offline = false) {
  const options = {
    channel: 'chrome', viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
    ...(offline ? { proxy: { server: 'http://127.0.0.1:1' } } : proxy ? { proxy: { server: proxy } } : {}),
  };
  const context = await chromium.launchPersistentContext(profile, options);
  try {
    await context.addInitScript(installObservers);
    await context.addInitScript(observeGlyphCoverage);
    if (offline) await context.setOffline(true);
    const page = context.pages()[0];
    page.setDefaultTimeout(12_000);
    const cdp = await context.newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const network = await collectNetwork(page, cdp);
    if (offline) await cdp.send('Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
    });
    const sources = [];
    cdp.on('Network.responseReceived', ({ response }) => {
      if (/faces(?:\.[a-f0-9]+)?\.css|\.woff2$/.test(response.url)) {
        sources.push({ url: response.url, disk: response.fromDiskCache, sw: response.fromServiceWorker,
          source: response.serviceWorkerResponseSource, protocol: response.protocol });
      }
    });
    return { context, page, cdp, network, sources };
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function visit(tab, sample, phase, navigate, screenshot) {
  const { page, cdp, network, sources } = tab;
  const index = network.rows.length;
  const from = sources.length;
  const shot = [];
  let error, metrics, rendered, initialRendered, initialRenderError, response;
  if (screenshot) {
    cdp.on('Page.screencastFrame', frame => {
      if (shot.length < 90) shot.push(frame);
      void cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 64, maxWidth: 390, maxHeight: 844, everyNthFrame: 1 });
  }
  network.phase(phase);
  try {
    response = await navigate(page);
    initialRendered = await renderedFonts(cdp).catch(failure => { initialRenderError = String(failure); });
    await page.waitForFunction(() => (window.__m6?.paints?.length ?? 0) >= 2, null, { timeout: 12_000 });
    await page.evaluate(async () => {
      const deadline = performance.now() + 900;
      do {
        await new Promise(resolve => requestAnimationFrame(resolve));
      } while (performance.now() < deadline || (document.fonts.status === 'loading' && performance.now() < 15000));
    });
    rendered = await renderedFonts(cdp);
  } catch (failure) {
    error = String(failure);
  } finally {
    if (screenshot) await cdp.send('Page.stopScreencast');
    metrics = await page.evaluate(async () => ({
      url: location.href, title: document.title, online: navigator.onLine,
      timeOrigin: performance.timeOrigin,
      glyphFrames: window.__glyphFrames, observer: window.__m6,
      nav: performance.getEntriesByType('navigation')[0]?.toJSON(),
      controlled: !!navigator.serviceWorker.controller,
      caches: Object.fromEntries(await Promise.all((await caches.keys()).map(async name => [name, (await (await caches.open(name)).keys()).length]))),
    })).catch(() => null);
  }
  const fcp = metrics?.observer?.paints?.find(event => event.name === 'first-contentful-paint')?.ms;
  const frames = metrics?.glyphFrames ?? [];
  const visible = frames.filter(frame => frame.ms <= fcp).at(-1) ?? frames[0];
  const first = frames.find(frame => frame.covered.length > 0);
  const complete = !!frames.length && frames.at(-1).covered.length === frames.at(-1).glyphs.length;
  const stable = complete ? frames.findLast((frame, i) => frame.covered.length === frame.glyphs.length &&
    (i === 0 || frames[i - 1].covered.length !== frames[i - 1].glyphs.length))
    : null;
  await log({ sample, phase, status: response?.status?.(), error, fcp, lcp: metrics?.observer?.lcp?.at(-1)?.ms,
    cls: metrics?.observer ? cls(metrics.observer.shifts) : null,
    firstVisible: visible ? [visible.covered.length, visible.glyphs.length] : null,
    firstWenKai: first && fcp != null ? Math.max(first.ms, fcp) : null,
    stable: stable && fcp != null ? Math.max(stable.ms, fcp) : null,
    fout: stable && fcp != null ? Math.max(stable.ms - fcp, 0) : null,
    complete, initialRendered, initialRenderError, rendered, metrics,
    requests: network.rows.slice(index), fontSources: sources.slice(from) });
  if (screenshot) {
    await writeFile(screenshot, shot.map(({ data, metadata }) => JSON.stringify({
      data, ms: metadata.timestamp * 1000 - metrics?.timeOrigin, timestamp: metadata.timestamp,
    })).join('\n') + '\n');
  }
}

const nav = { waitUntil: 'domcontentloaded', timeout: 18_000 };
const go = (path = '/') => page => page.goto(site + path, nav);
async function waitForCacheState(page, predicate, timeout) {
  const limit = Date.now() + timeout;
  while (Date.now() < limit) {
    if (await page.evaluate(predicate)) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Timed out checking ' + predicate);
}

await log({ phase: 'environment', node: process.version, viewport, explicitProxy: !!proxy });
for (let sample = 1; sample <= 5; sample++) {
  const profile = await mkdtemp(join(tmpdir(), 'qians-m65-font-'));
  let tab;
  try {
    tab = await open(profile);
    await visit(tab, sample, 'cold', go(), sample === 1 ? out + '.filmstrip-source' : undefined);
    await waitForCacheState(tab.page, () => navigator.serviceWorker.getRegistration().then(r => r?.active?.state === 'activated'), 12_000);
    await visit(tab, sample, 'refresh', page => page.reload(nav));
    const filled = page => waitForCacheState(page, async () => navigator.serviceWorker.controller &&
      (await (await caches.open('qians-pwa-font-css-v1')).keys()).length > 0, 4000);
    try {
      await filled(tab.page);
    } catch (error) {
      await log({ sample, phase: 'control-not-ready', error: String(error) });
      await visit(tab, sample, 'refresh-retry', page => page.reload(nav));
      await filled(tab.page);
    }
    await visit(tab, sample, 'in-site', async page => {
      const response = page.waitForNavigation(nav);
      await page.locator('main a[href="/posts/m2-smoke-test/"]').first().press('Enter');
      return response;
    });
    await tab.context.close();
    tab = await open(profile);
    await visit(tab, sample, 'browser-revisit', go());
    await tab.cdp.send('Network.setBypassServiceWorker', { bypass: true });
    await visit(tab, sample, 'warm-bypass-sw', page => page.reload(nav));
    await tab.cdp.send('Network.setBypassServiceWorker', { bypass: false });
    await tab.cdp.send('Network.clearBrowserCache');
    await visit(tab, sample, 'http-cleared', page => page.reload(nav));
    await tab.context.close();
    tab = await open(profile, true);
    await visit(tab, sample, 'offline-start', go());
  } catch (error) {
    await log({ sample, phase: 'interrupted', error: String(error) });
  } finally {
    await tab?.context.close().catch(() => {});
    await rm(profile, { recursive: true, force: true });
  }
}
