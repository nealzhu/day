// Run against pwa-server.mjs. Requires the existing Chrome channel; --webkit runs the core on WebKit.
import assert from 'node:assert/strict';
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright-core';
import { collectNetwork, installObservers, snapshotTiming, cls } from './instrument.mjs';
import { networks } from './config.mjs';

const [out, mode] = process.argv.slice(2);
if (!out) throw new Error('Pass a test output directory');
await mkdir(out, { recursive: true });
const site = 'http://localhost:37640';
const article = '/posts/m2-smoke-test/';
const text = '/posts/m2-smoke-no-image-test/';
const long = '/posts/m64-long/';
const write = data => appendFile(join(out, `${mode ?? 'chrome'}.jsonl`), JSON.stringify(data) + '\n');
const control = async options => {
  const response = await fetch(`${site}/__fixture/control?${new URLSearchParams(options)}`, { method: 'POST' });
  assert.ok(response.ok);
};
const records = () => fetch(`${site}/__fixture/records`).then(response => response.json());
const goto = (page, path) => page.goto(site + path, { waitUntil: 'domcontentloaded' });
async function eventually(page, predicate, arg) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (await page.evaluate(predicate, arg)) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for ' + predicate);
}

const active = page => eventually(page, () => navigator.serviceWorker.getRegistration().then(r => r?.active?.state === 'activated'));
const cached = (page, path) => eventually(page, path => caches.match(new URL(path, location.href).href).then(r => r?.ok), path);
const loadedFonts = page => page.evaluate(async () => {
  await document.fonts.ready;
  return [...document.fonts].filter(f => f.status === 'loaded').length;
});
const cachesUsed = page => page.evaluate(async () => {
  const groups = {};
  for (const name of await caches.keys()) {
    const store = await caches.open(name);
    groups[name] = await Promise.all((await store.keys()).map(async request => {
      const response = await store.match(request);
      return { url: request.url, type: response.type, status: response.status, bytes: response.type === 'opaque' ? null : (await response.arrayBuffer()).byteLength };
    }));
  }
  return { groups, quota: await navigator.storage?.estimate?.() };
});
const eligible = row => !row.url.startsWith('/__fixture/');
const browser = mode === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });
await write({ test: 'environment', browser: browser.version(), mode, node: process.version, time: new Date().toISOString() });

async function sizeSample(page, phase) {
  const storage = await cachesUsed(page);
  await write({ test: 'storage', phase, ...storage });
  return storage;
}

const pageSessions = new WeakMap();
async function offline(context, state) {
  await control({ fault: state ? 'offline' : '' });
  await context.setOffline(state);
  if (mode === 'webkit') return;
  for (const page of context.pages()) {
    if (!pageSessions.has(page)) pageSessions.set(page, await context.newCDPSession(page));
    const cdp = pageSessions.get(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: state, latency: 0, downloadThroughput: state ? 0 : -1, uploadThroughput: state ? 0 : -1,
    });
  }
}

async function search(page, term, expected) {
  if (!(await page.locator('#site-search').isVisible())) await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill(term);
  await page.waitForFunction(text => document.querySelector('#search-status').textContent === text, expected);
}

