// Reuse M6.1 profiles, observers, network capture and CLS scoring.
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { networks, profiles, rolePaths } from './config.mjs';
import { cls, collectNetwork, installObservers, snapshotTiming } from './instrument.mjs';
import { startResourceStaging } from './resource-staging.mjs';

const { values } = parseArgs({ options: { out: { type: 'string' }, work: { type: 'string' },
  suite: { type: 'string' }, samples: { type: 'string', default: '5' },
  port: { type: 'string', default: '4732' }, proxy: { type: 'string' }, filter: { type: 'string', default: '' },
  'live-html': { type: 'string' },
} });
const { out, work, suite } = values;
if (!out || !['network', 'styles', 'faults', 'scaling', 'versions', 'candidate', 'live-style'].includes(suite) || (!['network', 'live-style'].includes(suite) && !work) || (suite === 'live-style' && !values['live-html'])) {
  throw new Error('Pass --out, --suite and (for loopback) --work');
}

const faults = ['css', 'woff2'].flatMap(kind => ['failure', 'timeout', 'slow'].map(mode => kind + '-' + mode));
const deployment = {
  previous: 'https://2a5d7af3.qians-day.pages.dev',
  current: 'https://14bea6c2.qians-day.pages.dev',
  production: 'https://qians.day',
};
const cases = {
  network: Object.entries(deployment).map(([label, origin]) => ({ label, origin, warm: true })),
  'live-style': ['blocking', 'async', 'blocking-preconnect', 'async-preconnect'].map(style => ({
    label: 'cards/' + style, origin: deployment.production, style,
  })),
  styles: [
    ...['blocking', 'async', 'blocking-preconnect', 'async-preconnect', 'same-origin'].flatMap(style =>
      ['cards', 'pictured'].map(role => ({ label: role + '/' + style, role, style, warm: role === 'cards' }))),
    { label: 'cards/async-immutable', style: 'async', immutable: true, warm: true },
    ...['lazy-high', 'eager'].flatMap(image => ['cards', 'list'].map(role =>
      ({ label: role + '/async/' + image, role, style: 'async', image }))),
    { label: 'list/async/unmodified', role: 'list', style: 'async' },
  ],
  versions: ['blocking-legacy', 'blocking'].map(style => ({ label: 'cards/' + style, style, warm: true })),
  candidate: ['cards', 'list', 'pictured'].map(role => ({ label: role + '/as-built', role, style: 'as-built', warm: true })),
  faults: faults.flatMap(fault => ['blocking', 'async'].map(style => ({
    label: 'pictured/' + style + '/' + fault, role: 'pictured', style, fault,
  }))),
  scaling: [2, 9, 30, 100].flatMap(size => ['cards', 'list'].flatMap(role => [false, true].map(batch => ({
    label: [size, role, batch ? 'batches' : 'ssr'].join('/'), size, role, batch, style: 'async',
  })))),
}[suite].filter(item => new RegExp(values.filter).test(item.label));

if (cases.some(item => item.style === 'blocking-legacy')) {
  await readFile(join(work, 'baseline', 'faces.css')).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    throw new Error(`Missing v1.530 fonts in ${work}/baseline. See scripts/performance/README.md.`, { cause: error });
  });
}

const liveHtml = suite === 'live-style'
  ? (await readFile(values['live-html'], 'utf8')).replace(/<script\b[^>]*cloudflareinsights[^>]*><\/script>/g, '')
  : null;
const staging = ['network', 'live-style'].includes(suite) ? null : await startResourceStaging(work, Number(values.port));
const connections = suite === 'network' ? [
  ['system', []],
  ['no-explicit-proxy', ['--no-proxy-server']],
  ...(values.proxy ? [['explicit-proxy', ['--proxy-server=' + values.proxy]]] : []),
] : suite === 'live-style' ? [['system', []]] : [['loopback', ['--no-proxy-server']]];
const browserOptions = { channel: 'chrome' };
await mkdir(dirname(out), { recursive: true });
const write = row => appendFile(out, JSON.stringify(row) + '\n');
const browsers = [];
try {
  for (const [path, flags] of connections) {
    browsers.push({ path, browser: await chromium.launch({ ...browserOptions, args: flags }) });
  }
  await write({ type: 'environment', suite, chrome: browsers[0].browser.version(), profile: profiles.mobile,
    network: networks.shaped, time: new Date().toISOString(), samples: Number(values.samples) });
  for (let repeat = 1; repeat <= Number(values.samples); repeat++) {
    const order = repeat % 2 ? cases : cases.toReversed();
    const paths = repeat % 2 ? browsers : browsers.toReversed();
    for (const item of order) {
      staging?.select(item);
      for (const { path, browser } of paths) {
        const context = await browser.newContext({ ...profiles.mobile, viewport: { width: 390, height: 844 },
          deviceScaleFactor: 1, colorScheme: 'light', serviceWorkers: 'block' });
        try {
          await measure(context, item, repeat, path);
        } finally {
          await context.close();
        }
      }
    }
  }
} finally {
  await Promise.all(browsers.map(({ browser }) => browser.close()));
  staging?.close();
}