async function functionality() {
  await control({ release: 'A', fault: '', reset: '' });
  const context = await browser.newContext({ viewport: { width: 1280, height: 780 } });
  const p = await context.newPage();
  p.setDefaultTimeout(12_000);
  try {
    await context.addInitScript(installObservers);
    await goto(p, '/');
    assert.equal(await p.evaluate(() => !!navigator.serviceWorker.controller), false);
    await active(p);
    const first = await sizeSample(p, 'installed');
    assert.equal(Object.keys(first.groups).length, 2);
    assert.ok(Object.values(first.groups).flat().every(row => !/posts|pagefind|woff2|webp/.test(row.url)));
    const initialRequests = (await records()).filter(eligible);
    if (mode !== 'webkit') {
      const cdp = await context.newCDPSession(p);
      assert.deepEqual((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors.filter(error => error.errorId !== 'in-incognito'), []);
    }
    await goto(p, article);
    await cached(p, article);
    assert.equal(await p.evaluate(() => navigator.serviceWorker.controller.state), 'activated');
    await p.locator('img[data-gallery-image]').evaluate(img => img.decode());
    assert.ok(await loadedFonts(p));
    await goto(p, text);
    await cached(p, text);
    assert.equal(await p.locator('article img').count(), 0);
    await goto(p, long);
    await cached(p, long);
    assert.equal(await p.locator('article .prose h2').count(), 18);
    await p.locator('img[data-gallery-image]').first().evaluate(img => img.decode());
    const once = await sizeSample(p, 'visited');
    assert.ok(Object.values(once.groups).flat().every(row => !row.url.includes('/pagefind/') && row.type !== 'opaque' && row.status === 200));
    assert.ok(!Object.values(once.groups).flat().some(row => row.url.includes('/client.js')));
    assert.ok(once.groups['qians-pwa-fonts-v1']?.length > 0);
    await offline(context, true);
    const start = performance.now();
    assert.equal((await goto(p, long)).status(), 200);
    await p.getByRole('heading', { name: '离线技术长文' }).waitFor();
    await p.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length || !PerformanceObserver.supportedEntryTypes.includes('paint'));
    const launch = performance.now() - start;
    const offlineTiming = await p.evaluate(snapshotTiming);
    assert.ok(await loadedFonts(p));
    const bottom = p.locator('img[data-gallery-image]').last();
    await bottom.scrollIntoViewIfNeeded();
    await bottom.waitFor({ state: 'visible' });
    await p.waitForFunction(() => document.querySelector('img[data-image-unavailable]')?.alt === '尚未加载的文末图片');
    assert.equal(await bottom.evaluate(img => img.naturalWidth), 0);
    assert.equal(await p.locator('.comments-status').textContent(), '当前离线，恢复网络后即可查看评论。');
    await p.keyboard.press('i');
    assert.equal(await p.locator('html').getAttribute('data-reading'), '');
    await p.keyboard.press('i');
    await search(p, 'offlinecanary', '当前离线，恢复网络后即可搜索。');
    await p.locator('#search-close').click();
    assert.equal((await goto(p, article)).status(), 200);
    await p.locator('a[data-gallery-open]').first().click();
    await p.locator('.image-viewer[open]').waitFor();
    await p.keyboard.press('Escape');
    await p.locator('.image-viewer').waitFor({ state: 'detached' });
    assert.equal((await goto(p, text)).status(), 200);
    const miss = await goto(p, '/posts/unvisited/');
    assert.equal(miss.status(), 503);
    assert.equal(await p.locator('h1').textContent(), '页面暂时无法访问');
    assert.equal(new URL(p.url()).pathname, '/posts/unvisited/');
    await write({ test: 'offline', launch, timing: offlineTiming, missTiming: await p.evaluate(snapshotTiming), cache: miss.fromServiceWorker(), initialRequests });
    await offline(context, false);
    await goto(p, '/');
    await cached(p, '/');
    await p.setViewportSize({ width: 390, height: 500 });
    await offline(context, true);
    await goto(p, '/');
    const view = p.locator('html');
    assert.equal(await view.getAttribute('data-view'), 'cards');
    const link = p.locator('[data-archive-entry] h3 a').last();
    await link.scrollIntoViewIfNeeded();
    const offset = await p.evaluate(() => scrollY);
    assert.ok(offset > 0);
    await link.click();
    await p.goBack({ waitUntil: 'domcontentloaded' });
    await p.waitForFunction(offset => scrollY > 0 && Math.abs(scrollY - offset) <= 35, offset);
    const restored = await p.evaluate(() => scrollY);
    await p.locator('#settings-trigger').click();
    await p.locator('[data-mode="list"]').click();
    await p.reload();
    assert.equal(await view.getAttribute('data-view'), 'list');
    await offline(context, false);
    await write({ test: 'archive', offset, restored, offlineBothViews: true });

    if (mode === 'webkit') return;
    await control({ fault: 'slow-html' });
    const t = performance.now();
    const slow = await goto(p, article);
    const fallback = performance.now() - t;
    assert.equal(slow.status(), 200);
    assert.ok(fallback >= 2200 && fallback < 4400, String(fallback));
    await control({ fault: 'bad-html' });
    assert.equal((await goto(p, article)).status(), 200);
    await control({ fault: '' });
    assert.equal((await goto(p, article + '?giscus=test')).status(), 200);
    assert.equal(await p.evaluate(() => caches.match(location.href).then(r => !!r)), false);
    assert.equal((await goto(p, '/posts/no-such-article/')).status(), 404);
    assert.equal(await p.evaluate(() => caches.match(location.href).then(r => !!r)), false);
    await write({ test: 'slow-and-error', fallback, failedAndQueryExcluded: true });

    await goto(p, article);
    const aTime = await p.evaluate(() => performance.timeOrigin);
    await control({ release: 'B' });
    await p.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
    await eventually(p, () => navigator.serviceWorker.getRegistration().then(r => r.waiting?.state === 'installed'));
    const q = await context.newPage();
    await goto(q, '/posts/m64-new/');
    assert.equal(await q.locator('h1').textContent(), 'B 版新增文章');
    assert.equal(await p.evaluate(() => performance.timeOrigin), aTime);
    assert.ok(await p.evaluate(() => navigator.serviceWorker.controller));
    await p.locator('a[data-gallery-open]').first().click();
    await p.locator('.image-viewer[open]').waitFor();
    assert.equal(await p.locator('.image-viewer').getAttribute('data-release'), null);
    await search(q, 'deploycanary', '找到 1 篇文章');
    const bRevision = (await (await fetch(site + '/pagefind/release.json')).json()).revision;
    await write({ test: 'A-to-B waiting', aTime, bRevision, title: await q.locator('h1').textContent(), galleryA: true });
    await p.close();
    await q.close();

    const r = await context.newPage();
    await goto(r, article);
    await eventually(r, () => navigator.serviceWorker.getRegistration().then(reg => reg.active?.state === 'activated' && !reg.waiting && !!navigator.serviceWorker.controller));
    await search(r, 'deploycanary', '找到 1 篇文章');
    await r.locator('#search-close').click();
    await control({ release: 'A' });
    await r.evaluate(() => navigator.serviceWorker.getRegistration().then(reg => reg.update()));
    await eventually(r, () => navigator.serviceWorker.getRegistration().then(reg => reg.waiting?.state === 'installed'));
    await r.locator('a[data-gallery-open]').first().click();
    await r.locator('.image-viewer[data-release="B"][open]').waitFor();
    await r.keyboard.press('Escape');
    await search(r, 'deploycanary', '没有找到匹配的文章。');
    await search(r, 'offlinecanary', '找到 1 篇文章');
    const aRevision = (await (await fetch(site + '/pagefind/release.json')).json()).revision;
    assert.notEqual(aRevision, bRevision);
    const rollback = await context.newPage();
    assert.equal((await goto(rollback, '/posts/m64-new/')).status(), 404);
    await offline(context, true);
    assert.equal((await goto(rollback, '/posts/m64-new/')).status(), 503);
    await offline(context, false);
    await write({ test: 'B-to-A rollback', aRevision, bRevision, galleryB: true, removedArticleCleared: true });
    await r.close();
    await rollback.close();

    const retired = await context.newPage();
    await goto(retired, '/');
    await active(retired);
    await retired.evaluate(() => caches.open('unrelated-test'));
    await control({ release: 'retire' });
    await retired.evaluate(() => navigator.serviceWorker.getRegistration().then(reg => reg.update()));
    await eventually(retired, () => navigator.serviceWorker.getRegistration().then(reg => !reg));
    assert.deepEqual(await retired.evaluate(() => caches.keys()), ['unrelated-test']);
    await goto(retired, '/');
    assert.equal(await retired.locator('link[rel="manifest"]').count(), 0);
    assert.equal(await retired.evaluate(() => !!navigator.serviceWorker.controller), false);
    await write({ test: 'retirement', remaining: await retired.evaluate(() => caches.keys()) });
  } finally {
    await control({ release: 'A', fault: '' });
    await context.close();
  }
}

async function faults() {
  for (const fault of ['css', 'woff2', 'no-cors', 'wrong-mime', 'mutable', 'evicted']) {
    const context = await browser.newContext();
    const p = await context.newPage();
    p.setDefaultTimeout(12_000);
    try {
      await control({ release: 'A', fault: fault === 'evicted' ? '' : fault, reset: '' });
      await goto(p, '/');
      await active(p);
      await goto(p, article);
      await cached(p, article);
      await p.waitForLoadState('load');
      const fonts = await loadedFonts(p);
      const image = await p.locator('img[data-gallery-image]').evaluate(img => img.naturalWidth);
      const storage = await cachesUsed(p);
      if (['no-cors', 'wrong-mime', 'mutable'].includes(fault)) assert.equal(storage.groups['qians-pwa-images-v1']?.length ?? 0, 0);
      if (fault === 'no-cors') assert.ok(image > 0);
      if (fault === 'wrong-mime') assert.equal(image, 0);
      if (['css', 'woff2'].includes(fault)) assert.equal(fonts, 0);
      if (fault === 'evicted') {
        await p.evaluate(async () => Promise.all((await caches.keys()).map(name => caches.delete(name))));
        await offline(context, true);
        assert.equal((await goto(p, article)).status(), 503);
        assert.equal(await p.locator('h1').textContent(), '页面暂时无法访问');
        await offline(context, false);
        assert.equal((await goto(p, article)).status(), 200);
        await cached(p, article);
      }
      await write({ test: 'fault', fault, fonts, image, cacheNames: Object.keys(storage.groups), requests: (await records()).filter(eligible) });
    } finally {
      await context.close();
      await control({ fault: '' });
    }
  }
}