async function measure(context, item, sample, path) {
  const role = item.role ?? 'cards';
  const url = new URL(rolePaths[role], item.origin ?? staging.site).href;
  console.log(path, item.label, sample);
  await context.addInitScript(installObservers);
  if (role === 'list') {
    await context.addInitScript(() => localStorage.setItem('qians.day:post-view', 'list'));
  }
  if (item.fault?.endsWith('-timeout')) {
    const pattern = item.fault.startsWith('css-') ? /\/faces\.css$/ : /\.woff2$/;
    await context.route(pattern, async route => {
      await new Promise(resolve => setTimeout(resolve, 4000));
      await route.abort('timedout');
    });
  }

  if (liveHtml) {
    const source = liveHtml.match(/<link[^>]+href="(https:\/\/site-cdn\.qians\.day\/[^"]+\/faces\.css)"[^>]*>/);
    if (!source) throw new Error('Expected blocking font stylesheet in the captured HTML');
    const stylesheet = item.style.startsWith('async')
      ? source[0].replace(/>$/, ' media="print" onload="this.media=\'all\'">') : source[0];
    let html = liveHtml.replace(source[0], stylesheet);
    if (item.style.endsWith('preconnect')) {
      html = html.replace('<head>', '<head><link rel="preconnect" href="https://site-cdn.qians.day" crossorigin>');
    }
    await context.route(url, route => route.fulfill({
      body: html, contentType: 'text/html; charset=utf-8', headers: { 'Cache-Control': 'no-store' },
    }));
  }

  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const requests = await collectNetwork(page, cdp);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { cpu, ...shaping } = networks.shaped;
  await cdp.send('Network.emulateNetworkConditions', { offline: false, ...shaping });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });

  for (const cache of item.warm ? ['cold', 'warm-reload', ...(suite === 'styles' ? ['warm-navigation'] : [])] : ['cold']) {
    requests.phase(cache);
    const offset = requests.rows.length;
    const row = { type: 'navigation', suite, label: item.label, url, sample, path, cache, time: new Date().toISOString() };
    const glyphs = [];
    try {
      if (cache === 'warm-navigation') await page.goto('about:blank', { waitUntil: 'commit' });
      const options = { timeout: 12_000, waitUntil: 'commit' };
      const response = cache === 'warm-reload' ? await page.reload(options) : await page.goto(url, options);
      if (!response?.ok() && response?.status() !== 304) throw new Error('HTTP ' + response?.status());
      row.observationWindowMs = item.fault === 'woff2-slow' ? 16_000 : 10_000;
      const deadline = Date.now() + row.observationWindowMs;
      let settled = false;
      const selector = role === 'pictured' ? '.prose p' : '.posts h3 a';
      let observedCustom = false;
      let idleSince = null;
      while (Date.now() < deadline) {
        const state = await page.evaluate(() => ({
          now: performance.now(), paint: window.__m6?.paints.find(entry => entry.name === 'first-contentful-paint')?.ms,
          lcp: window.__m6?.lcp.length, fonts: document.fonts.status, ready: document.readyState,
        }));
        if (state.paint != null && !observedCustom) {
          const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
          const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
          if (nodeId) {
            const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
            observedCustom = fonts.some(font => font.isCustomFont && /WenKai/i.test(font.postScriptName));
            glyphs.push({ t: state.now, fonts });
          }
        }
        const pending = requests.rows.slice(offset).some(r => !r.end && /faces\.css|\.woff2|\.webp/.test(r.url));
        if (state.paint != null && state.lcp && state.ready === 'complete' && state.fonts === 'loaded' && !pending) {
          idleSince ??= state.now;
          if (state.now - idleSince >= 350 || (suite === 'network' && state.now > 9000)) {
            settled = true;
            break;
          }
        } else idleSince = null;
        await new Promise(resolve => setTimeout(resolve, 125));
      }
      row.observationTimedOut = !settled;
      const timing = await page.evaluate(snapshotTiming);
      row.data = {
        ...timing, cls: cls(timing.shifts),
        dom: await page.evaluate(() => ({
          view: document.documentElement.dataset.view,
          entries: document.querySelectorAll('[data-archive-entry]').length,
          elements: document.querySelectorAll('*').length,
          templates: document.querySelectorAll('template[data-batch]').length,
          height: document.documentElement.scrollHeight,
          cover: [...document.querySelectorAll('.posts img')].slice(0, 2).map(img => ({
            rect: img.getBoundingClientRect().toJSON(), loading: img.loading, priority: img.fetchPriority,
          })),
        })),
      };
    } catch (error) {
      row.error = String(error).split('\n')[0];
    } finally {
      row.glyphs = glyphs;
      row.requests = requests.rows.slice(offset).filter(request => request.url !== 'about:blank');
      await write(row);
    }
    if (row.error && cache === 'cold') break;
  }
}