function instrumentRegistration() {
  const native = navigator.serviceWorker.register.bind(navigator.serviceWorker);
  navigator.serviceWorker.register = (...args) => {
    const timing = window.__pwaRegistration = { called: performance.now() };
    const result = native(...args);
    result.then(registration => {
      timing.registered = performance.now();
      const worker = registration.installing ?? registration.waiting ?? registration.active;
      if (!worker) return;
      const update = () => { timing[worker.state] = performance.now(); };
      worker.addEventListener('statechange', update);
      update();
    }).catch(() => {});
    return result;
  };
}

async function performanceSuite() {
  const wire = mode === 'perf-wire';
  for (const [route, path] of Object.entries({ home: '/', article, text })) {
    for (const [network, { cpu, ...shaping }] of Object.entries(networks)) {
      if (wire && network !== 'shaped') continue;
      for (let iteration = 0; iteration < 3; iteration++) {
        for (const release of iteration % 2 ? ['candidate', 'base'] : ['base', 'candidate']) {
          await control({ release, reset: '', fault: wire ? 'shape-transport' : '' });
          const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
          try {
            await context.addInitScript(installObservers);
            await context.addInitScript(instrumentRegistration);
            const p = await context.newPage();
            const cdp = await context.newCDPSession(p);
            const observed = await collectNetwork(p, cdp, context);
            if (network === 'shaped') {
              if (!wire) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...shaping });
              await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
            }
            const phases = release === 'candidate' ? ['first', 'controlled-cold', 'controlled-warm'] : ['first', 'warm'];
            for (const phase of phases) {
              observed.phase(phase);
              await control({ reset: '' });
              await goto(p, path);
              await p.waitForLoadState('load');
              await loadedFonts(p);
              if (phase === 'first' && release === 'candidate') await active(p);
              if (phase === 'controlled-cold') await cached(p, path);
              await p.waitForFunction(() => window.__m6.paints.length && window.__m6.lcp.length);
              const timing = await p.evaluate(snapshotTiming);
              await observed.flush();
              await write({ test: 'performance', route, network, iteration, release, phase, timing,
                cls: cls(timing.shifts), registration: await p.evaluate(() => window.__pwaRegistration), requests: (await records()).filter(eligible), resources: observed.rows.filter(row => row.phase === phase) });
            }
          } finally { await context.close(); }
        }
      }
    }
  }
}

try {
  if (mode === 'perf' || mode === 'perf-wire') await performanceSuite();
  else {
    await functionality();
    if (mode !== 'webkit') await faults();
  }
} catch (error) {
  await write({ test: 'failure', error: error.stack });
  throw error;
} finally {
  await control({ release: 'A', fault: '' });
  await browser.close();
}
